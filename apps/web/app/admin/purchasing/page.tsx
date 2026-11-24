'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { apiFetch } from '../../../lib/api';
import { AdminShell, Card } from '../../../components/admin/AdminShell';
import { Stat, Button, Pill, SegmentedNav, DataTable, inputClass, type Column } from '../../../components/ui';
import { RegisterInvoiceModal } from '../../../components/admin/RegisterInvoiceModal';

interface Supplier {
  id: string; name: string; rnc: string | null; phone: string | null; email: string | null;
  address: string | null; balance: string; active: boolean; notes: string | null;
}
interface InvoiceRow {
  id: string; invoiceNumber: string; ncf: string | null; date: string;
  total: string; balance: string; status: string;
  supplier: { id: string; name: string; rnc: string | null };
}
interface Payment { id: string; amount: string; method: string; note: string | null; createdAt: string }
interface InvoiceItem { id: string; rawName: string; quantity: number; unitCost: string; total: string; product: { id: string; name: string } | null }
interface InvoiceDetail extends InvoiceRow { items: InvoiceItem[]; payments: Payment[]; dueDate: string | null; notes: string | null }
interface Dashboard { totalPayable: string; overduePayable: string; activeSuppliers: number; recentInvoices: InvoiceRow[] }

const STATUS_LABEL: Record<string, string> = { PENDING: 'Pendiente', PARTIAL: 'Abonada', PAID: 'Saldada' };
const money = (n: string | number) => `RD$ ${Number(n).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function PurchasingPage() {
  const { user, can } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const canManage = can?.('purchases.manage') ?? false;

  const [tab, setTab] = useState<'invoices' | 'suppliers'>('invoices');
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceDetail | null>(null);
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [showSupplierForm, setShowSupplierForm] = useState(false);

  // pago
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('CASH');

  // alta proveedor
  const [sName, setSName] = useState('');
  const [sRnc, setSRnc] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sEmail, setSEmail] = useState('');

  const loadDash = useCallback(async () => {
    try { setDash(await apiFetch<Dashboard>('/purchasing/dashboard', tenantId)); } catch { /* ignore */ }
  }, [tenantId]);

  const loadSuppliers = useCallback(async () => {
    try { setSuppliers(await apiFetch<Supplier[]>('/purchasing/suppliers', tenantId)); } catch { /* ignore */ }
  }, [tenantId]);

  const loadInvoices = useCallback(async () => {
    try {
      const q = new URLSearchParams();
      if (statusFilter !== 'ALL') q.set('status', statusFilter);
      if (search.trim()) q.set('search', search.trim());
      const res = await apiFetch<{ rows: InvoiceRow[] }>(`/purchasing/invoices?${q.toString()}`, tenantId);
      setInvoices(res.rows);
    } catch { /* ignore */ }
  }, [tenantId, statusFilter, search]);

  useEffect(() => { if (tenantId) { loadDash(); loadSuppliers(); } }, [tenantId, loadDash, loadSuppliers]);
  useEffect(() => { if (tenantId) loadInvoices(); }, [tenantId, loadInvoices]);

  const openInvoice = async (id: string) => {
    try { setSelectedInvoice(await apiFetch<InvoiceDetail>(`/purchasing/invoices/${id}`, tenantId)); setPayAmount(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Error'); }
  };

  const createSupplier = async () => {
    if (!sName.trim()) { setError('El nombre es obligatorio'); return; }
    setBusy(true); setError('');
    try {
      await apiFetch('/purchasing/suppliers', tenantId, {
        method: 'POST',
        body: JSON.stringify({ name: sName, rnc: sRnc || null, phone: sPhone || null, email: sEmail || null }),
      });
      setSName(''); setSRnc(''); setSPhone(''); setSEmail(''); setShowSupplierForm(false);
      await loadSuppliers(); await loadDash();
    } catch (e) { setError(e instanceof Error ? e.message : 'Error al crear proveedor'); }
    finally { setBusy(false); }
  };

  const pay = async () => {
    if (!selectedInvoice) return;
    const amount = parseFloat(payAmount);
    if (!amount || amount <= 0) { setError('Indica un monto válido'); return; }
    setBusy(true); setError('');
    try {
      const updated = await apiFetch<InvoiceDetail>(`/purchasing/invoices/${selectedInvoice.id}/payments`, tenantId, {
        method: 'POST',
        body: JSON.stringify({ amount, method: payMethod }),
      });
      setSelectedInvoice(updated); setPayAmount('');
      await loadInvoices(); await loadDash(); await loadSuppliers();
    } catch (e) { setError(e instanceof Error ? e.message : 'Error al registrar el pago'); }
    finally { setBusy(false); }
  };

  const saldar = () => { if (selectedInvoice) setPayAmount(selectedInvoice.balance); };

  const statusTone: Record<string, 'amber' | 'blue' | 'emerald'> = { PENDING: 'amber', PARTIAL: 'blue', PAID: 'emerald' };
  const invoiceColumns: Column<InvoiceRow>[] = [
    { key: 'invoiceNumber', header: 'Factura', sortable: true, value: (inv) => inv.invoiceNumber, render: (inv) => <span className="font-medium text-slate-800">{inv.invoiceNumber}{inv.ncf ? <span className="ml-1 text-xs text-slate-400">· {inv.ncf}</span> : ''}</span> },
    { key: 'supplier', header: 'Proveedor', sortable: true, value: (inv) => inv.supplier.name, render: (inv) => inv.supplier.name },
    { key: 'date', header: 'Fecha', sortable: true, value: (inv) => inv.date, render: (inv) => <span className="text-slate-500">{new Date(inv.date).toLocaleDateString('es-DO')}</span> },
    { key: 'total', header: 'Total', align: 'right', sortable: true, value: (inv) => Number(inv.total), render: (inv) => money(inv.total) },
    { key: 'balance', header: 'Saldo', align: 'right', sortable: true, value: (inv) => Number(inv.balance), render: (inv) => <span className={Number(inv.balance) > 0 ? 'font-semibold text-rose-600' : 'text-slate-400'}>{money(inv.balance)}</span> },
    { key: 'status', header: 'Estado', value: (inv) => inv.status, render: (inv) => <Pill tone={statusTone[inv.status] ?? 'slate'}>{STATUS_LABEL[inv.status]}</Pill> },
  ];
  const supplierColumns: Column<Supplier>[] = [
    { key: 'name', header: 'Proveedor', sortable: true, value: (s) => s.name, render: (s) => <span className="font-medium text-slate-800">{s.name}</span> },
    { key: 'rnc', header: 'RNC', value: (s) => s.rnc ?? '', render: (s) => s.rnc || '—' },
    { key: 'phone', header: 'Teléfono', value: (s) => s.phone ?? '', render: (s) => s.phone || '—' },
    { key: 'balance', header: 'Saldo por pagar', align: 'right', sortable: true, value: (s) => Number(s.balance), render: (s) => <span className={Number(s.balance) > 0 ? 'font-semibold text-rose-600' : 'text-slate-400'}>{money(s.balance)}</span> },
  ];

  return (
    <AdminShell title="Compras" subtitle="Proveedores, facturas y cuentas por pagar"
      actions={canManage && (
        <Button onClick={() => { if (suppliers.length) { setShowInvoiceModal(true); } else { setTab('suppliers'); setShowSupplierForm(true); } }}>+ Registrar factura</Button>
      )}>
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}

      {/* Métricas */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Stat label="Total por pagar" value={dash ? money(dash.totalPayable) : '—'} icon="💸" tone="rose" accent="text-rose-600" />
        <Stat label="Vencido" value={dash ? money(dash.overduePayable) : '—'} icon="⏰" tone="amber" accent="text-amber-600" />
        <Stat label="Proveedores activos" value={dash?.activeSuppliers ?? '—'} icon="🏭" tone="indigo" />
      </section>

      <SegmentedNav layoutId="pur-tab" items={[{ key: 'invoices', label: 'Facturas' }, { key: 'suppliers', label: 'Proveedores' }]} active={tab} onChange={(k) => setTab(k as typeof tab)} />

      {tab === 'invoices' && (
        <DataTable
          columns={invoiceColumns}
          rows={invoices}
          getRowId={(inv) => inv.id}
          noun="facturas"
          emptyIcon="🧾"
          emptyTitle="Sin facturas de compra todavía"
          onRowClick={(inv) => openInvoice(inv.id)}
          toolbar={
            <>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar factura, NCF o proveedor…" className={`${inputClass} min-w-56 flex-1`} />
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-sm">
                <option value="ALL">Todas</option><option value="PENDING">Pendientes</option><option value="PARTIAL">Abonadas</option><option value="PAID">Saldadas</option>
              </select>
            </>
          }
        />
      )}

      {tab === 'suppliers' && (
        <section className="space-y-4">
          {canManage && <div className="flex justify-end"><Button variant={showSupplierForm ? 'ghost' : 'secondary'} onClick={() => setShowSupplierForm((v) => !v)}>{showSupplierForm ? 'Cerrar' : '+ Nuevo proveedor'}</Button></div>}
          {showSupplierForm && (
            <Card>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <input value={sName} onChange={(e) => setSName(e.target.value)} placeholder="Nombre / Razón social" className={inputClass} />
                <input value={sRnc} onChange={(e) => setSRnc(e.target.value)} placeholder="RNC (opcional)" className={inputClass} />
                <input value={sPhone} onChange={(e) => setSPhone(e.target.value)} placeholder="Teléfono" className={inputClass} />
                <input value={sEmail} onChange={(e) => setSEmail(e.target.value)} placeholder="Email" className={inputClass} />
              </div>
              <div className="mt-3 flex justify-end"><Button onClick={createSupplier} disabled={busy}>{busy ? 'Guardando…' : 'Crear proveedor'}</Button></div>
            </Card>
          )}
          <DataTable
            columns={supplierColumns}
            rows={suppliers}
            getRowId={(s) => s.id}
            searchPlaceholder="Buscar proveedor…"
            noun="proveedores"
            emptyIcon="🏭"
            emptyTitle="Sin proveedores todavía"
            onRowClick={(s) => setSelectedSupplier(s)}
          />
        </section>
      )}

      {/* Modal registrar factura */}
      {showInvoiceModal && (
        <RegisterInvoiceModal
          tenantId={tenantId}
          suppliers={suppliers.map((s) => ({ id: s.id, name: s.name, rnc: s.rnc }))}
          onClose={() => setShowInvoiceModal(false)}
          onDone={() => { setShowInvoiceModal(false); loadInvoices(); loadDash(); loadSuppliers(); }}
        />
      )}

      {/* Detalle de factura con pago */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setSelectedInvoice(null)}>
          <div onClick={(e) => e.stopPropagation()} className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Factura {selectedInvoice.invoiceNumber}</h3>
                <p className="text-xs text-slate-500">{selectedInvoice.supplier.name} · {new Date(selectedInvoice.date).toLocaleDateString('es-DO')}</p>
              </div>
              <button onClick={() => setSelectedInvoice(null)} className="text-slate-400 hover:text-slate-700">✕</button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-lg font-bold tabular-nums">{money(selectedInvoice.total)}</p><p className="text-xs text-slate-500">Total</p></div>
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3"><p className="text-lg font-bold tabular-nums text-rose-600">{money(selectedInvoice.balance)}</p><p className="text-xs text-rose-500">Saldo</p></div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="mt-1 text-sm font-semibold">{STATUS_LABEL[selectedInvoice.status]}</p><p className="text-xs text-slate-500">Estado</p></div>
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-200">
                <table className="w-full text-sm">
                  <thead><tr className="bg-slate-50 text-left text-xs text-slate-500"><th className="px-3 py-2">Línea</th><th className="px-3 py-2">Producto</th><th className="px-3 py-2 text-right">Cant.</th><th className="px-3 py-2 text-right">Costo</th></tr></thead>
                  <tbody>
                    {selectedInvoice.items.map((it) => (
                      <tr key={it.id} className="border-t border-slate-100">
                        <td className="px-3 py-1.5 text-slate-700">{it.rawName}</td>
                        <td className="px-3 py-1.5 text-xs">{it.product ? <span className="text-emerald-600">✓ {it.product.name}</span> : <span className="text-slate-400">—</span>}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{it.quantity}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{money(it.unitCost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedInvoice.payments.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-slate-500">Pagos</p>
                  <div className="space-y-1">
                    {selectedInvoice.payments.map((p) => (
                      <div key={p.id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-sm">
                        <span className="text-slate-500">{new Date(p.createdAt).toLocaleDateString('es-DO')} · {p.method}</span>
                        <span className="font-semibold tabular-nums text-emerald-600">{money(p.amount)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {canManage && selectedInvoice.status !== 'PAID' && (
                <div className="rounded-xl border border-slate-200 p-4">
                  <p className="mb-2 text-sm font-semibold text-slate-700">Registrar pago</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="number" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="Monto"
                      className="w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                      <option value="CASH">Efectivo</option><option value="TRANSFER">Transferencia</option><option value="CARD">Tarjeta</option>
                    </select>
                    <button onClick={saldar} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50">Saldar todo</button>
                    <button onClick={pay} disabled={busy} className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50">
                      {busy ? '…' : 'Pagar'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Detalle de proveedor */}
      {selectedSupplier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setSelectedSupplier(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">{selectedSupplier.name}</h3>
                {selectedSupplier.rnc && <p className="text-sm text-slate-500">RNC: {selectedSupplier.rnc}</p>}
              </div>
              <button onClick={() => setSelectedSupplier(null)} className="text-slate-400 hover:text-slate-700">✕</button>
            </div>
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-center">
              <p className="text-2xl font-black tabular-nums text-rose-600">{money(selectedSupplier.balance)}</p>
              <p className="text-xs text-rose-500">Saldo por pagar</p>
            </div>
            <div className="space-y-1 text-sm text-slate-600">
              {selectedSupplier.phone && <p>📞 {selectedSupplier.phone}</p>}
              {selectedSupplier.email && <p>✉️ {selectedSupplier.email}</p>}
              {selectedSupplier.address && <p>📍 {selectedSupplier.address}</p>}
            </div>
            <button onClick={() => { setSelectedSupplier(null); setTab('invoices'); setSearch(selectedSupplier.name); }}
              className="mt-4 w-full rounded-lg border border-slate-300 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50">
              Ver sus facturas
            </button>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
