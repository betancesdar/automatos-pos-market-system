'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, SectionHeader, Button, Field, inputClass, EmptyState,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass, Pill,
} from '../ui';

// ── Types ──────────────────────────────────────────────────────────────────────
interface Customer { id: string; name: string; rnc?: string | null; phone?: string | null }
interface CustomerSale {
  id: string;
  creditSaleId: string;
  invoiceNumber: string;
  ncf?: string | null;
  total: string;
  balance: string;
  createdAt: string;
}

interface Line {
  description: string; quantity: string; unitPrice: string;
  discountPct: string; taxRate: string; reference: string;
}

interface KpiData { total: number; pending: number; applied: number; pendingAmount: number }

interface SavedDN {
  id: string; number: number; status: string; date?: string | null; notes?: string | null;
  total: string; subtotal: string; discount: string; tax: string; pendingAmount: string;
  ncfType?: string | null; debitNoteType?: string | null;
  customerId?: string | null; saleId?: string | null;
  paymentMethod?: string | null; plazo?: string | null;
  items: { id: string; description: string; quantity: string; unitPrice: string; discountPct: string; taxRate: string; reference?: string | null; total: string }[];
}

const money = (n: string | number) =>
  `RD$${parseFloat(String(n ?? 0)).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;

const TAX_OPTIONS = [
  { value: '0', label: 'Sin ITBIS' },
  { value: '18', label: 'ITBIS 18%' },
  { value: '16', label: 'ITBIS 16%' },
];

// DGII official debit note types (B03)
const DN_TYPES = [
  { value: 'CORRIGE_TEXTO', label: 'Corrige texto del comprobante fiscal modificado' },
  { value: 'CORRIGE_MONTOS', label: 'Corrige montos del NCF modificado' },
];

const PAYMENT_METHODS = [
  'Efectivo',
  'Cheque',
  'Transferencia bancaria',
  'Depósito bancario',
  'Tarjeta de débito',
  'Tarjeta de crédito',
  'Venta a crédito',
  'Permuta',
  'Bonos o certificados de regalos',
  'Otras formas de ventas',
  'Compra a crédito',
];

const PLAZOS = [
  { value: 'Contado', label: 'Contado (pago inmediato)' },
  { value: '15', label: '15 días' },
  { value: '30', label: '30 días' },
  { value: '60', label: '60 días' },
  { value: '90', label: '90 días' },
];

const STATUS_TONES: Record<string, 'emerald' | 'amber' | 'rose' | 'slate'> = {
  ISSUED: 'emerald', PENDING: 'amber', APPLIED: 'slate', CANCELLED: 'rose',
};
const STATUS_LABELS: Record<string, string> = {
  ISSUED: 'Emitida', PENDING: 'Pendiente', APPLIED: 'Aplicada', CANCELLED: 'Cancelada',
};

const emptyLine = (): Line => ({ description: '', quantity: '1', unitPrice: '0', discountPct: '0', taxRate: '18', reference: '' });

const lineTotal = (l: Line) => {
  const base = (parseFloat(l.unitPrice) || 0) * (parseFloat(l.quantity) || 1);
  const disc = base * (parseFloat(l.discountPct) || 0) / 100;
  const tax = (base - disc) * (parseFloat(l.taxRate) || 0) / 100;
  return base - disc + tax;
};

type View = 'list' | 'new' | 'detail';

export function DebitNotesPanel({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const [view, setView] = useState<View>('list');
  const [items, setItems] = useState<SavedDN[]>([]);
  const [selected, setSelected] = useState<SavedDN | null>(null);
  const [kpis, setKpis] = useState<KpiData>({ total: 0, pending: 0, applied: 0, pendingAmount: 0 });
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerSales, setCustomerSales] = useState<CustomerSale[]>([]);
  const [nextNum, setNextNum] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Form state
  const [customerId, setCustomerId] = useState('');
  const [saleId, setSaleId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [debitNoteType, setDebitNoteType] = useState('CORRIGE_MONTOS');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [plazo, setPlazo] = useState('Contado');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);

  const loadList = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const [data, kpiData] = await Promise.all([
        apiFetch<{ data: SavedDN[] }>('/debit-notes', tenantId),
        apiFetch<KpiData>('/debit-notes/kpis', tenantId),
      ]);
      setItems(Array.isArray((data as unknown as { data: SavedDN[] })?.data) ? (data as unknown as { data: SavedDN[] }).data : (Array.isArray(data) ? data as unknown as SavedDN[] : []));
      if (kpiData) setKpis(kpiData);
    } catch { setItems([]); }
    setLoading(false);
  }, [tenantId]);

  const loadMeta = useCallback(async () => {
    if (!tenantId) return;
    try {
      const [cust, num] = await Promise.all([
        apiFetch<Customer[]>('/customers', tenantId),
        apiFetch<{ next: number }>('/debit-notes/next-number', tenantId),
      ]);
      setCustomers(Array.isArray(cust) ? cust : []);
      setNextNum(num?.next ?? null);
    } catch { /* ignore */ }
  }, [tenantId]);

  const loadCustomerSales = useCallback(async (cid: string) => {
    if (!tenantId || !cid) { setCustomerSales([]); return; }
    try {
      const raw = await apiFetch<unknown>(`/debit-notes/customer-sales?customerId=${cid}`, tenantId);
      // Normalize the response: backend returns CreditSale with nested sale
      const rawArr = Array.isArray(raw) ? raw : [];
      const normalized: CustomerSale[] = rawArr.map((r: unknown) => {
        const rec = r as { id: string; sale?: { invoiceNumber?: string; ncf?: string | null; total?: string; createdAt?: string }; balance?: string; remainingBalance?: string };
        return {
          id: rec.id,
          creditSaleId: rec.id,
          invoiceNumber: rec.sale?.invoiceNumber ?? '—',
          ncf: rec.sale?.ncf ?? null,
          total: rec.sale?.total ?? '0',
          balance: rec.balance ?? rec.remainingBalance ?? rec.sale?.total ?? '0',
          createdAt: rec.sale?.createdAt ?? '',
        };
      });
      setCustomerSales(normalized);
    } catch { setCustomerSales([]); }
  }, [tenantId]);

  useEffect(() => { loadList(); }, [loadList]);

  const openNew = async () => {
    try { await loadMeta(); } catch (e) { alert(e instanceof Error ? e.message : 'Error al cargar datos'); return; }
    setCustomerId(''); setSaleId(''); setDate(new Date().toISOString().slice(0, 10));
    setDebitNoteType('CORRIGE_MONTOS'); setPaymentMethod(''); setPlazo('Contado'); setNotes('');
    setLines([emptyLine()]); setError('');
    setCustomerSales([]);
    setView('new');
  };

  const handleCustomerChange = (cid: string) => {
    setCustomerId(cid);
    setSaleId('');
    loadCustomerSales(cid);
  };

  const selectedCustomer = customers.find((c) => c.id === customerId);
  const selectedSale = customerSales.find((s) => s.id === saleId);

  // Auto-fill notes when tipo + factura are selected
  const autoRazon = (() => {
    const typLabel = DN_TYPES.find(t => t.value === debitNoteType)?.label ?? '';
    if (!selectedSale) return typLabel;
    return `${typLabel} — Factura No. ${selectedSale.invoiceNumber}`;
  })();

  const handleSave = async () => {
    setError('');
    if (!saleId) { setError('Selecciona la factura de venta asociada'); return; }
    if (!paymentMethod) { setError('Selecciona el método de pago'); return; }
    const validLines = lines.filter((l) => l.description.trim() && parseFloat(l.unitPrice) > 0);
    if (validLines.length === 0) { setError('Agrega al menos una línea con descripción y precio'); return; }
    setSaving(true);
    try {
      await apiFetch('/debit-notes', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          tenantId,
          customerId: customerId || null,
          saleId: saleId || null,
          date,
          notes: notes || autoRazon || null,
          debitNoteType,
          paymentMethod,
          plazo,
          items: validLines.map((l) => ({
            description: l.description.trim(),
            quantity: parseFloat(l.quantity) || 1,
            unitPrice: parseFloat(l.unitPrice),
            discountPct: parseFloat(l.discountPct) || 0,
            taxRate: parseFloat(l.taxRate) || 0,
            reference: l.reference || null,
          })),
        }),
      });
      await loadList();
      setView('list');
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Error al guardar'); }
    setSaving(false);
  };

  const handleCancel = async (id: string) => {
    if (!confirm('¿Cancelar esta nota de débito? Esta acción no se puede deshacer.')) return;
    try {
      await apiFetch(`/debit-notes/${id}/cancel`, tenantId, { method: 'PATCH' });
      await loadList();
      setView('list');
    } catch (e: unknown) { alert(e instanceof Error ? e.message : 'Error al cancelar'); }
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

  // ── KPI strip ──────────────────────────────────────────────────────────────────
  const KpiStrip = () => (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {[
        { label: 'Total emitidas', value: kpis.total, fmt: (v: number) => String(v), color: 'text-slate-700' },
        { label: 'Pendientes', value: kpis.pending, fmt: (v: number) => String(v), color: 'text-amber-600' },
        { label: 'Aplicadas', value: kpis.applied, fmt: (v: number) => String(v), color: 'text-emerald-600' },
        { label: 'Monto pendiente', value: kpis.pendingAmount, fmt: (v: number) => money(v), color: 'text-rose-600' },
      ].map((k) => (
        <SoftCard key={k.label} className="p-4">
          <p className="text-xs text-slate-500 uppercase tracking-wide">{k.label}</p>
          <p className={`text-2xl font-semibold mt-1 ${k.color}`}>{k.fmt(k.value)}</p>
        </SoftCard>
      ))}
    </div>
  );

  // ── List view ──────────────────────────────────────────────────────────────────
  if (view === 'list') {
    return (
      <div className="space-y-5">
        <SectionHeader
          title="Notas de débito"
          description="Correcciones de texto o montos sobre comprobantes fiscales emitidos (NCF B03)"
          actions={canManage && <Button variant="primary" size="sm" onClick={openNew}>+ Nueva nota de débito</Button>}
        />
        <KpiStrip />
        <SoftCard>
          {loading
            ? <p className="p-8 text-center text-sm text-slate-400">Cargando…</p>
            : items.length === 0
              ? <EmptyState icon="📋" title="Sin notas de débito" hint="Registra la primera nota de débito a cliente." />
              : (
                <TableShell>
                  <thead className={theadClass}><tr>
                    <th className={thClass}>No. B03</th>
                    <th className={thClass}>Cliente</th>
                    <th className={thClass}>Tipo de corrección</th>
                    <th className={thClass}>Fecha</th>
                    <th className={thClass}>Estado</th>
                    <th className={thNum}>Pendiente</th>
                    <th className={thNum}>Total</th>
                  </tr></thead>
                  <tbody>
                    {items.map((n) => (
                      <tr key={n.id} className={trClass} onClick={() => { setSelected(n); setView('detail'); }}>
                        <td className={`${tdClass} font-mono font-semibold text-slate-700`}>B03 {String(n.number).padStart(8, '0')}</td>
                        <td className={tdClass}>{n.customerId ? (customers.find(c => c.id === n.customerId)?.name ?? <span className="text-slate-400">Cliente</span>) : <span className="text-slate-400">Sin cliente</span>}</td>
                        <td className={tdClass}>
                          <span className="text-xs text-slate-600">
                            {DN_TYPES.find((t) => t.value === n.debitNoteType)?.label ?? n.debitNoteType ?? '—'}
                          </span>
                        </td>
                        <td className={tdClass}>{n.date ? new Date(n.date).toLocaleDateString('es-DO') : '—'}</td>
                        <td className={tdClass}><Pill tone={STATUS_TONES[n.status] ?? 'slate'}>{STATUS_LABELS[n.status] ?? n.status}</Pill></td>
                        <td className={tdNum}>{money(n.pendingAmount)}</td>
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

  // ── New form — two-column layout ───────────────────────────────────────────────
  if (view === 'new') {
    return (
      <div className="space-y-5">
        {/* Header bar */}
        <div className="flex items-center gap-3 flex-wrap">
          <button onClick={() => setView('list')} className="text-sm text-slate-500 hover:text-slate-800 transition-colors">← Volver</button>
          <h2 className="text-xl font-semibold text-slate-800">Nueva nota de débito</h2>
          {nextNum !== null && (
            <span className="ml-auto text-sm font-mono font-semibold bg-slate-100 text-slate-600 px-3 py-1 rounded-lg">
              NCF B03 {String(nextNum).padStart(8, '0')}
            </span>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700 flex items-center gap-2">
            <span>⚠</span> {error}
          </div>
        )}

        {/* Two-column main layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left column — 2/3 width */}
          <div className="lg:col-span-2 space-y-5">

            {/* Client + date header */}
            <SoftCard className="space-y-4">
              <p className="text-sm font-semibold text-slate-700">Información general</p>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Cliente *">
                  <select value={customerId} onChange={(e) => handleCustomerChange(e.target.value)} className={inputClass}>
                    <option value="">— Seleccionar cliente —</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.rnc ? ` (${c.rnc})` : ''}</option>)}
                  </select>
                </Field>
                <Field label="Fecha *">
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
                </Field>
              </div>

              {/* Factura de venta asociada — required */}
              <Field label="Factura de venta asociada *">
                {!customerId ? (
                  <div className={`${inputClass} bg-slate-50 text-slate-400 cursor-not-allowed flex items-center`}>
                    Selecciona un cliente primero
                  </div>
                ) : customerSales.length === 0 ? (
                  <div className={`${inputClass} bg-slate-50 text-slate-400 flex items-center`}>
                    Este cliente no tiene facturas pendientes
                  </div>
                ) : (
                  <select value={saleId} onChange={(e) => setSaleId(e.target.value)} className={inputClass}>
                    <option value="">— Seleccionar factura —</option>
                    {customerSales.map((s) => (
                      <option key={s.id} value={s.id}>
                        No. {s.invoiceNumber}{s.ncf ? ` · ${s.ncf}` : ''} · Balance: {money(s.balance)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>

              <div className="grid grid-cols-2 gap-4">
                <Field label="Tipo de nota de débito (DGII) *">
                  <select value={debitNoteType} onChange={(e) => setDebitNoteType(e.target.value)} className={inputClass}>
                    {DN_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </Field>
                <Field label="NCF">
                  <input value={`B03 ${nextNum !== null ? String(nextNum).padStart(8, '0') : '—'}`} readOnly className={`${inputClass} bg-slate-50 cursor-not-allowed opacity-70 font-mono`} />
                </Field>
              </div>

              {/* Razón auto-fill */}
              <Field label="Razón / Concepto">
                <input
                  value={autoRazon}
                  readOnly
                  className={`${inputClass} bg-slate-50 opacity-80`}
                  placeholder="Se generará automáticamente"
                />
              </Field>

              {selectedCustomer && (
                <div className="flex gap-6 text-xs text-slate-500 border-t border-slate-100 pt-3">
                  {selectedCustomer.rnc && <span>RNC/Cédula: <strong className="text-slate-700">{selectedCustomer.rnc}</strong></span>}
                  {selectedCustomer.phone && <span>Tel: <strong className="text-slate-700">{selectedCustomer.phone}</strong></span>}
                </div>
              )}
            </SoftCard>

            {/* Payment terms */}
            <SoftCard className="space-y-4">
              <p className="text-sm font-semibold text-slate-700">Condiciones de pago</p>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Método de pago *">
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputClass}>
                    <option value="">— Seleccionar método —</option>
                    {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </Field>
                <Field label="Plazo de pago">
                  <select value={plazo} onChange={(e) => setPlazo(e.target.value)} className={inputClass}>
                    {PLAZOS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                </Field>
              </div>
            </SoftCard>

            {/* Line items */}
            <SoftCard className="space-y-3">
              <p className="text-sm font-semibold text-slate-700">Cargos de la nota</p>
              <div className="overflow-x-auto -mx-4 px-4">
                <table className="w-full text-sm min-w-[700px]">
                  <thead>
                    <tr className="border-b border-slate-200">
                      {['Descripción', 'Cant.', 'Precio unit.', 'Desc %', 'ITBIS', 'Ref. factura'].map((h) => (
                        <th key={h} className="px-2 py-2 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">{h}</th>
                      ))}
                      <th className="px-2 py-2 text-right text-xs font-semibold text-slate-500 uppercase tracking-wide">Total</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l, i) => (
                      <tr key={i} className="border-b border-slate-100 group">
                        <td className="px-2 py-1.5 w-44">
                          <input value={l.description} onChange={(e) => updateLine(i, { description: e.target.value })}
                            placeholder="Concepto o cargo" className={`${inputClass} w-full`} />
                        </td>
                        <td className="px-2 py-1.5 w-16">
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
                        <td className="px-2 py-1.5 w-24">
                          <input value={l.reference} onChange={(e) => updateLine(i, { reference: e.target.value })}
                            placeholder="No. factura" className={`${inputClass} w-full`} />
                        </td>
                        <td className="px-3 py-1.5 text-right font-semibold text-slate-700 whitespace-nowrap w-28">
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

            {/* Notes */}
            <SoftCard className="space-y-3">
              <p className="text-sm font-semibold text-slate-700">Observaciones</p>
              <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)}
                placeholder="Observaciones adicionales para el cliente…"
                className={`${inputClass} w-full resize-none`} />
            </SoftCard>
          </div>

          {/* Right column — sticky summary */}
          <div className="lg:col-span-1">
            <div className="sticky top-4 space-y-4">
              <SoftCard className="space-y-3">
                <p className="text-sm font-semibold text-slate-700">Resumen del cargo</p>

                <div className="space-y-2 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span>{money(subtotalAmt)}</span>
                  </div>
                  {discountAmt > 0 && (
                    <div className="flex justify-between text-slate-500">
                      <span>Descuento</span>
                      <span className="text-emerald-600">−{money(discountAmt)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600">
                    <span>ITBIS</span>
                    <span>{money(taxAmt)}</span>
                  </div>
                  <div className="flex justify-between font-semibold text-slate-900 border-t border-slate-200 pt-2 text-base">
                    <span>Total a cobrar</span>
                    <span className="text-blue-700">{money(grandTotal)}</span>
                  </div>
                </div>

                <div className="pt-1 border-t border-slate-100 text-xs text-slate-400 space-y-1">
                  <div className="flex justify-between">
                    <span>Tipo DGII</span>
                    <span className="font-medium text-slate-600 text-right max-w-[140px] leading-tight">
                      {DN_TYPES.find(t => t.value === debitNoteType)?.label ?? '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>NCF</span>
                    <span className="font-medium text-slate-600 font-mono">B03</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Pago</span>
                    <span className="font-medium text-slate-600">{paymentMethod || '—'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Plazo</span>
                    <span className="font-medium text-slate-600">{plazo}</span>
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
                    {saving ? 'Guardando…' : 'Emitir nota de débito'}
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
    const customerName = selected.customerId
      ? (customers.find(c => c.id === selected.customerId)?.name ?? 'Cliente')
      : 'Sin cliente';

    return (
      <div className="space-y-5">
        <div className="flex items-center gap-3 flex-wrap">
          <button onClick={() => { setSelected(null); setView('list'); }} className="text-sm text-slate-500 hover:text-slate-800 transition-colors">← Volver</button>
          <h2 className="text-xl font-semibold text-slate-800">
            Nota de débito B03 {String(selected.number).padStart(8, '0')}
          </h2>
          <Pill tone={STATUS_TONES[selected.status] ?? 'slate'}>{STATUS_LABELS[selected.status] ?? selected.status}</Pill>
          {canManage && selected.status !== 'CANCELLED' && (
            <Button variant="ghost" size="sm" className="ml-auto text-rose-600 hover:text-rose-700"
              onClick={() => handleCancel(selected.id)}>
              Cancelar nota
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 space-y-5">
            <SoftCard className="space-y-3">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Cliente</p>
                  <p className="font-semibold text-slate-800">{customerName}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Fecha</p>
                  <p className="font-semibold text-slate-800">{selected.date ? new Date(selected.date).toLocaleDateString('es-DO') : '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Tipo DGII</p>
                  <p className="font-semibold text-slate-800">{DN_TYPES.find(t => t.value === selected.debitNoteType)?.label ?? selected.debitNoteType ?? '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">NCF</p>
                  <p className="font-semibold text-slate-800 font-mono">{selected.ncfType ?? 'B03'} {String(selected.number).padStart(8, '0')}</p>
                </div>
                {selected.paymentMethod && (
                  <div>
                    <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Método de pago</p>
                    <p className="font-semibold text-slate-800">{selected.paymentMethod}</p>
                  </div>
                )}
                {selected.plazo && (
                  <div>
                    <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Plazo</p>
                    <p className="font-semibold text-slate-800">{selected.plazo === 'Contado' ? 'Contado' : `${selected.plazo} días`}</p>
                  </div>
                )}
              </div>
              {selected.notes && (
                <div className="border-t border-slate-100 pt-3">
                  <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Razón / Notas</p>
                  <p className="text-sm text-slate-600">{selected.notes}</p>
                </div>
              )}
            </SoftCard>

            <SoftCard>
              <TableShell>
                <thead className={theadClass}><tr>
                  <th className={thClass}>Descripción</th>
                  <th className={thClass}>Ref.</th>
                  <th className={thNum}>Cant.</th>
                  <th className={thNum}>Precio</th>
                  <th className={thNum}>Desc %</th>
                  <th className={thNum}>ITBIS %</th>
                  <th className={thNum}>Total</th>
                </tr></thead>
                <tbody>
                  {selected.items.map((item) => (
                    <tr key={item.id} className={trClass}>
                      <td className={tdClass}>{item.description}</td>
                      <td className={`${tdClass} text-slate-400 text-xs`}>{item.reference ?? '—'}</td>
                      <td className={tdNum}>{item.quantity}</td>
                      <td className={tdNum}>{money(item.unitPrice)}</td>
                      <td className={tdNum}>{item.discountPct}%</td>
                      <td className={tdNum}>{item.taxRate}%</td>
                      <td className={tdNum}>{money(item.total)}</td>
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
                  <span>Subtotal</span>
                  <span>{money(selected.subtotal)}</span>
                </div>
                {parseFloat(selected.discount) > 0 && (
                  <div className="flex justify-between text-slate-500">
                    <span>Descuento</span>
                    <span className="text-emerald-600">−{money(selected.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>ITBIS</span>
                  <span>{money(selected.tax)}</span>
                </div>
                <div className="flex justify-between font-semibold text-slate-900 border-t border-slate-200 pt-2 text-base">
                  <span>Total</span>
                  <span className="text-blue-700">{money(selected.total)}</span>
                </div>
                <div className="flex justify-between text-slate-600 pt-1 border-t border-slate-100">
                  <span>Monto pendiente</span>
                  <span className={parseFloat(selected.pendingAmount) > 0 ? 'text-amber-600 font-semibold' : 'text-slate-400'}>
                    {money(selected.pendingAmount)}
                  </span>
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
