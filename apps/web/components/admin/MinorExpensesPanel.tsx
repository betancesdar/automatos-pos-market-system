'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, SectionHeader, Button, Field, inputClass, EmptyState,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass, Pill,
} from '../ui';

interface Account { id: string; code: string; name: string; type: string }
interface BankAccount { id: string; name: string; type: string }

interface Line {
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
  date: string; currency: string;
  notes?: string | null; comments?: string | null;
  total: string; subtotal: string; tax: string;
  bankAccount?: { id: string; name: string } | null;
  lines: SavedLine[];
}

const money = (n: string | number) =>
  `RD$${parseFloat(String(n ?? 0)).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;

const TAX_OPTIONS = [
  { value: '0', label: '%' },
  { value: '18', label: 'ITBIS 18%' },
  { value: '10', label: 'ISR 10%' },
  { value: '2', label: 'ISR 2%' },
  { value: '0.15', label: 'ITBIS 1.5%' },
];

const lineTotal = (l: Line) => {
  const amt = parseFloat(l.amount) || 0;
  const qty = parseFloat(l.quantity) || 1;
  const tax = parseFloat(l.taxRate) || 0;
  return amt * qty * (1 + tax / 100);
};

const emptyLine = (): Line => ({ accountId: '', description: '', amount: '0', taxRate: '0', quantity: '1' });

const STATUS_TONES: Record<string, 'emerald' | 'blue' | 'rose' | 'slate'> = {
  POSTED: 'emerald', DRAFT: 'blue', VOIDED: 'rose',
};
const STATUS_LABELS: Record<string, string> = {
  POSTED: 'Registrado', DRAFT: 'Borrador', VOIDED: 'Anulado',
};

type View = 'list' | 'new' | 'detail';

export function MinorExpensesPanel({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const [view, setView] = useState<View>('list');
  const [expenses, setExpenses] = useState<SavedExpense[]>([]);
  const [selected, setSelected] = useState<SavedExpense | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [nextNum, setNextNum] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Form state
  const [bankAccountId, setBankAccountId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [currency, setCurrency] = useState('DOP');
  const [notes, setNotes] = useState('');
  const [comments, setComments] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);

  const loadList = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const data = await apiFetch<SavedExpense[]>(`/expenses?type=GASTO_MENOR`, tenantId);
      setExpenses(Array.isArray(data) ? data : []);
    } catch { setExpenses([]); }
    setLoading(false);
  }, [tenantId]);

  const loadMeta = useCallback(async () => {
    if (!tenantId) return;
    try {
      const [accs, bks, num] = await Promise.all([
        apiFetch<Account[]>(`/accounting/accounts`, tenantId),
        apiFetch<BankAccount[]>(`/banks/accounts`, tenantId),
        apiFetch<{ next: number }>(`/expenses/next-number`, tenantId),
      ]);
      setAccounts(Array.isArray(accs) ? accs : []);
      setBanks(Array.isArray(bks) ? bks : []);
      setNextNum(num?.next ?? null);
    } catch { /* ignore */ }
  }, [tenantId]);

  useEffect(() => { loadList(); }, [loadList]);

  const openNew = () => {
    loadMeta();
    setBankAccountId(''); setDate(new Date().toISOString().slice(0, 10));
    setCurrency('DOP'); setNotes(''); setComments('');
    setLines([emptyLine()]); setError('');
    setView('new');
  };

  const handleSave = async () => {
    setError('');
    const validLines = lines.filter((l) => l.accountId && parseFloat(l.amount) > 0);
    if (validLines.length === 0) { setError('Agrega al menos una línea con cuenta y valor'); return; }
    setSaving(true);
    try {
      await apiFetch(`/expenses`, tenantId, {
        method: 'POST',
        body: JSON.stringify({
          tenantId,
          type: 'GASTO_MENOR',
          bankAccountId: bankAccountId || null,
          date,
          currency,
          notes: notes || null,
          comments: comments || null,
          paymentMethod: bankAccountId ? 'TRANSFERENCIA' : 'EFECTIVO',
          lines: validLines.map((l) => ({
            accountId: l.accountId,
            description: l.description || null,
            amount: parseFloat(l.amount),
            taxRate: parseFloat(l.taxRate),
            quantity: parseFloat(l.quantity) || 1,
          })),
        }),
      });
      await loadList();
      setView('list');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al guardar');
    }
    setSaving(false);
  };

  const handleVoid = async (id: string) => {
    if (!confirm('¿Anular este gasto menor? Se generará un asiento de reversión.')) return;
    try {
      await apiFetch(`/expenses/${id}/void`, tenantId, { method: 'PATCH', body: JSON.stringify({}) });
      await loadList();
      setView('list');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error al anular');
    }
  };

  const updateLine = (i: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l, idx) => idx === i ? { ...l, ...patch } : l));

  const grandTotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const subtotalAmt = lines.reduce((s, l) => s + (parseFloat(l.amount) || 0) * (parseFloat(l.quantity) || 1), 0);
  const taxAmt = grandTotal - subtotalAmt;

  // ── List view ──────────────────────────────────────────────────────────────────
  if (view === 'list') {
    const posted = expenses.filter((e) => e.status === 'POSTED');
    const voided = expenses.filter((e) => e.status === 'VOIDED');
    const totalAmt = posted.reduce((s, e) => s + parseFloat(e.total), 0);

    return (
      <div className="space-y-5">
        <SectionHeader
          title="Gastos menores"
          description="Transacciones no ocasionales o del mercado informal"
          actions={canManage && <Button variant="primary" size="sm" onClick={openNew}>+ Nuevo gasto menor</Button>}
        />

        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Total gastos menores', value: money(totalAmt), color: 'text-rose-600' },
            { label: 'Registrados', value: posted.length, color: 'text-slate-700' },
            { label: 'Anulados', value: voided.length, color: 'text-slate-400' },
          ].map((s) => (
            <SoftCard key={s.label} className="p-4">
              <p className="text-xs text-slate-500">{s.label}</p>
              <p className={`text-2xl font-semibold mt-1 ${s.color}`}>{s.value}</p>
            </SoftCard>
          ))}
        </div>

        <SoftCard>
          {loading ? (
            <p className="p-6 text-center text-sm text-slate-400">Cargando…</p>
          ) : expenses.length === 0 ? (
            <EmptyState icon="🧾" title="Sin gastos menores" hint="Registra tu primer gasto menor." />
          ) : (
            <TableShell>
              <thead className={theadClass}>
                <tr>
                  <th className={thClass}>No.</th>
                  <th className={thClass}>Fecha</th>
                  <th className={thClass}>Cuenta bancaria</th>
                  <th className={thClass}>Notas</th>
                  <th className={thClass}>Estado</th>
                  <th className={thNum}>Total</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((e) => (
                  <tr key={e.id} className={trClass} onClick={() => { setSelected(e); setView('detail'); }}>
                    <td className={tdClass}>B{String(e.number).padStart(10, '0')}</td>
                    <td className={tdClass}>{new Date(e.date).toLocaleDateString('es-DO')}</td>
                    <td className={tdClass}>{e.bankAccount?.name ?? '—'}</td>
                    <td className={`${tdClass} max-w-[200px] truncate`}>{e.notes ?? '—'}</td>
                    <td className={tdClass}><Pill tone={STATUS_TONES[e.status] ?? 'slate'}>{STATUS_LABELS[e.status] ?? e.status}</Pill></td>
                    <td className={tdNum}>{money(e.total)}</td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
          )}
        </SoftCard>
      </div>
    );
  }

  // ── New form view ──────────────────────────────────────────────────────────────
  if (view === 'new') {
    return (
      <div className="space-y-5 max-w-3xl">
        <div className="flex items-center gap-3">
          <button onClick={() => setView('list')} className="text-sm text-slate-500 hover:text-slate-800">← Volver</button>
          <h2 className="text-xl font-semibold text-slate-800">Nuevo gasto menor</h2>
        </div>
        <p className="text-sm text-slate-500 -mt-3">Registra las transacciones no ocasionales o del mercado informal, como un gasto menor.</p>

        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}

        {/* Info general */}
        <SoftCard className="space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <p className="font-medium text-slate-800">Información general del gasto menor</p>
              <p className="text-xs text-slate-500 mt-0.5">Indica los detalles generales asociados a este egreso</p>
            </div>
            {nextNum !== null && (
              <div className="flex items-center gap-1.5 text-sm text-slate-600">
                <span className="text-xs text-slate-400">No.</span>
                <span className="font-mono font-semibold">B{String(nextNum).padStart(10, '0')}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-4">
            <Field label="Cuenta bancaria">
              <select value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)} className={inputClass}>
                <option value="">Seleccionar</option>
                {banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="Fecha *">
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
            </Field>
            <Field label="Moneda *">
              <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputClass}>
                <option value="DOP">DOP</option>
                <option value="USD">USD</option>
              </select>
            </Field>
          </div>

          <Field label="Notas de egreso">
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3}
              className={`${inputClass} resize-none`} placeholder="" />
          </Field>
          <p className="text-xs text-slate-400 text-right">Los campos marcados con * son obligatorios.</p>
        </SoftCard>

        {/* Cuentas contables */}
        <SoftCard className="space-y-3">
          <div>
            <p className="font-medium text-slate-800">Cuentas contables</p>
            <p className="text-xs text-slate-500 mt-0.5">Selecciona a que cuentas contables pertenece este gasto menor.</p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  {['Concepto', 'Valor', 'Impuesto', 'Cantidad', 'Observaciones', 'Total'].map((h) => (
                    <th key={h} className="px-3 py-2 text-left text-xs font-semibold text-slate-600">{h}</th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const tot = lineTotal(l);
                  return (
                    <tr key={i} className="border-b border-slate-100">
                      <td className="px-2 py-2">
                        <select value={l.accountId} onChange={(e) => updateLine(i, { accountId: e.target.value })}
                          className={`${inputClass} w-44`}>
                          <option value="">Seleccionar</option>
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input type="number" min="0" step="0.01" value={l.amount}
                          onChange={(e) => updateLine(i, { amount: e.target.value })}
                          className={`${inputClass} w-24`} />
                      </td>
                      <td className="px-2 py-2">
                        <select value={l.taxRate} onChange={(e) => updateLine(i, { taxRate: e.target.value })}
                          className={`${inputClass} w-32`}>
                          {TAX_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input type="number" min="1" step="1" value={l.quantity}
                          onChange={(e) => updateLine(i, { quantity: e.target.value })}
                          className={`${inputClass} w-20`} />
                      </td>
                      <td className="px-2 py-2">
                        <input type="text" value={l.description}
                          onChange={(e) => updateLine(i, { description: e.target.value })}
                          placeholder="Descripción" className={`${inputClass} w-32`} />
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-slate-700 whitespace-nowrap">
                        RD${tot.toLocaleString('es-DO', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-2 py-2">
                        {lines.length > 1 && (
                          <button onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))}
                            className="text-slate-300 hover:text-rose-400 text-lg leading-none">×</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <button onClick={() => setLines((ls) => [...ls, emptyLine()])}
            className="flex items-center gap-1.5 text-sm text-teal-600 hover:text-teal-700 font-medium mt-1">
            <span className="text-lg leading-none">+</span> Agregar cuenta contable
          </button>

          {/* Totales */}
          <div className="flex justify-end pt-2 border-t border-slate-100">
            <div className="space-y-1 text-sm w-56">
              <div className="flex justify-between text-slate-500"><span>Subtotal</span><span>{money(subtotalAmt)}</span></div>
              {taxAmt > 0 && <div className="flex justify-between text-slate-500"><span>Impuestos</span><span>{money(taxAmt)}</span></div>}
              <div className="flex justify-between font-semibold text-slate-800 pt-1 border-t border-slate-200">
                <span>Total</span><span>{money(grandTotal)}</span>
              </div>
            </div>
          </div>
        </SoftCard>

        {/* Comentario */}
        <SoftCard className="flex gap-3 items-start">
          <div className="shrink-0 w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center text-white text-sm font-semibold">
            {/* avatar placeholder */}J
          </div>
          <div className="flex-1 space-y-1">
            <textarea value={comments} onChange={(e) => setComments(e.target.value)} rows={2}
              placeholder="Escribe un comentario"
              className={`${inputClass} resize-none w-full`} />
            <p className="text-xs text-slate-400">Utiliza los comentarios para agregar información importante. No son visibles en la impresión.</p>
          </div>
        </SoftCard>

        <div className="flex justify-end gap-3 pb-6">
          <Button variant="ghost" onClick={() => setView('list')}>Cancelar</Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
      </div>
    );
  }

  // ── Detail view ────────────────────────────────────────────────────────────────
  if (view === 'detail' && selected) {
    return (
      <div className="space-y-5 max-w-3xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => setView('list')} className="text-sm text-slate-500 hover:text-slate-800">← Volver</button>
            <h2 className="text-xl font-semibold text-slate-800">
              Gasto menor B{String(selected.number).padStart(10, '0')}
            </h2>
            <Pill tone={STATUS_TONES[selected.status] ?? 'slate'}>{STATUS_LABELS[selected.status] ?? selected.status}</Pill>
          </div>
          {canManage && selected.status === 'POSTED' && (
            <Button variant="danger" size="sm" onClick={() => handleVoid(selected.id)}>Anular</Button>
          )}
        </div>

        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}

        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Fecha', value: new Date(selected.date).toLocaleDateString('es-DO') },
            { label: 'Cuenta bancaria', value: selected.bankAccount?.name ?? '—' },
            { label: 'Moneda', value: selected.currency },
          ].map((c) => (
            <SoftCard key={c.label} className="p-4">
              <p className="text-xs text-slate-500">{c.label}</p>
              <p className="text-sm font-medium text-slate-800 mt-1">{c.value}</p>
            </SoftCard>
          ))}
        </div>

        {selected.notes && (
          <SoftCard className="p-4">
            <p className="text-xs text-slate-500 mb-1">Notas de egreso</p>
            <p className="text-sm text-slate-700">{selected.notes}</p>
          </SoftCard>
        )}

        <SoftCard>
          <TableShell>
            <thead className={theadClass}>
              <tr>
                <th className={thClass}>Cuenta contable</th>
                <th className={thClass}>Observaciones</th>
                <th className={thClass}>Impuesto</th>
                <th className={thClass}>Cant.</th>
                <th className={thNum}>Total</th>
              </tr>
            </thead>
            <tbody>
              {selected.lines.map((l) => (
                <tr key={l.id} className={trClass}>
                  <td className={tdClass}>{l.account.code} — {l.account.name}</td>
                  <td className={tdClass}>{l.description ?? '—'}</td>
                  <td className={tdClass}>{parseFloat(l.taxRate) > 0 ? `${l.taxRate}%` : '—'}</td>
                  <td className={tdClass}>{l.quantity}</td>
                  <td className={tdNum}>{money(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </TableShell>
          <div className="flex justify-end px-4 py-3 border-t border-slate-100 gap-8 text-sm">
            <span className="text-slate-500">Subtotal <strong className="text-slate-700 ml-2">{money(selected.subtotal)}</strong></span>
            {parseFloat(selected.tax) > 0 && <span className="text-slate-500">Impuestos <strong className="text-slate-700 ml-2">{money(selected.tax)}</strong></span>}
            <span className="text-slate-800 font-semibold">Total {money(selected.total)}</span>
          </div>
        </SoftCard>
      </div>
    );
  }

  return null;
}
