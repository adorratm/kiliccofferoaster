import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import { EntityManager, In } from 'typeorm';
import { Campaign, CampaignItemPrice } from '@entities/campaign.entity';
import { Product } from '@entities/product.entity';
import { ProductVariant } from '@entities/product-variant.entity';
import { CartItem } from '@entities/cart-item.entity';
import {
  CampaignItemPriceDto,
  CreateCampaignDto,
  UpdateCampaignDto,
} from '@modules/campaigns/dto/campaigns.dto';

export type CampaignPriceInfo = {
  salePrice: string;
  compareAtPrice: string;
  campaignName: string;
  discountPercent: number;
};

type Decorated<T> = T & {
  salePrice?: string | null;
  compareAtPrice?: string | null;
  campaignName?: string | null;
};

type DecoratableProduct = {
  id: string;
  basePrice: string;
  variants?: Array<{ id?: string; price: string }>;
};

@Injectable()
export class CampaignsService {
  constructor(@InjectEntityManager() private readonly em: EntityManager) {}

  async listAdmin(): Promise<Campaign[]> {
    return this.em.find(Campaign, { order: { createdAt: 'DESC' } });
  }

  async create(dto: CreateCampaignDto): Promise<Campaign> {
    const slug = this.slugify(dto.slug || dto.name);
    const existing = await this.em.findOne(Campaign, { where: { slug } });
    if (existing) {
      throw new ConflictException('Bu slug zaten kullanılıyor');
    }
    const itemPrices = await this.normalizeItemPrices(dto.itemPrices || []);
    const percent = Number(dto.discountPercent ?? 0);
    this.assertHasDiscount(percent, itemPrices);
    const row = this.em.create(Campaign, {
      name: dto.name.trim(),
      slug,
      discountPercent: percent.toFixed(2),
      productIds: dto.productIds || [],
      itemPrices,
      startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
      endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
      isActive: dto.isActive !== false,
    });
    this.assertDates(row);
    return this.em.save(row);
  }

  async update(id: string, dto: UpdateCampaignDto): Promise<Campaign> {
    const row = await this.em.findOne(Campaign, { where: { id } });
    if (!row) throw new NotFoundException('Kampanya bulunamadı');

    if (dto.name != null) row.name = dto.name.trim();
    if (dto.slug != null) {
      const slug = this.slugify(dto.slug);
      const clash = await this.em.findOne(Campaign, { where: { slug } });
      if (clash && clash.id !== id) {
        throw new ConflictException('Bu slug zaten kullanılıyor');
      }
      row.slug = slug;
    }
    if (dto.discountPercent != null) {
      row.discountPercent = Number(dto.discountPercent).toFixed(2);
    }
    if (dto.productIds != null) row.productIds = dto.productIds;
    if (dto.itemPrices != null) {
      row.itemPrices = await this.normalizeItemPrices(dto.itemPrices);
    }
    if (dto.startsAt !== undefined) {
      row.startsAt = dto.startsAt ? new Date(dto.startsAt) : null;
    }
    if (dto.endsAt !== undefined) {
      row.endsAt = dto.endsAt ? new Date(dto.endsAt) : null;
    }
    if (dto.isActive != null) row.isActive = dto.isActive;
    this.assertHasDiscount(Number(row.discountPercent), row.itemPrices || []);
    this.assertDates(row);
    return this.em.save(row);
  }

  async remove(id: string): Promise<{ ok: true }> {
    const row = await this.em.findOne(Campaign, { where: { id } });
    if (!row) throw new NotFoundException('Kampanya bulunamadı');
    await this.em.remove(row);
    return { ok: true };
  }

  /** Şu an geçerli kampanyalar (cache’siz; düşük hacim) */
  async listActiveNow(): Promise<Campaign[]> {
    const now = Date.now();
    const rows = await this.em.find(Campaign, {
      where: { isActive: true },
      order: { discountPercent: 'DESC' },
    });
    return rows.filter((c) => {
      if (c.startsAt && c.startsAt.getTime() > now) return false;
      if (c.endsAt && c.endsAt.getTime() < now) return false;
      return true;
    });
  }

  /** Vitrin için: ürün bazlı fiyat listesi dışarı sızmasın */
  async listActivePublic() {
    const rows = await this.listActiveNow();
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      discountPercent: c.discountPercent,
      productIds: Array.from(
        new Set([
          ...(c.productIds || []),
          ...(c.itemPrices || []).map((p) => p.productId),
        ]),
      ),
      allProducts:
        Number(c.discountPercent) > 0 && !(c.productIds || []).length,
      startsAt: c.startsAt,
      endsAt: c.endsAt,
    }));
  }

  applyPercent(price: string | number, percent: number): string {
    const n = Number(price);
    if (!Number.isFinite(n) || n <= 0) {
      throw new BadRequestException('Geçersiz fiyat');
    }
    const discounted = n * (1 - percent / 100);
    return Math.max(0, discounted).toFixed(2);
  }

  /**
   * Ürün/varyant için aktif kampanyalar arasından en düşük fiyatı bulur.
   * Öncelik (kampanya içinde): varyant sabit fiyatı → ürün sabit fiyatı → yüzde.
   * Kampanyalar arasında en düşük fiyat kazanır; orijinalden düşük değilse uygulanmaz.
   */
  resolvePrice(
    active: Campaign[],
    productId: string,
    variantId: string | null | undefined,
    originalPrice: string | number,
  ): CampaignPriceInfo | null {
    const original = Number(originalPrice);
    if (!Number.isFinite(original) || original <= 0) return null;

    let best: CampaignPriceInfo | null = null;
    for (const c of active) {
      const items = c.itemPrices || [];
      let candidate: number | null = null;

      const variantHit = variantId
        ? items.find(
            (p) => p.productId === productId && p.variantId === variantId,
          )
        : undefined;
      const productHit = items.find(
        (p) => p.productId === productId && !p.variantId,
      );
      const fixed = variantHit ?? productHit;
      if (fixed) {
        candidate = Number(fixed.price);
      } else {
        const percent = Number(c.discountPercent);
        const inScope =
          !(c.productIds || []).length || c.productIds.includes(productId);
        if (percent > 0 && inScope) {
          candidate = Number(this.applyPercent(original, percent));
        }
      }

      if (candidate == null || !Number.isFinite(candidate)) continue;
      if (candidate <= 0 || candidate >= original) continue;
      if (!best || candidate < Number(best.salePrice)) {
        best = {
          salePrice: candidate.toFixed(2),
          compareAtPrice: original.toFixed(2),
          campaignName: c.name,
          discountPercent: Math.round((1 - candidate / original) * 10000) / 100,
        };
      }
    }
    return best;
  }

  async priceForProduct(
    productId: string,
    basePrice: string | number,
    variantId?: string | null,
  ): Promise<CampaignPriceInfo | null> {
    const active = await this.listActiveNow();
    return this.resolvePrice(active, productId, variantId ?? null, basePrice);
  }

  async decorateProduct<T extends DecoratableProduct>(
    product: T,
  ): Promise<Decorated<T>> {
    const active = await this.listActiveNow();
    return this.decorateWith(active, product);
  }

  async decorateProducts<T extends DecoratableProduct>(
    products: T[],
  ): Promise<Array<Decorated<T>>> {
    const active = await this.listActiveNow();
    return products.map((p) => this.decorateWith(active, p));
  }

  /**
   * Sepetteki kalemlerin fiyatını kampanya durumuna göre yeniler
   * (kampanya bitince normal fiyata döner, başlayınca indirime geçer).
   * Değişen kalemleri kaydeder.
   */
  async refreshCartItemPrices(items: CartItem[]): Promise<void> {
    if (!items?.length) return;
    const active = await this.listActiveNow();
    const changed: CartItem[] = [];
    for (const item of items) {
      const product = item.product;
      if (!product) continue;
      const variant = item.variant ?? null;
      const original = variant ? variant.price : product.basePrice;
      if (original == null || !(Number(original) > 0)) continue;
      const info = this.resolvePrice(
        active,
        product.id,
        variant?.id ?? item.variantId ?? null,
        original,
      );
      const next = info ? info.salePrice : Number(original).toFixed(2);
      if (Number(item.unitPrice).toFixed(2) !== next) {
        item.unitPrice = next;
        changed.push(item);
      }
    }
    if (changed.length) {
      await this.em.save(CartItem, changed);
    }
  }

  private decorateWith<T extends DecoratableProduct>(
    active: Campaign[],
    product: T,
  ): Decorated<T> {
    const decorated = product as Decorated<T>;
    decorated.salePrice = null;
    decorated.compareAtPrice = null;
    decorated.campaignName = null;
    if (!active.length) return decorated;

    let firstVariantInfo: CampaignPriceInfo | null = null;
    let anyVariantName: string | null = null;
    if (product.variants?.length) {
      decorated.variants = product.variants.map((v, idx) => {
        const info = this.resolvePrice(
          active,
          product.id,
          v.id ?? null,
          v.price,
        );
        if (!info) return v;
        if (idx === 0) firstVariantInfo = info;
        anyVariantName = anyVariantName ?? info.campaignName;
        return {
          ...v,
          price: info.salePrice,
          compareAtPrice: info.compareAtPrice,
          campaignName: info.campaignName,
        };
      });
    }

    const baseInfo = this.resolvePrice(
      active,
      product.id,
      null,
      product.basePrice,
    );
    const info: CampaignPriceInfo | null = baseInfo ?? firstVariantInfo;
    if (info) {
      decorated.salePrice = info.salePrice;
      decorated.compareAtPrice = info.compareAtPrice;
      decorated.campaignName = info.campaignName;
    } else if (anyVariantName) {
      decorated.campaignName = anyVariantName;
    }
    return decorated;
  }

  private assertHasDiscount(percent: number, itemPrices: CampaignItemPrice[]) {
    if (!(percent > 0) && !itemPrices.length) {
      throw new BadRequestException(
        'İndirim yüzdesi girin veya en az bir ürün/varyant için kampanya fiyatı belirleyin',
      );
    }
  }

  private assertDates(row: Campaign) {
    if (row.startsAt && row.endsAt && row.endsAt <= row.startsAt) {
      throw new BadRequestException('Bitiş tarihi başlangıçtan sonra olmalı');
    }
  }

  /** Ürün/varyant eşleşmesini doğrular, tekrarları son değerle birleştirir */
  private async normalizeItemPrices(
    input: CampaignItemPriceDto[],
  ): Promise<CampaignItemPrice[]> {
    if (!input.length) return [];
    const map = new Map<string, CampaignItemPrice>();
    for (const row of input) {
      const variantId = row.variantId || null;
      map.set(`${row.productId}:${variantId ?? ''}`, {
        productId: row.productId,
        variantId,
        price: Number(row.price).toFixed(2),
      });
    }
    const rows = [...map.values()];

    const productIds = [...new Set(rows.map((r) => r.productId))];
    const products = await this.em.find(Product, {
      where: { id: In(productIds) },
      select: { id: true },
    });
    const knownProducts = new Set(products.map((p) => p.id));
    const missingProduct = rows.find((r) => !knownProducts.has(r.productId));
    if (missingProduct) {
      throw new BadRequestException(
        `Ürün bulunamadı: ${missingProduct.productId}`,
      );
    }

    const variantIds = rows
      .map((r) => r.variantId)
      .filter((v): v is string => Boolean(v));
    if (variantIds.length) {
      const variants = await this.em.find(ProductVariant, {
        where: { id: In(variantIds) },
        select: { id: true, productId: true },
      });
      const owner = new Map(variants.map((v) => [v.id, v.productId]));
      const bad = rows.find(
        (r) => r.variantId && owner.get(r.variantId) !== r.productId,
      );
      if (bad) {
        throw new BadRequestException(
          `Varyant bu ürüne ait değil: ${bad.variantId}`,
        );
      }
    }
    return rows;
  }

  private slugify(input: string): string {
    return input
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 160);
  }
}
