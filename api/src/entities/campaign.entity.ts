import { Column, Entity, Index } from 'typeorm';
import { BaseEntity } from '@entities/base.entity';

/** Ürün / varyant için sabit kampanya fiyatı. variantId null → varyantsız ürün (veya kendi satırı olmayan tüm varyantlar). */
export type CampaignItemPrice = {
  productId: string;
  variantId: string | null;
  price: string;
};

/**
 * Flash / indirim kampanyası.
 * - discountPercent > 0 ise: productIds boşsa tüm aktif ürünlere, doluysa yalnız onlara yüzde uygulanır.
 * - itemPrices: ürün/varyant bazında sabit indirimli fiyat (yüzdeye göre önceliklidir).
 */
@Entity('campaigns')
export class Campaign extends BaseEntity {
  @Column({ type: 'varchar', length: 160 })
  name!: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 160 })
  slug!: string;

  @Column({
    name: 'discount_percent',
    type: 'decimal',
    precision: 5,
    scale: 2,
  })
  discountPercent!: string;

  /** Boş dizi = tüm ürünler */
  @Column({ name: 'product_ids', type: 'jsonb', default: [] })
  productIds!: string[];

  /** Ürün/varyant bazlı sabit kampanya fiyatları */
  @Column({ name: 'item_prices', type: 'jsonb', default: [] })
  itemPrices!: CampaignItemPrice[];

  @Column({ name: 'starts_at', type: 'timestamptz', nullable: true })
  startsAt!: Date | null;

  @Column({ name: 'ends_at', type: 'timestamptz', nullable: true })
  endsAt!: Date | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;
}
