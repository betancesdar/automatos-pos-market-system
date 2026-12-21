'use client';
import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../lib/api';
import {
  SoftCard, Button, Field, inputClass,
  EmptyState, TableShell, thClass, tdClass, trClass, theadClass, Pill,
} from '../ui';

type View = 'list' | 'new';
type IncomeType = 'INVOICE' | 'OTHER';

interface ReceivedPayment {
  id: string;
  source?: 'PAYMENT' | 'SALE';
  reference?: string | null;
  number?: number;
  type: string;
  customer?: { name: string } | null;
  customerName?: string | null;
  bankAccount?: { name: string } | null;
  date: string;
  createdAt: string;
  amount: string;
  reconciled: boolean;
  description?: string | null;
  creditSaleId?: string | null;
  invoiceNumber?: string | null;
  ncf?: string | null;
  paymentMethod?: string | null;
}

interface CreditSalePending {
  id: string;
  balance: string;
  sale: { invoiceNumber?: string | null; ncf?: string | null; total: string; createdAt: string };
}

interface Customer { id: string; name: string }
interface BankAccount { id: string; name: string; type: string }

const fmt = (n: string | number) =>
  'RD$ ' + Number(n).toLocaleString('es-DO', { minimumFractionDigits: 2 });

const fmtDate = (d: string) =>
  new Date(d).toLocaleDateString('es-DO', { day: '2-digit', month: '2-digit', year: 'numeric' });

const padNum = (n: number) => `PR-${String(n).padStart(6, '0')}`;

interface Props { tenantId: string; canManage: boolean }

export function ReceivedPaymentsPanel({ tenantId, canManage }: Props) {
  const [view, setView] = useState<View>('list');

  // ─── list state ───────────────────────────────────────────────────
  const [payments, setPayments] = useState<ReceivedPayment[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const perPage = 20;

  const loadList = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page) });
      if (search) qs.set('search', search);
      const res = await apiFetch<{ data: ReceivedPayment[]; total: number }>(
        `/received-payments/income?${qs}`, tenantId,
      );
      setPayments(res.data ?? []);
      setTotal(res.total ?? 0);
    } finally {
      setLoading(false);
    }
  }, [tenantId, page, search]);

  useEffect(() => { loadList(); }, [loadList]);

  const handleDelete = async (id: string) => {
    if (!canManage) return;
    if (!confirm('¿Eliminar este pago? Esta acción revertirá el abono aplicado.')) return;
    await apiFetch(`/received-payments/${id}`, tenantId, { method: 'DELETE' });
    loadList();
  };

  // ─── new form state ───────────────────────────────────────────────
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [nextNum, setNextNum] = useState(1);
  const [incomeType, setIncomeType] = useState<IncomeType>('INVOICE');
  const [customerId, setCustomerId] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [pendingInvoices, setPendingInvoices] = useState<CreditSalePending[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<CreditSalePending | null>(null);
  const [applyAmount, setApplyAmount] = useState('');
  const [saving, setSaving] = useState(false);

  const openNew = async () => {
    if (!tenantId) return;
    try {
      const [custRes, baRes, numRes] = await Promise.all([
        apiFetch<Customer[]>('/customers', tenantId),
        apiFetch<BankAccount[]>('/banks', tenantId),
        apiFetch<{ number: number }>('/received-payments/next-number', tenantId),
      ]);
      setCustomers(Array.isArray(custRes) ? custRes : []);
      setBankAccounts(Array.isArray(baRes) ? baRes : []);
      setNextNum(numRes.number ?? 1);
      setIncomeType('INVOICE');
      setCustomerId(''); setBankAccountId(''); setPaymentMethod('CASH');
      setDate(new Date().toISOString().split('T')[0]);
      setNotes(''); setDescription(''); setAmount('');
      setPendingInvoices([]); setSelectedInvoice(null); setApplyAmount('');
      setView('new');
    } catch (e) {
      alert(`Error al cargar el formulario: ${e instanceof Error ? e.message : e}`);
    }
  };

  useEffect(() => {
    if (!tenantId || incomeType !== 'INVOICE' || !customerId) {
      setPendingInvoices([]); setSelectedInvoice(null); return;
    }
    apiFetch<CreditSalePending[]>(
      `/received-payments/pending-invoices?customerId=${customerId}`, tenantId,
    ).then(setPendingInvoices).catch(() => setPendingInvoices([]));
  }, [tenantId, customerId, incomeType]);

  const selectInvoice = (inv: CreditSalePending) => {
    setSelectedInvoice(inv);
    setApplyAmount(Number(inv.balance).toFixed(2));
    setAmount(Number(inv.balance).toFixed(2));
  };

  const handleSave = async () => {
    if (!tenantId) return;
    if (!bankAccountId) { alert('Selecciona una cuenta bancaria'); return; }
    if (!paymentMethod) { alert('Selecciona una forma de pago'); return; }
    const finalAmount = incomeType === 'INVOICE' ? Number(applyAmount || amount) : Number(amount);
    if (!finalAmount) { alert('El monto debe ser mayor a 0'); return; }

    setSaving(true);
    try {
      await apiFetch('/received-payments', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          type: incomeType,
          customerId: customerId || null,
          customerName: customers.find(c => c.id === customerId)?.name ?? null,
          bankAccountId,
          paymentMethod,
          date,
          amount: finalAmount,
          notes: notes || null,
          description: description || null,
          creditSaleId: incomeType === 'INVOICE' ? (selectedInvoice?.id ?? null) : null,
        }),
      });
      setView('list');
      loadList();
    } finally {
      setSaving(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const start = (page - 1) * perPage + 1;
  const end = Math.min(page * perPage, total);

  // ─── List view ────────────────────────────────────────────────────
  if (view === 'list') {
    return (
      <div className="space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-800">Pagos recibidos</h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Registra y organiza todos los pagos que recibes en tu empresa.
            </p>
          </div>
          {canManage && (
            <Button onClick={openNew} className="shrink-0">+ Nuevo pago recibido</Button>
          )}
        </div>

        <SoftCard>
          <div className="mb-4 flex items-center gap-3">
            <input
              className={inputClass + ' max-w-xs'}
              placeholder="Buscar por cliente, número..."
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }}
            />
            <button className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50">
              ⚙ Filtrar
            </button>
          </div>

          {loading ? (
            <p className="py-8 text-center text-sm text-slate-400">Cargando...</p>
          ) : payments.length === 0 ? (
            <EmptyState title="Sin pagos recibidos" hint="Registra el primer pago recibido" />
          ) : (
            <TableShell>
              <thead className={theadClass}>
                <tr>
                  <th className="w-8 px-3"><input type="checkbox" className="rounded" /></th>
                  <th className={thClass}>Número</th>
                  <th className={thClass}>Cliente</th>
                  <th className={thClass}>Detalles</th>
                  <th className={thClass}>Creación</th>
                  <th className={thClass}>Cuenta bancaria</th>
                  <th className={thClass}>Estado</th>
                  <th className={thClass + ' text-right'}>Monto</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {payments.map(p => (
                  <tr key={p.id} className={trClass}>
                    <td className="px-3"><input type="checkbox" className="rounded" /></td>
                    <td className={tdClass + ' font-mono text-sm'}>{p.reference ?? (p.number ? padNum(p.number) : '—')}</td>
                    <td className={tdClass}>
                      {p.customer?.name ?? p.customerName ?? (
                        <span className="text-slate-400">Sin cliente</span>
                      )}
                    </td>
                    <td className={tdClass + ' max-w-[180px] truncate text-sm text-slate-500'}>
                      {p.source === 'SALE'
                        ? (p.description ?? `Factura ${p.invoiceNumber ?? ''}`)
                        : p.type === 'INVOICE'
                          ? `Crédito: ${(p.creditSaleId ?? '').slice(0, 8)}...`
                          : ((p.description ?? '').slice(0, 30) + ((p.description?.length ?? 0) > 30 ? '...' : ''))}
                    </td>
                    <td className={tdClass + ' text-sm text-slate-500'}>{fmtDate(p.createdAt)}</td>
                    <td className={tdClass + ' text-sm text-slate-500'}>
                      {p.bankAccount?.name ?? '—'}
                    </td>
                    <td className={tdClass}>
                      <Pill tone={p.reconciled ? 'emerald' : 'slate'}>
                        {p.reconciled ? 'Conciliado' : '○ No conciliado'}
                      </Pill>
                    </td>
                    <td className={tdClass + ' text-right font-medium'}>{fmt(p.amount)}</td>
                    <td className="relative px-2">
                      <div className="group relative inline-block">
                        <button className="rounded p-1 text-slate-400 hover:text-slate-700">⋮</button>
                        <div className="absolute right-0 top-6 z-10 hidden min-w-[120px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg group-hover:block">
                          <button
                            onClick={() => handleDelete(p.id)}
                            className="w-full px-3 py-1.5 text-left text-sm text-rose-600 hover:bg-rose-50"
                          >
                            Eliminar
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableShell>
          )}

          {total > 0 && (
            <div className="mt-4 flex items-center justify-between text-sm text-slate-500">
              <div className="flex items-center gap-2">
                <span>Ítems por página:</span>
                <select className="rounded border border-slate-300 px-2 py-1 text-sm">
                  <option>20</option>
                </select>
              </div>
              <div className="flex items-center gap-3">
                <span>{start}–{end} de {total}</span>
                <div className="flex items-center gap-1">
                  <span>Página</span>
                  <input
                    type="number" value={page} min={1} max={totalPages}
                    onChange={e => setPage(Math.max(1, Math.min(totalPages, Number(e.target.value))))}
                    className="w-12 rounded border border-slate-300 px-2 py-1 text-center text-sm"
                  />
                  <span>de {totalPages}</span>
                </div>
                <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
                  className="rounded p-1 hover:bg-slate-100 disabled:opacity-30">‹</button>
                <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}
                  className="rounded p-1 hover:bg-slate-100 disabled:opacity-30">›</button>
              </div>
            </div>
          )}
        </SoftCard>
      </div>
    );
  }

  // ─── New payment form ─────────────────────────────────────────────
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold text-slate-800">Nuevo pago recibido</h1>

      <SoftCard>
        {/* Card header */}
        <div className="mb-6 flex items-start justify-between border-b border-slate-100 pb-4">
          <span className="text-sm font-medium text-slate-700">Automatos</span>
          <div className="text-right">
            <span className="rounded border border-slate-300 px-2 py-0.5 text-sm font-medium text-slate-700">
              No. {nextNum}
            </span>
            <p className="mt-0.5 text-xs text-slate-400">Recibo de caja ✏</p>
          </div>
        </div>

        {/* Row 1 */}
        <div className="mb-4 grid grid-cols-3 gap-4">
          <Field label="Cliente">
            <select className={inputClass} value={customerId} onChange={e => setCustomerId(e.target.value)}>
              <option value="">Seleccionar</option>
              {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Cuenta bancaria *">
            <select className={inputClass} value={bankAccountId} onChange={e => setBankAccountId(e.target.value)}>
              <option value="">Seleccionar</option>
              {bankAccounts.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          <Field label="Fecha de pago *">
            <input type="date" className={inputClass} value={date} onChange={e => setDate(e.target.value)} />
          </Field>
        </div>

        {/* Row 2 */}
        <div className="mb-6 grid grid-cols-2 gap-4">
          <Field label="Forma de pago *">
            <select className={inputClass} value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}>
              <option value="CASH">Efectivo</option>
              <option value="CARD">Tarjeta</option>
              <option value="TRANSFER">Transferencia</option>
              <option value="CHECK">Cheque</option>
            </select>
          </Field>
          <Field label="Centro de costo">
            <select className={inputClass}><option value="">Seleccionar</option></select>
          </Field>
        </div>

        {/* Tipo de ingreso toggle */}
        <div className="mb-6">
          <p className="mb-2 text-sm font-medium text-slate-700">Tipo de ingreso</p>
          <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {(['INVOICE', 'OTHER'] as IncomeType[]).map(t => (
              <button
                key={t}
                onClick={() => setIncomeType(t)}
                className={`flex-1 rounded-md px-4 py-2 text-sm font-medium transition-colors ${
                  incomeType === t
                    ? 'border border-slate-200 bg-white text-slate-800 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {t === 'INVOICE' ? 'Pago a factura de cliente' : 'Otros ingresos'}
              </button>
            ))}
          </div>
        </div>

        {/* INVOICE mode */}
        {incomeType === 'INVOICE' && (
          <div className="mb-6">
            {!customerId ? (
              <div className="flex items-center gap-3 rounded-lg border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-700">
                <span>ⓘ</span>
                <span>Selecciona un cliente para traer sus facturas por cobrar.</span>
              </div>
            ) : pendingInvoices.length === 0 ? (
              <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
                <span>ⓘ</span>
                <span>Este cliente no tiene facturas pendientes.</span>
              </div>
            ) : (
              <div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200">
                      <th className="w-8 pb-2" />
                      <th className="pb-2 text-left font-medium text-slate-500">Factura</th>
                      <th className="pb-2 text-left font-medium text-slate-500">Fecha</th>
                      <th className="pb-2 text-right font-medium text-slate-500">Saldo pendiente</th>
                      <th className="pb-2 text-right font-medium text-slate-500">Monto a aplicar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingInvoices.map(inv => (
                      <tr key={inv.id} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="py-2">
                          <input
                            type="radio" name="invoice"
                            checked={selectedInvoice?.id === inv.id}
                            onChange={() => selectInvoice(inv)}
                          />
                        </td>
                        <td className="py-2 font-mono text-xs">
                          {inv.sale.ncf ?? inv.sale.invoiceNumber ?? inv.id.slice(0, 8)}
                        </td>
                        <td className="py-2 text-slate-500">{fmtDate(inv.sale.createdAt)}</td>
                        <td className="py-2 text-right font-medium">{fmt(inv.balance)}</td>
                        <td className="py-2 text-right">
                          {selectedInvoice?.id === inv.id ? (
                            <input
                              type="number" min="0" max={Number(inv.balance)} step="0.01"
                              value={applyAmount}
                              onChange={e => { setApplyAmount(e.target.value); setAmount(e.target.value); }}
                              className={inputClass + ' w-28 text-right'}
                            />
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-3 flex justify-end">
                  <span className="text-base font-semibold text-slate-800">
                    Total: {fmt(applyAmount || '0')}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* OTHER mode */}
        {incomeType === 'OTHER' && (
          <div className="mb-6 grid grid-cols-2 gap-4">
            <Field label="Descripción">
              <input
                className={inputClass} placeholder="Descripción del ingreso"
                value={description} onChange={e => setDescription(e.target.value)}
              />
            </Field>
            <Field label="Monto">
              <input
                type="number" min="0" step="0.01" className={inputClass} placeholder="0.00"
                value={amount} onChange={e => setAmount(e.target.value)}
              />
            </Field>
            <div className="col-span-2 flex justify-end">
              <span className="text-base font-semibold text-slate-800">
                Total: {fmt(amount || '0')}
              </span>
            </div>
          </div>
        )}

        <Field label="Notas">
          <textarea
            rows={3} className={inputClass}
            placeholder="Agrega detalles adicionales que serán visibles en la impresión."
            value={notes} onChange={e => setNotes(e.target.value)}
          />
        </Field>
      </SoftCard>

      <div className="flex justify-end gap-3">
        <Button variant="ghost" onClick={() => setView('list')}>Cancelar</Button>
        <Button onClick={handleSave} disabled={saving}>
          {saving ? 'Guardando...' : 'Guardar'}
        </Button>
      </div>

      {/* Bottom tabs placeholder */}
      <SoftCard>
        <div className="mb-4 flex gap-6 border-b border-slate-200 pb-2">
          <button className="text-sm text-slate-500 hover:text-slate-700">Comentarios</button>
          <button className="border-b-2 border-indigo-600 pb-2 text-sm font-medium text-indigo-600">
            Recordatorios
          </button>
        </div>
        <div className="py-6 text-center">
          <div className="mb-2 text-3xl">🔔</div>
          <p className="text-sm text-slate-400">No hay recordatorios</p>
          <button className="mt-2 text-sm text-indigo-600 hover:underline">
            + Crear nuevo recordatorio
          </button>
        </div>
      </SoftCard>
    </div>
  );
}
