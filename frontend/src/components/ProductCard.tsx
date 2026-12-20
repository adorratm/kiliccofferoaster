import { AppImage as Image } from "@/components/AppImage";
import Link from "next/link";
import { FavoriteButton } from "@/components/FavoriteButton";
import { displayUpper, formatMoney, productImage } from "@/lib/format";
import type { Product } from "@/lib/types";

type Props = {
  product: Product;
};

export function ProductCard({ product }: Props) {
  const img = productImage(product.imageUrl, product.slug);
  const firstVariant = product.variants?.[0];
  const price = firstVariant?.price ?? product.salePrice ?? product.basePrice;
  const compareAt = firstVariant
    ? firstVariant.compareAtPrice
    : product.compareAtPrice;
  const onSale = Boolean(compareAt && Number(compareAt) > Number(price));
  const specs = [
    { label: "Rakım", value: product.altitude, en: false },
    { label: "İşlem", value: product.process, en: true },
    { label: "Batch", value: product.batchId, en: true },
    { label: "Çeşit", value: product.varietal, en: true },
  ].filter((s) => Boolean(s.value?.trim()));

  return (
    <article className="group relative card-motion border border-outline-variant/20 bg-surface-container-low p-6 hover:border-primary">
      <div className="absolute left-10 top-10 z-10">
        <FavoriteButton productId={product.id} />
      </div>
      <Link href={`/urunler/${product.slug}`} className="block">
        <div className="relative mb-6 aspect-4/5 overflow-hidden bg-surface-dim">
          <Image
            src={img}
            alt={product.name}
            fill
            className="media-lift object-cover"
            sizes="(max-width: 768px) 100vw, 33vw"
          />
          {onSale && product.campaignName ? (
            <div className="absolute left-4 bottom-4 bg-primary px-2 py-1 font-meta text-[10px] uppercase text-on-primary">
              {product.campaignName}
            </div>
          ) : null}
          {product.badge ? (
            <div className="absolute right-4 top-4 bg-cta px-2 py-1 font-meta text-[10px] uppercase text-on-cta">
              {product.badge}
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-4">
            <h3 className="font-display text-2xl leading-none tracking-wide">
              {displayUpper(product.name)}
            </h3>
            <span className="flex shrink-0 flex-col items-end font-meta text-sm text-primary">
              {onSale ? (
                <span className="text-[11px] text-secondary line-through">
                  {formatMoney(compareAt as string, product.currency)}
                </span>
              ) : null}
              {formatMoney(price, product.currency)}
            </span>
          </div>

          {specs.length > 0 ? (
            <div className="grid grid-cols-2 gap-y-2 border-t border-outline-variant/30 pt-4 font-meta text-[11px] uppercase text-secondary">
              {specs.map((s) => (
                <div key={s.label} className="contents">
                  <div lang={s.label === "Batch" ? "en" : undefined}>{s.label}</div>
                  <div
                    className="text-on-background"
                    lang={s.en ? "en" : undefined}
                  >
                    {s.value}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          <span className="mt-2 block w-full border border-primary py-4 text-center font-meta text-xs uppercase tracking-widest text-primary transition-colors duration-200 group-hover:bg-primary group-hover:text-background">
            İncele / Satın Al
          </span>
        </div>
      </Link>
    </article>
  );
}
