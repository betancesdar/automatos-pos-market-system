'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, SectionHeader, Button, Field, inputClass, EmptyState,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass, Pill,
} from '../ui';

// ── Types ──────────────────────────────────────────────────────────────────────
interface Customer { id: string; name: string; rnc?: string | null; phone?: string | null }
interface BankAccount { id: string; name: string }
interface PendingInvoice { id: string; invoiceNumber: string; total: string; balance: string; date: string }

interface Line {
  description: string; quantity: string; unitPrice: string;
  discountPct: string; taxRate: string; reference: string;
}
interface Refund { date: string; bankAccountId: string; amount: string; observations: string }
interface Application { creditSaleId: string; amount: string }

interface KpiData { total: number; pending: number; applied: number; pendingAmount: number }

interface SavedSCN {
  id: string; number: number; status: string; date: string; notes?: string | null;
  total: string; subtotal: string; discount: string; tax: string; pendingAmount: string;
  ncfType?: string | null; creditNoteType?: string | null;
  customer?: { id: string; name: string; rnc?: string | null } | null;
  items: { id: string; description: string; quantity: string; unitPrice: string; discountPct: string; taxRate: string; reference?: string | null; total: string }[];
  refunds: { id: string; date: string; amount: string; observations?: string | null; bankAccount?: { id: string; name: string } | null }[];
  applications: { id: string; amount: string; creditSale: { id: string; invoiceNumber: string; total: string; balance: string } }[];
}

const money = (n: string | number) =>
  `RD$${parseFloat(String(n ?? 0)).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;

const TAX_OPTIONS = [
  { value: '0', label: 'Sin ITBIS' },
  { value: '18', label: 'ITBIS 18%' },
  { value: '16', label: 'ITBIS 16%' },
];

const NCF_TYPES = [
  { value: '', label: '— Sin NCF —' },
  { value: 'CONSUMIDOR_FINAL', label: 'B02 — Consumidor final' },
  { value: 'CREDITO_FISCAL', label: 'B01 — Crédito fiscal' },
  { value: 'GUBERNAMENTAL', label: 'B15 — Gubernamental' },
];

const CN_TYPES = [
  { value: 'DEVOLUCION', label: 'Devolución de producto' },
  { value: 'DESCUENTO', label: 'Descuento posterior' },
  { value: 'AJUSTE', label: 'Ajuste de precio' },
  { value: 'ERROR_FACTURACION', label: 'Error de facturación' },
  { value: 'OTRO', label: 'Otro motivo' },
];

const STATUS_TONES: Record<string, 'emerald' | 'amber' | 'rose' | 'slate'> = {
  ISSUED: 'emerald', PENDING: 'amber', APPLIED: 'slate', CANCELLED: 'rose',
};
const STATUS_LABELS: Record<string, string> = {
  ISSUED: 'Emitida', PENDING: 'Pendiente', APPLIED: 'Aplicada', CANCELLED: 'Cancelada',
};

const emptyLine = (): Line => ({ description: '', quantity: '1', unitPrice: '0', discountPct: '0', taxRate: '18', reference: '' });
const emptyRefund = (): Refund => ({ date: new Date().toISOString().slice(0, 10), bankAccountId: '', amount: '', observations: '' });
const emptyApp = (): Application => ({ creditSaleId: '', amount: '' });

const lineTotal = (l: Line) => {
  const base = (parseFloat(l.unitPrice) || 0) * (parseFloat(l.quantity) || 1);
  const disc = base * (parseFloat(l.discountPct) || 0) / 100;
  const tax = (base - disc) * (parseFloat(l.taxRate) || 0) / 100;
  return base - disc + tax;
};

type View = 'list' | 'new' | 'detail';

export function SalesCreditNotesPanel({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const [view, setView] = useState<View>('list');
  const [items, setItems] = useState<SavedSCN[]>([]);
  const [selected, setSelected] = useState<SavedSCN | null>(null);
  const [kpis, setKpis] = useState<KpiData>({ total: 0, pending: 0, applied: 0, pendingAmount: 0 });
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [pendingInvoices, setPendingInvoices] = useState<PendingInvoice[]>([]);
  const [nextNum, setNextNum] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Form state
  const [customerId, setCustomerId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [ncfType, setNcfType] = useState('');
  const [creditNoteType, setCreditNoteType] = useState('DEVOLUCION');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);

  const loadList = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const [data, kpiData] = await Promise.all([
        apiFetch<SavedSCN[]>('/credit-notes', tenantId),
        apiFetch<KpiData>('/credit-notes/kpis', tenantId),
      ]);
      setItems(Array.isArray(data) ? data : []);
      if (kpiData) setKpis(kpiData);
    } catch { setItems([]); }
    setLoading(false);
  }, [tenantId]);

  const loadMeta = useCallback(async () => {
    if (!tenantId) return;
    try {
      const [cust, bks, num] = await Promise.all([
        apiFetch<Customer[]>('/customers', tenantId),
        apiFetch<BankAccount[]>('/banks', tenantId),
        apiFetch<{ next: number }>('/credit-notes/next-number', tenantId),
      ]);
      setCustomers(Array.isArray(cust) ? cust : []);
      setBanks(Array.isArray(bks) ? bks : []);
      setNextNum(num?.next ?? null);
    } catch { /* ignore */ }
  }, [tenantId]);

  const loadPendingInvoices = useCallback(async (cid: string) => {
    if (!tenantId || !cid) { setPendingInvoices([]); return; }
    try {
      const inv = await apiFetch<PendingInvoice[]>(`/credit-notes/pending-invoices?customerId=${cid}`, tenantId);
      setPendingInvoices(Array.isArray(inv) ? inv : []);
    } catch { setPendingInvoices([]); }
  }, [tenantId]);

  useEffect(() => { loadList(); }, [loadList]);

  const openNew = async () => {
    try {
      await loadMeta();
    } catch { /* ignore */ }
    setCustomerId(''); setDate(new Date().toISOString().slice(0, 10));
    setNcfType(''); setCreditNoteType('DEVOLUCION'); setNotes(''); setReason('');
    setLines([emptyLine()]); setRefunds([]); setApplications([]); setError('');
    setPendingInvoices([]);
    setView('new');
  };

  const handleCustomerChange = (cid: string) => {
    setCustomerId(cid);
    setApplications([]);
    loadPendingInvoices(cid);
  };

  const selectedCustomer = customers.find((c) => c.id === customerId);

  const handleSave = async () => {
    setError('');
    const validLines = lines.filter((l) => l.description.trim() && parseFloat(l.unitPrice) > 0);
    if (validLines.length === 0) { setError('Agrega al menos una línea con descripción y precio'); return; }
    setSaving(true);
    try {
      await apiFetch('/credit-notes', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          tenantId,
          customerId: customerId || null,
          date, notes: notes || null, reason: reason || null,
          ncfType: ncfType || null,
          creditNoteType,
          items: validLines.map((l) => ({
            description: l.description.trim(),
            quantity: parseFloat(l.quantity) || 1,
            unitPrice: parseFloat(l.unitPrice),
            discountPct: parseFloat(l.discountPct) || 0,
            taxRate: parseFloat(l.taxRate) || 0,
            reference: l.reference || null,
          })),
          refunds: refunds.filter((r) => parseFloat(r.amount) > 0).map((r) => ({
            date: r.date, bankAccountId: r.bankAccountId || null,
            amount: parseFloat(r.amount), observations: r.observations || null,
          })),
          applications: applications.filter((a) => a.creditSaleId && parseFloat(a.amount) > 0).map((a) => ({
            creditSaleId: a.creditSaleId, amount: parseFloat(a.amount),
          })),
        }),
      });
      await loadList();
      setView('list');
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Error al guardar'); }
    setSaving(false);
  };

  const handleCancel = async (id: string) => {
    if (!confirm('¿Cancelar esta nota de crédito? Esta acción no se puede deshacer.')) return;
    try {
      await apiFetch(`/credit-notes/${id}/cancel`, tenantId, { method: 'PATCH', body: JSON.stringify({ tenantId }) });
      await loadList();
      setView('list');
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Error al cancelar'); }
  };

  const updateLine = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, idx) => idx === i ? { ...l, ...p } : l));
  const updateRefund = (i: number, p: Partial<Refund>) => setRefunds((rs) => rs.map((r, idx) => idx === i ? { ...r, ...p } : r));
  const updateApp = (i: number, p: Partial<Application>) => setApplications((as) => as.map((a, idx) => idx === i ? { ...a, ...p } : a));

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
          title="Notas de crédito"
          description="Ajustes, devoluciones y descuentos posteriores sobre facturas a clientes"
          actions={canManage && <Button variant="primary" size="sm" onClick={openNew}>+ Nueva nota de crédito</Button>}
        />
        <KpiStrip />
        <SoftCard>
          {loading
            ? <p className="p-8 text-center text-sm text-slate-400">Cargando…</p>
            : items.length === 0
              ? <EmptyState icon="🧾" title="Sin notas de crédito" hint="Registra la primera nota de crédito a cliente." />
              : (
                <TableShell>
                  <thead className={theadClass}><tr>
                    <th className={thClass}>No.</th>
                    <th className={thClass}>Cliente</th>
                    <th className={thClass}>Tipo</th>
                    <th className={thClass}>Fecha</th>
                    <th className={thClass}>Estado</th>
                    <th className={thNum}>Pendiente</th>
                    <th className={thNum}>Total</th>
                  </tr></thead>
                  <tbody>
                    {items.map((n) => (
                      <tr key={n.id} className={trClass} onClick={() => { setSelected(n); setView('detail'); }}>
                        <td className={`${tdClass} font-mono font-semibold text-slate-700`}>NC-{String(n.number).padStart(6, '0')}</td>
                        <td className={tdClass}>{n.customer?.name ?? <span className="text-slate-400">Sin cliente</span>}</td>
                        <td className={tdClass}>
                          <span className="text-xs text-slate-500">
                            {CN_TYPES.find((t) => t.value === n.creditNoteType)?.label ?? n.creditNoteType ?? '—'}
                          </span>
                        </td>
                        <td className={tdClass}>{new Date(n.date).toLocaleDateString('es-DO')}</td>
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
        <div className="flex items-center gap-3">
          <button onClick={() => setView('list')} className="text-sm text-slate-500 hover:text-slate-800 transition-colors">← Volver</button>
          <h2 className="text-xl font-semibold text-slate-800">Nueva nota de crédito</h2>
          {nextNum !== null && (
            <span className="ml-auto text-sm font-mono font-semibold bg-slate-100 text-slate-600 px-3 py-1 rounded-lg">
              NC-{String(nextNum).padStart(6, '0')}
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
                <Field label="Cliente">
                  <select value={customerId} onChange={(e) => handleCustomerChange(e.target.value)} className={inputClass}>
                    <option value="">— Sin cliente —</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.rnc ? ` (${c.rnc})` : ''}</option>)}
                  </select>
                </Field>
                <Field label="Fecha *">
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
                </Field>
              </div>
              {selectedCustomer && (
                <div className="flex gap-6 text-xs text-slate-500 border-t border-slate-100 pt-3">
                  {selectedCustomer.rnc && <span>RNC/Cédula: <strong className="text-slate-700">{selectedCustomer.rnc}</strong></span>}
                  {selectedCustomer.phone && <span>Tel: <strong className="text-slate-700">{selectedCustomer.phone}</strong></span>}
                </div>
              )}
            </SoftCard>

            {/* Line items */}
            <SoftCard className="space-y-3">
              <p className="text-sm font-semibold text-slate-700">Conceptos de la nota</p>
              <div className="overflow-x-auto -mx-4 px-4">
                <table className="w-full text-sm min-w-[700px]">
                  <thead>
                    <tr className="border-b border-slate-200">
                      {['Descripción', 'Cant.', 'Precio unit.', 'Desc %', 'ITBIS', 'Ref.'].map((h) => (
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
                            placeholder="Concepto o producto" className={`${inputClass} w-full`} />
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

            {/* Cash refunds */}
            <SoftCard className="space-y-3">
              <p className="text-sm font-semibold text-slate-700">Devolución en efectivo / transferencia</p>
              <p className="text-xs text-slate-400">Si el cliente recibirá dinero de vuelta, regístralo aquí.</p>
              {refunds.length > 0 && (
                <div className="overflow-x-auto -mx-4 px-4">
                  <table className="w-full text-sm min-w-[500px]">
                    <thead>
                      <tr className="border-b border-slate-200">
                        {['Fecha', 'Cuenta bancaria', 'Monto', 'Observaciones'].map((h) => (
                          <th key={h} className="px-2 py-2 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">{h}</th>
                        ))}
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {refunds.map((r, i) => (
                        <tr key={i} className="border-b border-slate-100">
                          <td className="px-2 py-1.5">
                            <input type="date" value={r.date} onChange={(e) => updateRefund(i, { date: e.target.value })} className={`${inputClass} w-36`} />
                          </td>
                          <td className="px-2 py-1.5">
                            <select value={r.bankAccountId} onChange={(e) => updateRefund(i, { bankAccountId: e.target.value })} className={`${inputClass} w-36`}>
                              <option value="">— Sin cuenta —</option>
                              {banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <input type="number" min="0" step="0.01" placeholder="0.00" value={r.amount}
                              onChange={(e) => updateRefund(i, { amount: e.target.value })} className={`${inputClass} w-28`} />
                          </td>
                          <td className="px-2 py-1.5">
                            <input value={r.observations} onChange={(e) => updateRefund(i, { observations: e.target.value })}
                              className={`${inputClass} w-36`} placeholder="Referencia" />
                          </td>
                          <td className="px-2 py-1.5">
                            <button onClick={() => setRefunds((rs) => rs.filter((_, j) => j !== i))}
                              className="text-slate-300 hover:text-rose-500 text-xl leading-none">×</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <button onClick={() => setRefunds((rs) => [...rs, emptyRefund()])}
                className="text-sm text-teal-600 hover:text-teal-700 font-medium transition-colors">
                + Agregar devolución
              </button>
            </SoftCard>

            {/* Apply to pending invoices */}
            <SoftCard className="space-y-3">
              <p className="text-sm font-semibold text-slate-700">Aplicar a facturas pendientes del cliente</p>
              {!customerId
                ? <p className="text-xs text-slate-400">Selecciona un cliente para ver sus facturas pendientes.</p>
                : (
                  <>
                    {applications.length > 0 && (
                      <div className="overflow-x-auto -mx-4 px-4">
                        <table className="w-full text-sm min-w-[500px]">
                          <thead>
                            <tr className="border-b border-slate-200">
                              {['Factura', 'Total factura', 'Balance', 'Monto a aplicar'].map((h) => (
                                <th key={h} className="px-2 py-2 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">{h}</th>
                              ))}
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {applications.map((a, i) => {
                              const inv = pendingInvoices.find((p) => p.id === a.creditSaleId);
                              return (
                                <tr key={i} className="border-b border-slate-100">
                                  <td className="px-2 py-1.5">
                                    <select value={a.creditSaleId} onChange={(e) => updateApp(i, { creditSaleId: e.target.value })} className={`${inputClass} w-40`}>
                                      <option value="">Buscar factura…</option>
                                      {pendingInvoices.map((p) => <option key={p.id} value={p.id}>{p.invoiceNumber}</option>)}
                                    </select>
                                  </td>
                                  <td className="px-2 py-1.5 text-slate-600 text-sm">{inv ? money(inv.total) : '—'}</td>
                                  <td className="px-2 py-1.5 text-slate-600 text-sm">{inv ? money(inv.balance) : '—'}</td>
                                  <td className="px-2 py-1.5">
                                    <input type="number" min="0" step="0.01" placeholder="0.00" value={a.amount}
                                      onChange={(e) => updateApp(i, { amount: e.target.value })} className={`${inputClass} w-28`} />
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <button onClick={() => setApplications((as) => as.filter((_, j) => j !== i))}
                                      className="text-slate-300 hover:text-rose-500 text-xl leading-none">×</button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <button onClick={() => setApplications((as) => [...as, emptyApp()])}
                      className="text-sm text-teal-600 hover:text-teal-700 font-medium transition-colors">
                      + Aplicar a factura
                    </button>
                    {pendingInvoices.length === 0 && (
                      <p className="text-xs text-slate-400">Este cliente no tiene facturas pendientes de cobro.</p>
                    )}
                  </>
                )}
            </SoftCard>
          </div>

          {/* Right column — 1/3 width — sticky summary sidebar */}
          <div className="space-y-5">
            {/* Totals card */}
            <SoftCard className="space-y-3 sticky top-4">
              <p className="text-sm font-semibold text-slate-700">Resumen</p>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between text-slate-500">
                  <span>Subtotal</span>
                  <span className="font-medium text-slate-700">{money(subtotalAmt)}</span>
                </div>
                {discountAmt > 0 && (
                  <div className="flex justify-between text-slate-500">
                    <span>Descuento</span>
                    <span className="font-medium text-rose-600">− {money(discountAmt)}</span>
                  </div>
                )}
                {taxAmt > 0 && (
                  <div className="flex justify-between text-slate-500">
                    <span>ITBIS</span>
                    <span className="font-medium text-slate-700">{money(taxAmt)}</span>
                  </div>
                )}
                <div className="flex justify-between font-semibold text-slate-900 text-base pt-2 border-t border-slate-200">
                  <span>Total nota</span>
                  <span className="text-teal-700">{money(grandTotal)}</span>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-3 space-y-3">
                {/* NCF type */}
                <Field label="Tipo NCF">
                  <select value={ncfType} onChange={(e) => setNcfType(e.target.value)} className={inputClass}>
                    {NCF_TYPES.map((n) => <option key={n.value} value={n.value}>{n.label}</option>)}
                  </select>
                </Field>

                {/* Credit note type */}
                <Field label="Motivo">
                  <select value={creditNoteType} onChange={(e) => setCreditNoteType(e.target.value)} className={inputClass}>
                    {CN_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </Field>

                {/* Free-text reason */}
                <Field label="Descripción motivo">
                  <input type="text" value={reason} onChange={(e) => setReason(e.target.value)}
                    placeholder="Detalles del ajuste o devolución" className={inputClass} />
                </Field>

                {/* Notes */}
                <Field label="Notas internas">
                  <textarea value={notes} onChange={(e) => setNotes(e.target.value)}
                    rows={2} placeholder="Visible solo internamente" className={`${inputClass} resize-none`} />
                </Field>
              </div>

              <div className="flex flex-col gap-2 pt-2">
                <Button variant="primary" onClick={handleSave} disabled={saving} className="w-full justify-center">
                  {saving ? 'Guardando…' : 'Guardar nota de crédito'}
                </Button>
                <Button variant="ghost" onClick={() => setView('list')} className="w-full justify-center">
                  Cancelar
                </Button>
              </div>
            </SoftCard>
          </div>
        </div>
      </div>
    );
  }

  // ── Detail view ────────────────────────────────────────────────────────────────
  if (view === 'detail' && selected) {
    const cnTypeLabel = CN_TYPES.find((t) => t.value === selected.creditNoteType)?.label ?? selected.creditNoteType ?? '—';
    const ncfLabel = NCF_TYPES.find((n) => n.value === selected.ncfType)?.label ?? selected.ncfType ?? '—';

    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={() => setView('list')} className="text-sm text-slate-500 hover:text-slate-800 transition-colors">← Volver</button>
            <h2 className="text-xl font-semibold text-slate-800 font-mono">NC-{String(selected.number).padStart(6, '0')}</h2>
            <Pill tone={STATUS_TONES[selected.status] ?? 'slate'}>{STATUS_LABELS[selected.status] ?? selected.status}</Pill>
          </div>
          {canManage && selected.status === 'ISSUED' && (
            <Button variant="danger" size="sm" onClick={() => handleCancel(selected.id)}>Cancelar nota</Button>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">⚠ {error}</div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Main detail — 2/3 */}
          <div className="lg:col-span-2 space-y-5">
            {/* Header info */}
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {[
                { label: 'Cliente', value: selected.customer?.name ?? '—' },
                { label: 'RNC/Cédula', value: selected.customer?.rnc ?? '—' },
                { label: 'Fecha', value: new Date(selected.date).toLocaleDateString('es-DO') },
                { label: 'Motivo', value: cnTypeLabel },
                { label: 'NCF', value: ncfLabel },
              ].map((c) => (
                <SoftCard key={c.label} className="p-3">
                  <p className="text-xs text-slate-400 uppercase tracking-wide">{c.label}</p>
                  <p className="text-sm font-medium text-slate-800 mt-1">{c.value}</p>
                </SoftCard>
              ))}
            </div>

            {/* Line items */}
            <SoftCard>
              <p className="text-sm font-semibold text-slate-700 px-4 pt-4 pb-2">Conceptos</p>
              <TableShell>
                <thead className={theadClass}><tr>
                  <th className={thClass}>Descripción</th>
                  <th className={thClass}>Cant.</th>
                  <th className={thNum}>Precio</th>
                  <th className={thClass}>Desc %</th>
                  <th className={thClass}>ITBIS</th>
                  <th className={thNum}>Total</th>
                </tr></thead>
                <tbody>
                  {selected.items.map((l) => (
                    <tr key={l.id} className={trClass}>
                      <td className={tdClass}>{l.description}{l.reference && <span className="ml-2 text-xs text-slate-400">Ref: {l.reference}</span>}</td>
                      <td className={tdClass}>{l.quantity}</td>
                      <td className={tdNum}>{money(l.unitPrice)}</td>
                      <td className={tdClass}>{parseFloat(l.discountPct) > 0 ? `${l.discountPct}%` : '—'}</td>
                      <td className={tdClass}>{parseFloat(l.taxRate) > 0 ? `${l.taxRate}%` : '—'}</td>
                      <td className={tdNum}>{money(l.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            </SoftCard>

            {/* Refunds */}
            {selected.refunds.length > 0 && (
              <SoftCard>
                <p className="text-sm font-semibold text-slate-700 px-4 pt-4 pb-2">Devoluciones</p>
                <TableShell>
                  <thead className={theadClass}><tr>
                    <th className={thClass}>Fecha</th>
                    <th className={thClass}>Cuenta</th>
                    <th className={thClass}>Observaciones</th>
                    <th className={thNum}>Monto</th>
                  </tr></thead>
                  <tbody>
                    {selected.refunds.map((r) => (
                      <tr key={r.id} className={trClass}>
                        <td className={tdClass}>{new Date(r.date).toLocaleDateString('es-DO')}</td>
                        <td className={tdClass}>{r.bankAccount?.name ?? '—'}</td>
                        <td className={tdClass}>{r.observations ?? '—'}</td>
                        <td className={tdNum}>{money(r.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </TableShell>
              </SoftCard>
            )}

            {/* Applications */}
            {selected.applications.length > 0 && (
              <SoftCard>
                <p className="text-sm font-semibold text-slate-700 px-4 pt-4 pb-2">Aplicado a facturas</p>
                <TableShell>
                  <thead className={theadClass}><tr>
                    <th className={thClass}>Factura</th>
                    <th className={thNum}>Total factura</th>
                    <th className={thNum}>Monto aplicado</th>
                  </tr></thead>
                  <tbody>
                    {selected.applications.map((a) => (
                      <tr key={a.id} className={trClass}>
                        <td className={`${tdClass} font-mono`}>{a.creditSale.invoiceNumber}</td>
                        <td className={tdNum}>{money(a.creditSale.total)}</td>
                        <td className={tdNum}>{money(a.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </TableShell>
              </SoftCard>
            )}
          </div>

          {/* Right sidebar — totals + notes */}
          <div className="space-y-5">
            <SoftCard className="space-y-3 p-5">
              <p className="text-sm font-semibold text-slate-700">Totales</p>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between text-slate-500">
                  <span>Subtotal</span><span className="font-medium text-slate-700">{money(selected.subtotal)}</span>
                </div>
                {parseFloat(selected.discount) > 0 && (
                  <div className="flex justify-between text-slate-500">
                    <span>Descuento</span><span className="font-medium text-rose-600">− {money(selected.discount)}</span>
                  </div>
                )}
                {parseFloat(selected.tax) > 0 && (
                  <div className="flex justify-between text-slate-500">
                    <span>ITBIS</span><span className="font-medium text-slate-700">{money(selected.tax)}</span>
                  </div>
                )}
                <div className="flex justify-between font-semibold text-slate-900 text-base pt-2 border-t border-slate-200">
                  <span>Total</span><span className="text-teal-700">{money(selected.total)}</span>
                </div>
                <div className="flex justify-between text-sm pt-1">
                  <span className="text-slate-500">Pendiente</span>
                  <span className={`font-semibold ${parseFloat(selected.pendingAmount) > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                    {money(selected.pendingAmount)}
                  </span>
                </div>
              </div>
            </SoftCard>

            {selected.notes && (
              <SoftCard className="p-4">
                <p className="text-xs text-slate-400 uppercase tracking-wide mb-1">Notas internas</p>
                <p className="text-sm text-slate-700">{selected.notes}</p>
              </SoftCard>
            )}
          </div>
        </div>
      </div>
    );
  }

  return null;
}
