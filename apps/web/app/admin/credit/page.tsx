'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { apiFetch } from '../../../lib/api';
import { AdminShell } from '../../../components/admin/AdminShell';
import { Stat, Button, Drawer, Field, inputClass, Pill, DataTable, type Column } from '../../../components/ui';

interface Installment { id: string; number: number; dueDate: string; amount: string; paidAmount: string; status: string; }
interface Payment { id: string; amount: string; method: string; isDownPayment: boolean; note: string | null; createdAt: string; }
interface PromissoryNote { number: string; amount: string; amountInWords: string; legalText: string; debtorSnapshot: Record<string, string | null>; }
interface CreditSale {
  id: string; principal: string; downPayment: string; financedAmount: string; balance: string;
  installmentsCount: number; frequency: string; firstDueDate: string; lateFeePercent: string; status: string;
  customer: { id: string; name: string; phone: string | null; docNumber?: string | null; docType?: string } | null;
  sale?: { invoiceNumber: string | null; ncf: string | null; createdAt: string };
  installments: Installment[]; payments: Payment[]; promissoryNote: PromissoryNote | null;
}
interface CustomerOpt { id: string; name: string }
interface ProductOpt { id: string; name: string; price: number }

const STATUS_TONE: Record<string, 'blue' | 'rose' | 'emerald' | 'slate'> = { OPEN: 'blue', OVERDUE: 'rose', PAID: 'emerald', CANCELLED: 'slate' };
const STATUS_LABEL: Record<string, string> = { OPEN: 'Al día', OVERDUE: 'En mora', PAID: 'Saldado', CANCELLED: 'Cancelado' };
const INST_COLOR: Record<string, string> = { PENDING: 'text-slate-500', PARTIAL: 'text-amber-600', PAID: 'text-emerald-600', OVERDUE: 'text-rose-600' };
const money = (n: string | number) => `RD$ ${Number(n).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function CreditPage() {
  const { user, can } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const [dash, setDash] = useState<{ porCobrar: number; vencido: number; cuentas: Record<string, number> } | null>(null);
  const [list, setList] = useState<CreditSale[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selected, setSelected] = useState<CreditSale | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  // nueva venta a crédito
  const [showForm, setShowForm] = useState(false);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [fCustomer, setFCustomer] = useState('');
  const [items, setItems] = useState<{ productId: string; name: string; quantity: number; unitPrice: number }[]>([]);
  const [pSearch, setPSearch] = useState('');
  const [down, setDown] = useState('0');
  const [count, setCount] = useState('3');
  const [freq, setFreq] = useState('MONTHLY');
  const [intervalDays, setIntervalDays] = useState('10');
  const [firstDue, setFirstDue] = useState('');
  const [lateFee, setLateFee] = useState('0');

  // abono / mora
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('CASH');
  const [moraInput, setMoraInput] = useState('');

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: '500' });
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const [d, l] = await Promise.all([
        apiFetch<typeof dash>('/credit/dashboard', tenantId),
        apiFetch<{ rows: CreditSale[] }>(`/credit?${params.toString()}`, tenantId),
      ]);
      setDash(d); setList(l.rows);
    } catch (e) { setError(e instanceof Error ? e.message : 'Error'); }
    finally { setLoading(false); }
  }, [tenantId, statusFilter]);
  useEffect(() => { loadList(); }, [loadList]);

  const openForm = async () => {
    setShowForm(true);
    try {
      const [cs, ps] = await Promise.all([
        apiFetch<CustomerOpt[]>('/customers?onlyActive=true', tenantId),
        apiFetch<ProductOpt[]>('/catalog/products', tenantId),
      ]);
      setCustomers(cs); setProducts(ps);
    } catch { /* ignore */ }
  };

  const openDetail = async (id: string) => {
    try { const c = await apiFetch<CreditSale>(`/credit/${id}`, tenantId); setSelected(c); setPayAmount(''); setMoraInput(Number(c.lateFeePercent).toString()); }
    catch (e) { setError(e instanceof Error ? e.message : 'Error'); }
  };

  const addProduct = (p: ProductOpt) => {
    setItems((prev) => { const ex = prev.find((i) => i.productId === p.id); if (ex) return prev.map((i) => i.productId === p.id ? { ...i, quantity: i.quantity + 1 } : i); return [...prev, { productId: p.id, name: p.name, quantity: 1, unitPrice: p.price }]; });
    setPSearch('');
  };
  const total = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);

  const createCredit = async () => {
    setBusy(true); setError('');
    try {
      await apiFetch('/credit/checkout', tenantId, { method: 'POST', body: JSON.stringify({ customerId: fCustomer, items: items.map((i) => ({ productId: i.productId, quantity: i.quantity, unitPrice: i.unitPrice })), downPayment: parseFloat(down) || 0, installmentsCount: parseInt(count, 10) || 1, frequency: freq, intervalDays: freq === 'CUSTOM' ? parseInt(intervalDays, 10) || 1 : undefined, firstDueDate: firstDue, lateFeePercent: parseFloat(lateFee) || 0 }) });
      setShowForm(false); setItems([]); setFCustomer(''); setDown('0'); setFirstDue(''); loadList();
    } catch (e) { setError(e instanceof Error ? e.message : 'Error creando venta a crédito'); }
    finally { setBusy(false); }
  };

  const registerPayment = async (amountOverride?: number) => {
    if (!selected) return;
    const amount = amountOverride ?? (parseFloat(payAmount) || 0);
    if (amount <= 0) return;
    setBusy(true); setError('');
    try { const updated = await apiFetch<CreditSale>(`/credit/${selected.id}/payments`, tenantId, { method: 'POST', body: JSON.stringify({ amount, method: payMethod }) }); setSelected(updated); setPayAmount(''); loadList(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Error registrando abono'); }
    finally { setBusy(false); }
  };

  const settleAll = async () => {
    if (!selected) return;
    const balance = Number(selected.balance);
    if (balance <= 0) return;
    if (!confirm(`¿Saldar la cuenta completa de ${selected.customer?.name}?\nSe registrará un pago de ${money(balance)}.`)) return;
    await registerPayment(balance);
  };

  const saveMora = async (value: number) => {
    if (!selected) return;
    setBusy(true); setError('');
    try { const updated = await apiFetch<CreditSale>(`/credit/${selected.id}/late-fee`, tenantId, { method: 'PATCH', body: JSON.stringify({ lateFeePercent: value }) }); setSelected(updated); setMoraInput(Number(updated.lateFeePercent).toString()); loadList(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Error actualizando la mora'); }
    finally { setBusy(false); }
  };

  const printNote = (c: CreditSale) => {
    if (!c.promissoryNote) return;
    const n = c.promissoryNote;
    const w = window.open('', '_blank', 'width=720,height=900');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Pagaré ${n.number}</title>
      <style>body{font-family:'Times New Roman',serif;padding:48px;color:#1a1a1a;line-height:1.8;max-width:720px;margin:auto}
      h1{text-align:center;font-size:20px;letter-spacing:2px}.n{text-align:right;color:#555}.amt{font-size:18px;font-weight:bold;text-align:center;margin:24px 0}</style></head><body>
      <p class="n">Pagaré No. ${n.number}</p><h1>PAGARÉ</h1><div class="amt">${money(n.amount)}</div>
      <p>${n.legalText}</p><p style="margin-top:48px">_______________________________<br>${n.debtorSnapshot?.name ?? ''}</p>
      <script>window.print()</script></body></html>`);
    w.document.close();
  };

  const filteredProducts = pSearch.trim() ? products.filter((p) => p.name.toLowerCase().includes(pSearch.trim().toLowerCase())).slice(0, 6) : [];

  const columns: Column<CreditSale>[] = [
    { key: 'client', header: 'Cliente', sortable: true, value: (c) => c.customer?.name ?? '', render: (c) => <span className="font-medium text-slate-800">{c.customer?.name ?? '—'}</span> },
    { key: 'factura', header: 'Factura', value: (c) => c.sale?.invoiceNumber ?? '', render: (c) => <span className="font-mono text-xs text-slate-500">{c.sale?.invoiceNumber ?? '—'}</span> },
    { key: 'status', header: 'Estado', value: (c) => c.status, render: (c) => <Pill tone={STATUS_TONE[c.status] ?? 'slate'}>{STATUS_LABEL[c.status]}</Pill> },
    { key: 'financed', header: 'Financiado', align: 'right', value: (c) => Number(c.financedAmount), render: (c) => money(c.financedAmount) },
    { key: 'balance', header: 'Balance', align: 'right', sortable: true, value: (c) => Number(c.balance), render: (c) => <span className={Number(c.balance) > 0 ? 'font-semibold text-rose-600' : 'text-slate-400'}>{money(c.balance)}</span> },
  ];

  const toolbar = (
    <div className="flex gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
      {['ALL', 'OPEN', 'OVERDUE', 'PAID'].map((s) => (
        <button key={s} onClick={() => setStatusFilter(s)} className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${statusFilter === s ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>
          {s === 'ALL' ? 'Todas' : STATUS_LABEL[s]}
        </button>
      ))}
    </div>
  );

  return (
    <AdminShell
      title="Crédito & Cuentas por cobrar"
      subtitle="Ventas a crédito, cuotas, abonos y mora"
      actions={can('credit.sell') ? <Button onClick={openForm}>+ Nueva venta a crédito</Button> : undefined}
    >
      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Total por cobrar" value={money(dash?.porCobrar ?? 0)} icon="💳" tone="indigo" />
        <Stat label="En mora" value={money(dash?.vencido ?? 0)} icon="⏰" tone="rose" accent="text-rose-600" />
        <Stat label="Cuentas activas" value={(dash?.cuentas?.OPEN ?? 0) + (dash?.cuentas?.OVERDUE ?? 0)} icon="📋" />
      </div>

      <DataTable
        columns={columns}
        rows={list}
        getRowId={(c) => c.id}
        loading={loading}
        searchPlaceholder="Buscar por cliente…"
        searchKeys={(c) => `${c.customer?.docNumber ?? ''} ${c.customer?.phone ?? ''} ${c.sale?.invoiceNumber ?? ''}`}
        noun="cuentas"
        emptyIcon="💳"
        emptyTitle="Sin cuentas por cobrar"
        toolbar={toolbar}
        onRowClick={(c) => openDetail(c.id)}
        rowActions={(c) => <button onClick={() => openDetail(c.id)} className="rounded-lg px-2 py-1 text-xs font-semibold text-indigo-600 hover:bg-indigo-50">Ver →</button>}
      />

      {/* Drawer: detalle de la cuenta */}
      <Drawer open={!!selected} onClose={() => setSelected(null)} title={selected?.customer?.name ?? 'Cuenta'} description={selected ? `${selected.sale?.invoiceNumber ?? ''} · Balance ${money(selected.balance)}` : ''}>
        {selected && (
          <div className="space-y-4">
            <div className="flex justify-end"><Button variant="ghost" size="sm" onClick={() => printNote(selected)} disabled={!selected.promissoryNote}>🖨 Pagaré</Button></div>

            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full text-xs">
                <thead className="bg-slate-50/60"><tr className="text-left text-slate-400"><th className="px-3 py-2">Cuota</th><th className="px-3 py-2">Vence</th><th className="px-3 py-2 text-right">Monto</th><th className="px-3 py-2 text-right">Pagado</th></tr></thead>
                <tbody>
                  {selected.installments.map((i) => (
                    <tr key={i.id} className="border-t border-slate-100">
                      <td className="px-3 py-1.5 font-semibold">#{i.number}</td>
                      <td className={`px-3 py-1.5 ${INST_COLOR[i.status]}`}>{new Date(i.dueDate).toLocaleDateString('es-DO')}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{Number(i.amount).toFixed(2)}</td>
                      <td className={`px-3 py-1.5 text-right tabular-nums ${INST_COLOR[i.status]}`}>{Number(i.paidAmount).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selected.status !== 'PAID' && selected.status !== 'CANCELLED' && can('credit.payment') && (
              <div className="space-y-2 rounded-xl border border-slate-200 p-3">
                <div className="flex gap-2">
                  <input type="number" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="Monto abono" className={`${inputClass} flex-1`} />
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className={inputClass}><option value="CASH">Efectivo</option><option value="TRANSFER">Transfer.</option><option value="CARD">Tarjeta</option></select>
                  <Button variant="secondary" onClick={() => registerPayment()} disabled={busy || !payAmount}>Abonar</Button>
                </div>
                <Button onClick={settleAll} disabled={busy || Number(selected.balance) <= 0} className="w-full">✓ Saldar cuenta completa — {money(selected.balance)}</Button>
              </div>
            )}

            {selected.status !== 'CANCELLED' && can('credit.sell') && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="mb-1 text-xs font-bold uppercase text-amber-700">Mora / recargo por atraso</p>
                <div className="flex items-center gap-2">
                  <input type="number" min={0} step="0.5" value={moraInput} onChange={(e) => setMoraInput(e.target.value)} className="w-20 rounded-lg border border-amber-300 px-2 py-1.5 text-right text-sm" />
                  <span className="text-sm text-slate-600">%</span>
                  <Button size="sm" onClick={() => saveMora(parseFloat(moraInput) || 0)} disabled={busy} className="!bg-amber-600 hover:!bg-amber-500">Guardar</Button>
                  <button onClick={() => saveMora(0)} disabled={busy || Number(selected.lateFeePercent) === 0} className="rounded-lg border border-amber-400 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-100 disabled:opacity-40">Condonar (0%)</button>
                </div>
                <p className="mt-1 text-[11px] text-amber-600">Mora actual: {Number(selected.lateFeePercent).toFixed(2)}%. Condónala para no cobrar recargo a este cliente.</p>
              </div>
            )}

            {selected.payments.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-bold uppercase text-slate-400">Abonos</p>
                {selected.payments.map((p) => (
                  <div key={p.id} className="flex justify-between border-t border-slate-100 py-1.5 text-xs">
                    <span>{new Date(p.createdAt).toLocaleDateString('es-DO')} · {p.method}{p.isDownPayment ? ' (inicial)' : ''}</span>
                    <span className="font-semibold tabular-nums text-emerald-600">{money(p.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Drawer: nueva venta a crédito */}
      <Drawer
        open={showForm}
        onClose={() => setShowForm(false)}
        title="Nueva venta a crédito"
        description="Requiere caja abierta a tu nombre (el inicial entra a caja)"
        width="max-w-2xl"
        footer={
          <div className="flex items-center justify-between gap-3">
            <div className="text-right text-sm"><span className="text-slate-500">Total </span><span className="font-bold tabular-nums">{money(total)}</span><span className="ml-3 text-slate-500">Financiado </span><span className="font-bold tabular-nums text-indigo-700">{money(Math.max(0, total - (parseFloat(down) || 0)))}</span></div>
            <div className="flex gap-2"><Button variant="ghost" onClick={() => setShowForm(false)}>Cancelar</Button><Button onClick={createCredit} disabled={busy || !fCustomer || items.length === 0 || !firstDue}>{busy ? 'Procesando…' : 'Crear'}</Button></div>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Cliente" className="sm:col-span-2"><select value={fCustomer} onChange={(e) => setFCustomer(e.target.value)} className={inputClass}><option value="">— Selecciona —</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="# Cuotas"><input type="number" min={1} value={count} onChange={(e) => setCount(e.target.value)} className={inputClass} /></Field>
            <Field label="Frecuencia"><select value={freq} onChange={(e) => setFreq(e.target.value)} className={inputClass}><option value="DAILY">Diaria</option><option value="WEEKLY">Semanal</option><option value="BIWEEKLY">Quincenal</option><option value="MONTHLY">Mensual</option><option value="CUSTOM">Cada X días…</option></select></Field>
            {freq === 'CUSTOM' && <Field label="Cada cuántos días"><input type="number" min={1} value={intervalDays} onChange={(e) => setIntervalDays(e.target.value)} className={inputClass} /></Field>}
            <Field label="Inicial (RD$)"><input type="number" value={down} onChange={(e) => setDown(e.target.value)} className={inputClass} /></Field>
            <Field label="1ra cuota"><input type="date" value={firstDue} onChange={(e) => setFirstDue(e.target.value)} className={inputClass} /></Field>
            <Field label="Mora (%)"><input type="number" value={lateFee} onChange={(e) => setLateFee(e.target.value)} className={inputClass} /></Field>
          </div>

          <div className="relative">
            <Field label="Agregar producto"><input value={pSearch} onChange={(e) => setPSearch(e.target.value)} placeholder="Buscar producto…" className={inputClass} /></Field>
            {filteredProducts.length > 0 && (
              <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-float">
                {filteredProducts.map((p) => <button key={p.id} onClick={() => addProduct(p)} className="flex w-full justify-between px-3 py-2 text-left text-sm hover:bg-indigo-50"><span>{p.name}</span><span className="text-slate-500">RD$ {p.price.toFixed(2)}</span></button>)}
              </div>
            )}
          </div>
          {items.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <tbody>
                  {items.map((i) => (
                    <tr key={i.productId} className="border-t border-slate-100 first:border-t-0">
                      <td className="px-3 py-2">{i.name}</td>
                      <td className="px-3 py-2 text-right"><input type="number" min={1} value={i.quantity} onChange={(e) => setItems((prev) => prev.map((x) => x.productId === i.productId ? { ...x, quantity: Math.max(1, parseInt(e.target.value, 10) || 1) } : x))} className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-right" /></td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(i.quantity * i.unitPrice)}</td>
                      <td className="px-2 py-2 text-right"><button onClick={() => setItems((prev) => prev.filter((x) => x.productId !== i.productId))} className="text-slate-300 hover:text-rose-500">✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Drawer>
    </AdminShell>
  );
}
