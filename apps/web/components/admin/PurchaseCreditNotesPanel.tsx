'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, SectionHeader, Button, Field, inputClass, EmptyState,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass, Pill,
} from '../ui';

// ── Types ──────────────────────────────────────────────────────────────────────
interface Supplier { id: string; name: string; rnc?: string | null; phone?: string | null }
interface BankAccount { id: string; name: string }
interface PendingInvoice { id: string; invoiceNumber: string; total: string; balance: string; date: string }

interface Line { description: string; price: string; discountPct: string; taxRate: string; quantity: string; observations: string }
interface Refund { date: string; bankAccountId: string; amount: string; observations: string }
interface Application { supplierInvoiceId: string; amount: string }

interface SavedPCN {
  id: string; number: number; status: string; date: string; notes?: string | null;
  total: string; subtotal: string; discount: string; tax: string;
  supplier?: { id: string; name: string; rnc?: string | null } | null;
  lines: { id: string; description: string; price: string; discountPct: string; taxRate: string; quantity: string; observations?: string | null; total: string }[];
  refunds: { id: string; date: string; amount: string; observations?: string | null; bankAccount?: { id: string; name: string } | null }[];
  applications: { id: string; amount: string; supplierInvoice: { id: string; invoiceNumber: string; total: string; balance: string } }[];
}

const money = (n: string | number) =>
  `RD$${parseFloat(String(n ?? 0)).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;

const TAX_OPTIONS = [
  { value: '0', label: 'Sin impuesto' },
  { value: '18', label: 'ITBIS 18%' },
  { value: '10', label: 'ISR 10%' },
  { value: '2', label: 'ISR 2%' },
];

const STATUS_TONES: Record<string, 'emerald' | 'rose' | 'slate'> = {
  ISSUED: 'emerald', APPLIED: 'slate', CANCELLED: 'rose',
};
const STATUS_LABELS: Record<string, string> = {
  ISSUED: 'Emitida', APPLIED: 'Aplicada', CANCELLED: 'Cancelada',
};

const emptyLine = (): Line => ({ description: '', price: '0', discountPct: '0', taxRate: '0', quantity: '1', observations: '' });
const emptyRefund = (): Refund => ({ date: new Date().toISOString().slice(0, 10), bankAccountId: '', amount: '', observations: '' });
const emptyApp = (): Application => ({ supplierInvoiceId: '', amount: '' });

const lineTotal = (l: Line) => {
  const base = (parseFloat(l.price) || 0) * (parseFloat(l.quantity) || 1);
  const disc = base * (parseFloat(l.discountPct) || 0) / 100;
  const tax = (base - disc) * (parseFloat(l.taxRate) || 0) / 100;
  return base - disc + tax;
};

type View = 'list' | 'new' | 'detail';

export function PurchaseCreditNotesPanel({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const [view, setView] = useState<View>('list');
  const [items, setItems] = useState<SavedPCN[]>([]);
  const [selected, setSelected] = useState<SavedPCN | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [pendingInvoices, setPendingInvoices] = useState<PendingInvoice[]>([]);
  const [nextNum, setNextNum] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Form
  const [supplierId, setSupplierId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);

  const loadList = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try { setItems((await apiFetch<SavedPCN[]>('/purchase-credit-notes', tenantId)) ?? []); }
    catch { setItems([]); }
    setLoading(false);
  }, [tenantId]);

  const loadMeta = useCallback(async () => {
    if (!tenantId) return;
    try {
      const [sups, bks, num] = await Promise.all([
        apiFetch<Supplier[]>('/purchasing/suppliers', tenantId),
        apiFetch<BankAccount[]>('/banks/accounts', tenantId),
        apiFetch<{ next: number }>('/purchase-credit-notes/next-number', tenantId),
      ]);
      setSuppliers(Array.isArray(sups) ? sups : []);
      setBanks(Array.isArray(bks) ? bks : []);
      setNextNum(num?.next ?? null);
    } catch { /* ignore */ }
  }, [tenantId]);

  const loadPendingInvoices = useCallback(async (sid: string) => {
    if (!tenantId || !sid) { setPendingInvoices([]); return; }
    try {
      const inv = await apiFetch<PendingInvoice[]>(`/purchase-credit-notes/pending-invoices?supplierId=${sid}`, tenantId);
      setPendingInvoices(Array.isArray(inv) ? inv : []);
    } catch { setPendingInvoices([]); }
  }, [tenantId]);

  useEffect(() => { loadList(); }, [loadList]);

  const openNew = () => {
    loadMeta();
    setSupplierId(''); setDate(new Date().toISOString().slice(0, 10)); setNotes('');
    setLines([emptyLine()]); setRefunds([]); setApplications([]); setError('');
    setPendingInvoices([]);
    setView('new');
  };

  const handleSupplierChange = (sid: string) => {
    setSupplierId(sid);
    setApplications([]);
    loadPendingInvoices(sid);
  };

  const selectedSupplier = suppliers.find((s) => s.id === supplierId);

  const handleSave = async () => {
    setError('');
    const validLines = lines.filter((l) => l.description.trim() && parseFloat(l.price) > 0);
    if (validLines.length === 0) { setError('Agrega al menos una línea con descripción y precio'); return; }
    setSaving(true);
    try {
      await apiFetch('/purchase-credit-notes', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          tenantId,
          supplierId: supplierId || null,
          date, notes: notes || null,
          lines: validLines.map((l) => ({
            description: l.description.trim(),
            price: parseFloat(l.price),
            discountPct: parseFloat(l.discountPct) || 0,
            taxRate: parseFloat(l.taxRate) || 0,
            quantity: parseFloat(l.quantity) || 1,
            observations: l.observations || null,
          })),
          refunds: refunds.filter((r) => parseFloat(r.amount) > 0).map((r) => ({
            date: r.date, bankAccountId: r.bankAccountId || null,
            amount: parseFloat(r.amount), observations: r.observations || null,
          })),
          applications: applications.filter((a) => a.supplierInvoiceId && parseFloat(a.amount) > 0).map((a) => ({
            supplierInvoiceId: a.supplierInvoiceId, amount: parseFloat(a.amount),
          })),
        }),
      });
      await loadList();
      setView('list');
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Error al guardar'); }
    setSaving(false);
  };

  const handleCancel = async (id: string) => {
    if (!confirm('¿Cancelar esta nota de crédito?')) return;
    try {
      await apiFetch(`/purchase-credit-notes/${id}/cancel`, tenantId, { method: 'PATCH', body: JSON.stringify({ tenantId }) });
      await loadList();
      setView('list');
    } catch (e: unknown) { setError(e instanceof Error ? e.message : 'Error al cancelar'); }
  };

  const updateLine = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, idx) => idx === i ? { ...l, ...p } : l));
  const updateRefund = (i: number, p: Partial<Refund>) => setRefunds((rs) => rs.map((r, idx) => idx === i ? { ...r, ...p } : r));
  const updateApp = (i: number, p: Partial<Application>) => setApplications((as) => as.map((a, idx) => idx === i ? { ...a, ...p } : a));

  const grandTotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const subtotalAmt = lines.reduce((s, l) => s + (parseFloat(l.price) || 0) * (parseFloat(l.quantity) || 1), 0);
  const discountAmt = lines.reduce((s, l) => s + (parseFloat(l.price) || 0) * (parseFloat(l.quantity) || 1) * (parseFloat(l.discountPct) || 0) / 100, 0);

  // ── List ───────────────────────────────────────────────────────────────────────
  if (view === 'list') {
    const issued = items.filter((i) => i.status === 'ISSUED');
    const totalIssued = issued.reduce((s, i) => s + parseFloat(i.total), 0);

    return (
      <div className="space-y-5">
        <SectionHeader
          title="Notas de crédito a proveedores"
          description="Registra devoluciones y ajustes que el proveedor te concede"
          actions={canManage && <Button variant="primary" size="sm" onClick={openNew}>+ Nueva nota de crédito</Button>}
        />
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Total emitidas', value: money(totalIssued), color: 'text-emerald-600' },
            { label: 'Emitidas', value: issued.length, color: 'text-slate-700' },
            { label: 'Canceladas', value: items.filter((i) => i.status === 'CANCELLED').length, color: 'text-slate-400' },
          ].map((s) => (
            <SoftCard key={s.label} className="p-4">
              <p className="text-xs text-slate-500">{s.label}</p>
              <p className={`text-2xl font-semibold mt-1 ${s.color}`}>{s.value}</p>
            </SoftCard>
          ))}
        </div>
        <SoftCard>
          {loading ? <p className="p-6 text-center text-sm text-slate-400">Cargando…</p>
            : items.length === 0
              ? <EmptyState icon="📋" title="Sin notas de crédito" hint="Registra la primera nota de crédito a proveedor." />
              : (
                <TableShell>
                  <thead className={theadClass}><tr>
                    <th className={thClass}>No.</th>
                    <th className={thClass}>Proveedor</th>
                    <th className={thClass}>Fecha</th>
                    <th className={thClass}>Estado</th>
                    <th className={thNum}>Total</th>
                  </tr></thead>
                  <tbody>
                    {items.map((n) => (
                      <tr key={n.id} className={trClass} onClick={() => { setSelected(n); setView('detail'); }}>
                        <td className={tdClass}>NC-{String(n.number).padStart(6, '0')}</td>
                        <td className={tdClass}>{n.supplier?.name ?? '—'}</td>
                        <td className={tdClass}>{new Date(n.date).toLocaleDateString('es-DO')}</td>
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
      <div className="space-y-5 max-w-3xl">
        <div className="flex items-center gap-3">
          <button onClick={() => setView('list')} className="text-sm text-slate-500 hover:text-slate-800">← Volver</button>
          <h2 className="text-xl font-semibold text-slate-800">Nueva nota de crédito a proveedor</h2>
          {nextNum !== null && (
            <span className="ml-auto text-sm font-mono font-semibold text-slate-600">NC-{String(nextNum).padStart(6, '0')}</span>
          )}
        </div>

        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}

        {/* Cabecera: proveedor + fecha */}
        <SoftCard className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-3">
              <Field label="Proveedor">
                <select value={supplierId} onChange={(e) => handleSupplierChange(e.target.value)} className={inputClass}>
                  <option value="">— Sin proveedor —</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.rnc ? ` (${s.rnc})` : ''}</option>)}
                </select>
              </Field>
              {selectedSupplier && (
                <div className="space-y-1 text-sm text-slate-600">
                  {selectedSupplier.rnc && <p><span className="text-slate-400">RNC/Cédula:</span> {selectedSupplier.rnc}</p>}
                  {selectedSupplier.phone && <p><span className="text-slate-400">Teléfono:</span> {selectedSupplier.phone}</p>}
                </div>
              )}
            </div>
            <div className="space-y-3">
              <Field label="Fecha *">
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
              </Field>
              <Field label="Notas">
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} placeholder="Motivo o referencia" />
              </Field>
            </div>
          </div>
          <p className="text-xs text-slate-400 text-right">Los campos marcados con * son obligatorios.</p>
        </SoftCard>

        {/* Líneas */}
        <SoftCard className="space-y-3">
          <p className="font-medium text-slate-800 text-sm">Conceptos</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-slate-200">
                {['Concepto', 'Precio', 'Desc %', 'Impuesto', 'Cantidad', 'Observaciones', 'Total'].map((h) => (
                  <th key={h} className="px-2 py-2 text-left text-xs font-semibold text-slate-600">{h}</th>
                ))}
                <th />
              </tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="px-2 py-1.5"><input value={l.description} onChange={(e) => updateLine(i, { description: e.target.value })} placeholder="Descripción" className={`${inputClass} w-36`} /></td>
                    <td className="px-2 py-1.5"><input type="number" min="0" step="0.01" value={l.price} onChange={(e) => updateLine(i, { price: e.target.value })} className={`${inputClass} w-24`} /></td>
                    <td className="px-2 py-1.5"><input type="number" min="0" max="100" step="0.1" value={l.discountPct} onChange={(e) => updateLine(i, { discountPct: e.target.value })} className={`${inputClass} w-16`} /></td>
                    <td className="px-2 py-1.5">
                      <select value={l.taxRate} onChange={(e) => updateLine(i, { taxRate: e.target.value })} className={`${inputClass} w-28`}>
                        {TAX_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-1.5"><input type="number" min="1" value={l.quantity} onChange={(e) => updateLine(i, { quantity: e.target.value })} className={`${inputClass} w-16`} /></td>
                    <td className="px-2 py-1.5"><input value={l.observations} onChange={(e) => updateLine(i, { observations: e.target.value })} className={`${inputClass} w-28`} /></td>
                    <td className="px-3 py-1.5 text-right font-medium whitespace-nowrap text-slate-700">RD${lineTotal(l).toLocaleString('es-DO', { minimumFractionDigits: 2 })}</td>
                    <td className="px-2 py-1.5">{lines.length > 1 && <button onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="text-slate-300 hover:text-rose-400 text-lg">×</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button onClick={() => setLines((ls) => [...ls, emptyLine()])} className="text-sm text-teal-600 hover:text-teal-700 font-medium">+ Agregar línea</button>
          <div className="flex justify-end pt-2 border-t border-slate-100">
            <div className="space-y-1 text-sm w-52">
              <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>{money(subtotalAmt)}</span></div>
              {discountAmt > 0 && <div className="flex justify-between text-slate-500"><span>Descuento</span><span>- {money(discountAmt)}</span></div>}
              <div className="flex justify-between font-semibold text-slate-800 pt-1 border-t border-slate-200"><span>Total</span><span>{money(grandTotal)}</span></div>
            </div>
          </div>
        </SoftCard>

        {/* Devolución de efectivo */}
        <SoftCard className="space-y-3">
          <p className="font-medium text-slate-800 text-sm">Devolución de efectivo</p>
          {refunds.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-slate-200">
                  {['Fecha', 'Cuenta bancaria', 'Monto', 'Observaciones'].map((h) => (
                    <th key={h} className="px-2 py-2 text-left text-xs font-semibold text-slate-600">{h}</th>
                  ))}
                  <th />
                </tr></thead>
                <tbody>
                  {refunds.map((r, i) => (
                    <tr key={i} className="border-b border-slate-100">
                      <td className="px-2 py-1.5"><input type="date" value={r.date} onChange={(e) => updateRefund(i, { date: e.target.value })} className={`${inputClass} w-36`} /></td>
                      <td className="px-2 py-1.5">
                        <select value={r.bankAccountId} onChange={(e) => updateRefund(i, { bankAccountId: e.target.value })} className={`${inputClass} w-36`}>
                          <option value="">— Sin cuenta —</option>
                          {banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                        </select>
                      </td>
                      <td className="px-2 py-1.5"><input type="number" min="0" step="0.01" placeholder="Monto" value={r.amount} onChange={(e) => updateRefund(i, { amount: e.target.value })} className={`${inputClass} w-24`} /></td>
                      <td className="px-2 py-1.5"><input value={r.observations} onChange={(e) => updateRefund(i, { observations: e.target.value })} className={`${inputClass} w-32`} /></td>
                      <td className="px-2 py-1.5"><button onClick={() => setRefunds((rs) => rs.filter((_, j) => j !== i))} className="text-slate-300 hover:text-rose-400 text-lg">×</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button onClick={() => setRefunds((rs) => [...rs, emptyRefund()])} className="text-sm text-teal-600 hover:text-teal-700 font-medium">+ Agregar devolución</button>
        </SoftCard>

        {/* Aplicar a facturas pendientes */}
        <SoftCard className="space-y-3">
          <p className="font-medium text-slate-800 text-sm">Aplicar a facturas pendientes</p>
          {!supplierId && <p className="text-xs text-slate-400">Selecciona un proveedor para ver sus facturas pendientes.</p>}
          {supplierId && applications.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-slate-200">
                  {['Factura', 'Total', 'Pagado', 'Por pagar', 'Monto a aplicar'].map((h) => (
                    <th key={h} className="px-2 py-2 text-left text-xs font-semibold text-slate-600">{h}</th>
                  ))}
                  <th />
                </tr></thead>
                <tbody>
                  {applications.map((a, i) => {
                    const inv = pendingInvoices.find((p) => p.id === a.supplierInvoiceId);
                    const paid = inv ? parseFloat(inv.total) - parseFloat(inv.balance) : 0;
                    return (
                      <tr key={i} className="border-b border-slate-100">
                        <td className="px-2 py-1.5">
                          <select value={a.supplierInvoiceId} onChange={(e) => updateApp(i, { supplierInvoiceId: e.target.value })} className={`${inputClass} w-36`}>
                            <option value="">Buscar…</option>
                            {pendingInvoices.map((p) => <option key={p.id} value={p.id}>{p.invoiceNumber}</option>)}
                          </select>
                        </td>
                        <td className="px-2 py-1.5 text-slate-600">{inv ? money(inv.total) : money(0)}</td>
                        <td className="px-2 py-1.5 text-slate-600">{money(paid)}</td>
                        <td className="px-2 py-1.5 text-slate-600">{inv ? money(inv.balance) : money(0)}</td>
                        <td className="px-2 py-1.5"><input type="number" min="0" step="0.01" value={a.amount} onChange={(e) => updateApp(i, { amount: e.target.value })} className={`${inputClass} w-24`} /></td>
                        <td className="px-2 py-1.5"><button onClick={() => setApplications((as) => as.filter((_, j) => j !== i))} className="text-slate-300 hover:text-rose-400 text-lg">×</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {supplierId && (
            <button onClick={() => setApplications((as) => [...as, emptyApp()])} className="text-sm text-teal-600 hover:text-teal-700 font-medium">+ Aplicar a factura</button>
          )}
        </SoftCard>

        <div className="flex justify-end gap-3 pb-6">
          <Button variant="ghost" onClick={() => setView('list')}>Cancelar</Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
        </div>
      </div>
    );
  }

  // ── Detail ─────────────────────────────────────────────────────────────────────
  if (view === 'detail' && selected) {
    return (
      <div className="space-y-5 max-w-3xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => setView('list')} className="text-sm text-slate-500 hover:text-slate-800">← Volver</button>
            <h2 className="text-xl font-semibold text-slate-800">NC-{String(selected.number).padStart(6, '0')}</h2>
            <Pill tone={STATUS_TONES[selected.status] ?? 'slate'}>{STATUS_LABELS[selected.status] ?? selected.status}</Pill>
          </div>
          {canManage && selected.status === 'ISSUED' && (
            <Button variant="danger" size="sm" onClick={() => handleCancel(selected.id)}>Cancelar nota</Button>
          )}
        </div>

        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}

        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Proveedor', value: selected.supplier?.name ?? '—' },
            { label: 'RNC/Cédula', value: selected.supplier?.rnc ?? '—' },
            { label: 'Fecha', value: new Date(selected.date).toLocaleDateString('es-DO') },
          ].map((c) => (
            <SoftCard key={c.label} className="p-4">
              <p className="text-xs text-slate-500">{c.label}</p>
              <p className="text-sm font-medium text-slate-800 mt-1">{c.value}</p>
            </SoftCard>
          ))}
        </div>

        <SoftCard>
          <TableShell>
            <thead className={theadClass}><tr>
              <th className={thClass}>Concepto</th><th className={thClass}>Desc %</th>
              <th className={thClass}>Impuesto</th><th className={thClass}>Cant.</th>
              <th className={thNum}>Total</th>
            </tr></thead>
            <tbody>
              {selected.lines.map((l) => (
                <tr key={l.id} className={trClass}>
                  <td className={tdClass}>{l.description}</td>
                  <td className={tdClass}>{parseFloat(l.discountPct) > 0 ? `${l.discountPct}%` : '—'}</td>
                  <td className={tdClass}>{parseFloat(l.taxRate) > 0 ? `${l.taxRate}%` : '—'}</td>
                  <td className={tdClass}>{l.quantity}</td>
                  <td className={tdNum}>{money(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
          <div className="flex justify-end px-4 py-3 border-t border-slate-100 gap-6 text-sm">
            <span className="text-slate-500">Subtotal <strong className="ml-2 text-slate-700">{money(selected.subtotal)}</strong></span>
            {parseFloat(selected.discount) > 0 && <span className="text-slate-500">Descuento <strong className="ml-2 text-slate-700">- {money(selected.discount)}</strong></span>}
            <span className="font-semibold text-slate-800">Total {money(selected.total)}</span>
          </div>
        </SoftCard>

        {selected.refunds.length > 0 && (
          <SoftCard>
            <p className="font-medium text-slate-800 text-sm px-4 pt-4">Devoluciones de efectivo</p>
            <TableShell>
              <thead className={theadClass}><tr>
                <th className={thClass}>Fecha</th><th className={thClass}>Cuenta</th>
                <th className={thClass}>Observaciones</th><th className={thNum}>Monto</th>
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

        {selected.applications.length > 0 && (
          <SoftCard>
            <p className="font-medium text-slate-800 text-sm px-4 pt-4">Aplicado a facturas</p>
            <TableShell>
              <thead className={theadClass}><tr>
                <th className={thClass}>Factura</th><th className={thNum}>Monto aplicado</th>
              </tr></thead>
              <tbody>
                {selected.applications.map((a) => (
                  <tr key={a.id} className={trClass}>
                    <td className={tdClass}>{a.supplierInvoice.invoiceNumber}</td>
                    <td className={tdNum}>{money(a.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
          </SoftCard>
        )}
      </div>
    );
  }

  return null;
}
