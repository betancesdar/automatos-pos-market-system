'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { apiFetch, apiDownload, LicenseBlockedError } from '../../../lib/api';
import { formatCurrency } from '../../../lib/format';
import { AdminShell, Card } from '../../../components/admin/AdminShell';
import { Pill, DataTable, type Column, Drawer, Field, inputClass } from '../../../components/ui';
import { ImportInventoryModal } from '../../../components/admin/ImportInventoryModal';
import { apiUpload } from '../../../lib/api';
import type { Category } from '../../../lib/pos-types';

type ProductType = 'PRODUCT' | 'SERVICE' | 'COMBO';

interface Product {
  id: string;
  name: string;
  brand?: string | null;
  description?: string | null;
  sku?: string | null;
  barcode: string | null;
  type?: ProductType;
  hasVariants?: boolean;
  uom?: string | null;
  basePrice?: number;
  taxPercentage?: number;
  taxType?: string;
  price: number;
  cost: number;
  stock: number;
  quantityMin?: number;
  quantityMax?: number | null;
  imageUrl: string | null;
  categoryId?: string | null;
  category?: { id: string; name: string; slug: string } | null;
  zoneId?: string | null;
  zone?: { id: string; name: string } | null;
}

interface Zone { id: string; name: string; description?: string | null; isActive: boolean; _count?: { products: number } }

interface Warehouse { id: string; name: string; description?: string | null; address?: string | null; isDefault: boolean; isActive: boolean; _count?: { stocks: number } }

interface WarehouseStock { id: string; warehouseId: string; productId: string; quantity: number; product: { id: string; name: string; sku?: string | null; barcode?: string | null; brand?: string | null } }

type InvTab = 'products' | 'categories' | 'zones' | 'warehouses' | 'importacion';

interface ProductForm {
  id: string;
  name: string;
  brand: string;
  description: string;
  sku: string;
  barcode: string;
  type: ProductType;
  hasVariants: boolean;
  uom: string;
  basePrice: number;
  taxPercentage: number;
  taxType: string;
  cost: number;
  stock: number;
  quantityMin: number;
  quantityMax: number;
  imageUrl: string;
  categoryId: string;
  zoneId: string;
}

const emptyProduct: ProductForm = {
  id: '',
  name: '',
  brand: '',
  description: '',
  sku: '',
  barcode: '',
  type: 'PRODUCT',
  hasVariants: false,
  uom: 'Unidad',
  basePrice: 0,
  taxPercentage: 18,
  taxType: 'ITBIS',
  cost: 0,
  stock: 0,
  quantityMin: 0,
  quantityMax: 0,
  imageUrl: '',
  categoryId: '',
  zoneId: '',
};

const UOM_OPTIONS = ['Unidad', 'Libra', 'Kilogramo', 'Litro', 'Galón', 'Onza', 'Caja', 'Paquete', 'Servicio'];

const TAX_OPTIONS: { label: string; taxPercentage: number; taxType: string }[] = [
  { label: 'ITBIS (18%)', taxPercentage: 18, taxType: 'ITBIS' },
  { label: 'ITBIS Reducido (16%)', taxPercentage: 16, taxType: 'ITBIS' },
  { label: 'Exento (0%)', taxPercentage: 0, taxType: 'EXENTO' },
];

const TYPE_OPTIONS: { value: ProductType; label: string; icon: string }[] = [
  { value: 'PRODUCT', label: 'Producto', icon: '📦' },
  { value: 'SERVICE', label: 'Servicio', icon: '🛠️' },
  { value: 'COMBO', label: 'Combo', icon: '🎁' },
];

function computeFinalPrice(basePrice: number, taxPercentage: number): number {
  return parseFloat(((basePrice || 0) * (1 + (taxPercentage || 0) / 100)).toFixed(2));
}

/** Escapa texto para interpolar seguro en el HTML de impresión. */
function esc(s: string): string {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

export default function InventoryPage() {
  const { user, setLicenseBlocked } = useAuth();
  const tenantId = user?.tenantId ?? '';

  const [tab, setTab] = useState<InvTab>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [search, setSearch] = useState('');
  const [zoneFilter, setZoneFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [zoneForm, setZoneForm] = useState<{ id: string; name: string; description: string } | null>(null);
  const [zoneError, setZoneError] = useState('');

  // Warehouse state
  const [warehouseForm, setWarehouseForm] = useState<{ id: string; name: string; description: string; address: string; isDefault: boolean } | null>(null);
  const [warehouseError, setWarehouseError] = useState('');
  const [warehouseStockView, setWarehouseStockView] = useState<Warehouse | null>(null);
  const [warehouseStocks, setWarehouseStocks] = useState<WarehouseStock[]>([]);
  const [stockLoading, setStockLoading] = useState(false);
  const [transferForm, setTransferForm] = useState<{ fromWarehouseId: string; toWarehouseId: string; productId: string; quantity: number } | null>(null);
  const [transferError, setTransferError] = useState('');

  // Product modal
  const [productForm, setProductForm] = useState<ProductForm | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [productError, setProductError] = useState('');

  // Category modal
  const [categoryForm, setCategoryForm] = useState<{ id: string; name: string; description: string } | null>(null);
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState('');

  // Import / export inventario
  const [showImport, setShowImport] = useState(false);
  const [exporting, setExporting] = useState('');

  const exportInventory = async (fmt: 'csv' | 'xlsx') => {
    setExporting(fmt);
    try { await apiDownload(`/catalog/export?format=${fmt}`, tenantId, `inventario.${fmt}`); }
    catch (e) { alert(e instanceof Error ? e.message : 'Error al exportar'); }
    finally { setExporting(''); }
  };

  const printInventoryPdf = () => {
    const w = window.open('', '_blank', 'width=1000,height=800');
    if (!w) return;
    const rows = filteredProducts.map((p) => `<tr>
      <td>${esc(p.sku ?? p.barcode ?? '')}</td><td>${esc(p.name)}</td>
      <td>${esc(p.category?.name ?? '')}</td><td>${esc(p.zone?.name ?? '')}</td>
      <td style="text-align:right">${formatCurrency(p.price)}</td>
      <td style="text-align:right">${p.stock}</td></tr>`).join('');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Inventario</title>
      <style>body{font-family:Arial,sans-serif;padding:24px;color:#111}h1{font-size:18px}/* ignore-value overused-font Arial */
      table{width:100%;border-collapse:collapse;font-size:12px;margin-top:12px}
      th,td{border:1px solid #ccc;padding:6px 8px;text-align:left}th{background:#f1f5f9}</style></head>
      <body><h1>Inventario — ${new Date().toLocaleDateString('es-DO')}</h1>
      <table><thead><tr><th>Referencia</th><th>Nombre</th><th>Categoría</th><th>Zona</th><th>Precio</th><th>Stock</th></tr></thead>
      <tbody>${rows}</tbody></table><script>window.print()</script></body></html>`);
    w.document.close();
  };

  const load = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const [prods, cats, zns, whs] = await Promise.all([
        apiFetch<Product[]>('/catalog/products', tenantId),
        apiFetch<Category[]>('/categories', tenantId),
        apiFetch<Zone[]>('/zones', tenantId),
        apiFetch<Warehouse[]>('/warehouses', tenantId),
      ]);
      setProducts(prods);
      setCategories(cats);
      setZones(zns);
      setWarehouses(whs);
    } catch (err) {
      if (err instanceof LicenseBlockedError) setLicenseBlocked(err.message);
    } finally {
      setLoading(false);
    }
  }, [tenantId, setLicenseBlocked]);

  useEffect(() => { load(); }, [load]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (zoneFilter === 'NONE' && p.zoneId) return false;
      if (zoneFilter && zoneFilter !== 'NONE' && p.zoneId !== zoneFilter) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || (p.barcode ?? '').toLowerCase().includes(q);
    });
  }, [products, search, zoneFilter]);

  const saveZone = async () => {
    if (!zoneForm) return;
    if (!zoneForm.name.trim()) { setZoneError('El nombre es obligatorio'); return; }
    setZoneError('');
    try {
      const body = JSON.stringify({ name: zoneForm.name, description: zoneForm.description });
      if (zoneForm.id) await apiFetch(`/zones/${zoneForm.id}`, tenantId, { method: 'PUT', body });
      else await apiFetch('/zones', tenantId, { method: 'POST', body });
      setZoneForm(null); load();
    } catch (e) { setZoneError(e instanceof Error ? e.message : 'Error'); }
  };

  const deleteZone = async (z: Zone) => {
    if (!confirm(`¿Eliminar la zona "${z.name}"? Los productos quedarán sin zona.`)) return;
    try { await apiFetch(`/zones/${z.id}`, tenantId, { method: 'DELETE' }); load(); }
    catch (e) { alert(e instanceof Error ? e.message : 'Error'); }
  };

  // ── Product handlers ──────────────────────────────────────────────
  const openNewProduct = () => {
    setProductError('');
    setProductForm({ ...emptyProduct });
  };
  const openEditProduct = (p: Product) => {
    setProductError('');
    setProductForm({
      id: p.id,
      name: p.name,
      brand: p.brand ?? '',
      description: p.description ?? '',
      sku: p.sku ?? '',
      barcode: p.barcode ?? '',
      type: p.type ?? 'PRODUCT',
      hasVariants: p.hasVariants ?? false,
      uom: p.uom ?? 'Unidad',
      basePrice: p.basePrice ?? 0,
      taxPercentage: p.taxPercentage ?? 18,
      taxType: p.taxType ?? 'ITBIS',
      cost: p.cost,
      stock: p.stock,
      quantityMin: p.quantityMin ?? 0,
      quantityMax: p.quantityMax ?? 0,
      imageUrl: p.imageUrl ?? '',
      categoryId: p.categoryId ?? p.category?.id ?? '',
      zoneId: p.zoneId ?? p.zone?.id ?? '',
    });
  };

  const saveProduct = async () => {
    if (!productForm) return;
    if (!productForm.name.trim()) { setProductError('El nombre es obligatorio'); return; }
    if (productForm.basePrice <= 0) { setProductError('El precio base debe ser mayor a 0'); return; }
    setSavingProduct(true);
    setProductError('');
    try {
      const body = JSON.stringify({
        name: productForm.name,
        brand: productForm.brand || undefined,
        description: productForm.description || undefined,
        sku: productForm.sku || undefined,
        barcode: productForm.barcode || undefined,
        type: productForm.type,
        hasVariants: productForm.hasVariants,
        uom: productForm.uom || undefined,
        basePrice: productForm.basePrice,
        taxPercentage: productForm.taxPercentage,
        taxType: productForm.taxType,
        cost: productForm.cost,
        stock: productForm.stock,
        quantityMin: productForm.quantityMin,
        quantityMax: productForm.quantityMax,
        categoryId: productForm.categoryId || undefined,
        zoneId: productForm.zoneId || null,
        imageUrl: productForm.imageUrl || undefined,
      });
      if (productForm.id) {
        await apiFetch(`/catalog/product/${productForm.id}`, tenantId, { method: 'PUT', body });
      } else {
        await apiFetch('/catalog/product', tenantId, { method: 'POST', body });
      }
      setProductForm(null);
      await load();
    } catch (err) {
      setProductError(err instanceof Error ? err.message : 'Error al guardar');
    } finally {
      setSavingProduct(false);
    }
  };

  const deleteProduct = async (p: Product) => {
    if (!confirm(`¿Eliminar "${p.name}"? Esta acción no se puede deshacer.`)) return;
    try {
      await apiFetch(`/catalog/product/${p.id}`, tenantId, { method: 'DELETE' });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'No se pudo eliminar');
    }
  };

  // ── Category handlers ─────────────────────────────────────────────
  const saveCategory = async () => {
    if (!categoryForm) return;
    if (!categoryForm.name.trim()) { setCategoryError('El nombre es obligatorio'); return; }
    setSavingCategory(true);
    setCategoryError('');
    try {
      const body = JSON.stringify({ name: categoryForm.name, description: categoryForm.description });
      if (categoryForm.id) {
        await apiFetch(`/categories/${categoryForm.id}`, tenantId, { method: 'PUT', body });
      } else {
        await apiFetch('/categories', tenantId, { method: 'POST', body });
      }
      setCategoryForm(null);
      await load();
    } catch (err) {
      setCategoryError(err instanceof Error ? err.message : 'Error al guardar');
    } finally {
      setSavingCategory(false);
    }
  };

  const deleteCategory = async (cat: Category) => {
    const count = cat._count?.products ?? 0;
    const msg = count > 0
      ? `La categoría "${cat.name}" tiene ${count} producto(s). Al eliminarla, esos productos quedarán sin categoría. ¿Continuar?`
      : `¿Eliminar la categoría "${cat.name}"?`;
    if (!confirm(msg)) return;
    try {
      await apiFetch(`/categories/${cat.id}`, tenantId, { method: 'DELETE' });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'No se pudo eliminar');
    }
  };

  // ── Warehouse handlers ────────────────────────────────────────────
  const saveWarehouse = async () => {
    if (!warehouseForm) return;
    if (!warehouseForm.name.trim()) { setWarehouseError('El nombre es obligatorio'); return; }
    setWarehouseError('');
    try {
      const body = JSON.stringify({ name: warehouseForm.name, description: warehouseForm.description || undefined, address: warehouseForm.address || undefined, isDefault: warehouseForm.isDefault });
      if (warehouseForm.id) await apiFetch(`/warehouses/${warehouseForm.id}`, tenantId, { method: 'PUT', body });
      else await apiFetch('/warehouses', tenantId, { method: 'POST', body });
      setWarehouseForm(null); load();
    } catch (e) { setWarehouseError(e instanceof Error ? e.message : 'Error'); }
  };

  const deleteWarehouse = async (wh: Warehouse) => {
    if (!confirm(`¿Eliminar el almacén "${wh.name}"?`)) return;
    try { await apiFetch(`/warehouses/${wh.id}`, tenantId, { method: 'DELETE' }); load(); }
    catch (e) { alert(e instanceof Error ? e.message : 'Error'); }
  };

  const openWarehouseStock = async (wh: Warehouse) => {
    setWarehouseStockView(wh);
    setStockLoading(true);
    try {
      const stocks = await apiFetch<WarehouseStock[]>(`/warehouses/${wh.id}/stock`, tenantId);
      setWarehouseStocks(stocks);
    } catch (e) { alert(e instanceof Error ? e.message : 'Error'); }
    finally { setStockLoading(false); }
  };

  const saveTransfer = async () => {
    if (!transferForm) return;
    if (!transferForm.productId || !transferForm.fromWarehouseId || !transferForm.toWarehouseId) { setTransferError('Todos los campos son obligatorios'); return; }
    if (transferForm.quantity <= 0) { setTransferError('La cantidad debe ser mayor a 0'); return; }
    setTransferError('');
    try {
      await apiFetch('/warehouses/transfer', tenantId, { method: 'POST', body: JSON.stringify(transferForm) });
      setTransferForm(null);
      if (warehouseStockView) await openWarehouseStock(warehouseStockView);
    } catch (e) { setTransferError(e instanceof Error ? e.message : 'Error'); }
  };

  const productColumns: Column<Product>[] = [
    {
      key: 'name', header: 'Producto', sortable: true, value: (p) => p.name,
      render: (p) => (
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {p.imageUrl ? <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" /> : <span className="text-slate-400">📦</span>}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-medium text-slate-800">{p.name}</span>
              {p.type && p.type !== 'PRODUCT' && <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-600">{p.type === 'SERVICE' ? 'Servicio' : 'Combo'}</span>}
            </div>
            {p.sku && <span className="font-mono text-[11px] text-slate-400">{p.sku}</span>}
          </div>
        </div>
      ),
    },
    { key: 'brand', header: 'Marca', value: (p) => p.brand ?? '', render: (p) => p.brand ? <Pill tone="indigo">{p.brand}</Pill> : <span className="text-slate-300">—</span> },
    { key: 'barcode', header: 'Código', value: (p) => p.barcode ?? '', render: (p) => <span className="font-mono text-xs text-slate-500">{p.barcode || '—'}</span> },
    { key: 'category', header: 'Categoría', value: (p) => p.category?.name ?? '', render: (p) => p.category ? <Pill>{p.category.name}</Pill> : <span className="text-slate-300">—</span> },
    { key: 'zone', header: 'Zona', value: (p) => p.zone?.name ?? '', render: (p) => p.zone ? <Pill tone="emerald">📍 {p.zone.name}</Pill> : <span className="text-slate-300">—</span> },
    { key: 'cost', header: 'Costo', align: 'right', sortable: true, value: (p) => p.cost, render: (p) => <span className="text-slate-500">{formatCurrency(p.cost)}</span> },
    { key: 'price', header: 'Precio', align: 'right', sortable: true, value: (p) => p.price, render: (p) => <span className="font-semibold">{formatCurrency(p.price)}</span> },
    { key: 'stock', header: 'Stock', align: 'right', sortable: true, value: (p) => p.stock, render: (p) => <span className={p.stock <= 10 ? 'font-bold text-rose-600' : 'text-slate-700'}>{p.stock}</span> },
  ];

  return (
    <AdminShell
      title="Inventario"
      subtitle={`${products.length} productos · ${categories.length} categorías`}
      actions={
        <button
          onClick={load}
          disabled={loading}
          className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
        >
          {loading ? 'Cargando…' : '↻ Actualizar'}
        </button>
      }
    >
      {/* Tab switch */}
      <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm sm:w-fit">
        {([['products', '📦 Productos'], ['categories', '🏷️ Categorías'], ['zones', '📍 Zonas'], ['warehouses', '🏭 Almacenes'], ['importacion', '📥 Importación']] as [InvTab, string][]).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              tab === id ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'products' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-1 flex-wrap items-center gap-3">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nombre o código…"
                className="w-full max-w-sm rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
              />
              <select value={zoneFilter} onChange={(e) => setZoneFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-400">
                <option value="">Todas las zonas</option>
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                <option value="NONE">Sin zona</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs">
                <span className="px-1 font-semibold text-slate-500">Exportar:</span>
                <button onClick={() => exportInventory('csv')} disabled={exporting !== ''} className="rounded-md px-2 py-1 font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50">{exporting === 'csv' ? '…' : 'CSV'}</button>
                <button onClick={() => exportInventory('xlsx')} disabled={exporting !== ''} className="rounded-md px-2 py-1 font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50">{exporting === 'xlsx' ? '…' : 'Excel'}</button>
                <button onClick={printInventoryPdf} className="rounded-md px-2 py-1 font-medium text-slate-600 hover:bg-slate-100">PDF</button>
              </div>
              <button
                onClick={() => setShowImport(true)}
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                ⬆ Importar
              </button>
              <button
                onClick={openNewProduct}
                className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500"
              >
                + Agregar Producto
              </button>
            </div>
          </div>

          <DataTable
            columns={productColumns}
            rows={filteredProducts}
            getRowId={(p) => p.id}
            loading={loading}
            noun="productos"
            pageSize={25}
            emptyIcon="📦"
            emptyTitle="No hay productos que coincidan"
            onRowClick={(p) => openEditProduct(p)}
            rowActions={(p) => (
              <div className="flex items-center justify-end gap-1">
                <button onClick={() => openEditProduct(p)} title="Editar" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600">✏️</button>
                <button onClick={() => deleteProduct(p)} title="Eliminar" className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600">🗑️</button>
              </div>
            )}
          />
        </section>
      )}

      {tab === 'categories' && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-500">Gestiona las categorías que agrupan tus productos en el POS.</p>
            <button
              onClick={() => { setCategoryError(''); setCategoryForm({ id: '', name: '', description: '' }); }}
              className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500"
            >
              + Nueva Categoría
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((cat) => (
              <Card key={cat.id} className="flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between">
                    <h3 className="font-bold text-slate-800">{cat.name}</h3>
                    <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-600">
                      {cat._count?.products ?? 0} prod.
                    </span>
                  </div>
                  {cat.description && <p className="mt-1 text-sm text-slate-500">{cat.description}</p>}
                </div>
                <div className="mt-4 flex gap-2">
                  <button
                    onClick={() => { setCategoryError(''); setCategoryForm({ id: cat.id, name: cat.name, description: cat.description ?? '' }); }}
                    className="flex-1 rounded-md border border-slate-200 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                  >Editar</button>
                  <button
                    onClick={() => deleteCategory(cat)}
                    className="flex-1 rounded-md border border-red-200 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                  >Eliminar</button>
                </div>
              </Card>
            ))}
            {categories.length === 0 && (
              <p className="col-span-full py-12 text-center text-slate-400">
                {loading ? 'Cargando…' : 'No hay categorías. Crea la primera.'}
              </p>
            )}
          </div>
        </section>
      )}

      {tab === 'zones' && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-500">Agrupa y filtra productos por ubicación (pasillo, área, bodega).</p>
            <button onClick={() => { setZoneError(''); setZoneForm({ id: '', name: '', description: '' }); }}
              className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500">+ Nueva zona</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {zones.map((z) => (
              <div key={z.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-bold text-slate-800">📍 {z.name}</p>
                    {z.description && <p className="text-xs text-slate-500">{z.description}</p>}
                    <p className="mt-1 text-xs text-slate-400">{z._count?.products ?? 0} producto(s)</p>
                  </div>
                  <div className="flex gap-2 text-sm">
                    <button onClick={() => { setZoneError(''); setZoneForm({ id: z.id, name: z.name, description: z.description ?? '' }); }} className="text-indigo-600 hover:underline">Editar</button>
                    <button onClick={() => deleteZone(z)} className="text-red-600 hover:underline">Eliminar</button>
                  </div>
                </div>
              </div>
            ))}
            {zones.length === 0 && (
              <p className="col-span-full py-12 text-center text-slate-400">{loading ? 'Cargando…' : 'No hay zonas. Crea la primera.'}</p>
            )}
          </div>
        </section>
      )}

      {tab === 'warehouses' && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-500">Crea almacenes físicos y controla el stock por ubicación.</p>
            <button
              onClick={() => { setWarehouseError(''); setWarehouseForm({ id: '', name: '', description: '', address: '', isDefault: false }); }}
              className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500"
            >
              + Nuevo Almacén
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {warehouses.map((wh) => (
              <div key={wh.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-800">🏭 {wh.name}</span>
                      {wh.isDefault && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-600">Predeterminado</span>}
                      {!wh.isActive && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">Inactivo</span>}
                    </div>
                    {wh.description && <p className="mt-0.5 text-xs text-slate-500">{wh.description}</p>}
                    {wh.address && <p className="mt-0.5 text-xs text-slate-400">📍 {wh.address}</p>}
                    <p className="mt-1.5 text-xs text-slate-400">{wh._count?.stocks ?? 0} producto(s)</p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    onClick={() => openWarehouseStock(wh)}
                    className="flex-1 rounded-lg border border-indigo-200 bg-indigo-50 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >Ver Stock</button>
                  <button
                    onClick={() => { setWarehouseError(''); setWarehouseForm({ id: wh.id, name: wh.name, description: wh.description ?? '', address: wh.address ?? '', isDefault: wh.isDefault }); }}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                  >Editar</button>
                  {!wh.isDefault && (
                    <button onClick={() => deleteWarehouse(wh)} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50">Eliminar</button>
                  )}
                </div>
              </div>
            ))}
            {warehouses.length === 0 && (
              <p className="col-span-full py-12 text-center text-slate-400">{loading ? 'Cargando…' : 'No hay almacenes. Crea el primero.'}</p>
            )}
          </div>
        </section>
      )}

      {tab === 'importacion' && <ImportacionTab tenantId={tenantId} />}

      {/* Warehouse form drawer */}
      <Drawer
        open={!!warehouseForm}
        onClose={() => setWarehouseForm(null)}
        title={warehouseForm?.id ? 'Editar Almacén' : 'Nuevo Almacén'}
        footer={
          <div className="flex gap-3">
            <button onClick={() => setWarehouseForm(null)} className="flex-1 rounded-lg border border-slate-300 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50">Cancelar</button>
            <button onClick={saveWarehouse} className="flex-1 rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500">Guardar</button>
          </div>
        }
      >
        {warehouseForm && (
          <div className="space-y-4">
            {warehouseError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{warehouseError}</div>}
            <Field label="Nombre *">
              <input value={warehouseForm.name} onChange={(e) => setWarehouseForm({ ...warehouseForm, name: e.target.value })} autoFocus placeholder="ej. Bodega Principal" className={inputClass} />
            </Field>
            <Field label="Descripción">
              <input value={warehouseForm.description} onChange={(e) => setWarehouseForm({ ...warehouseForm, description: e.target.value })} placeholder="Opcional" className={inputClass} />
            </Field>
            <Field label="Dirección">
              <input value={warehouseForm.address} onChange={(e) => setWarehouseForm({ ...warehouseForm, address: e.target.value })} placeholder="Opcional" className={inputClass} />
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input type="checkbox" checked={warehouseForm.isDefault} onChange={(e) => setWarehouseForm({ ...warehouseForm, isDefault: e.target.checked })} className="h-4 w-4 rounded accent-indigo-600" />
              Marcar como almacén predeterminado
            </label>
          </div>
        )}
      </Drawer>

      {/* Warehouse stock view drawer */}
      <Drawer
        open={!!warehouseStockView}
        onClose={() => setWarehouseStockView(null)}
        title={warehouseStockView ? `Stock — ${warehouseStockView.name}` : ''}
        width="max-w-2xl"
        footer={
          <div className="flex gap-3">
            <button
              onClick={() => {
                if (!warehouseStockView) return;
                setTransferError('');
                setTransferForm({ fromWarehouseId: warehouseStockView.id, toWarehouseId: '', productId: '', quantity: 1 });
              }}
              className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >⇄ Transferir</button>
            <button onClick={() => setWarehouseStockView(null)} className="flex-1 rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500">Cerrar</button>
          </div>
        }
      >
        {stockLoading ? (
          <p className="py-8 text-center text-slate-400">Cargando stock…</p>
        ) : warehouseStocks.length === 0 ? (
          <p className="py-8 text-center text-slate-400">Este almacén no tiene productos con stock asignado.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {warehouseStocks.map((s) => (
              <div key={s.id} className="flex items-center justify-between py-3">
                <div>
                  <p className="text-sm font-medium text-slate-800">{s.product.name}</p>
                  <p className="text-xs text-slate-400">{s.product.sku ?? s.product.barcode ?? ''}</p>
                </div>
                <span className={`font-bold tabular-nums ${s.quantity <= 0 ? 'text-rose-600' : 'text-slate-700'}`}>{s.quantity}</span>
              </div>
            ))}
          </div>
        )}
      </Drawer>

      {/* Transfer drawer */}
      <Drawer
        open={!!transferForm}
        onClose={() => setTransferForm(null)}
        title="Transferir Stock"
        footer={
          <div className="flex gap-3">
            <button onClick={() => setTransferForm(null)} className="flex-1 rounded-lg border border-slate-300 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50">Cancelar</button>
            <button onClick={saveTransfer} className="flex-1 rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500">Transferir</button>
          </div>
        }
      >
        {transferForm && (
          <div className="space-y-4">
            {transferError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{transferError}</div>}
            <Field label="Almacén origen">
              <select value={transferForm.fromWarehouseId} onChange={(e) => setTransferForm({ ...transferForm, fromWarehouseId: e.target.value })} className={inputClass}>
                <option value="">Seleccionar…</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </Field>
            <Field label="Almacén destino">
              <select value={transferForm.toWarehouseId} onChange={(e) => setTransferForm({ ...transferForm, toWarehouseId: e.target.value })} className={inputClass}>
                <option value="">Seleccionar…</option>
                {warehouses.filter((w) => w.id !== transferForm.fromWarehouseId).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </Field>
            <Field label="Producto">
              <select value={transferForm.productId} onChange={(e) => setTransferForm({ ...transferForm, productId: e.target.value })} className={inputClass}>
                <option value="">Seleccionar…</option>
                {warehouseStocks.map((s) => <option key={s.productId} value={s.productId}>{s.product.name}</option>)}
              </select>
            </Field>
            <Field label="Cantidad">
              <input type="number" min={1} value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: parseInt(e.target.value) || 0 })} className={inputClass} />
            </Field>
          </div>
        )}
      </Drawer>

      {zoneForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setZoneForm(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="mb-4 text-lg font-bold text-slate-900">{zoneForm.id ? 'Editar Zona' : 'Nueva Zona'}</h2>
            {zoneError && <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{zoneError}</div>}
            <div className="space-y-3">
              <input value={zoneForm.name} onChange={(e) => setZoneForm({ ...zoneForm, name: e.target.value })}
                placeholder="Nombre (ej. Pasillo 1, Nevera, Bodega)" autoFocus className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <input value={zoneForm.description} onChange={(e) => setZoneForm({ ...zoneForm, description: e.target.value })}
                placeholder="Descripción (opcional)" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div className="mt-4 flex gap-3">
              <button onClick={() => setZoneForm(null)} className="flex-1 rounded-lg border border-slate-300 py-2 text-sm font-medium text-slate-600">Cancelar</button>
              <button onClick={saveZone} className="flex-1 rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white">Guardar</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Premium Product modal (image_2 layout) ── */}
      {productForm && (
        <ProductFormModal
          form={productForm}
          setForm={setProductForm}
          categories={categories}
          zones={zones}
          error={productError}
          saving={savingProduct}
          onCancel={() => setProductForm(null)}
          onSave={saveProduct}
        />
      )}

      {/* ── Category modal ── */}
      {categoryForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="border-b border-slate-200 px-6 py-4">
              <h2 className="text-lg font-bold text-slate-900">{categoryForm.id ? 'Editar Categoría' : 'Nueva Categoría'}</h2>
            </div>
            <div className="space-y-4 px-6 py-5">
              {categoryError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{categoryError}</div>}
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Nombre</label>
                <input value={categoryForm.name} onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })} autoFocus
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500" />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">Descripción (opcional)</label>
                <textarea value={categoryForm.description} onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })} rows={2}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500" />
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setCategoryForm(null)} className="flex-1 rounded-lg border border-slate-300 py-2.5 font-medium text-slate-700 hover:bg-slate-50">Cancelar</button>
                <button onClick={saveCategory} disabled={savingCategory} className="flex-1 rounded-lg bg-indigo-600 py-2.5 font-semibold text-white hover:bg-indigo-500 disabled:opacity-50">
                  {savingCategory ? 'Guardando…' : 'Guardar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showImport && (
        <ImportInventoryModal
          tenantId={tenantId}
          onClose={() => setShowImport(false)}
          onDone={() => { setShowImport(false); load(); }}
        />
      )}
    </AdminShell>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Premium Product form modal — three-column fintech layout (image_2.png)
// ─────────────────────────────────────────────────────────────────────────────
const inputCls =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100';
const labelCls = 'mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500';

function ProductFormModal({
  form,
  setForm,
  categories,
  zones,
  error,
  saving,
  onCancel,
  onSave,
}: {
  form: ProductForm;
  setForm: (f: ProductForm) => void;
  categories: Category[];
  zones: Zone[];
  error: string;
  saving: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const finalPrice = computeFinalPrice(form.basePrice, form.taxPercentage);
  const margin = form.cost > 0 ? ((finalPrice - form.cost) / finalPrice) * 100 : 0;

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setForm({ ...form, imageUrl: reader.result as string });
    reader.readAsDataURL(file);
  };

  const selectedTaxIdx = TAX_OPTIONS.findIndex(
    (t) => t.taxPercentage === form.taxPercentage && t.taxType === form.taxType,
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {form.id ? 'Editar Producto' : 'Nuevo Producto'}
            </h2>
            <p className="text-xs text-slate-500">Modelo de producto premium · precios, impuestos y variantes</p>
          </div>
          <button onClick={onCancel} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600">✕</button>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto bg-slate-50 p-6 lg:grid-cols-3">
          {/* LEFT — General info (2 cols) */}
          <div className="space-y-5 lg:col-span-2">
            {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

            {/* Type + variants */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <span className={labelCls + ' mb-0'}>Tipo de artículo</span>
                <label className="flex cursor-pointer items-center gap-2">
                  <span className="text-xs font-medium text-slate-600">¿Tiene variantes?</span>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, hasVariants: !form.hasVariants })}
                    className={`relative h-6 w-11 rounded-full transition-colors ${form.hasVariants ? 'bg-indigo-600' : 'bg-slate-300'}`}
                  >
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${form.hasVariants ? 'left-[22px]' : 'left-0.5'}`} />
                  </button>
                </label>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {TYPE_OPTIONS.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setForm({ ...form, type: t.value })}
                    className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-sm font-medium transition ${
                      form.type === t.value
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-sm'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <span className="text-xl">{t.icon}</span>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Identity */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="space-y-4">
                <div>
                  <label className={labelCls}>Nombre del producto *</label>
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Ej: Refresco Imperio Rojo 500ml" className={inputCls} autoFocus />
                </div>
                <div>
                  <label className={labelCls}>Marca</label>
                  <input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })}
                    placeholder="Ej: Nestlé, Colgate, La Famosa" className={inputCls} />
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className={labelCls}>Unidad de medida</label>
                    <select value={form.uom} onChange={(e) => setForm({ ...form, uom: e.target.value })} className={inputCls}>
                      {UOM_OPTIONS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Categoría</label>
                    <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className={inputCls}>
                      <option value="">Sin categoría</option>
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Zona</label>
                    <select value={form.zoneId} onChange={(e) => setForm({ ...form, zoneId: e.target.value })} className={inputCls}>
                      <option value="">Sin zona</option>
                      {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>SKU</label>
                    <input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })}
                      placeholder="Auto" className={inputCls + ' font-mono'} />
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Código de barras (referencia)</label>
                  <input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    placeholder="7460000000000" className={inputCls + ' font-mono'} />
                </div>
              </div>
            </div>

            {/* Pricing */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="mb-4 text-sm font-bold text-slate-800">Precios e Impuestos</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={labelCls}>Precio base (sin impuesto)</label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">RD$</span>
                    <input type="number" step="0.01" min="0" value={form.basePrice}
                      onChange={(e) => setForm({ ...form, basePrice: parseFloat(e.target.value) || 0 })}
                      className={inputCls + ' pl-12'} />
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Impuesto</label>
                  <select
                    value={selectedTaxIdx === -1 ? 0 : selectedTaxIdx}
                    onChange={(e) => {
                      const t = TAX_OPTIONS[parseInt(e.target.value, 10)];
                      if (t) setForm({ ...form, taxPercentage: t.taxPercentage, taxType: t.taxType });
                    }}
                    className={inputCls}
                  >
                    {TAX_OPTIONS.map((t, i) => <option key={t.label} value={i}>{t.label}</option>)}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Precio final de venta (derivado)</label>
                  <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                    <span className="text-xs font-medium text-emerald-700">
                      Base + {form.taxType} {form.taxPercentage}%
                    </span>
                    <span className="text-xl font-bold tabular-nums text-emerald-700">{formatCurrency(finalPrice)}</span>
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Costo</label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">RD$</span>
                    <input type="number" step="0.01" min="0" value={form.cost}
                      onChange={(e) => setForm({ ...form, cost: parseFloat(e.target.value) || 0 })}
                      className={inputCls + ' pl-12'} />
                  </div>
                  {form.cost > 0 && (
                    <p className="mt-1 text-xs text-slate-400">Margen: <span className={margin >= 0 ? 'text-emerald-600' : 'text-red-600'}>{margin.toFixed(1)}%</span></p>
                  )}
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 sm:col-span-2">
                  <div className="mb-3 flex items-center justify-between">
                    <label className={labelCls + ' mb-0'}>Detalles de inventario</label>
                    <span className="text-[11px] text-slate-400">Límites operativos</span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">Cantidad inicial</label>
                      <input type="number" min="0" value={form.stock} disabled={form.type === 'SERVICE'}
                        onChange={(e) => setForm({ ...form, stock: parseInt(e.target.value) || 0 })}
                        className={inputCls + (form.type === 'SERVICE' ? ' opacity-50' : '')} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">Cantidad mínima</label>
                      <input type="number" min="0" step="0.01" value={form.quantityMin} disabled={form.type === 'SERVICE'}
                        onChange={(e) => setForm({ ...form, quantityMin: parseFloat(e.target.value) || 0 })}
                        className={inputCls + (form.type === 'SERVICE' ? ' opacity-50' : '')} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">Cantidad máxima</label>
                      <input type="number" min="0" step="0.01" value={form.quantityMax} disabled={form.type === 'SERVICE'}
                        onChange={(e) => setForm({ ...form, quantityMax: parseFloat(e.target.value) || 0 })}
                        className={inputCls + (form.type === 'SERVICE' ? ' opacity-50' : '')} />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Description */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <label className={labelCls}>Descripción</label>
              <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3}
                placeholder="Detalles, presentación, notas internas…" className={inputCls} />
            </div>
          </div>

          {/* RIGHT — Preview */}
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <span className={labelCls}>Imagen del producto</span>
              <div className="mt-1 flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-200 bg-slate-50">
                {form.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={form.imageUrl} alt="preview" className="h-full w-full object-cover"
                    onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                ) : (
                  <div className="text-center text-slate-400">
                    <p className="text-4xl">🖼️</p>
                    <p className="mt-1 text-xs">Sin imagen</p>
                  </div>
                )}
              </div>
              <div className="mt-3 space-y-2">
                <button type="button" onClick={() => fileRef.current?.click()}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
                  Subir imagen
                </button>
                <input ref={fileRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />
                <input type="url" placeholder="o pega una URL…" value={form.imageUrl.startsWith('data:') ? '' : form.imageUrl}
                  onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} className={inputCls + ' text-xs'} />
              </div>
            </div>

            {/* Live preview card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <span className={labelCls}>Vista previa (POS)</span>
              <div className="mt-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex aspect-video w-full items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200">
                  {form.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={form.imageUrl} alt="preview" className="h-full w-full object-cover" />
                  ) : <span className="text-3xl">📦</span>}
                </div>
                <div className="p-3">
                  <p className="line-clamp-2 text-sm font-semibold text-slate-800">{form.name || 'Nombre del producto'}</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-indigo-600">{formatCurrency(finalPrice)}</p>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-mono">{form.sku || 'SKU auto'}</span>
                    <span>{form.uom}</span>
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">Referencia: {form.barcode || form.sku || '—'}</p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-3 border-t border-slate-200 bg-white px-6 py-4">
          <button onClick={onCancel} className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancelar</button>
          <button onClick={onSave} disabled={saving}
            className="rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-50">
            {saving ? 'Guardando…' : form.id ? 'Guardar Cambios' : 'Crear Producto'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── ImportacionTab ─────────────────────────────────────────────────────────────

type MigrationType = 'products' | 'customers';
type ImpStep = 'select' | 'preview' | 'delta' | 'importing' | 'done';

interface FieldMapping { dbfField: string; targetField: string | null }
interface PreviewResult {
  type: MigrationType; totalRecords: number; fields: string[];
  mapping: FieldMapping[]; sample: Record<string, string | number | boolean | null>[];
}
interface FieldChange { field: string; label: string; from: string | number; to: string | number }
interface DeltaRecord { name: string; sku?: string | null; changes: FieldChange[] }
interface DeltaPreviewResult {
  toCreate: number; toUpdate: number; unchanged: number; skipped: number;
  sampleUpdated: DeltaRecord[];
}
interface ImportResult { created: number; updated: number; skipped: number; errors: string[] }

const PRODUCTS_TARGETS = [
  { value: 'name', label: 'Nombre' }, { value: 'sku', label: 'SKU / Código' },
  { value: 'brand', label: 'Marca' }, { value: 'barcode', label: 'Código de barras' },
  { value: 'price', label: 'Precio de venta' }, { value: 'cost', label: 'Costo' },
  { value: 'stock', label: 'Stock actual' }, { value: 'quantityMin', label: 'Stock mínimo' },
  { value: 'quantityMax', label: 'Stock máximo' }, { value: 'category', label: 'Categoría' },
  { value: 'zone', label: 'Zona/Ubicación' }, { value: 'uom', label: 'Unidad de medida' },
  { value: 'applyItbis', label: 'Aplica ITBIS (S/N)' }, { value: 'createdAt', label: 'Fecha de entrada' },
];
const CUSTOMERS_TARGETS = [
  { value: 'name', label: 'Nombre' }, { value: 'docNumber', label: 'Cédula / RNC' },
  { value: 'phone', label: 'Teléfono' }, { value: 'address', label: 'Dirección' },
  { value: 'creditLimit', label: 'Límite de crédito' }, { value: 'balance', label: 'Balance pendiente' },
];

function ImportacionTab({ tenantId }: { tenantId: string }) {
  const [migrationType, setMigrationType] = useState<MigrationType>('products');
  const [step, setStep] = useState<ImpStep>('select');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [delta, setDelta] = useState<DeltaPreviewResult | null>(null);
  const [mapping, setMapping] = useState<FieldMapping[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const targets = migrationType === 'products' ? PRODUCTS_TARGETS : CUSTOMERS_TARGETS;

  const handleFileSelect = async (file: File) => {
    setSelectedFile(file); setError(''); setBusy(true);
    try {
      const fd = new FormData(); fd.append('file', file);
      const data = await apiUpload<PreviewResult>(`/migration/preview/${migrationType}`, tenantId, fd);
      setPreview(data); setMapping(data.mapping); setStep('preview');
    } catch (e) { setError(e instanceof Error ? e.message : 'Error al leer el archivo'); }
    finally { setBusy(false); }
  };

  const handleDeltaPreview = async () => {
    if (!selectedFile) return;
    setBusy(true); setError('');
    try {
      const fd = new FormData(); fd.append('file', selectedFile); fd.append('mapping', JSON.stringify(mapping));
      const data = await apiUpload<DeltaPreviewResult>(`/migration/delta/${migrationType}`, tenantId, fd);
      setDelta(data); setStep('delta');
    } catch (e) { setError(e instanceof Error ? e.message : 'Error analizando cambios'); }
    finally { setBusy(false); }
  };

  const handleImport = async () => {
    if (!selectedFile) return;
    setBusy(true); setStep('importing'); setError('');
    try {
      const fd = new FormData(); fd.append('file', selectedFile); fd.append('mapping', JSON.stringify(mapping));
      const data = await apiUpload<ImportResult>(`/migration/import/${migrationType}`, tenantId, fd);
      setResult(data); setStep('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error durante la importación');
      setStep('delta');
    } finally { setBusy(false); }
  };

  const reset = () => {
    setStep('select'); setPreview(null); setDelta(null); setMapping([]); setResult(null);
    setError(''); setSelectedFile(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <section className="max-w-4xl space-y-6">
      <div>
        <h2 className="text-base font-bold text-slate-900">Importación desde FoxPro / DBF</h2>
        <p className="text-sm text-slate-500">Importa o actualiza productos y clientes desde archivos .DBF del sistema anterior. Puedes reimportar cuando tengas datos más recientes — el sistema solo actualiza lo que cambió.</p>
      </div>

      {/* Step: select */}
      {step === 'select' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-700 mb-3">¿Qué deseas importar?</h3>
            <div className="grid grid-cols-2 gap-3">
              {(['products', 'customers'] as MigrationType[]).map((t) => (
                <button key={t} onClick={() => setMigrationType(t)}
                  className={`flex flex-col items-center gap-2 rounded-xl border-2 p-5 text-sm font-semibold transition-all ${migrationType === t ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}>
                  <span className="text-3xl">{t === 'products' ? '📦' : '👥'}</span>
                  <span>{t === 'products' ? 'Productos (INV_PRODUCTOS.DBF)' : 'Clientes (CXC_CLIENTES.DBF)'}</span>
                </button>
              ))}
            </div>
          </div>

          <div
            className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-10 text-center transition hover:border-indigo-400 hover:bg-indigo-50"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFileSelect(f); }}
          >
            <span className="text-4xl">📂</span>
            <p className="text-sm font-medium text-slate-700">Haz clic o arrastra el archivo <code className="rounded bg-slate-200 px-1 text-xs">.DBF</code> aquí</p>
            <p className="text-xs text-slate-500">Máximo 50 MB · Solo archivos .DBF de Visual FoxPro</p>
            <input ref={fileRef} type="file" accept=".dbf,.DBF" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFileSelect(f); }} />
          </div>

          {busy && <div className="flex items-center gap-2 text-sm text-slate-600"><span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />Analizando archivo…</div>}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>
      )}

      {/* Step: preview mapping */}
      {step === 'preview' && preview && (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Mapeo de columnas</h3>
                <p className="text-xs text-slate-500"><strong>{preview.totalRecords.toLocaleString('es-DO')}</strong> registros encontrados · Revisa el mapeo y ajusta si es necesario.</p>
              </div>
              <button onClick={reset} className="text-xs text-slate-400 hover:text-slate-600">← Cambiar archivo</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-slate-100">
                  <th className="pb-2 pr-4 text-left text-xs font-semibold text-slate-500 uppercase">Campo DBF</th>
                  <th className="pb-2 text-left text-xs font-semibold text-slate-500 uppercase">Mapea a</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-50">
                  {mapping.map((m, i) => (
                    <tr key={m.dbfField} className="hover:bg-slate-50">
                      <td className="py-2 pr-4 font-mono text-xs text-slate-600">{m.dbfField}</td>
                      <td className="py-1.5">
                        <select value={m.targetField ?? ''} onChange={(e) => setMapping((prev) => prev.map((x, j) => j === i ? { ...x, targetField: e.target.value || null } : x))}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-indigo-400 focus:outline-none">
                          <option value="">— Ignorar —</option>
                          {targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {preview.sample.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <h3 className="mb-3 text-sm font-bold text-slate-900">Muestra (primeros {Math.min(preview.sample.length, 5)} registros)</h3>
              <div className="overflow-x-auto text-xs">
                <table className="w-full"><thead><tr className="border-b border-slate-100">
                  {preview.fields.slice(0, 12).map((f) => <th key={f} className="pb-1.5 pr-3 text-left font-semibold text-slate-500">{f}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-50">
                  {preview.sample.slice(0, 5).map((row, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      {preview.fields.slice(0, 12).map((f) => (
                        <td key={f} className="py-1.5 pr-3 font-mono text-slate-600 max-w-28 truncate">{String(row[f] ?? '')}</td>
                      ))}
                    </tr>
                  ))}
                </tbody></table>
              </div>
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3">
            <button onClick={handleDeltaPreview} disabled={busy}
              className="rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50">
              {busy ? 'Analizando…' : 'Ver qué cambiará →'}
            </button>
            <button onClick={reset} className="rounded-lg border border-slate-300 px-6 py-2.5 text-sm text-slate-600 hover:bg-slate-50">Cancelar</button>
          </div>
        </>
      )}

      {/* Step: delta preview */}
      {step === 'delta' && delta && (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Vista previa de cambios</h3>
                <p className="text-xs text-slate-500">Esto es lo que pasará cuando confirmes la importación. No se ha guardado nada todavía.</p>
              </div>
              <button onClick={() => setStep('preview')} className="text-xs text-slate-400 hover:text-slate-600">← Ajustar mapeo</button>
            </div>

            {/* Summary pills */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center">
                <div className="text-2xl font-bold text-emerald-600">{delta.toCreate.toLocaleString('es-DO')}</div>
                <div className="text-xs text-emerald-700 mt-1 font-medium">➕ Nuevos</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Se crearán</div>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-center">
                <div className="text-2xl font-bold text-blue-600">{delta.toUpdate.toLocaleString('es-DO')}</div>
                <div className="text-xs text-blue-700 mt-1 font-medium">🔄 Actualizados</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Tienen cambios</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
                <div className="text-2xl font-bold text-slate-500">{delta.unchanged.toLocaleString('es-DO')}</div>
                <div className="text-xs text-slate-600 mt-1 font-medium">✓ Sin cambios</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Idénticos</div>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center">
                <div className="text-2xl font-bold text-amber-600">{delta.skipped.toLocaleString('es-DO')}</div>
                <div className="text-xs text-amber-700 mt-1 font-medium">⚠ Omitidos</div>
                <div className="text-[11px] text-slate-400 mt-0.5">Sin nombre/clave</div>
              </div>
            </div>

            {/* Sample diffs */}
            {delta.sampleUpdated.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-slate-600 mb-2 uppercase tracking-wide">
                  Muestra de actualizaciones ({delta.sampleUpdated.length} de {delta.toUpdate.toLocaleString('es-DO')})
                </h4>
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                  {delta.sampleUpdated.map((rec, i) => (
                    <div key={i} className="px-4 py-3 hover:bg-slate-50">
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="text-sm font-medium text-slate-700">{rec.name}</span>
                        {rec.sku && <span className="font-mono text-[11px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">{rec.sku}</span>}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {rec.changes.map((ch) => (
                          <span key={ch.field} className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px]">
                            <span className="font-medium text-blue-700">{ch.label}:</span>
                            <span className="text-slate-500 line-through">{ch.from}</span>
                            <span className="text-slate-300">→</span>
                            <span className="font-semibold text-blue-700">{ch.to}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3">
            <button onClick={handleImport} disabled={busy}
              className="rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50">
              {busy ? 'Importando…' : `Confirmar y importar (${(delta.toCreate + delta.toUpdate).toLocaleString('es-DO')} registros)`}
            </button>
            <button onClick={reset} className="rounded-lg border border-slate-300 px-6 py-2.5 text-sm text-slate-600 hover:bg-slate-50">Cancelar</button>
          </div>
        </>
      )}

      {/* Step: importing */}
      {step === 'importing' && (
        <div className="rounded-xl border border-slate-200 bg-white p-10 shadow-sm text-center space-y-3">
          <div className="inline-block h-10 w-10 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" />
          <p className="text-sm font-semibold text-slate-700">Importando registros…</p>
          <p className="text-xs text-slate-500">Este proceso puede tomar varios minutos según el tamaño del archivo.</p>
        </div>
      )}

      {/* Step: done */}
      {step === 'done' && result && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 shadow-sm space-y-4">
          <h3 className="text-base font-bold text-emerald-800">¡Importación completada!</h3>
          <div className="grid grid-cols-3 gap-4">
            <div className="rounded-lg bg-white border border-emerald-100 p-4 text-center">
              <div className="text-2xl font-bold text-emerald-600">{result.created.toLocaleString('es-DO')}</div>
              <div className="text-xs text-slate-500 mt-1">Creados</div>
            </div>
            <div className="rounded-lg bg-white border border-blue-100 p-4 text-center">
              <div className="text-2xl font-bold text-blue-600">{result.updated.toLocaleString('es-DO')}</div>
              <div className="text-xs text-slate-500 mt-1">Actualizados</div>
            </div>
            <div className="rounded-lg bg-white border border-slate-100 p-4 text-center">
              <div className="text-2xl font-bold text-slate-500">{result.skipped.toLocaleString('es-DO')}</div>
              <div className="text-xs text-slate-500 mt-1">Omitidos</div>
            </div>
          </div>
          {result.errors.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
              <p className="mb-2 text-xs font-semibold text-amber-700">Errores ({result.errors.length}):</p>
              <ul className="space-y-0.5 text-xs text-amber-700 font-mono max-h-32 overflow-y-auto">
                {result.errors.map((e, i) => <li key={i}>• {e}</li>)}
              </ul>
            </div>
          )}
          <button onClick={reset} className="rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500">
            Importar otro archivo
          </button>
        </div>
      )}
    </section>
  );
}
