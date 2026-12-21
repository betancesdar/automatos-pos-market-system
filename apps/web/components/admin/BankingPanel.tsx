'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, SectionHeader, Button, Field, inputClass, EmptyState,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass, Pill,
  Drawer,
} from '../ui';

// ── Types ──────────────────────────────────────────────────────────────────────

interface BankAccount {
  id: string; name: string; type: 'BANK' | 'CASH' | 'CREDIT_CARD';
  accountNumber: string | null; description: string | null;
  initialBalance: string; balance: string; isActive: boolean; createdAt: string;
}

interface BankTransaction {
  id: string; type: string; amount: string; date: string;
  description: string | null; reference: string | null;
  counterparty: string | null; counterpartyId: string | null;
  isReconciled: boolean; sourceType: string | null;
}

interface AccountDetail extends BankAccount { transactions: BankTransaction[] }

interface ChartBucket { month: string; income: number; expense: number }

interface Summary { bankAndCash: string; creditCards: string; total: string }

// ── Helpers ───────────────────────────────────────────────────────────────────

const money = (n: string | number | null | undefined) =>
  `RD$${parseFloat(String(n ?? 0)).toLocaleString('es-DO', { minimumFractionDigits: 2 })}`;

const MONTH_ES: Record<string, string> = {
  '01':'Ene','02':'Feb','03':'Mar','04':'Abr','05':'May','06':'Jun',
  '07':'Jul','08':'Ago','09':'Sep','10':'Oct','11':'Nov','12':'Dic',
};
const fmtMonth = (k: string) => { const part = k.split('-')[1]; return part ? (MONTH_ES[part] ?? part) : k; };

const TYPE_ICON: Record<string, string> = {
  BANK: '🏦', CASH: '💵', CREDIT_CARD: '💳',
};
const TYPE_LABEL: Record<string, string> = {
  BANK: 'Banco', CASH: 'Efectivo', CREDIT_CARD: 'Tarjeta de crédito',
};
const TX_LABEL: Record<string, string> = {
  INCOME: 'Ingreso', EXPENSE: 'Gasto',
  TRANSFER_IN: 'Transferencia recibida', TRANSFER_OUT: 'Transferencia enviada',
};

function BalanceChip({ amount, type }: { amount: string; type: string }) {
  const val = parseFloat(amount);
  const isOut = type === 'EXPENSE' || type === 'TRANSFER_OUT';
  return (
    <span className={`font-semibold tabular-nums ${val === 0 ? 'text-slate-400' : isOut ? 'text-rose-600' : 'text-emerald-600'}`}>
      {isOut ? '−' : '+'}{money(Math.abs(val))}
    </span>
  );
}

// ── Mini bar chart ────────────────────────────────────────────────────────────

function BarChart({ data }: { data: ChartBucket[] }) {
  const maxVal = Math.max(...data.flatMap((d) => [d.income, d.expense]), 1);
  return (
    <div className="h-full flex flex-col">
      <div className="flex-1 flex items-end gap-1.5 pb-1">
        {data.map((d) => (
          <div key={d.month} className="flex-1 flex items-end gap-0.5">
            {/* Income bar */}
            <div className="flex-1 flex flex-col justify-end">
              <div
                className="rounded-t-sm bg-emerald-500 opacity-85 hover:opacity-100 transition-opacity"
                style={{ height: `${Math.max((d.income / maxVal) * 100, d.income > 0 ? 4 : 0)}%` }}
                title={`Ingresos: ${money(d.income)}`}
              />
            </div>
            {/* Expense bar */}
            <div className="flex-1 flex flex-col justify-end">
              <div
                className="rounded-t-sm bg-rose-400 opacity-80 hover:opacity-100 transition-opacity"
                style={{ height: `${Math.max((d.expense / maxVal) * 100, d.expense > 0 ? 4 : 0)}%` }}
                title={`Gastos: ${money(d.expense)}`}
              />
            </div>
          </div>
        ))}
      </div>
      {/* X axis labels */}
      <div className="flex gap-1.5 pt-1 border-t border-slate-100">
        {data.map((d) => (
          <div key={d.month} className="flex-1 text-center text-[10px] text-slate-400">{fmtMonth(d.month)}</div>
        ))}
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

type View = 'list' | 'detail' | 'reconcile';

export function BankingPanel({ tenantId, canManage }: { tenantId: string; canManage: boolean }) {
  const [view, setView] = useState<View>('list');
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [chart, setChart] = useState<ChartBucket[]>([]);
  const [detail, setDetail] = useState<AccountDetail | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  // Drawers
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showAddTx, setShowAddTx] = useState(false);

  // Forms
  const [accountForm, setAccountForm] = useState({
    name: '', type: 'BANK', accountNumber: '', initialBalance: '', initialBalanceDate: new Date().toISOString().slice(0, 10), description: '',
  });
  const [transferForm, setTransferForm] = useState({
    fromAccountId: '', toAccountId: '', amount: '', date: new Date().toISOString().slice(0, 10), description: '',
  });
  const [txForm, setTxForm] = useState({
    type: 'INCOME', amount: '', date: new Date().toISOString().slice(0, 10),
    description: '', reference: '', counterparty: '', counterpartyId: '',
  });

  const flash = (msg: string) => { setNotice(msg); setTimeout(() => setNotice(''), 4000); };
  const fail = (err: unknown, fb: string) => setError(err instanceof Error ? err.message : fb);

  const loadAll = useCallback(async () => {
    if (!tenantId) return;
    try {
      const [accs, summ, chartData] = await Promise.all([
        apiFetch<BankAccount[]>('/banks', tenantId),
        apiFetch<Summary>('/banks/summary', tenantId),
        apiFetch<ChartBucket[]>('/banks/chart?months=6', tenantId),
      ]);
      setAccounts(accs); setSummary(summ); setChart(chartData);
    } catch (err) { fail(err, 'Error cargando cuentas'); }
  }, [tenantId]);

  const loadDetail = useCallback(async (id: string, from?: string, to?: string) => {
    if (!tenantId) return;
    try {
      const qs = [from ? `from=${from}` : '', to ? `to=${to}` : ''].filter(Boolean).join('&');
      const d = await apiFetch<AccountDetail>(`/banks/${id}${qs ? `?${qs}` : ''}`, tenantId);
      setDetail(d);
    } catch (err) { fail(err, 'Error cargando detalle'); }
  }, [tenantId]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const openDetail = (acc: BankAccount) => { setView('detail'); loadDetail(acc.id); };
  const openReconcile = (acc: BankAccount) => { setView('reconcile'); loadDetail(acc.id); };

  const saveAccount = async () => {
    setSaving(true); setError('');
    try {
      await apiFetch('/banks', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          name: accountForm.name, type: accountForm.type,
          accountNumber: accountForm.accountNumber || null,
          initialBalance: parseFloat(accountForm.initialBalance) || 0,
          initialBalanceDate: accountForm.initialBalanceDate || null,
          description: accountForm.description || null,
        }),
      });
      setShowAddAccount(false);
      setAccountForm({ name: '', type: 'BANK', accountNumber: '', initialBalance: '', initialBalanceDate: new Date().toISOString().slice(0, 10), description: '' });
      flash('Cuenta creada'); loadAll();
    } catch (err) { fail(err, 'Error creando cuenta'); } finally { setSaving(false); }
  };

  const saveTransfer = async () => {
    setSaving(true); setError('');
    try {
      await apiFetch('/banks/transfer', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          fromAccountId: transferForm.fromAccountId,
          toAccountId: transferForm.toAccountId,
          amount: parseFloat(transferForm.amount),
          date: transferForm.date,
          description: transferForm.description || null,
        }),
      });
      setShowTransfer(false);
      setTransferForm({ fromAccountId: '', toAccountId: '', amount: '', date: new Date().toISOString().slice(0, 10), description: '' });
      flash('Transferencia realizada'); loadAll();
      if (detail) loadDetail(detail.id);
    } catch (err) { fail(err, 'Error en transferencia'); } finally { setSaving(false); }
  };

  const saveTx = async () => {
    if (!detail) return;
    setSaving(true); setError('');
    try {
      await apiFetch(`/banks/${detail.id}/transactions`, tenantId, {
        method: 'POST',
        body: JSON.stringify({
          type: txForm.type, amount: parseFloat(txForm.amount),
          date: txForm.date, description: txForm.description || null,
          reference: txForm.reference || null,
          counterparty: txForm.counterparty || null,
          counterpartyId: txForm.counterpartyId || null,
        }),
      });
      setShowAddTx(false);
      setTxForm({ type: 'INCOME', amount: '', date: new Date().toISOString().slice(0, 10), description: '', reference: '', counterparty: '', counterpartyId: '' });
      flash('Movimiento registrado'); loadDetail(detail.id);
    } catch (err) { fail(err, 'Error registrando movimiento'); } finally { setSaving(false); }
  };

  const toggleReconcile = async (txId: string, cur: boolean) => {
    try {
      await apiFetch(`/banks/transactions/${txId}/reconcile`, tenantId, {
        method: 'PATCH', body: JSON.stringify({ isReconciled: !cur }),
      });
      if (detail) loadDetail(detail.id);
    } catch (err) { fail(err, 'Error actualizando conciliación'); }
  };

  const filtered = accounts.filter((a) => a.name.toLowerCase().includes(search.toLowerCase()));

  // ── RENDER ─────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-4">
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">✓ {notice}</div>}

      {/* ── LIST VIEW ── */}
      {view === 'list' && (
        <div className="space-y-4">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-800">Bancos y cajas</h2>
              <p className="text-sm text-slate-500">Controla los movimientos de dinero con tus cuentas de banco, efectivo y tarjetas de crédito.</p>
            </div>
            <div className="flex gap-2">
              {canManage && (
                <Button variant="ghost" size="sm" onClick={() => setShowTransfer(true)}>
                  ⇄ Transferir
                </Button>
              )}
              {canManage && (
                <Button size="sm" onClick={() => setShowAddAccount(true)}>
                  + Agregar banco
                </Button>
              )}
            </div>
          </div>

          {/* Chart + Summary */}
          <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
            {/* Chart card */}
            <SoftCard className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-700">Ingresos y gastos</span>
                <span className="rounded-xl border border-slate-200 px-3 py-1 text-xs text-slate-500">Últimos 6 meses</span>
              </div>
              <div className="h-48">
                {chart.length > 0 ? <BarChart data={chart} /> : (
                  <div className="flex h-full items-center justify-center text-xs text-slate-400">Sin movimientos aún</div>
                )}
              </div>
              {/* Legend */}
              <div className="flex items-center gap-4 text-xs text-slate-500">
                <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-emerald-500" />Ingresos</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-rose-400" />Gastos</span>
              </div>
            </SoftCard>

            {/* Summary card */}
            <SoftCard className="flex flex-col divide-y divide-slate-100">
              <div className="pb-4">
                <p className="text-xs font-medium text-slate-500">Saldo en bancos y efectivo</p>
                <p className="mt-1 text-2xl font-bold text-emerald-600">{money(summary?.bankAndCash ?? '0')}</p>
              </div>
              <div className="py-4">
                <p className="text-xs font-medium text-slate-500">Deuda en tarjetas de crédito</p>
                <p className="mt-1 text-2xl font-bold text-rose-500">{money(summary?.creditCards ?? '0')}</p>
              </div>
              <div className="pt-4">
                <p className="text-xs font-medium text-slate-500">Saldo total</p>
                <p className="mt-1 text-xl font-bold text-slate-800">{money(summary?.total ?? '0')}</p>
              </div>
            </SoftCard>
          </div>

          {/* Search bar */}
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-xs">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">🔍</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar bancos..."
                className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-4 py-2 text-sm shadow-sm focus:border-indigo-400 focus:outline-none"
              />
            </div>
            <Button variant="ghost" size="sm" onClick={loadAll}>↻ Actualizar</Button>
          </div>

          {/* Accounts table */}
          <SoftCard className="overflow-hidden p-0">
            {filtered.length === 0 ? (
              <EmptyState title="Sin cuentas" hint="Agrega tu primera cuenta de banco, caja o tarjeta" />
            ) : (
              <table className="w-full text-sm">
                <thead className={theadClass}>
                  <tr>
                    <th className={thClass}>Nombre</th>
                    <th className={thClass}>Tipo de cuenta</th>
                    <th className={thClass}>Número de cuenta</th>
                    <th className={thNum}>Saldo</th>
                    <th className={thClass}>Conciliación</th>
                    <th className="w-16" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((acc) => {
                    const bal = parseFloat(acc.balance);
                    const isCredit = acc.type === 'CREDIT_CARD';
                    return (
                      <tr key={acc.id} className={trClass}>
                        <td className={tdClass}>
                          <button onClick={() => openDetail(acc)} className="flex items-center gap-2 text-left hover:text-indigo-600 transition-colors">
                            <span className="text-base">{TYPE_ICON[acc.type]}</span>
                            <span className="font-medium">{acc.name}</span>
                          </button>
                        </td>
                        <td className={tdClass}>
                          <Pill tone="slate">{TYPE_LABEL[acc.type]}</Pill>
                        </td>
                        <td className={`${tdClass} text-slate-400`}>{acc.accountNumber ?? '—'}</td>
                        <td className={tdNum}>
                          <span className={`font-semibold tabular-nums ${bal === 0 ? 'text-slate-400' : isCredit && bal > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {money(acc.balance)}
                          </span>
                        </td>
                        <td className={tdClass}>
                          <Button variant="ghost" size="sm" onClick={() => openReconcile(acc)}>Conciliar</Button>
                        </td>
                        <td className="px-3">
                          <div className="flex items-center gap-1">
                            <button onClick={() => openDetail(acc)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors" title="Ver detalle">👁</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </SoftCard>
        </div>
      )}

      {/* ── DETAIL VIEW ── */}
      {view === 'detail' && detail && (
        <div className="space-y-4">
          {/* Breadcrumb */}
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <button onClick={() => { setView('list'); setDetail(null); }} className="hover:text-indigo-600 transition-colors">Bancos y cajas</button>
            <span>›</span>
            <span className="text-slate-800 font-medium">{detail.name}</span>
          </div>

          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-800">{detail.name}</h2>
              <p className="text-sm text-slate-500">Conoce y administra toda la información de tu cuenta bancaria</p>
            </div>
            <div className="flex gap-2">
              {canManage && <Button size="sm" onClick={() => setShowAddTx(true)}>+ Movimiento</Button>}
              <Button variant="ghost" size="sm" onClick={() => openReconcile(detail)}>Conciliar</Button>
            </div>
          </div>

          {/* Info cards */}
          <div className="grid gap-3 sm:grid-cols-3">
            <SoftCard>
              <p className="text-sm font-semibold text-slate-700">{detail.name}</p>
              <p className="mt-1 text-xs text-slate-400">{TYPE_LABEL[detail.type]}</p>
              {detail.accountNumber && <p className="mt-1 text-xs text-slate-400">Nº {detail.accountNumber}</p>}
            </SoftCard>
            <SoftCard>
              <p className="text-xs text-slate-500">Saldo en Automatos</p>
              <p className="mt-1 text-xl font-bold text-emerald-600">{money(detail.balance)}</p>
            </SoftCard>
            <SoftCard>
              <p className="text-xs text-slate-500">Descripción</p>
              <p className="mt-1 text-sm text-slate-600">{detail.description ?? 'Esta cuenta no tiene descripción'}</p>
            </SoftCard>
          </div>

          {/* Transactions table */}
          <SoftCard className="overflow-hidden p-0">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <span className="text-sm font-semibold text-slate-700">Movimientos</span>
              <Button variant="ghost" size="sm" onClick={() => loadDetail(detail.id)}>↻ Actualizar</Button>
            </div>
            {detail.transactions.length === 0 ? (
              <EmptyState title="Sin movimientos" hint="Registra el primer movimiento de esta cuenta" />
            ) : (
              <table className="w-full text-sm">
                <thead className={theadClass}>
                  <tr>
                    <th className={thClass}>Fecha</th>
                    <th className={thClass}>Tercero</th>
                    <th className={thClass}>Concepto</th>
                    <th className={thClass}>Conciliado</th>
                    <th className={thNum}>Valor</th>
                    <th className="w-20" />
                  </tr>
                </thead>
                <tbody>
                  {detail.transactions.map((tx) => (
                    <tr key={tx.id} className={trClass}>
                      <td className={`${tdClass} text-slate-400 whitespace-nowrap`}>{new Date(tx.date).toLocaleDateString('es-DO')}</td>
                      <td className={tdClass}>
                        <div>
                          <p className="font-medium text-slate-700">{tx.counterparty ?? '—'}</p>
                          {tx.counterpartyId && <p className="text-xs text-slate-400">{tx.counterpartyId}</p>}
                        </div>
                      </td>
                      <td className={tdClass}>
                        <div>
                          <p className="text-slate-600">{TX_LABEL[tx.type] ?? tx.type}</p>
                          {tx.reference && <p className="text-xs text-slate-400">{tx.reference}</p>}
                          {tx.description && <p className="text-xs text-slate-400 truncate max-w-[180px]">{tx.description}</p>}
                        </div>
                      </td>
                      <td className={tdClass}>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${tx.isReconciled ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'}`}>
                          {tx.isReconciled ? 'Sí' : 'No'}
                        </span>
                      </td>
                      <td className={tdNum}><BalanceChip amount={tx.amount} type={tx.type} /></td>
                      <td className="px-3">
                        <div className="flex items-center gap-1">
                          <button onClick={() => toggleReconcile(tx.id, tx.isReconciled)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 transition-colors" title={tx.isReconciled ? 'Desmarcar conciliado' : 'Marcar conciliado'}>
                            {tx.isReconciled ? '✓' : '○'}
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

      {/* ── RECONCILE VIEW ── */}
      {view === 'reconcile' && detail && <ReconcileView
        detail={detail}
        accounts={accounts}
        onBack={() => { setView('list'); setDetail(null); }}
        onToggle={toggleReconcile}
        onRefresh={(from, to) => loadDetail(detail.id, from, to)}
        onSwitchAccount={(acc) => { loadDetail(acc.id); }}
      />}

      {/* ── DRAWER: Agregar cuenta ── */}
      <Drawer open={showAddAccount} onClose={() => setShowAddAccount(false)} title="Agregar banco" description="Crea tus cuentas de banco, efectivo o tarjetas de crédito.">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre de la cuenta *">
              <input className={inputClass} value={accountForm.name} onChange={(e) => setAccountForm((f) => ({ ...f, name: e.target.value }))} placeholder="Nombre de la cuenta" />
            </Field>
            <Field label="Tipo de cuenta *">
              <select className={inputClass} value={accountForm.type} onChange={(e) => setAccountForm((f) => ({ ...f, type: e.target.value }))}>
                <option value="BANK">Banco</option>
                <option value="CASH">Efectivo</option>
                <option value="CREDIT_CARD">Tarjeta de crédito</option>
              </select>
            </Field>
          </div>
          <Field label="Número de cuenta">
            <input className={inputClass} value={accountForm.accountNumber} onChange={(e) => setAccountForm((f) => ({ ...f, accountNumber: e.target.value }))} placeholder="Número de cuenta" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Saldo inicial *">
              <div className="flex overflow-hidden rounded-xl border border-slate-200 shadow-sm focus-within:border-indigo-400">
                <span className="flex items-center bg-slate-50 px-3 text-sm text-slate-500 border-r border-slate-200">RD$</span>
                <input type="number" step="0.01" className="flex-1 rounded-r-xl border-0 px-3 py-2 text-sm focus:outline-none" value={accountForm.initialBalance} onChange={(e) => setAccountForm((f) => ({ ...f, initialBalance: e.target.value }))} placeholder="0.00" />
                <span className="flex items-center bg-slate-50 px-3 text-sm text-slate-500 border-l border-slate-200">DOP</span>
              </div>
            </Field>
            <Field label="Fecha de saldo inicial *">
              <input type="date" className={inputClass} value={accountForm.initialBalanceDate} onChange={(e) => setAccountForm((f) => ({ ...f, initialBalanceDate: e.target.value }))} />
            </Field>
          </div>
          <Field label="Descripción">
            <input className={inputClass} value={accountForm.description} onChange={(e) => setAccountForm((f) => ({ ...f, description: e.target.value }))} placeholder="Descripción" />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setShowAddAccount(false)}>Cancelar</Button>
            <Button onClick={saveAccount} disabled={saving || !accountForm.name}>{saving ? 'Creando…' : 'Crear banco'}</Button>
          </div>
        </div>
      </Drawer>

      {/* ── DRAWER: Transferencia ── */}
      <Drawer open={showTransfer} onClose={() => setShowTransfer(false)} title="Transferencia" description="Envía dinero de una cuenta a otra.">
        <div className="space-y-4">
          <SoftCard className="space-y-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Información de la transferencia</p>
            <div className="grid gap-4 sm:grid-cols-[1fr_28px_1fr]">
              <Field label="Cuenta de origen *">
                <select className={inputClass} value={transferForm.fromAccountId} onChange={(e) => setTransferForm((f) => ({ ...f, fromAccountId: e.target.value }))}>
                  <option value="">Selecciona una cuenta</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </Field>
              <div className="flex items-end pb-2 justify-center">
                <span className="text-slate-400 text-lg">⇄</span>
              </div>
              <Field label="Cuenta de destino *">
                <select className={inputClass} value={transferForm.toAccountId} onChange={(e) => setTransferForm((f) => ({ ...f, toAccountId: e.target.value }))}>
                  <option value="">Selecciona una cuenta</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Monto *">
                <div className="flex overflow-hidden rounded-xl border border-slate-200 shadow-sm focus-within:border-indigo-400">
                  <span className="flex items-center bg-slate-50 px-3 text-sm text-slate-500 border-r border-slate-200">RD$</span>
                  <input type="number" step="0.01" className="flex-1 border-0 px-3 py-2 text-sm focus:outline-none" value={transferForm.amount} onChange={(e) => setTransferForm((f) => ({ ...f, amount: e.target.value }))} placeholder="Escribe el monto" />
                  <span className="flex items-center bg-slate-50 px-3 text-sm text-slate-500 border-l border-slate-200">DOP</span>
                </div>
              </Field>
              <Field label="Fecha de transferencia *">
                <input type="date" className={inputClass} value={transferForm.date} onChange={(e) => setTransferForm((f) => ({ ...f, date: e.target.value }))} />
              </Field>
            </div>
            <Field label="Descripción">
              <textarea className={inputClass} rows={3} value={transferForm.description} onChange={(e) => setTransferForm((f) => ({ ...f, description: e.target.value }))} placeholder="Agrega una descripción para la transferencia" />
            </Field>
          </SoftCard>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setShowTransfer(false)}>Cancelar</Button>
            <Button onClick={saveTransfer} disabled={saving || !transferForm.fromAccountId || !transferForm.toAccountId || !transferForm.amount}>
              {saving ? 'Transfiriendo…' : 'Transferir'}
            </Button>
          </div>
        </div>
      </Drawer>

      {/* ── DRAWER: Nuevo movimiento (desde detalle) ── */}
      <Drawer open={showAddTx} onClose={() => setShowAddTx(false)} title="Nuevo movimiento" description="Registra un ingreso o gasto manual en esta cuenta.">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tipo *">
              <select className={inputClass} value={txForm.type} onChange={(e) => setTxForm((f) => ({ ...f, type: e.target.value }))}>
                <option value="INCOME">Ingreso</option>
                <option value="EXPENSE">Gasto</option>
              </select>
            </Field>
            <Field label="Monto *">
              <div className="flex overflow-hidden rounded-xl border border-slate-200 shadow-sm focus-within:border-indigo-400">
                <span className="flex items-center bg-slate-50 px-3 text-sm text-slate-500 border-r border-slate-200">RD$</span>
                <input type="number" step="0.01" className="flex-1 border-0 px-3 py-2 text-sm focus:outline-none" value={txForm.amount} onChange={(e) => setTxForm((f) => ({ ...f, amount: e.target.value }))} placeholder="0.00" />
              </div>
            </Field>
          </div>
          <Field label="Fecha *"><input type="date" className={inputClass} value={txForm.date} onChange={(e) => setTxForm((f) => ({ ...f, date: e.target.value }))} /></Field>
          <Field label="Tercero"><input className={inputClass} value={txForm.counterparty} onChange={(e) => setTxForm((f) => ({ ...f, counterparty: e.target.value }))} placeholder="Nombre del tercero" /></Field>
          <Field label="RNC del tercero"><input className={inputClass} value={txForm.counterpartyId} onChange={(e) => setTxForm((f) => ({ ...f, counterpartyId: e.target.value }))} placeholder="RNC / ID" /></Field>
          <Field label="Referencia (NCF / Nº factura)"><input className={inputClass} value={txForm.reference} onChange={(e) => setTxForm((f) => ({ ...f, reference: e.target.value }))} placeholder="B0100000001" /></Field>
          <Field label="Descripción"><textarea className={inputClass} rows={2} value={txForm.description} onChange={(e) => setTxForm((f) => ({ ...f, description: e.target.value }))} /></Field>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setShowAddTx(false)}>Cancelar</Button>
            <Button onClick={saveTx} disabled={saving || !txForm.amount}>{saving ? 'Guardando…' : 'Registrar'}</Button>
          </div>
        </div>
      </Drawer>
    </div>
  );
}

// ── Reconcile sub-view ────────────────────────────────────────────────────────

const PAGE_SIZES = [10, 30, 50, 100];

function ReconcileView({ detail, accounts, onBack, onToggle, onRefresh, onSwitchAccount }: {
  detail: AccountDetail;
  accounts: BankAccount[];
  onBack: () => void;
  onToggle: (txId: string, cur: boolean) => void;
  onRefresh: (from?: string, to?: string) => void;
  onSwitchAccount: (acc: BankAccount) => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const firstOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);

  const [dateFrom, setDateFrom] = useState(firstOfMonth);
  const [dateTo, setDateTo] = useState(today);
  const [bankStatement, setBankStatement] = useState('');
  const [bankCharges, setBankCharges] = useState('');
  const [bankTaxes, setBankTaxes] = useState('');
  const [bankInterest, setBankInterest] = useState('');
  const [pageSize, setPageSize] = useState(30);
  const [page, setPage] = useState(1);

  const transactions = detail.transactions;
  const reconciled = transactions.filter((t) => t.isReconciled);
  const income = reconciled
    .filter((t) => t.type === 'INCOME' || t.type === 'TRANSFER_IN')
    .reduce((s, t) => s + parseFloat(t.amount), 0);
  const expense = reconciled
    .filter((t) => t.type === 'EXPENSE' || t.type === 'TRANSFER_OUT')
    .reduce((s, t) => s + parseFloat(t.amount), 0);
  const prevBalance = parseFloat(detail.initialBalance);
  const totalBalance = prevBalance + income - expense;
  const diff = bankStatement ? totalBalance - parseFloat(bankStatement) : 0;

  const totalPages = Math.max(1, Math.ceil(transactions.length / pageSize));
  const paged = transactions.slice((page - 1) * pageSize, page * pageSize);

  const applyDates = () => onRefresh(dateFrom, dateTo);

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-sm text-slate-400">
        <button onClick={onBack} className="hover:text-indigo-600 transition-colors">Conciliaciones</button>
        <span>›</span>
        <span className="text-slate-700 font-medium">Conciliación {detail.name}</span>
      </div>

      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">Conciliación {detail.name}</h2>
          <p className="text-sm text-slate-500">Concilia tus movimientos bancarios y genera reportes detallados al instante.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={applyDates}>+ Importar movimientos</Button>
          <button onClick={applyDates} className="rounded-xl border border-slate-200 bg-white p-2 text-slate-400 hover:bg-slate-50 hover:text-slate-600 shadow-sm transition-colors" title="Actualizar">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><rect x="3" y="4" width="18" height="18" rx="2" strokeWidth={1.5}/><line x1="16" y1="2" x2="16" y2="6" strokeWidth={1.5}/><line x1="8" y1="2" x2="8" y2="6" strokeWidth={1.5}/><line x1="3" y1="10" x2="21" y2="10" strokeWidth={1.5}/></svg>
          </button>
        </div>
      </div>

      {/* Selectors: account + date range */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Account selector */}
        <div className="relative">
          <select
            className="appearance-none rounded-full border border-slate-200 bg-white pl-3 pr-8 py-1.5 text-sm text-slate-700 shadow-sm hover:border-slate-300 focus:outline-none focus:border-indigo-400 cursor-pointer"
            value={detail.id}
            onChange={(e) => {
              const acc = accounts.find((a) => a.id === e.target.value);
              if (acc) onSwitchAccount(acc);
            }}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{TYPE_ICON[a.type]} {a.name}</option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">▾</span>
        </div>

        {/* Date range */}
        <div className="flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 shadow-sm">
          <svg className="h-3.5 w-3.5 text-slate-400 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor"><rect x="3" y="4" width="18" height="18" rx="2" strokeWidth={1.5}/><line x1="16" y1="2" x2="16" y2="6" strokeWidth={1.5}/><line x1="8" y1="2" x2="8" y2="6" strokeWidth={1.5}/><line x1="3" y1="10" x2="21" y2="10" strokeWidth={1.5}/></svg>
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)}
            className="border-0 p-0 text-sm focus:outline-none bg-transparent w-32" />
          <span className="text-slate-300 mx-1">—</span>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)}
            className="border-0 p-0 text-sm focus:outline-none bg-transparent w-32" />
        </div>
      </div>

      {/* Stats row 1: Saldo anterior | Entradas | Salidas */}
      <div className="rounded-2xl border border-slate-100 bg-white shadow-sm overflow-hidden">
        <div className="grid sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
          <div className="px-6 py-4">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
              Saldo anterior
              <span className="rounded-full border border-slate-200 text-slate-400 text-[10px] px-1 cursor-help" title="Saldo al inicio del período">ⓘ</span>
            </div>
            <p className="text-xl font-bold text-slate-700">{money(prevBalance)}</p>
          </div>
          <div className="px-6 py-4">
            <div className="flex items-center gap-1.5 text-xs text-emerald-600 font-medium mb-1">
              <span className="text-emerald-500">+</span> Entradas
            </div>
            <p className="text-xl font-bold text-emerald-600">{money(income)}</p>
          </div>
          <div className="px-6 py-4">
            <div className="flex items-center gap-1.5 text-xs text-rose-500 font-medium mb-1">
              <span className="text-rose-400">−</span> Salidas
            </div>
            <p className="text-xl font-bold text-rose-500">{money(expense)}</p>
          </div>
        </div>
      </div>

      {/* Stats row 2: Saldo bancario | Saldo total | Diferencia */}
      <div className="rounded-2xl border border-slate-100 bg-white shadow-sm overflow-hidden">
        <div className="grid sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
          <div className="px-6 py-4">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-2">
              Saldo bancario
              <span className="rounded-full border border-slate-200 text-slate-400 text-[10px] px-1 cursor-help" title="Ingresa el saldo del estado de cuenta del banco">ⓘ</span>
            </div>
            <div className="flex overflow-hidden rounded-xl border border-slate-200 shadow-sm focus-within:border-indigo-400">
              <span className="flex items-center bg-slate-50 px-3 text-sm text-slate-500 border-r border-slate-200">RD$</span>
              <input type="number" step="0.01" className="flex-1 border-0 px-3 py-2 text-sm focus:outline-none"
                value={bankStatement} onChange={(e) => setBankStatement(e.target.value)} placeholder="0.00" />
            </div>
          </div>
          <div className="px-6 py-4">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
              Saldo total
              <span className="rounded-full border border-slate-200 text-slate-400 text-[10px] px-1 cursor-help" title="Saldo anterior + entradas − salidas">ⓘ</span>
            </div>
            <p className="text-xl font-bold text-slate-700">{money(totalBalance)}</p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500 mb-1">Diferencia</p>
            <div className="flex items-center gap-2">
              <p className={`text-xl font-bold ${!bankStatement || Math.abs(diff) < 0.01 ? 'text-slate-700' : 'text-rose-600'}`}>
                {money(Math.abs(diff))}
              </p>
              {!!bankStatement && Math.abs(diff) < 0.01 && (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white text-xs font-bold">✓</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Información adicional */}
      <div className="rounded-2xl border border-slate-100 bg-white shadow-sm p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-700">Información adicional</h3>
          <p className="text-xs text-slate-500 mt-0.5">Completa estos valores una vez seleccionadas todas las transacciones que deseas conciliar.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {/* Gastos bancarios */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-600">Gastos bancarios</label>
            <div className="flex overflow-hidden rounded-xl border border-slate-200 shadow-sm focus-within:border-indigo-400">
              <span className="flex items-center bg-slate-50 px-3 text-xs text-slate-500 border-r border-slate-200">RD$</span>
              <input type="number" step="0.01" className="flex-1 border-0 px-3 py-2 text-sm focus:outline-none"
                value={bankCharges} onChange={(e) => setBankCharges(e.target.value)} placeholder="0.00" />
            </div>
            <div className="flex items-center gap-1 text-xs text-slate-400">
              <span>Cuenta contable:</span>
              <button className="text-indigo-500 hover:text-indigo-700 flex items-center gap-0.5">
                Gastos por Intereses financieros
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
              </button>
            </div>
          </div>
          {/* Impuestos bancarios */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-600">Impuestos bancarios</label>
            <div className="flex overflow-hidden rounded-xl border border-slate-200 shadow-sm focus-within:border-indigo-400">
              <span className="flex items-center bg-slate-50 px-3 text-xs text-slate-500 border-r border-slate-200">RD$</span>
              <input type="number" step="0.01" className="flex-1 border-0 px-3 py-2 text-sm focus:outline-none"
                value={bankTaxes} onChange={(e) => setBankTaxes(e.target.value)} placeholder="0.00" />
            </div>
            <div className="flex items-center gap-1 text-xs text-slate-400">
              <span>Cuenta contable:</span>
              <button className="text-indigo-500 hover:text-indigo-700 flex items-center gap-0.5">
                Gastos por Intereses financieros
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
              </button>
            </div>
          </div>
          {/* Entradas bancarias */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-600">Entradas bancarias</label>
            <div className="flex overflow-hidden rounded-xl border border-slate-200 shadow-sm focus-within:border-indigo-400">
              <span className="flex items-center bg-slate-50 px-3 text-xs text-slate-500 border-r border-slate-200">RD$</span>
              <input type="number" step="0.01" className="flex-1 border-0 px-3 py-2 text-sm focus:outline-none"
                value={bankInterest} onChange={(e) => setBankInterest(e.target.value)} placeholder="0.00" />
            </div>
            <div className="flex items-center gap-1 text-xs text-slate-400">
              <span>Cuenta contable:</span>
              <button className="text-indigo-500 hover:text-indigo-700 flex items-center gap-0.5">
                Ingresos por Intereses financieros
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Transactions to reconcile */}
      <SoftCard className="overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <span className="text-sm font-semibold text-slate-700">
            Movimientos&nbsp;
            <span className="font-normal text-slate-400">({reconciled.length}/{transactions.length} conciliados)</span>
          </span>
          <button onClick={applyDates} className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-indigo-600 transition-colors">
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
            Actualizar datos
          </button>
        </div>

        {transactions.length === 0 ? (
          <EmptyState title="Sin movimientos" hint="No hay movimientos en este período para conciliar" />
        ) : (
          <>
            <table className="w-full text-sm">
              <thead className={theadClass}>
                <tr>
                  <th className="w-10 px-4 py-2.5" />
                  <th className={thClass}>Fecha</th>
                  <th className={thClass}>Tercero</th>
                  <th className={thClass}>Concepto</th>
                  <th className={thClass}>Detalle</th>
                  <th className={thNum}>Valor</th>
                  <th className="w-12" />
                </tr>
              </thead>
              <tbody>
                {paged.map((tx) => (
                  <tr key={tx.id} className={`${trClass} ${tx.isReconciled ? 'bg-emerald-50/40' : ''}`}>
                    <td className="px-4 py-2.5">
                      <input type="checkbox" checked={tx.isReconciled} onChange={() => onToggle(tx.id, tx.isReconciled)}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer" />
                    </td>
                    <td className={`${tdClass} whitespace-nowrap text-slate-400`}>{new Date(tx.date).toLocaleDateString('es-DO')}</td>
                    <td className={tdClass}>
                      <p className="font-medium text-slate-700">{tx.counterparty ?? '—'}</p>
                      {tx.counterpartyId && <p className="text-xs text-slate-400">{tx.counterpartyId}</p>}
                    </td>
                    <td className={tdClass}>
                      <p className="text-slate-600">{tx.reference ? `Facturas: ${tx.reference}` : (TX_LABEL[tx.type] ?? tx.type)}</p>
                    </td>
                    <td className={`${tdClass} text-slate-400`}>
                      {tx.description ? <span className="truncate max-w-40 block">{tx.description}</span> : '—'}
                    </td>
                    <td className={tdNum}>
                      <BalanceChip amount={tx.amount} type={tx.type} />
                    </td>
                    <td className="px-3">
                      <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 transition-colors" title="Ver detalle">
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Pagination */}
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Ítems por página:</span>
                <select value={pageSize} onChange={(e) => { setPageSize(+e.target.value); setPage(1); }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs focus:outline-none">
                  {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <span className="ml-2">{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, transactions.length)} de {transactions.length}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Página</span>
                <input type="number" min={1} max={totalPages} value={page} onChange={(e) => setPage(Math.min(totalPages, Math.max(1, +e.target.value)))}
                  className="w-12 rounded-lg border border-slate-200 px-2 py-1 text-center text-xs focus:outline-none" />
                <span>de {totalPages}</span>
                <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}
                  className="rounded-lg border border-slate-200 p-1 text-slate-400 hover:bg-slate-50 disabled:opacity-40">‹</button>
                <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                  className="rounded-lg border border-slate-200 p-1 text-slate-400 hover:bg-slate-50 disabled:opacity-40">›</button>
              </div>
            </div>
          </>
        )}
      </SoftCard>

      {/* Footer actions */}
      <div className="flex justify-end gap-2 pb-4">
        <Button variant="ghost" onClick={onBack}>Posponer</Button>
        <Button
          disabled={!!bankStatement && Math.abs(diff) >= 0.01}
          onClick={() => { if (!bankStatement || Math.abs(diff) < 0.01) onBack(); }}
        >
          Conciliar
        </Button>
      </div>
    </div>
  );
}
