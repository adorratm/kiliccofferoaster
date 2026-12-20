'use client';

import { FormEvent, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { asArray } from '@/lib/utils';
import { DataTable } from '@/components/DataTable';
import { Checkbox } from '@/components/Checkbox';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
  CampaignPriceEditor,
  lineKey,
  type PickerProduct,
  type PriceMap,
} from '@/components/CampaignPriceEditor';

type ItemPrice = {
  productId: string;
  variantId: string | null;
  price: string | number;
};

type Campaign = {
  id: string;
  name: string;
  slug: string;
  discountPercent: string | number;
  productIds: string[];
  itemPrices?: ItemPrice[];
  startsAt?: string | null;
  endsAt?: string | null;
  isActive: boolean;
};

type FormState = {
  id?: string;
  name: string;
  slug: string;
  discountPercent: string;
  productIds: string[];
  prices: PriceMap;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
};

const emptyForm = (): FormState => ({
  name: '',
  slug: '',
  discountPercent: '0',
  productIds: [],
  prices: {},
  startsAt: '',
  endsAt: '',
  isActive: true,
});

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function CampaignsPage() {
  const [rows, setRows] = useState<Campaign[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [products, setProducts] = useState<PickerProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsLoaded, setProductsLoaded] = useState(false);

  async function loadProducts() {
    if (productsLoaded || productsLoading) return;
    setProductsLoading(true);
    try {
      const all: PickerProduct[] = [];
      for (let page = 1; page <= 50; page++) {
        const data = await api<{ items?: PickerProduct[]; total?: number }>(
          `/products/admin/all?limit=100&page=${page}&includeInactive=true`,
        );
        const items = asArray<PickerProduct>(data);
        all.push(...items);
        const total = Number(data?.total ?? 0);
        if (!items.length || items.length < 100 || (total && all.length >= total)) break;
      }
      all.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
      setProducts(all);
      setProductsLoaded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ürünler yüklenemedi');
    } finally {
      setProductsLoading(false);
    }
  }

  const productNames = new Map(products.map((p) => [p.id, p.name]));

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await api<unknown>('/campaigns/admin/all');
      setRows(asArray<Campaign>(data));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kampanyalar yüklenemedi');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function startCreate() {
    setForm(emptyForm());
    setEditing(true);
    setMessage(null);
    void loadProducts();
  }

  function startEdit(row: Campaign) {
    setForm({
      id: row.id,
      name: row.name,
      slug: row.slug,
      discountPercent: String(row.discountPercent),
      productIds: row.productIds || [],
      prices: Object.fromEntries(
        (row.itemPrices || []).map((p) => [
          lineKey(p.productId, p.variantId),
          Number(p.price).toFixed(2),
        ]),
      ),
      startsAt: toLocalInput(row.startsAt),
      endsAt: toLocalInput(row.endsAt),
      isActive: row.isActive,
    });
    setEditing(true);
    setMessage(null);
    void loadProducts();
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const itemPrices: Array<{ productId: string; variantId: string | null; price: number }> = [];
      for (const [key, raw] of Object.entries(form.prices)) {
        if (!raw?.trim()) continue;
        const price = Number(raw.replace(/\s/g, '').replace(',', '.'));
        const [productId, variantId] = key.split(':');
        if (!Number.isFinite(price) || price <= 0) {
          const name = productNames.get(productId) || productId;
          throw new Error(`Geçersiz kampanya fiyatı: ${name} (${raw})`);
        }
        itemPrices.push({
          productId,
          variantId: variantId || null,
          price: Math.round(price * 100) / 100,
        });
      }
      const percent = Number(form.discountPercent || 0);
      if (!(percent > 0) && !itemPrices.length) {
        throw new Error('Genel % indirim girin veya en az bir ürüne kampanya fiyatı yazın');
      }
      const body = {
        name: form.name.trim(),
        slug: form.slug.trim() || undefined,
        discountPercent: percent,
        productIds: form.productIds,
        itemPrices,
        startsAt: form.startsAt
          ? new Date(form.startsAt).toISOString()
          : undefined,
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : undefined,
        isActive: form.isActive,
      };
      if (form.id) {
        await api(`/campaigns/${form.id}`, { method: 'PATCH', body });
        setMessage('Kampanya güncellendi');
      } else {
        await api('/campaigns', { method: 'POST', body });
        setMessage('Kampanya oluşturuldu');
      }
      setEditing(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kaydedilemedi');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteId) return;
    try {
      await api(`/campaigns/${deleteId}`, { method: 'DELETE' });
      setDeleteId(null);
      setMessage('Kampanya silindi');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Silinemedi');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mono text-[10px] uppercase text-muted">Pazarlama</p>
          <h2 className="text-xl font-semibold">Flash kampanyalar</h2>
          <p className="mt-1 text-sm text-muted">
            Ürün ve varyantlara tek tek ya da toplu kampanya fiyatı girin; kampanya
            süresince vitrin, mobil ve sepette bu fiyatlar geçerli olur.
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="bg-accent px-4 py-2 text-sm text-white hover:bg-accent-hover"
        >
          Yeni kampanya
        </button>
      </div>

      {error ? (
        <p className="border border-danger/40 bg-surface px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="border border-success/40 bg-surface px-3 py-2 text-sm text-success">
          {message}
        </p>
      ) : null}

      {editing ? (
        <form
          onSubmit={onSubmit}
          className="space-y-3 border border-border-muted bg-surface p-4"
        >
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm">
              Ad
              <input
                required
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                className="mt-1 w-full border border-border-muted bg-background px-3 py-2"
              />
            </label>
            <label className="text-sm">
              Slug (opsiyonel)
              <input
                value={form.slug}
                onChange={(e) =>
                  setForm((f) => ({ ...f, slug: e.target.value }))
                }
                className="mt-1 w-full border border-border-muted bg-background px-3 py-2"
              />
            </label>
            <label className="text-sm">
              Genel indirim % (0 = kapalı)
              <input
                type="number"
                min={0}
                max={90}
                step="0.01"
                value={form.discountPercent}
                onChange={(e) =>
                  setForm((f) => ({ ...f, discountPercent: e.target.value }))
                }
                className="mt-1 w-full border border-border-muted bg-background px-3 py-2"
              />
            </label>
            <div className="text-sm">
              Genel % kapsamı
              <div className="mt-1 flex flex-wrap items-center gap-2 border border-border-muted bg-background px-3 py-2">
                {Number(form.discountPercent) > 0 ? (
                  form.productIds.length ? (
                    <>
                      <span>{form.productIds.length} ürün</span>
                      <button
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, productIds: [] }))}
                        className="text-xs text-accent hover:underline"
                      >
                        Tüm ürünlere çevir
                      </button>
                    </>
                  ) : (
                    <span>Tüm ürünler</span>
                  )
                ) : (
                  <span className="text-muted">Yalnız aşağıdaki ürün fiyatları</span>
                )}
              </div>
              <span className="mt-1 block text-xs text-muted">
                Aşağıda ürün seçip “% kapsamı yap” ile daraltabilirsiniz.
              </span>
            </div>
            <label className="text-sm">
              Başlangıç
              <input
                type="datetime-local"
                value={form.startsAt}
                onChange={(e) =>
                  setForm((f) => ({ ...f, startsAt: e.target.value }))
                }
                className="mt-1 w-full border border-border-muted bg-background px-3 py-2"
              />
            </label>
            <label className="text-sm">
              Bitiş
              <input
                type="datetime-local"
                value={form.endsAt}
                onChange={(e) =>
                  setForm((f) => ({ ...f, endsAt: e.target.value }))
                }
                className="mt-1 w-full border border-border-muted bg-background px-3 py-2"
              />
            </label>
          </div>
          <CampaignPriceEditor
            products={products}
            loading={productsLoading}
            prices={form.prices}
            onPricesChange={(prices) => setForm((f) => ({ ...f, prices }))}
            onUseSelectionAsScope={(productIds) =>
              setForm((f) => ({ ...f, productIds }))
            }
          />
          <Checkbox
            checked={form.isActive}
            onChange={(isActive) => setForm((f) => ({ ...f, isActive }))}
            label="Aktif"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="bg-accent px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {saving ? 'Kaydediliyor…' : 'Kaydet'}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="border border-border-muted px-4 py-2 text-sm"
            >
              İptal
            </button>
          </div>
        </form>
      ) : null}

      {loading ? (
        <p className="mono text-sm text-muted">Yükleniyor…</p>
      ) : (
        <DataTable
          rowKey={(r) => r.id}
          columns={[
            { key: 'name', header: 'Ad', render: (r) => r.name },
            {
              key: 'discount',
              header: '%',
              render: (r) =>
                Number(r.discountPercent) > 0 ? `%${Number(r.discountPercent)}` : '—',
            },
            {
              key: 'scope',
              header: 'Kapsam',
              render: (r) => {
                const parts: string[] = [];
                if (Number(r.discountPercent) > 0) {
                  parts.push(r.productIds?.length ? `% → ${r.productIds.length} ürün` : '% → tüm ürünler');
                }
                if (r.itemPrices?.length) parts.push(`${r.itemPrices.length} özel fiyat`);
                return parts.join(' · ') || '—';
              },
            },
            {
              key: 'dates',
              header: 'Süre',
              render: (r) => {
                const f = (d?: string | null) =>
                  d ? new Date(d).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : null;
                const now = Date.now();
                const ended = r.endsAt && new Date(r.endsAt).getTime() < now;
                const pending = r.startsAt && new Date(r.startsAt).getTime() > now;
                return (
                  <span className={ended ? 'text-muted' : undefined}>
                    {f(r.startsAt) || 'Hemen'} → {f(r.endsAt) || 'Süresiz'}
                    {ended ? ' (bitti)' : pending ? ' (bekliyor)' : ''}
                  </span>
                );
              },
            },
            {
              key: 'active',
              header: 'Durum',
              render: (r) => (r.isActive ? 'Aktif' : 'Kapalı'),
            },
            {
              key: 'actions',
              header: '',
              render: (r) => (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(r)}
                    className="text-sm text-accent hover:underline"
                  >
                    Düzenle
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteId(r.id)}
                    className="text-sm text-danger hover:underline"
                  >
                    Sil
                  </button>
                </div>
              ),
            },
          ]}
          rows={rows}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleteId)}
        title="Kampanyayı sil?"
        description="Bu işlem geri alınamaz."
        confirmLabel="Sil"
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}
