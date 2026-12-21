'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, SectionHeader, Button, Field, inputClass, EmptyState,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass, Pill, Drawer,
} from '../ui';

// ── Types ──────────────────────────────────────────────────────────────────────

interface Account { id: string; code: string; name: string; type: string }
interface BankAccount { id: string; name: string; type: string }
interface Supplier { id: string; name: string; rnc?: string | null }

interface ExpenseLine {
  accountId: string; description: string; amount: string;
  taxRate: string; quantity: string;
}

interface SavedLine {
  id: string; accountId: string; description?: string | null;
  amount: string; taxRate: string; quantity: string; total: string;
  account: { id: string; code: string; name: string };
}

interface SavedExpense {
  id: string; number: number; type: string; status: string;
  date: string; paymentMethod?: string | null; currency: string;
  notes?: string | null; comments?: string | null; total: string; subtotal: string; tax: string;
  supplier?: { id: string; name: string; rnc?: string | null } | null;
  bankAccount?: { id: string; name: string; type: string } | null;
  lines: SavedLine[];
}

// ── Helpers ────────────────────────────────────────────────────────────────────

const money = (n: string | number) =>
  `RD$${parseFloat(String(n ?? 0)).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;

const TAX_OPTIONS = [
  { value: '0', label: 'Ninguno' },
  { value: '18', label: 'ITBIS 18%' },
  { value: '10', label: 'ISR retención 10%' },
  { value: '2', label: 'ISR retención 2%' },
  { value: '0.15', label: 'ITBIS 1.5%' },
];

const PAYMENT_METHODS = [
  { value: 'EFECTIVO', label: 'Efectivo' },
  { value: 'TRANSFERENCIA', label: 'Transferencia bancaria' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'TARJETA', label: 'Tarjeta' },
  { value: 'CREDITO', label: 'A crédito' },
];

const TYPE_OPTIONS = [
  { value: 'GASTO', label: 'Gasto' },
  { value: 'PAGO_DIRECTO', label: 'Pago directo' },
  { value: 'OTRO', label: 'Otro egreso' },
];

function statusTone(s: string): 'emerald' | 'rose' | 'slate' {
  if (s === 'POSTED') return 'emerald';
  if (s === 'VOIDED') return 'rose';
  return 'slate';
}
function statusLabel(s: string) {
  if (s === 'POSTED') return 'Registrado';
  if (s === 'VOIDED') return 'Anulado';
  return 'Borrador';
}

function emptyLine(): ExpenseLine {
  return { accountId: '', description: '', amount: '0', taxRate: '0', quantity: '1' };
}

function computeLineTotal(l: ExpenseLine): number {
  const base = parseFloat(l.amount || '0') * parseFloat(l.quantity || '1');
  const tax = base * (parseFloat(l.taxRate || '0') / 100);
  return base + tax;
}

// ── Main component ─────────────────────────────────────────────────────────────

type View = 'list' | 'new' | 'detail';

export function ExpensesPanel({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const [view, setView] = useState<View>('list');
  const [expenses, setExpenses] = useState<SavedExpense[]>([]);
  const [detail, setDetail] = useState<SavedExpense | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [nextNumber, setNextNumber] = useState<number>(1);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showInfo, setShowInfo] = useState(true); // banner

  // Form state
  const [form, setForm] = useState({
    type: 'GASTO', supplierId: '', bankAccountId: '', date: new Date().toISOString().slice(0, 10),
    paymentMethod: 'EFECTIVO', currency: 'DOP', notes: '', comments: '',
  });
  const [lines, setLines] = useState<ExpenseLine[]>([emptyLine(), emptyLine()]);

  const flash = (msg: string) => { setNotice(msg); setTimeout(() => setNotice(''), 4000); };

  const expenseAccounts = accounts.filter((a) =>
    a.type === 'EXPENSE' || a.type === 'ASSET' // allow ASSET for prepaid, deposits etc.
  );

  const loadAll = useCallback(async () => {
    if (!tenantId) return;
    try {
      const qs = [dateFrom ? `from=${dateFrom}` : '', dateTo ? `to=${dateTo}` : ''].filter(Boolean).join('&');
      const [exps, accs, banks, sups, numRes] = await Promise.all([
        apiFetch<SavedExpense[]>(`/expenses${qs ? '?' + qs : ''}`, tenantId),
        apiFetch<Account[]>('/accounting/accounts', tenantId),
        apiFetch<BankAccount[]>('/banks', tenantId),
        apiFetch<Supplier[]>('/suppliers', tenantId).catch(() => [] as Supplier[]),
        apiFetch<{ number: number }>('/expenses/next-number', tenantId),
      ]);
      setExpenses(exps);
      setAccounts(accs);
      setBankAccounts(banks);
      setSuppliers(sups);
      setNextNumber(numRes.number);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error cargando datos');
    }
  }, [tenantId, dateFrom, dateTo]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const totalSubtotal = lines.reduce((s, l) => s + parseFloat(l.amount || '0') * parseFloat(l.quantity || '1'), 0);
  const totalTax = lines.reduce((s, l) => {
    const base = parseFloat(l.amount || '0') * parseFloat(l.quantity || '1');
    return s + base * (parseFloat(l.taxRate || '0') / 100);
  }, 0);
  const grandTotal = totalSubtotal + totalTax;

  const handleSave = async () => {
    const validLines = lines.filter((l) => l.accountId && parseFloat(l.amount || '0') > 0);
    if (!validLines.length) { setError('Agrega al menos una línea con cuenta y valor'); return; }
    setSaving(true); setError('');
    try {
      await apiFetch('/expenses', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          type: form.type,
          supplierId: form.supplierId || null,
          bankAccountId: form.bankAccountId || null,
          date: form.date,
          paymentMethod: form.paymentMethod || null,
          currency: form.currency,
          notes: form.notes || null,
          comments: form.comments || null,
          lines: validLines.map((l) => ({
            accountId: l.accountId,
            description: l.description || null,
            amount: parseFloat(l.amount),
            taxRate: parseFloat(l.taxRate),
            quantity: parseFloat(l.quantity),
          })),
        }),
      });
      flash(`Egreso #${nextNumber} registrado y contabilizado`);
      setView('list'); resetForm(); loadAll();
    } catch (e) { setError(e instanceof Error ? e.message : 'Error guardando'); }
    finally { setSaving(false); }
  };

  const handleVoid = async (id: string) => {
    if (!confirm('¿Anular este egreso? Se revertirá el asiento contable.')) return;
    try {
      await apiFetch(`/expenses/${id}/void`, tenantId, { method: 'PATCH', body: '{}' });
      flash('Egreso anulado'); loadAll();
      if (detail?.id === id) setView('list');
    } catch (e) { setError(e instanceof Error ? e.message : 'Error anulando'); }
  };

  const resetForm = () => {
    setForm({ type: 'GASTO', supplierId: '', bankAccountId: '', date: new Date().toISOString().slice(0, 10), paymentMethod: 'EFECTIVO', currency: 'DOP', notes: '', comments: '' });
    setLines([emptyLine(), emptyLine()]);
  };

  const setLine = (i: number, patch: Partial<ExpenseLine>) =>
    setLines((prev) => prev.map((l, j) => j === i ? { ...l, ...patch } : l));

  const filtered = expenses.filter((e) =>
    !search || e.supplier?.name?.toLowerCase().includes(search.toLowerCase()) || String(e.number).includes(search)
  );

  // ── RENDER ─────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-4">
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error} <button onClick={() => setError('')} className="ml-2 text-rose-400 hover:text-rose-600">×</button></div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">✓ {notice}</div>}

      {/* ── LIST VIEW ── */}
      {view === 'list' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-800">Pagos y egresos</h2>
              <p className="text-sm text-slate-500">Registra gastos operativos cargados directamente a cuentas contables. Cada egreso genera un asiento automático.</p>
            </div>
            {canManage && (
              <Button size="sm" onClick={() => { resetForm(); setView('new'); }}>
                + Nuevo egreso
              </Button>
            )}
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">🔍</span>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por contacto o número…"
                className="rounded-xl border border-slate-200 bg-white pl-9 pr-4 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none w-56" />
            </div>
            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm">
              <span className="text-slate-400 text-xs">Desde</span>
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="border-0 p-0 text-sm focus:outline-none bg-transparent w-32" />
              <span className="text-slate-300 mx-1">—</span>
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="border-0 p-0 text-sm focus:outline-none bg-transparent w-32" />
            </div>
            <Button variant="ghost" size="sm" onClick={loadAll}>↻</Button>
          </div>

          {/* Summary */}
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: 'Total egresos', value: money(filtered.reduce((s, e) => s + parseFloat(e.total), 0)), color: 'text-rose-600' },
              { label: 'Registrados', value: filtered.filter((e) => e.status === 'POSTED').length.toString(), color: 'text-slate-700' },
              { label: 'Anulados', value: filtered.filter((e) => e.status === 'VOIDED').length.toString(), color: 'text-slate-400' },
            ].map((s) => (
              <SoftCard key={s.label}>
                <p className="text-xs text-slate-500">{s.label}</p>
                <p className={`mt-1 text-xl font-bold tabular-nums ${s.color}`}>{s.value}</p>
              </SoftCard>
            ))}
          </div>

          {/* Table */}
          <SoftCard className="overflow-hidden p-0">
            {filtered.length === 0 ? (
              <EmptyState title="Sin egresos" hint="Registra el primer pago o gasto operativo" />
            ) : (
              <table className="w-full text-sm">
                <thead className={theadClass}>
                  <tr>
                    <th className={thClass}>No.</th>
                    <th className={thClass}>Tipo</th>
                    <th className={thClass}>Contacto</th>
                    <th className={thClass}>Cuenta bancaria</th>
                    <th className={thClass}>Fecha</th>
                    <th className={thClass}>Estado</th>
                    <th className={thNum}>Total</th>
                    <th className="w-16" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((exp) => (
                    <tr key={exp.id} className={trClass}>
                      <td className={tdClass}>
                        <button onClick={() => { setDetail(exp); setView('detail'); }}
                          className="font-mono font-semibold text-indigo-600 hover:text-indigo-800">
                          #{exp.number}
                        </button>
                      </td>
                      <td className={tdClass}><span className="text-slate-600">{TYPE_OPTIONS.find((t) => t.value === exp.type)?.label ?? exp.type}</span></td>
                      <td className={tdClass}>
                        {exp.supplier ? (
                          <div><p className="font-medium text-slate-700">{exp.supplier.name}</p>{exp.supplier.rnc && <p className="text-xs text-slate-400">{exp.supplier.rnc}</p>}</div>
                        ) : <span className="text-slate-400">—</span>}
                      </td>
                      <td className={tdClass}>{exp.bankAccount ? <span className="text-slate-600">{exp.bankAccount.name}</span> : <span className="text-slate-400">—</span>}</td>
                      <td className={`${tdClass} whitespace-nowrap text-slate-400`}>{new Date(exp.date).toLocaleDateString('es-DO')}</td>
                      <td className={tdClass}><Pill tone={statusTone(exp.status)}>{statusLabel(exp.status)}</Pill></td>
                      <td className={`${tdNum} font-semibold tabular-nums text-rose-600`}>{money(exp.total)}</td>
                      <td className="px-3">
                        <div className="flex items-center gap-1">
                          <button onClick={() => { setDetail(exp); setView('detail'); }}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 transition-colors" title="Ver detalle">
                            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </SoftCard>
        </div>
      )}

      {/* ── NEW EXPENSE FORM ── */}
      {view === 'new' && (
        <div className="space-y-4 max-w-4xl">
          {/* Header */}
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-slate-800">Nuevo egreso</h2>
              <p className="text-sm text-slate-500">Los comprobantes de egresos respaldan los gastos o salidas de dinero de tu empresa.</p>
            </div>
            <button onClick={() => { setView('list'); setError(''); }} className="text-sm text-slate-400 hover:text-slate-600">← Cancelar</button>
          </div>

          {/* Info banner */}
          {showInfo && (
            <div className="flex items-start gap-3 rounded-2xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-700">
              <span className="mt-0.5 text-indigo-400">ℹ</span>
              <p className="flex-1">Para <strong>trasladar dinero</strong> entre tus <strong>cuentas bancarias</strong>, usa la opción de <button className="underline font-medium">Transferencias bancarias</button> en la pestaña Bancos.</p>
              <button onClick={() => setShowInfo(false)} className="text-indigo-300 hover:text-indigo-500 ml-2">×</button>
            </div>
          )}

          {/* General info card */}
          <SoftCard className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-700">Información general del pago</h3>
                <p className="text-xs text-slate-400">Indica los detalles generales asociados a este egreso</p>
              </div>
              <div className="flex items-center gap-3">
                <select value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm focus:border-indigo-400 focus:outline-none">
                  {TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
                  <span className="text-xs font-medium text-slate-500">No.</span>
                  <span className="font-mono font-semibold text-slate-700">{nextNumber}</span>
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Contacto (proveedor)">
                <select value={form.supplierId} onChange={(e) => setForm((f) => ({ ...f, supplierId: e.target.value }))} className={inputClass}>
                  <option value="">Sin contacto</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.rnc ? ` — ${s.rnc}` : ''}</option>)}
                </select>
              </Field>
              <Field label="Cuenta bancaria *">
                <select value={form.bankAccountId} onChange={(e) => setForm((f) => ({ ...f, bankAccountId: e.target.value }))} className={inputClass}>
                  <option value="">A crédito / Sin banco</option>
                  {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </Field>
              <Field label="Fecha *">
                <input type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} className={inputClass} />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Forma de pago *">
                <select value={form.paymentMethod} onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))} className={inputClass}>
                  {PAYMENT_METHODS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
              <Field label="Moneda">
                <select value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))} className={inputClass}>
                  <option value="DOP">DOP</option>
                  <option value="USD">USD</option>
                </select>
              </Field>
              <Field label="Nota de egreso">
                <input value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Descripción breve" className={inputClass} />
              </Field>
            </div>

            <p className="text-xs text-slate-400">Los campos marcados con * son obligatorios.</p>
          </SoftCard>

          {/* Expense lines */}
          <SoftCard className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-700">Cuentas contables</h3>
              <p className="text-xs text-slate-400">Selecciona a qué cuentas contables pertenece este egreso.</p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100">
                    <th className="pb-2 pr-3 text-left text-xs font-semibold text-slate-500 min-w-[220px]">Concepto</th>
                    <th className="pb-2 pr-3 text-left text-xs font-semibold text-slate-500 w-28">Valor</th>
                    <th className="pb-2 pr-3 text-left text-xs font-semibold text-slate-500 w-36">Impuesto</th>
                    <th className="pb-2 pr-3 text-left text-xs font-semibold text-slate-500 w-20">Cantidad</th>
                    <th className="pb-2 pr-3 text-left text-xs font-semibold text-slate-500 w-32">Observaciones</th>
                    <th className="pb-2 text-right text-xs font-semibold text-slate-500 w-28">Total</th>
                    <th className="pb-2 w-8" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {lines.map((line, i) => {
                    const lineTotal = computeLineTotal(line);
                    return (
                      <tr key={i} className="group">
                        <td className="py-2 pr-3">
                          <select value={line.accountId}
                            onChange={(e) => setLine(i, { accountId: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-indigo-400 focus:outline-none">
                            <option value="">Seleccionar</option>
                            {expenseAccounts.map((a) => (
                              <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 pr-3">
                          <input type="number" step="0.01" min="0" value={line.amount}
                            onChange={(e) => setLine(i, { amount: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-indigo-400 focus:outline-none" placeholder="0" />
                        </td>
                        <td className="py-2 pr-3">
                          <select value={line.taxRate} onChange={(e) => setLine(i, { taxRate: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-indigo-400 focus:outline-none">
                            {TAX_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        </td>
                        <td className="py-2 pr-3">
                          <input type="number" step="1" min="1" value={line.quantity}
                            onChange={(e) => setLine(i, { quantity: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-indigo-400 focus:outline-none" />
                        </td>
                        <td className="py-2 pr-3">
                          <input value={line.description} onChange={(e) => setLine(i, { description: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-indigo-400 focus:outline-none" placeholder="Descripción" />
                        </td>
                        <td className="py-2 text-right">
                          <span className="tabular-nums font-medium text-slate-700">{money(lineTotal)}</span>
                        </td>
                        <td className="py-2 pl-2">
                          <button onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))}
                            className="rounded p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-500 transition-colors opacity-0 group-hover:opacity-100">
                            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <button onClick={() => setLines((prev) => [...prev, emptyLine()])}
              className="flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-800 transition-colors">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
              Agregar cuenta contable
            </button>

            {/* Retenciones (collapsible) */}
            <details className="border-t border-slate-100 pt-4">
              <summary className="cursor-pointer select-none text-sm font-semibold text-slate-700 flex items-center gap-2">
                <svg className="h-4 w-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                Retenciones sobre valores de cuentas contables
              </summary>
              <p className="mt-2 text-xs text-slate-400">Aplica retenciones únicamente a los valores registrados en Cuentas contables. Estas retenciones no afectan las facturas de compra.</p>
            </details>

            {/* Totals */}
            <div className="flex justify-end border-t border-slate-100 pt-4">
              <div className="space-y-1.5 text-sm min-w-[220px]">
                <div className="flex justify-between gap-8 text-slate-500">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{money(totalSubtotal)}</span>
                </div>
                {totalTax > 0 && (
                  <div className="flex justify-between gap-8 text-slate-500">
                    <span>Impuestos</span>
                    <span className="tabular-nums">{money(totalTax)}</span>
                  </div>
                )}
                <div className="flex justify-between gap-8 border-t border-slate-200 pt-2 text-base font-bold text-slate-800">
                  <span>Total</span>
                  <span className="tabular-nums text-rose-600">{money(grandTotal)}</span>
                </div>
              </div>
            </div>
          </SoftCard>

          {/* Comments */}
          <SoftCard className="space-y-2">
            <label className="text-sm font-semibold text-slate-700">Comentarios
              <span className="ml-2 text-xs font-normal text-slate-400">ⓘ</span>
            </label>
            <textarea value={form.comments} onChange={(e) => setForm((f) => ({ ...f, comments: e.target.value }))}
              placeholder="Escribe un comentario" rows={3}
              className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm shadow-sm focus:border-indigo-400 focus:outline-none resize-none" />
            <p className="text-xs text-slate-400">Utiliza los comentarios para agregar información importante. No son visibles en la impresión.</p>
          </SoftCard>

          {error && <p className="text-sm text-rose-600">{error}</p>}

          {/* Footer */}
          <div className="flex justify-end gap-3 pb-6">
            <Button variant="ghost" onClick={() => { setView('list'); setError(''); }}>Cancelar</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </div>
      )}

      {/* ── DETAIL VIEW ── */}
      {view === 'detail' && detail && (
        <div className="space-y-4 max-w-4xl">
          {/* Breadcrumb */}
          <div className="flex items-center gap-1.5 text-sm text-slate-400">
            <button onClick={() => { setView('list'); setDetail(null); }} className="hover:text-indigo-600 transition-colors">Pagos y egresos</button>
            <span>›</span>
            <span className="text-slate-700 font-medium">Egreso #{detail.number}</span>
          </div>

          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-800">Egreso #{detail.number}</h2>
              <p className="text-sm text-slate-500">{new Date(detail.date).toLocaleDateString('es-DO', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
            </div>
            <div className="flex items-center gap-2">
              <Pill tone={statusTone(detail.status)}>{statusLabel(detail.status)}</Pill>
              {detail.status === 'POSTED' && canManage && (
                <Button variant="ghost" size="sm" onClick={() => handleVoid(detail.id)}>Anular</Button>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <SoftCard>
              <p className="text-xs text-slate-500">Contacto</p>
              <p className="mt-1 font-semibold text-slate-700">{detail.supplier?.name ?? '—'}</p>
              {detail.supplier?.rnc && <p className="text-xs text-slate-400">{detail.supplier.rnc}</p>}
            </SoftCard>
            <SoftCard>
              <p className="text-xs text-slate-500">Cuenta bancaria</p>
              <p className="mt-1 font-semibold text-slate-700">{detail.bankAccount?.name ?? '—'}</p>
              <p className="text-xs text-slate-400">{PAYMENT_METHODS.find((m) => m.value === detail.paymentMethod)?.label ?? '—'}</p>
            </SoftCard>
            <SoftCard>
              <p className="text-xs text-slate-500">Total del egreso</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-rose-600">{money(detail.total)}</p>
              {parseFloat(detail.tax) > 0 && <p className="text-xs text-slate-400">Impuesto: {money(detail.tax)}</p>}
            </SoftCard>
          </div>

          {detail.notes && (
            <SoftCard>
              <p className="text-xs text-slate-500 mb-1">Nota</p>
              <p className="text-sm text-slate-700">{detail.notes}</p>
            </SoftCard>
          )}

          <SoftCard className="overflow-hidden p-0">
            <div className="border-b border-slate-100 px-4 py-3">
              <span className="text-sm font-semibold text-slate-700">Cuentas contables</span>
            </div>
            <table className="w-full text-sm">
              <thead className={theadClass}>
                <tr>
                  <th className={thClass}>Cuenta</th>
                  <th className={thClass}>Descripción</th>
                  <th className={thNum}>Valor unit.</th>
                  <th className={thClass}>Impuesto</th>
                  <th className={thClass}>Cantidad</th>
                  <th className={thNum}>Total</th>
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l) => (
                  <tr key={l.id} className={trClass}>
                    <td className={tdClass}>
                      <p className="font-medium text-slate-700">{l.account.name}</p>
                      <p className="text-xs font-mono text-slate-400">{l.account.code}</p>
                    </td>
                    <td className={tdClass}>{l.description ?? '—'}</td>
                    <td className={tdNum}>{money(l.amount)}</td>
                    <td className={tdClass}>
                      {parseFloat(l.taxRate) > 0
                        ? <Pill tone="amber">{l.taxRate}%</Pill>
                        : <span className="text-slate-400">Ninguno</span>}
                    </td>
                    <td className={tdClass}>{l.quantity}</td>
                    <td className={`${tdNum} font-semibold tabular-nums`}>{money(l.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="border-t border-slate-100 px-4 py-3 flex justify-end">
              <div className="space-y-1 text-sm min-w-48">
                <div className="flex justify-between gap-8 text-slate-500"><span>Subtotal</span><span>{money(detail.subtotal)}</span></div>
                {parseFloat(detail.tax) > 0 && <div className="flex justify-between gap-8 text-slate-500"><span>Impuesto</span><span>{money(detail.tax)}</span></div>}
                <div className="flex justify-between gap-8 border-t border-slate-200 pt-2 font-bold text-slate-800"><span>Total</span><span className="text-rose-600">{money(detail.total)}</span></div>
              </div>
            </div>
          </SoftCard>

          {detail.comments && (
            <SoftCard>
              <p className="text-xs text-slate-500 mb-1">Comentarios</p>
              <p className="text-sm text-slate-600">{detail.comments}</p>
            </SoftCard>
          )}
        </div>
      )}
    </div>
  );
}
