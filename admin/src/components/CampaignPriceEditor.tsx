'use client';

import { useMemo, useState, type ReactNode } from 'react';

export type PickerVariant = {
  id?: string;
  sku: string;
  weightLabel: string;
  grindOption?: string | null;
  roastOption?: string | null;
  price: string | number;
  isActive?: boolean;
};

export type PickerProduct = {
  id: string;
  name: string;
  basePrice: string | number;
  isActive: boolean;
  category?: { id: string; name: string } | null;
  variants?: PickerVariant[];
};

/** key = `${productId}:${variantId || ''}` → kampanya fiyatı (metin) */
export type PriceMap = Record<string, string>;

export function lineKey(productId: string, variantId?: string | null) {
  return `${productId}:${variantId || ''}`;
}

type Line = {
  key: string;
  productId: string;
  variantId: string | null;
  label: string;
  original: number;
  inactive: boolean;
};

type Group = {
  product: PickerProduct;
  lines: Line[];
};

type BulkMode = 'percent' | 'amount' | 'fixed';
type Rounding = 'none' | 'whole' | 'ninety';

const GRIND: Record<string, string> = { whole_bean: 'Çekirdek', ground: 'Öğütülmüş' };
const ROAST: Record<string, string> = { orta: 'Orta', orta_koyu: 'Orta-koyu', koyu: 'Koyu' };

function variantLabel(v: PickerVariant): string {
  return [
    v.weightLabel,
    v.grindOption ? GRIND[v.grindOption] || v.grindOption : null,
    v.roastOption ? ROAST[v.roastOption] || v.roastOption : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function money(n: number) {
  return n.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function roundPrice(n: number, rounding: Rounding): number {
  if (rounding === 'whole') return Math.max(1, Math.round(n));
  // n'yi aşmayan en yakın X,90 (312,40 → 311,90)
  if (rounding === 'ninety') return Math.max(0.9, Math.floor(n - 0.9 + 1e-9) + 0.9);
  return Math.round(n * 100) / 100;
}

function parseInput(s: string): number {
  return Number(String(s).replace(/\s/g, '').replace(',', '.'));
}

type Props = {
  products: PickerProduct[];
  loading: boolean;
  prices: PriceMap;
  onPricesChange: (next: PriceMap) => void;
  onUseSelectionAsScope: (productIds: string[]) => void;
};

export function CampaignPriceEditor({
  products,
  loading,
  prices,
  onPricesChange,
  onUseSelectionAsScope,
}: Props) {
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [onlyPriced, setOnlyPriced] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<BulkMode>('percent');
  const [value, setValue] = useState('');
  const [rounding, setRounding] = useState<Rounding>('none');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const groups: Group[] = useMemo(
    () =>
      products.map((p) => {
        const variants = p.variants || [];
        const lines: Line[] = variants.length
          ? variants
              .filter((v) => v.id)
              .map((v) => ({
                key: lineKey(p.id, v.id),
                productId: p.id,
                variantId: v.id!,
                label: `${variantLabel(v)}${v.sku ? ` — ${v.sku}` : ''}`,
                original: Number(v.price),
                inactive: v.isActive === false,
              }))
          : [
              {
                key: lineKey(p.id),
                productId: p.id,
                variantId: null,
                label: 'Varyantsız ürün',
                original: Number(p.basePrice),
                inactive: false,
              },
            ];
        return { product: p, lines };
      }),
    [products],
  );

  const categories = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of products) if (p.category) m.set(p.category.id, p.category.name);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'tr'));
  }, [products]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    return groups
      .filter((g) => !categoryId || g.product.category?.id === categoryId)
      .map((g) => {
        const nameHit = !q || g.product.name.toLocaleLowerCase('tr').includes(q);
        let lines = nameHit
          ? g.lines
          : g.lines.filter((l) => l.label.toLocaleLowerCase('tr').includes(q));
        if (onlyPriced) lines = lines.filter((l) => prices[l.key]);
        return { ...g, lines };
      })
      .filter((g) => g.lines.length > 0);
  }, [groups, query, categoryId, onlyPriced, prices]);

  const visibleKeys = useMemo(
    () => filtered.flatMap((g) => g.lines.map((l) => l.key)),
    [filtered],
  );
  const allLines = useMemo(() => {
    const m = new Map<string, Line>();
    for (const g of groups) for (const l of g.lines) m.set(l.key, l);
    return m;
  }, [groups]);

  const pricedCount = Object.keys(prices).filter((k) => prices[k]).length;
  const allVisibleSelected =
    visibleKeys.length > 0 && visibleKeys.every((k) => selected.has(k));

  function toggle(keys: string[], on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  }

  function setPrice(key: string, v: string) {
    const next = { ...prices };
    if (v.trim()) next[key] = v;
    else delete next[key];
    onPricesChange(next);
  }

  function applyBulk() {
    const n = parseInput(value);
    if (!selected.size || !Number.isFinite(n) || n <= 0) return;
    if (mode === 'percent' && n >= 100) return;
    const next = { ...prices };
    for (const key of selected) {
      const line = allLines.get(key);
      if (!line || !(line.original > 0)) continue;
      let target =
        mode === 'percent'
          ? line.original * (1 - n / 100)
          : mode === 'amount'
            ? line.original - n
            : n;
      target = roundPrice(target, rounding);
      if (target <= 0) continue;
      next[key] = target.toFixed(2);
    }
    onPricesChange(next);
  }

  function clearSelectedPrices() {
    const next = { ...prices };
    for (const key of selected) delete next[key];
    onPricesChange(next);
  }

  function useAsScope() {
    const ids = new Set<string>();
    for (const key of selected) {
      const line = allLines.get(key);
      if (line) ids.add(line.productId);
    }
    onUseSelectionAsScope([...ids]);
  }

  const inputCls = 'border border-border-muted bg-background px-2 py-1.5 text-sm';

  return (
    <div className="space-y-3 border border-border-muted p-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-sm font-medium">Ürün / varyant kampanya fiyatları</p>
          <p className="text-xs text-muted">
            Fiyat girilen satırlar kampanya süresince bu fiyattan satılır; üstü
            çizili eski fiyat gösterilir. Boş bırakılan satırlara yalnızca genel %
            indirim (varsa) uygulanır.
          </p>
        </div>
        <span className="mono text-xs text-muted">
          {pricedCount} satırda fiyat · {selected.size} seçili
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          placeholder="Ürün / varyant / SKU ara"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={`${inputCls} min-w-56 flex-1`}
        />
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className={inputCls}
        >
          <option value="">Tüm kategoriler</option>
          {categories.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={onlyPriced}
            onChange={(e) => setOnlyPriced(e.target.checked)}
          />
          Yalnız fiyat girilenler
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 border border-border-muted bg-background/50 p-2">
        <span className="text-xs text-muted">Seçililere toplu:</span>
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as BulkMode)}
          className={inputCls}
        >
          <option value="percent">% indirim</option>
          <option value="amount">₺ indirim</option>
          <option value="fixed">Sabit fiyat ₺</option>
        </select>
        <input
          inputMode="decimal"
          placeholder={mode === 'percent' ? 'örn. 20' : 'örn. 50'}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={`${inputCls} w-24`}
        />
        <select
          value={rounding}
          onChange={(e) => setRounding(e.target.value as Rounding)}
          className={inputCls}
          title="Yuvarlama"
        >
          <option value="none">Yuvarlama yok</option>
          <option value="whole">Tam TL</option>
          <option value="ninety">,90 ile bitir</option>
        </select>
        <button
          type="button"
          onClick={applyBulk}
          disabled={!selected.size || !value.trim()}
          className="bg-accent px-3 py-1.5 text-sm text-white disabled:opacity-50"
        >
          Uygula
        </button>
        <button
          type="button"
          onClick={clearSelectedPrices}
          disabled={!selected.size}
          className="border border-border-muted px-3 py-1.5 text-sm disabled:opacity-50"
        >
          Fiyatları temizle
        </button>
        <button
          type="button"
          onClick={useAsScope}
          disabled={!selected.size}
          className="border border-border-muted px-3 py-1.5 text-sm disabled:opacity-50"
          title="Seçili ürünleri genel % indirimin kapsamı yap"
        >
          % kapsamı yap
        </button>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => toggle(visibleKeys, !allVisibleSelected)}
          disabled={!visibleKeys.length}
          className="text-sm text-accent hover:underline disabled:opacity-50"
        >
          {allVisibleSelected ? 'Görünenleri bırak' : `Görünenlerin tümünü seç (${visibleKeys.length})`}
        </button>
        {selected.size ? (
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="text-sm text-muted hover:underline"
          >
            Seçimi temizle
          </button>
        ) : null}
      </div>

      {loading ? (
        <p className="mono text-sm text-muted">Ürünler yükleniyor…</p>
      ) : !filtered.length ? (
        <p className="text-sm text-muted">Eşleşen ürün yok.</p>
      ) : (
        <div className="max-h-[32rem] overflow-auto border border-border-muted">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-surface text-left text-xs text-muted">
              <tr>
                <th className="w-8 px-2 py-2" />
                <th className="px-2 py-2">Ürün / varyant</th>
                <th className="px-2 py-2 text-right">Normal</th>
                <th className="px-2 py-2 text-right">Kampanya ₺</th>
                <th className="px-2 py-2 text-right">İndirim</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((g) => {
                const keys = g.lines.map((l) => l.key);
                const all = keys.every((k) => selected.has(k));
                const some = !all && keys.some((k) => selected.has(k));
                const hasVariants = (g.product.variants || []).length > 0;
                const isCollapsed = collapsed.has(g.product.id);
                return (
                  <FragmentGroup key={g.product.id}>
                    <tr className="border-t border-border-muted bg-surface/60">
                      <td className="px-2 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`${g.product.name} tümünü seç`}
                          checked={all}
                          ref={(el) => {
                            if (el) el.indeterminate = some;
                          }}
                          onChange={(e) => toggle(keys, e.target.checked)}
                        />
                      </td>
                      <td className="px-2 py-1.5 font-medium" colSpan={hasVariants ? 4 : 1}>
                        <button
                          type="button"
                          className="text-left hover:underline"
                          onClick={() =>
                            setCollapsed((prev) => {
                              const next = new Set(prev);
                              if (next.has(g.product.id)) next.delete(g.product.id);
                              else next.add(g.product.id);
                              return next;
                            })
                          }
                        >
                          {hasVariants ? (isCollapsed ? '▸ ' : '▾ ') : ''}
                          {g.product.name}
                        </button>
                        {!g.product.isActive ? (
                          <span className="ml-2 text-xs text-muted">(pasif)</span>
                        ) : null}
                        {hasVariants ? (
                          <span className="ml-2 text-xs text-muted">
                            {g.lines.length} varyant
                          </span>
                        ) : null}
                      </td>
                      {!hasVariants ? (
                        <PriceCells
                          line={g.lines[0]}
                          value={prices[g.lines[0].key] || ''}
                          onChange={(v) => setPrice(g.lines[0].key, v)}
                        />
                      ) : null}
                    </tr>
                    {hasVariants && !isCollapsed
                      ? g.lines.map((l) => (
                          <tr key={l.key} className="border-t border-border-muted/50">
                            <td className="px-2 py-1.5 pl-5">
                              <input
                                type="checkbox"
                                aria-label={`${l.label} seç`}
                                checked={selected.has(l.key)}
                                onChange={(e) => toggle([l.key], e.target.checked)}
                              />
                            </td>
                            <td className="px-2 py-1.5 pl-6 text-muted">
                              {l.label}
                              {l.inactive ? <span className="ml-2 text-xs">(pasif)</span> : null}
                            </td>
                            <PriceCells
                              line={l}
                              value={prices[l.key] || ''}
                              onChange={(v) => setPrice(l.key, v)}
                            />
                          </tr>
                        ))
                      : null}
                  </FragmentGroup>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FragmentGroup({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

function PriceCells({
  line,
  value,
  onChange,
}: {
  line: Line;
  value: string;
  onChange: (v: string) => void;
}) {
  const n = parseInput(value);
  const valid = value.trim() === '' || (Number.isFinite(n) && n > 0);
  const notCheaper = valid && value.trim() !== '' && n >= line.original;
  const pct =
    value.trim() && valid && line.original > 0
      ? Math.round((1 - n / line.original) * 100)
      : null;
  return (
    <>
      <td className="px-2 py-1.5 text-right tabular-nums text-muted">
        {money(line.original)}
      </td>
      <td className="px-2 py-1.5 text-right">
        <input
          inputMode="decimal"
          value={value}
          placeholder="—"
          onChange={(e) => onChange(e.target.value)}
          className={`w-28 border bg-background px-2 py-1 text-right tabular-nums ${
            !valid || notCheaper ? 'border-danger' : 'border-border-muted'
          }`}
          title={notCheaper ? 'Kampanya fiyatı normal fiyattan düşük olmalı; aksi halde uygulanmaz' : undefined}
        />
      </td>
      <td
        className={`px-2 py-1.5 text-right tabular-nums ${
          notCheaper ? 'text-danger' : 'text-success'
        }`}
      >
        {pct != null ? `%${pct}` : ''}
      </td>
    </>
  );
}
