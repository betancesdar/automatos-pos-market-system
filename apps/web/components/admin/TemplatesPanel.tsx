'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { Button, inputClass } from '../ui';

const DOC_TYPES = [
  { value: 'FACTURA', label: 'Factura' },
  { value: 'COTIZACION', label: 'Cotización' },
  { value: 'ORDEN_COMPRA', label: 'Orden de compra' },
  { value: 'NOTA_CREDITO', label: 'Nota de crédito' },
] as const;

const DOC_LABEL: Record<string, string> = Object.fromEntries(DOC_TYPES.map((d) => [d.value, d.label]));

interface TemplateConfig {
  font: string;
  fontSize: 'small' | 'medium' | 'large';
  color: string;
  header: { logo: boolean; name: boolean; address: boolean; email: boolean; phone: boolean };
  items: { image: boolean; discount: boolean; tax: boolean };
  totalInWords: boolean;
  footer: { terms: string; notes: string };
}
interface Template { id: string; name: string; docType: string; isDefault: boolean; config: TemplateConfig }
interface TenantInfo { name?: string; commercialName?: string; rnc?: string; address?: string | null; phone?: string | null; receiptLogoUrl?: string | null }

const DEFAULT_CONFIG: TemplateConfig = {
  font: 'Inter', fontSize: 'medium', color: '#4f46e5',
  header: { logo: true, name: true, address: true, email: true, phone: true },
  items: { image: true, discount: true, tax: true },
  totalInWords: true,
  footer: { terms: '', notes: '' },
};

const FONTS = ['Inter', 'Arial', 'Georgia', 'Times New Roman', 'Courier New'];
const SIZE_PX: Record<string, number> = { small: 12.5, medium: 14, large: 16 };
const COLOR_SWATCHES = ['#4f46e5', '#0f172a', '#0ea5e9', '#059669', '#b45309', '#be123c', '#7c3aed'];

export function TemplatesPanel({ tenantId }: { tenantId: string }) {
  const [docType, setDocType] = useState<string>('FACTURA');
  const [templates, setTemplates] = useState<Template[]>([]);
  const [tenant, setTenant] = useState<TenantInfo>({});
  const [editing, setEditing] = useState<Template | null>(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try { setTemplates(await apiFetch<Template[]>('/templates', tenantId)); } catch { /* ignore */ }
  }, [tenantId]);
  useEffect(() => { load(); apiFetch<TenantInfo>('/tenant', tenantId).then(setTenant).catch(() => {}); }, [load, tenantId]);

  const flash = (m: string) => { setNotice(m); setTimeout(() => setNotice(''), 2500); };
  const forType = templates.filter((t) => t.docType === docType);

  const newTemplate = () => setEditing({ id: '', name: `${DOC_LABEL[docType]} personalizada`, docType, isDefault: forType.length === 0, config: { ...DEFAULT_CONFIG } });

  const makeDefault = async (t: Template) => { try { await apiFetch(`/templates/${t.id}/default`, tenantId, { method: 'POST' }); flash('Plantilla preferida actualizada'); load(); } catch { /* ignore */ } };
  const remove = async (t: Template) => { if (!confirm(`¿Eliminar la plantilla "${t.name}"?`)) return; try { await apiFetch(`/templates/${t.id}`, tenantId, { method: 'DELETE' }); load(); } catch { /* ignore */ } };

  return (
    <div className="space-y-5">
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">✓ {notice}</div>}

      <div>
        <h3 className="text-lg font-semibold text-slate-900">Plantillas de impresión</h3>
        <p className="text-sm text-slate-500">Personaliza el formato de tus documentos. Nuestro propio diseño, a tu medida.</p>
      </div>

      {/* Doc-type tabs */}
      <div className="flex flex-wrap gap-2">
        {DOC_TYPES.map((d) => (
          <button key={d.value} onClick={() => setDocType(d.value)}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${docType === d.value ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}>
            {d.label}
          </button>
        ))}
      </div>

      {/* Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <button onClick={newTemplate} className="flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 text-slate-400 transition-colors hover:border-indigo-300 hover:text-indigo-500">
          <span className="text-3xl">＋</span>
          <span className="text-sm font-semibold">Crear nueva plantilla</span>
        </button>
        {forType.map((t) => (
          <div key={t.id} className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-soft">
            <button onClick={() => setEditing({ ...t, config: { ...DEFAULT_CONFIG, ...t.config } })} className="relative flex-1 bg-slate-50 p-4">
              <MiniPreview config={{ ...DEFAULT_CONFIG, ...t.config }} />
              {t.isDefault && <span className="absolute right-2 top-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">★ Preferida</span>}
            </button>
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-800">{t.name}</p>
                <p className="text-xs text-slate-400">{DOC_LABEL[t.docType]}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {!t.isDefault && <button onClick={() => makeDefault(t)} title="Marcar preferida" className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-600">★</button>}
                <button onClick={() => setEditing({ ...t, config: { ...DEFAULT_CONFIG, ...t.config } })} title="Editar" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600">✏️</button>
                <button onClick={() => remove(t)} title="Eliminar" className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600">🗑️</button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Firma */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-soft">
        <h4 className="font-semibold text-slate-900">Firma en los documentos</h4>
        <p className="mb-3 text-sm text-slate-500">Personaliza la firma que aparecerá en tus documentos.</p>
        <div className="flex h-24 items-center justify-center rounded-xl border-2 border-dashed border-slate-200 text-sm text-slate-400">Subir mi firma (próximamente)</div>
      </div>

      {editing && (
        <TemplateEditor
          tenantId={tenantId}
          tenant={tenant}
          template={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); flash('Plantilla guardada'); }}
        />
      )}
    </div>
  );
}

// ─────────────────────── Editor (split: opciones + vista previa) ───────────────────────

function TemplateEditor({ tenantId, tenant, template, onClose, onSaved }: {
  tenantId: string; tenant: TenantInfo; template: Template; onClose: () => void; onSaved: () => void;
}) {
  const [tab, setTab] = useState<'general' | 'content'>('general');
  const [name, setName] = useState(template.name);
  const [isDefault, setIsDefault] = useState(template.isDefault);
  const [config, setConfig] = useState<TemplateConfig>(template.config);
  const [saving, setSaving] = useState(false);

  const set = (patch: Partial<TemplateConfig>) => setConfig((c) => ({ ...c, ...patch }));
  const setHeader = (k: keyof TemplateConfig['header'], v: boolean) => setConfig((c) => ({ ...c, header: { ...c.header, [k]: v } }));
  const setItems = (k: keyof TemplateConfig['items'], v: boolean) => setConfig((c) => ({ ...c, items: { ...c.items, [k]: v } }));

  const save = async () => {
    setSaving(true);
    try {
      const body = JSON.stringify({ name, docType: template.docType, isDefault, config });
      if (template.id) await apiFetch(`/templates/${template.id}`, tenantId, { method: 'PATCH', body: JSON.stringify({ name, isDefault, config }) });
      else await apiFetch('/templates', tenantId, { method: 'POST', body });
      onSaved();
    } catch (e) { alert(e instanceof Error ? e.message : 'Error guardando'); }
    finally { setSaving(false); }
  };

  const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
    <label className="flex cursor-pointer items-center gap-2 py-1 text-sm text-slate-600">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="rounded border-slate-300 text-indigo-600" />
      {label}
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/50">
      <div className="flex min-h-0 flex-1">
        {/* Opciones */}
        <aside className="flex w-full max-w-sm flex-col bg-white shadow-float">
          <header className="shrink-0 border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-semibold text-slate-900">Personalización de plantilla</h2>
            <div className="mt-3 flex gap-4 text-sm">
              {(['general', 'content'] as const).map((t) => (
                <button key={t} onClick={() => setTab(t)} className={`border-b-2 pb-1 font-medium ${tab === t ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-400'}`}>
                  {t === 'general' ? 'General' : 'Contenido'}
                </button>
              ))}
            </div>
          </header>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {tab === 'general' && (
              <>
                <label className="block text-sm"><span className="mb-1.5 block font-medium text-slate-600">Nombre de plantilla *</span><input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} /></label>
                <div className="text-sm"><span className="mb-1.5 block font-medium text-slate-600">Tipo de documento</span><div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-slate-500">{DOC_LABEL[template.docType]}</div></div>
                <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="rounded border-slate-300 text-indigo-600" /> Plantilla preferida</label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-sm"><span className="mb-1.5 block font-medium text-slate-600">Tipo de letra</span><select value={config.font} onChange={(e) => set({ font: e.target.value })} className={inputClass}>{FONTS.map((f) => <option key={f} value={f}>{f}</option>)}</select></label>
                  <label className="block text-sm"><span className="mb-1.5 block font-medium text-slate-600">Tamaño</span><select value={config.fontSize} onChange={(e) => set({ fontSize: e.target.value as TemplateConfig['fontSize'] })} className={inputClass}><option value="small">Pequeño</option><option value="medium">Mediano</option><option value="large">Grande</option></select></label>
                </div>
                <div className="text-sm">
                  <span className="mb-1.5 block font-medium text-slate-600">Color principal</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {COLOR_SWATCHES.map((c) => (
                      <button key={c} onClick={() => set({ color: c })} className={`h-7 w-7 rounded-full ring-2 ring-offset-2 ${config.color === c ? 'ring-slate-400' : 'ring-transparent'}`} style={{ background: c }} />
                    ))}
                    <input type="color" value={config.color} onChange={(e) => set({ color: e.target.value })} className="h-7 w-10 cursor-pointer rounded" />
                  </div>
                </div>
              </>
            )}
            {tab === 'content' && (
              <>
                <section><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Encabezado</p>
                  <Toggle label="Logo del comercio" checked={config.header.logo} onChange={(v) => setHeader('logo', v)} />
                  <Toggle label="Nombre de la empresa" checked={config.header.name} onChange={(v) => setHeader('name', v)} />
                  <Toggle label="Dirección" checked={config.header.address} onChange={(v) => setHeader('address', v)} />
                  <Toggle label="Correo electrónico" checked={config.header.email} onChange={(v) => setHeader('email', v)} />
                  <Toggle label="Teléfono" checked={config.header.phone} onChange={(v) => setHeader('phone', v)} />
                </section>
                <section><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Productos y/o servicios</p>
                  <Toggle label="Mostrar imagen" checked={config.items.image} onChange={(v) => setItems('image', v)} />
                  <Toggle label="Mostrar descuento" checked={config.items.discount} onChange={(v) => setItems('discount', v)} />
                  <Toggle label="Mostrar impuesto (ITBIS)" checked={config.items.tax} onChange={(v) => setItems('tax', v)} />
                </section>
                <section><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Totales</p>
                  <Toggle label="Total en letras" checked={config.totalInWords} onChange={(v) => set({ totalInWords: v })} />
                </section>
                <section><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Pie de página</p>
                  <label className="mt-1 block text-sm"><span className="mb-1 block text-slate-600">Términos y condiciones</span><textarea value={config.footer.terms} onChange={(e) => set({ footer: { ...config.footer, terms: e.target.value } })} rows={3} className={inputClass} /></label>
                  <label className="mt-2 block text-sm"><span className="mb-1 block text-slate-600">Notas</span><textarea value={config.footer.notes} onChange={(e) => set({ footer: { ...config.footer, notes: e.target.value } })} rows={2} className={inputClass} /></label>
                </section>
              </>
            )}
          </div>

          <footer className="flex shrink-0 justify-end gap-2 border-t border-slate-200 px-6 py-4">
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button onClick={save} disabled={saving || !name.trim()}>{saving ? 'Guardando…' : 'Guardar'}</Button>
          </footer>
        </aside>

        {/* Vista previa */}
        <div className="min-w-0 flex-1 overflow-y-auto p-6">
          <DocumentPreview config={config} tenant={tenant} docType={template.docType} />
        </div>
      </div>
    </div>
  );
}

// ─────────────────────── Vista previa del documento ───────────────────────

const SAMPLE_ITEMS = [
  { name: 'Producto 1', desc: 'Descripción del producto 1', cat: 'Categoría 1', price: 100, qty: 1, disc: 10, tax: 18, total: 100 },
  { name: 'Producto 2', desc: 'Descripción del producto 2', cat: 'Categoría 2', price: 100, qty: 1, disc: 10, tax: 18, total: 100 },
];

function DocumentPreview({ config, tenant, docType }: { config: TemplateConfig; tenant: TenantInfo; docType: string }) {
  const font = config.font === 'Inter' ? 'var(--font-geist-sans), Inter, sans-serif' : config.font;
  const base = SIZE_PX[config.fontSize] ?? 14;
  const company = tenant.commercialName || tenant.name || 'Mi Negocio';
  return (
    <div className="mx-auto max-w-3xl rounded-2xl bg-white p-8 shadow-float" style={{ fontFamily: font, fontSize: base, color: '#334155' }}>
      {/* Header */}
      <div className="flex items-start justify-between border-b-2 pb-4" style={{ borderColor: config.color }}>
        <div className="flex items-center gap-3">
          {config.header.logo && (
            tenant.receiptLogoUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={tenant.receiptLogoUrl} alt="logo" className="h-14 w-14 rounded object-contain" />
              : <div className="flex h-14 w-14 items-center justify-center rounded bg-slate-100 text-[9px] text-slate-400">Logo</div>
          )}
          {config.header.name && <p className="text-xl font-bold" style={{ color: config.color }}>{company}</p>}
        </div>
        <div className="text-right text-xs text-slate-500">
          {tenant.rnc && <p>RNC: {tenant.rnc}</p>}
          {config.header.address && <p>{tenant.address || 'Dirección ejemplar'}</p>}
          {config.header.email && <p>correo@ejemplo.com</p>}
          {config.header.phone && <p>{tenant.phone || '+1 809-000-0000'}</p>}
        </div>
      </div>

      {/* Doc info */}
      <div className="mt-4 flex items-start justify-between">
        <div className="text-sm"><p><span className="text-slate-400">Cliente:</span> Cliente ejemplar</p><p><span className="text-slate-400">Cédula:</span> 001-1234567-8</p></div>
        <div className="text-right text-sm"><p className="font-bold" style={{ color: config.color }}>{DOC_LABEL[docType]}</p><p className="text-lg font-bold">No. 1234</p><p className="text-xs text-slate-500">Fecha: {new Date().toLocaleDateString('es-DO')}</p></div>
      </div>

      {/* Items */}
      <table className="mt-5 w-full text-sm">
        <thead><tr className="border-b text-left text-xs uppercase text-slate-400" style={{ borderColor: '#e2e8f0' }}>
          {config.items.image && <th className="py-2">Imagen</th>}
          <th className="py-2">Concepto</th>
          <th className="py-2 text-right">Precio</th>
          <th className="py-2 text-right">Cant.</th>
          {config.items.discount && <th className="py-2 text-right">Desc.</th>}
          {config.items.tax && <th className="py-2 text-right">ITBIS</th>}
          <th className="py-2 text-right">Subtotal</th>
        </tr></thead>
        <tbody>
          {SAMPLE_ITEMS.map((it, i) => (
            <tr key={i} className="border-b" style={{ borderColor: '#f1f5f9' }}>
              {config.items.image && <td className="py-2"><div className="h-9 w-9 rounded bg-slate-100" /></td>}
              <td className="py-2"><p className="font-semibold text-slate-700">{it.name}</p><p className="text-xs text-slate-400">{it.desc}</p></td>
              <td className="py-2 text-right tabular-nums">RD$ {it.price}</td>
              <td className="py-2 text-right tabular-nums">{it.qty}</td>
              {config.items.discount && <td className="py-2 text-right tabular-nums">{it.disc}%</td>}
              {config.items.tax && <td className="py-2 text-right tabular-nums">{it.tax}%</td>}
              <td className="py-2 text-right tabular-nums">RD$ {it.total}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {config.totalInWords && <div className="mt-3 rounded bg-slate-50 px-3 py-2 text-xs text-slate-500">Doscientos RD$ con 00/100</div>}

      {/* Totals */}
      <div className="mt-4 flex justify-end">
        <div className="w-56 space-y-1 text-sm">
          <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="tabular-nums">RD$ 200.00</span></div>
          {config.items.tax && <div className="flex justify-between"><span className="text-slate-500">ITBIS (18%)</span><span className="tabular-nums">RD$ 36.00</span></div>}
          <div className="flex justify-between border-t pt-1 text-base font-bold" style={{ borderColor: '#e2e8f0' }}><span>Total</span><span className="tabular-nums" style={{ color: config.color }}>RD$ 236.00</span></div>
        </div>
      </div>

      {/* Footer */}
      {(config.footer.terms || config.footer.notes) && (
        <div className="mt-6 space-y-3 border-t pt-4 text-xs text-slate-500" style={{ borderColor: '#e2e8f0' }}>
          {config.footer.terms && <div><p className="font-semibold text-slate-600">Términos y condiciones:</p><p>{config.footer.terms}</p></div>}
          {config.footer.notes && <div><p className="font-semibold text-slate-600">Notas:</p><p>{config.footer.notes}</p></div>}
        </div>
      )}
    </div>
  );
}

function MiniPreview({ config }: { config: TemplateConfig }) {
  return (
    <div className="pointer-events-none mx-auto w-full max-w-[200px] space-y-1.5 rounded-lg bg-white p-3 text-[6px] shadow-sm">
      <div className="flex items-center justify-between border-b pb-1" style={{ borderColor: config.color }}>
        <div className="h-2 w-10 rounded" style={{ background: config.color }} />
        <div className="space-y-0.5"><div className="h-1 w-8 rounded bg-slate-200" /><div className="h-1 w-6 rounded bg-slate-200" /></div>
      </div>
      {[0, 1, 2].map((i) => <div key={i} className="flex gap-1"><div className="h-1.5 flex-1 rounded bg-slate-100" /><div className="h-1.5 w-4 rounded bg-slate-100" /></div>)}
      <div className="flex justify-end"><div className="h-2 w-10 rounded" style={{ background: config.color, opacity: 0.8 }} /></div>
    </div>
  );
}
