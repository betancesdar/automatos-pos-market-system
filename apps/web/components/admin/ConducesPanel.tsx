'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, SectionHeader, Button, Field, inputClass, EmptyState,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass, Pill,
} from '../ui';
import { buildConduceHtml, DEFAULT_TEMPLATE_CONFIG } from '../../lib/document-template';

// ── Types ──────────────────────────────────────────────────────────────────────
interface Customer { id: string; name: string; docNumber?: string | null; phone?: string | null; address?: string | null }

interface Line {
  description: string; sku: string; unit: string;
  quantity: string; unitPrice: string; discountPct: string; taxRate: string; delivered: boolean;
}

interface KpiData { total: number; draft: number; sent: number; delivered: number }

interface SavedConduce {
  id: string; number: number; status: string; docType: string;
  date: string; dueDate?: string | null; invoiceRef?: string | null;
  notes?: string | null; terms?: string | null;
  total: string; subtotal: string; discount: string; tax: string;
  customerId?: string | null;
  customer?: { id: string; name: string; docNumber?: string | null; phone?: string | null; address?: string | null } | null;
  items: {
    id: string; description: string; sku?: string | null; unit?: string | null;
    quantity: string; unitPrice: string; discountPct: string; taxRate: string;
    total: string; delivered: boolean;
  }[];
}

const money = (n: string | number) =>
  `RD$${parseFloat(String(n ?? 0)).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;

const TAX_OPTIONS = [
  { value: '0', label: 'Sin ITBIS' },
  { value: '18', label: 'ITBIS 18%' },
  { value: '16', label: 'ITBIS 16%' },
];

const DOC_TYPES = [
  { value: 'CONDUCE', label: 'Conduce' },
  { value: 'ORDEN_SERVICIO', label: 'Orden de servicio' },
];

const STATUS_TONES: Record<string, 'emerald' | 'amber' | 'rose' | 'slate' | 'blue'> = {
  DRAFT: 'slate', SENT: 'blue', DELIVERED: 'emerald', CANCELLED: 'rose',
};
const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Borrador', SENT: 'Enviado', DELIVERED: 'Entregado', CANCELLED: 'Cancelado',
};

const UNITS = ['Und.', 'Kg', 'Lb', 'Caja', 'Paquete', 'Litro', 'Metro', 'Par', 'Docena', 'Galón'];

const emptyLine = (): Line => ({
  description: '', sku: '', unit: 'Und.', quantity: '1',
  unitPrice: '0', discountPct: '0', taxRate: '0', delivered: false,
});

const lineTotal = (l: Line) => {
  const base = (parseFloat(l.unitPrice) || 0) * (parseFloat(l.quantity) || 1);
  const disc = base * (parseFloat(l.discountPct) || 0) / 100;
  const tax = (base - disc) * (parseFloat(l.taxRate) || 0) / 100;
  return base - disc + tax;
};

type View = 'list' | 'new' | 'detail';

export function ConducesPanel({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const [view, setView] = useState<View>('list');
  const [items, setItems] = useState<SavedConduce[]>([]);
  const [selected, setSelected] = useState<SavedConduce | null>(null);
  const [kpis, setKpis] = useState<KpiData>({ total: 0, draft: 0, sent: 0, delivered: 0 });
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [nextNum, setNextNum] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');

  // Form state
  const [customerId, setCustomerId] = useState('');
  const [docType, setDocType] = useState('CONDUCE');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine(), emptyLine(), emptyLine()]);

  const loadList = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const [data, kpiData] = await Promise.all([
        apiFetch<{ data: SavedConduce[] }>(`/conduces${filterStatus !== 'ALL' ? `?status=${filterStatus}` : ''}`, tenantId),
        apiFetch<KpiData>('/conduces/kpis', tenantId),
      ]);
      const raw = data as unknown as { data: SavedConduce[] };
      setItems(Array.isArray(raw?.data) ? raw.data : (Array.isArray(data) ? data as unknown as SavedConduce[] : []));
      if (kpiData) setKpis(kpiData);
    } catch { setItems([]); }
    setLoading(false);
  }, [tenantId, filterStatus]);

  const loadMeta = useCallback(async () => {
    if (!tenantId) return;
    try {
      const [cust, num] = await Promise.all([
        apiFetch<Customer[]>('/customers', tenantId),
        apiFetch<{ next: number }>('/conduces/next-number', tenantId),
      ]);
      setCustomers(Array.isArray(cust) ? cust : []);
      setNextNum(num?.next ?? null);
    } catch { /* ignore */ }
  }, [tenantId]);

  useEffect(() => { loadList(); }, [loadList]);

  const openNew = async () => {
    try { await loadMeta(); } catch (e) { alert(e instanceof Error ? e.message : 'Error al cargar datos'); return; }
    setCustomerId(''); setDocType('CONDUCE');
    setDate(new Date().toISOString().slice(0, 10)); setDueDate('');
    setInvoiceRef(''); setNotes(''); setTerms('');
    setLines([emptyLine(), emptyLine(), emptyLine()]);
    setError('');
    setView('new');
  };

  const handleSave = async () => {
    setError('');
    const validLines = lines.filter((l) => l.description.trim());
    if (validLines.length === 0) { setError('Agrega al menos una línea con descripción'); return; }
    setSaving(true);
    try {
      await apiFetch('/conduces', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          tenantId,
          customerId: customerId || null,
          docType,
          date,
          dueDate: dueDate || null,
          invoiceRef: invoiceRef || null,
          notes: notes || null,
          terms: terms || null,
          items: validLines.map((l) => ({
            description: l.description.trim(),
            sku: l.sku || null,
            unit: l.unit || 'Und.',
            quantity: parseFloat(l.quantity) || 1,
            unitPrice: parseFloat(l.unitPrice) || 0,
            discountPct: parseFloat(l.discountPct) || 0,
            taxRate: parseFloat(l.taxRate) || 0,
            delivered: l.delivered,
          })),
        }),
      });
      await loadList();
      setView('list');
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Error al guardar'); }
    setSaving(false);
  };

  const handleUpdateStatus = async (id: string, status: string) => {
    try {
      await apiFetch(`/conduces/${id}/status`, tenantId, { method: 'PATCH', body: JSON.stringify({ status }) });
      const updated = await apiFetch<SavedConduce>(`/conduces/${id}`, tenantId);
      setSelected(updated);
      await loadList();
    } catch (e: unknown) { alert(e instanceof Error ? e.message : 'Error'); }
  };

  const handlePrint = async (c: SavedConduce) => {
    const win = window.open('', '_blank', 'width=820,height=1000');
    if (!win) { alert('Habilita ventanas emergentes para imprimir.'); return; }
    const tenant = await apiFetch<{ name?: string; commercialName?: string; rnc?: string; address?: string | null; phone?: string | null; receiptLogoUrl?: string | null }>('/tenant', tenantId).catch(() => ({}));
    const html = buildConduceHtml(DEFAULT_TEMPLATE_CONFIG, tenant as never, {
      number: String(c.number).padStart(6, '0'),
      date: c.date,
      invoiceRef: c.invoiceRef ?? undefined,
      client: {
        name: c.customer?.name ?? 'Sin cliente',
        doc: c.customer?.docNumber ?? undefined,
        address: c.customer?.address ?? undefined,
        phone: c.customer?.phone ?? undefined,
      },
      items: c.items.map((i) => ({
        description: i.description,
        sku: i.sku ?? undefined,
        qty: parseFloat(i.quantity),
        unit: i.unit ?? 'Und.',
        delivered: i.delivered,
      })),
      notes: c.notes ?? undefined,
    });
    win.document.write(html);
    win.document.close();
  };

  const updateLine = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, idx) => idx === i ? { ...l, ...p } : l));

  const grandTotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const subtotalAmt = lines.reduce((s, l) => s + (parseFloat(l.unitPrice) || 0) * (parseFloat(l.quantity) || 1), 0);
  const discountAmt = lines.reduce((s, l) => s + (parseFloat(l.unitPrice) || 0) * (parseFloat(l.quantity) || 1) * (parseFloat(l.discountPct) || 0) / 100, 0);
  const taxAmt = lines.reduce((s, l) => {
    const base = (parseFloat(l.unitPrice) || 0) * (parseFloat(l.quantity) || 1);
    const disc = base * (parseFloat(l.discountPct) || 0) / 100;
    return s + (base - disc) * (parseFloat(l.taxRate) || 0) / 100;
  }, 0);

  const selectedCustomer = customers.find((c) => c.id === customerId);

  // ── KPI strip ──────────────────────────────────────────────────────────────────
  const KpiStrip = () => (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {[
        { label: 'Total', value: kpis.total, color: 'text-slate-700' },
        { label: 'Borradores', value: kpis.draft, color: 'text-slate-500' },
        { label: 'Enviados', value: kpis.sent, color: 'text-blue-600' },
        { label: 'Entregados', value: kpis.delivered, color: 'text-emerald-600' },
      ].map((k) => (
        <SoftCard key={k.label} className="p-4">
          <p className="text-xs text-slate-500 uppercase tracking-wide">{k.label}</p>
          <p className={`text-2xl font-semibold mt-1 ${k.color}`}>{k.value}</p>
        </SoftCard>
      ))}
    </div>
  );

  // ── List view ──────────────────────────────────────────────────────────────────
  if (view === 'list') {
    return (
      <div className="space-y-5">
        <SectionHeader
          title="Conduces"
          description="Crea y gestiona conduces de entrega y órdenes de servicio para respaldar tus envíos"
          actions={canManage && <Button variant="primary" size="sm" onClick={openNew}>+ Nuevo conduce</Button>}
        />
        <KpiStrip />

        {/* Filter bar */}
        <SoftCard className="p-3">
          <div className="flex gap-2 flex-wrap">
            {(['ALL', 'DRAFT', 'SENT', 'DELIVERED', 'CANCELLED'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setFilterStatus(s)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  filterStatus === s
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {s === 'ALL' ? 'Todos' : STATUS_LABELS[s]}
              </button>
            ))}
          </div>
        </SoftCard>

        <SoftCard>
          {loading
            ? <p className="p-8 text-center text-sm text-slate-400">Cargando…</p>
            : items.length === 0
              ? (
                <EmptyState
                  icon="📦"
                  title="¡Crea tu primer conduce!"
                  hint="Respalda la entrega de mercancías o la prestación de servicios."
                />
              )
              : (
                <TableShell>
                  <thead className={theadClass}><tr>
                    <th className={thClass}>No.</th>
                    <th className={thClass}>Tipo</th>
                    <th className={thClass}>Cliente</th>
                    <th className={thClass}>Fecha</th>
                    <th className={thClass}>Vence</th>
                    <th className={thClass}>Estado</th>
                    <th className={thNum}>Total</th>
                  </tr></thead>
                  <tbody>
                    {items.map((n) => (
                      <tr key={n.id} className={trClass} onClick={() => { setSelected(n); setView('detail'); }}>
                        <td className={`${tdClass} font-mono font-semibold text-slate-700`}>
                          {n.docType === 'ORDEN_SERVICIO' ? 'OS' : 'CD'}-{String(n.number).padStart(6, '0')}
                        </td>
                        <td className={tdClass}>
                          <span className="text-xs text-slate-500">{DOC_TYPES.find(d => d.value === n.docType)?.label ?? n.docType}</span>
                        </td>
                        <td className={tdClass}>{n.customer?.name ?? <span className="text-slate-400">Sin cliente</span>}</td>
                        <td className={tdClass}>{new Date(n.date).toLocaleDateString('es-DO')}</td>
                        <td className={tdClass}>{n.dueDate ? new Date(n.dueDate).toLocaleDateString('es-DO') : '—'}</td>
                        <td className={tdClass}><Pill tone={STATUS_TONES[n.status] ?? 'slate'}>{STATUS_LABELS[n.status] ?? n.status}</Pill></td>
                        <td className={tdNum}>{money(n.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </TableShell>
              )}
        </SoftCard>
      </div>
    );
  }

  // ── New form ───────────────────────────────────────────────────────────────────
  if (view === 'new') {
    return (
      <div className="space-y-5">
        {/* Header */}
        <div className="flex items-center gap-3 flex-wrap">
          <button onClick={() => setView('list')} className="text-sm text-slate-500 hover:text-slate-800 transition-colors">← Volver</button>
          <h2 className="text-xl font-semibold text-slate-800">Nuevo conduce</h2>
          {nextNum !== null && (
            <span className="ml-auto text-sm font-mono font-semibold bg-slate-100 text-slate-600 px-3 py-1 rounded-lg">
              No. {String(nextNum).padStart(6, '0')}
            </span>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700 flex items-center gap-2">
            <span>⚠</span> {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left — 2/3 */}
          <div className="lg:col-span-2 space-y-5">

            {/* Tipo de documento toggle */}
            <SoftCard className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Tipo de documento</p>
                <div className="flex gap-1 p-1 bg-slate-100 rounded-lg w-fit">
                  {DOC_TYPES.map((dt) => (
                    <button
                      key={dt.value}
                      onClick={() => setDocType(dt.value)}
                      className={`px-4 py-1.5 rounded-md text-sm font-semibold transition-all ${
                        docType === dt.value
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {dt.label}
                    </button>
                  ))}
                </div>
              </div>
            </SoftCard>

            {/* Cliente + fechas */}
            <SoftCard className="space-y-4">
              <p className="text-sm font-semibold text-slate-700">Información del {docType === 'ORDEN_SERVICIO' ? 'orden' : 'conduce'}</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Field label="Cliente *">
                  <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={inputClass}>
                    <option value="">— Seleccionar cliente —</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
                <Field label="Fecha de creación">
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
                </Field>
                <Field label="Fecha de vencimiento">
                  <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputClass} />
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Ref. factura asociada">
                  <input value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)}
                    placeholder="No. de factura (opcional)" className={inputClass} />
                </Field>
              </div>

              {selectedCustomer && (
                <div className="flex gap-6 text-xs text-slate-500 border-t border-slate-100 pt-3">
                  {selectedCustomer.docNumber && <span>RNC/Cédula: <strong className="text-slate-700">{selectedCustomer.docNumber}</strong></span>}
                  {selectedCustomer.phone && <span>Tel: <strong className="text-slate-700">{selectedCustomer.phone}</strong></span>}
                  {selectedCustomer.address && <span>Dir: <strong className="text-slate-700">{selectedCustomer.address}</strong></span>}
                </div>
              )}
            </SoftCard>

            {/* Line items */}
            <SoftCard className="space-y-3">
              <p className="text-sm font-semibold text-slate-700">Productos y servicios</p>
              <div className="overflow-x-auto -mx-4 px-4">
                <table className="w-full text-sm min-w-[700px]">
                  <thead>
                    <tr className="border-b border-slate-200">
                      {['Producto o servicio', 'SKU/Ref.', 'Unidad', 'Cant.', 'Precio', 'Desc %', 'Impuesto'].map((h) => (
                        <th key={h} className="px-2 py-2 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">{h}</th>
                      ))}
                      <th className="px-2 py-2 text-right text-xs font-semibold text-slate-500 uppercase tracking-wide">Subtotal</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, i) => (
                      <tr key={i} className="border-b border-slate-100 group">
                        <td className="px-2 py-1.5 w-44">
                          <input value={l.description} onChange={(e) => updateLine(i, { description: e.target.value })}
                            placeholder="Descripción" className={`${inputClass} w-full`} />
                        </td>
                        <td className="px-2 py-1.5 w-20">
                          <input value={l.sku} onChange={(e) => updateLine(i, { sku: e.target.value })}
                            placeholder="SKU" className={`${inputClass} w-full`} />
                        </td>
                        <td className="px-2 py-1.5 w-20">
                          <select value={l.unit} onChange={(e) => updateLine(i, { unit: e.target.value })} className={`${inputClass} w-full`}>
                            {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                          </select>
                        </td>
                        <td className="px-2 py-1.5 w-14">
                          <input type="number" min="0.001" step="0.001" value={l.quantity}
                            onChange={(e) => updateLine(i, { quantity: e.target.value })} className={`${inputClass} w-full`} />
                        </td>
                        <td className="px-2 py-1.5 w-24">
                          <input type="number" min="0" step="0.01" value={l.unitPrice}
                            onChange={(e) => updateLine(i, { unitPrice: e.target.value })} className={`${inputClass} w-full`} />
                        </td>
                        <td className="px-2 py-1.5 w-14">
                          <input type="number" min="0" max="100" step="0.1" value={l.discountPct}
                            onChange={(e) => updateLine(i, { discountPct: e.target.value })} className={`${inputClass} w-full`} />
                        </td>
                        <td className="px-2 py-1.5 w-28">
                          <select value={l.taxRate} onChange={(e) => updateLine(i, { taxRate: e.target.value })} className={`${inputClass} w-full`}>
                            {TAX_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        </td>
                        <td className="px-3 py-1.5 text-right font-semibold text-slate-700 whitespace-nowrap w-24">
                          {money(lineTotal(l))}
                        </td>
                        <td className="px-2 py-1.5 w-8 opacity-0 group-hover:opacity-100 transition-opacity">
                          {lines.length > 1 && (
                            <button onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                              className="text-slate-300 hover:text-rose-500 transition-colors text-xl leading-none">×</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button onClick={() => setLines((ls) => [...ls, emptyLine()])}
                className="text-sm text-teal-600 hover:text-teal-700 font-medium transition-colors">
                + Agregar línea
              </button>
            </SoftCard>

            {/* Notas + Términos */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <SoftCard className="space-y-3">
                <p className="text-sm font-semibold text-slate-700">Notas</p>
                <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)}
                  placeholder="Agrega comentarios para aclarar datos del conduce, serán visibles para tus clientes"
                  className={`${inputClass} w-full resize-none`} />
              </SoftCard>
              <SoftCard className="space-y-3">
                <p className="text-sm font-semibold text-slate-700">Términos y condiciones</p>
                <textarea rows={3} value={terms} onChange={(e) => setTerms(e.target.value)}
                  placeholder="Define los términos y condiciones, y/o las posibles cláusulas en caso de reclamos"
                  className={`${inputClass} w-full resize-none`} />
              </SoftCard>
            </div>
          </div>

          {/* Right — sticky summary */}
          <div className="lg:col-span-1">
            <div className="sticky top-4 space-y-4">
              <SoftCard className="space-y-3">
                <p className="text-sm font-semibold text-slate-700">Resumen</p>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span><span>{money(subtotalAmt)}</span>
                  </div>
                  {discountAmt > 0 && (
                    <div className="flex justify-between text-slate-500">
                      <span>Descuento</span>
                      <span className="text-emerald-600">−{money(discountAmt)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span><span>{money(subtotalAmt - discountAmt)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Impuestos</span><span>{money(taxAmt)}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-slate-900 border-t border-slate-200 pt-2 text-base">
                    <span>Total</span>
                    <span className="text-blue-700">{money(grandTotal)}</span>
                  </div>
                </div>
                <div className="pt-1 border-t border-slate-100 text-xs text-slate-400 space-y-1">
                  <div className="flex justify-between">
                    <span>Tipo</span>
                    <span className="font-medium text-slate-600">{DOC_TYPES.find(d => d.value === docType)?.label}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Moneda</span>
                    <span className="font-medium text-slate-600">DOP</span>
                  </div>
                </div>
              </SoftCard>

              {canManage && (
                <div className="space-y-2">
                  <Button variant="primary" className="w-full" onClick={handleSave} disabled={saving}>
                    {saving ? 'Guardando…' : 'Guardar conduce'}
                  </Button>
                  <Button variant="ghost" className="w-full" onClick={() => setView('list')}>
                    Cancelar
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Detail view ────────────────────────────────────────────────────────────────
  if (view === 'detail' && selected) {
    const prefix = selected.docType === 'ORDEN_SERVICIO' ? 'OS' : 'CD';

    return (
      <div className="space-y-5">
        <div className="flex items-center gap-3 flex-wrap">
          <button onClick={() => { setSelected(null); setView('list'); }} className="text-sm text-slate-500 hover:text-slate-800 transition-colors">← Volver</button>
          <h2 className="text-xl font-semibold text-slate-800">
            {DOC_TYPES.find(d => d.value === selected.docType)?.label} {prefix}-{String(selected.number).padStart(6, '0')}
          </h2>
          <Pill tone={STATUS_TONES[selected.status] ?? 'slate'}>{STATUS_LABELS[selected.status] ?? selected.status}</Pill>

          <div className="ml-auto flex gap-2 flex-wrap">
            <Button variant="ghost" size="sm" onClick={() => handlePrint(selected)}>
              Imprimir
            </Button>
            {canManage && selected.status === 'DRAFT' && (
              <Button variant="ghost" size="sm" onClick={() => handleUpdateStatus(selected.id, 'SENT')}>
                Marcar enviado
              </Button>
            )}
            {canManage && selected.status === 'SENT' && (
              <Button variant="primary" size="sm" onClick={() => handleUpdateStatus(selected.id, 'DELIVERED')}>
                Marcar entregado
              </Button>
            )}
            {canManage && selected.status !== 'CANCELLED' && selected.status !== 'DELIVERED' && (
              <Button variant="ghost" size="sm" className="text-rose-600 hover:text-rose-700"
                onClick={() => handleUpdateStatus(selected.id, 'CANCELLED')}>
                Cancelar
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-5">
            <SoftCard>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Cliente</p>
                  <p className="font-semibold text-slate-800">{selected.customer?.name ?? 'Sin cliente'}</p>
                  {selected.customer?.docNumber && <p className="text-xs text-slate-500">{selected.customer.docNumber}</p>}
                  {selected.customer?.phone && <p className="text-xs text-slate-500">Tel: {selected.customer.phone}</p>}
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Fecha</p>
                  <p className="font-semibold text-slate-800">{new Date(selected.date).toLocaleDateString('es-DO')}</p>
                  {selected.dueDate && (
                    <p className="text-xs text-slate-500">Vence: {new Date(selected.dueDate).toLocaleDateString('es-DO')}</p>
                  )}
                </div>
                {selected.invoiceRef && (
                  <div>
                    <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Ref. factura</p>
                    <p className="font-semibold text-slate-800">{selected.invoiceRef}</p>
                  </div>
                )}
              </div>
              {selected.notes && (
                <div className="border-t border-slate-100 pt-3 mt-3">
                  <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Notas</p>
                  <p className="text-sm text-slate-600">{selected.notes}</p>
                </div>
              )}
              {selected.terms && (
                <div className="border-t border-slate-100 pt-3 mt-2">
                  <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Términos y condiciones</p>
                  <p className="text-sm text-slate-600">{selected.terms}</p>
                </div>
              )}
            </SoftCard>

            <SoftCard>
              <TableShell>
                <thead className={theadClass}><tr>
                  <th className={thClass}>Descripción</th>
                  <th className={thClass}>SKU</th>
                  <th className={thClass}>Unidad</th>
                  <th className={thNum}>Cant.</th>
                  <th className={thNum}>Precio</th>
                  <th className={thNum}>Total</th>
                  <th className={thClass}>Entregado</th>
                </tr></thead>
                <tbody>
                  {selected.items.map((item) => (
                    <tr key={item.id} className={trClass}>
                      <td className={tdClass}>{item.description}</td>
                      <td className={`${tdClass} text-slate-400 text-xs`}>{item.sku ?? '—'}</td>
                      <td className={tdClass}>{item.unit ?? 'Und.'}</td>
                      <td className={tdNum}>{item.quantity}</td>
                      <td className={tdNum}>{money(item.unitPrice)}</td>
                      <td className={tdNum}>{money(item.total)}</td>
                      <td className={tdClass}>
                        <span className={`text-sm font-semibold ${item.delivered ? 'text-emerald-600' : 'text-slate-400'}`}>
                          {item.delivered ? '✓ Sí' : '—'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            </SoftCard>
          </div>

          <div className="lg:col-span-1">
            <SoftCard className="space-y-3">
              <p className="text-sm font-semibold text-slate-700">Resumen</p>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span><span>{money(selected.subtotal)}</span>
                </div>
                {parseFloat(selected.discount) > 0 && (
                  <div className="flex justify-between text-slate-500">
                    <span>Descuento</span>
                    <span className="text-emerald-600">−{money(selected.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>ITBIS</span><span>{money(selected.tax)}</span>
                </div>
                <div className="flex justify-between font-semibold text-slate-900 border-t border-slate-200 pt-2 text-base">
                  <span>Total</span>
                  <span className="text-blue-700">{money(selected.total)}</span>
                </div>
              </div>
            </SoftCard>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
