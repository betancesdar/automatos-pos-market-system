'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { AnimatePresence } from 'framer-motion';
import { AdminShell } from '../../../components/admin/AdminShell';
import { useAuth } from '../../../lib/auth-context';
import { apiFetch, apiDownload } from '../../../lib/api';
import { LedgerPanel } from '../../../components/admin/LedgerPanel';
import { BankingPanel } from '../../../components/admin/BankingPanel';
import { ExpensesPanel } from '../../../components/admin/ExpensesPanel';
import {
  SoftCard, SectionHeader, Stat, Button, Field, inputClass, EmptyState, Pill,
  SegmentedNav, Drawer, Reveal, FadeIn, Stagger,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass,
  type SegItem,
} from '../../../components/ui';

type Group = 'resumen' | 'declaraciones' | 'libros' | 'bancos' | 'gastos' | 'catalogo' | 'operacion' | 'cierre' | 'ecf';
type OpSub = 'compras' | 'movimientos' | 'conciliaciones';

interface DashboardData {
  period: string;
  ventas: { count: number; total: number; itbisCobrado: number };
  compras: { count: number; total: number; itbisAdelantado: number; itbisRetenido: number };
  balance: number;
  aPagar: number;
  aFavor: number;
  cartera?: { porCobrar: number; cobradoMes: number };
  movimientosManuales?: { ingresos: number; gastos: number; ajustes: number };
  alertas: { conciliacionesPendientes: number; ecfFallidos: number; ventasFiscalesSinNcf: number };
  periodoActual: string;
  categoriasGasto: Record<string, string>;
}
interface AccountingEntry { id: string; date: string; type: 'INCOME' | 'EXPENSE' | 'ADJUSTMENT'; category: string; amount: string; description: string | null }
interface Reconciliation {
  id: string; expectedCash: number; countedCash: number; difference: number; status: string;
  reviewNotes: string | null; createdAt: string;
  cashSession: { openedAt: string; closedAt: string | null; openingBalance: number; user: { name: string; username: string } };
}
interface Purchase {
  id: string; supplierRnc: string; supplierName: string; ncf: string; expenseCategory: string;
  date: string; subtotal: number; itbis: number; itbisRetenido: number; isrRetenido: number; total: number; notes: string | null;
}
interface Period { id: string; year: number; month: number; status: string; snapshot: Record<string, unknown> | null; closedAt: string | null; approvedAt: string | null }
interface EcfSubmission {
  id: string; status: string; attempts: number; encf: string | null; legalStatus: string | null; trackId: string | null; lastError: string | null; createdAt: string;
  sale: { invoiceNumber: string | null; ncf: string | null; total: number; createdAt: string };
}
interface Account {
  id: string; code: string; name: string; type: string; nature: string; isMovement: boolean;
  description: string | null; accountUse: string | null; parentId: string | null; active: boolean;
  initialBalance: { amount: string; asOf: string } | null;
}
interface InitialBalance { accountId: string; amount: string; asOf: string; account: { code: string; name: string; type: string; nature: string } }

const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const money = (n: number | undefined | null) => `RD$ ${(n ?? 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const EMPTY_PURCHASE = {
  supplierRnc: '', supplierName: '', ncf: '', expenseCategory: '09',
  date: new Date().toISOString().slice(0, 10),
  subtotal: '', itbis: '', itbisRetenido: '', isrRetenido: '', total: '', notes: '',
};

// Formatos DGII del hub de Declaraciones. `kind` = clave de exportación; `preview` = endpoint de vista previa.
const FORMATOS = [
  { kind: '606', preview: '606', title: 'Formato 606', sub: 'Compras y gastos con NCF', icon: '🧾' },
  { kind: '607', preview: '607', title: 'Formato 607', sub: 'Ventas con comprobante fiscal', icon: '💳' },
  { kind: '608', preview: '608', title: 'Formato 608', sub: 'NCF anulados', icon: '🚫' },
  { kind: 'it1', preview: 'itbis-summary', title: 'IT-1 · ITBIS', sub: 'Declaración mensual de ITBIS', icon: '📊' },
  { kind: '623', preview: '623', title: 'Retenciones', sub: 'ITBIS / ISR retenido a proveedores', icon: '✂️' },
] as const;

export default function AccountingPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  const now = new Date();
  const searchParams = useSearchParams();
  const [group, setGroup] = useState<Group>((searchParams.get('tab') as Group) ?? 'resumen');
  const [opSub, setOpSub] = useState<OpSub>('compras');
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [recs, setRecs] = useState<Reconciliation[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [ecfSubs, setEcfSubs] = useState<EcfSubmission[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [report, setReport] = useState<{ kind: string; data: any } | null>(null);
  const [reportLoading, setReportLoading] = useState('');
  const [categories, setCategories] = useState<Record<string, string>>({});

  const [reviewTarget, setReviewTarget] = useState<Reconciliation | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [purchaseForm, setPurchaseForm] = useState({ ...EMPTY_PURCHASE });
  const [showPurchaseForm, setShowPurchaseForm] = useState(false);
  const [rncLoading, setRncLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [entries, setEntries] = useState<AccountingEntry[]>([]);
  const [entryForm, setEntryForm] = useState({ date: new Date().toISOString().slice(0, 10), type: 'EXPENSE' as AccountingEntry['type'], category: '', amount: '', description: '' });
  const [showEntryForm, setShowEntryForm] = useState(false);

  // ── Catálogo de cuentas ──
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [expandedCodes, setExpandedCodes] = useState<Set<string>>(new Set(['1', '2', '3', '4', '5']));
  const [detailAccount, setDetailAccount] = useState<Account | null>(null); // right-panel detail
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [accountFormMode, setAccountFormMode] = useState<'create' | 'edit' | 'subcuenta'>('create');
  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null); // account being edited
  const [showInitialBalances, setShowInitialBalances] = useState(false);
  const [initialBalances, setInitialBalances] = useState<InitialBalance[]>([]);
  const [accountForm, setAccountForm] = useState({ code: '', name: '', type: 'ASSET', nature: 'DEBIT', isMovement: true, description: '', accountUse: '', parentId: '' });
  const [ibForm, setIbForm] = useState({ accountId: '', amount: '', asOf: new Date().toISOString().slice(0, 10) });
  const [savingAccount, setSavingAccount] = useState(false);
  const [importingCoa, setImportingCoa] = useState(false);

  const flash = (msg: string) => { setNotice(msg); setTimeout(() => setNotice(''), 4000); };
  const fail = (err: unknown, fallback: string) => setError(err instanceof Error ? err.message : fallback);

  // ── loaders ──
  const loadDashboard = useCallback(async () => {
    if (!tenantId) return;
    try { const d = await apiFetch<DashboardData>('/accounting/dashboard', tenantId); setDashboard(d); setCategories(d.categoriasGasto ?? {}); }
    catch (err) { fail(err, 'Error cargando dashboard'); }
  }, [tenantId]);
  const loadRecs = useCallback(async () => {
    if (!tenantId) return;
    try { setRecs(await apiFetch<Reconciliation[]>('/accounting/reconciliations', tenantId)); } catch (err) { fail(err, 'Error cargando conciliaciones'); }
  }, [tenantId]);
  const loadPurchases = useCallback(async () => {
    if (!tenantId) return;
    try { setPurchases(await apiFetch<Purchase[]>(`/accounting/purchases?year=${year}&month=${month}`, tenantId)); } catch (err) { fail(err, 'Error cargando compras'); }
  }, [tenantId, year, month]);
  const loadPeriods = useCallback(async () => {
    if (!tenantId) return;
    try { setPeriods(await apiFetch<Period[]>('/accounting/periods', tenantId)); } catch (err) { fail(err, 'Error cargando períodos'); }
  }, [tenantId]);
  const loadEcf = useCallback(async () => {
    if (!tenantId) return;
    try { setEcfSubs(await apiFetch<EcfSubmission[]>('/ecf/submissions', tenantId)); } catch (err) { fail(err, 'Error cargando emisiones e-CF'); }
  }, [tenantId]);
  const loadEntries = useCallback(async () => {
    if (!tenantId) return;
    try { setEntries(await apiFetch<AccountingEntry[]>(`/accounting/entries?year=${year}&month=${month}`, tenantId)); } catch (err) { fail(err, 'Error cargando movimientos'); }
  }, [tenantId, year, month]);
  const loadAccounts = useCallback(async () => {
    if (!tenantId) return;
    try { setAccounts(await apiFetch<Account[]>('/accounting/accounts', tenantId)); } catch (err) { fail(err, 'Error cargando catálogo'); }
  }, [tenantId]);
  const loadInitialBalances = useCallback(async () => {
    if (!tenantId) return;
    try { setInitialBalances(await apiFetch<InitialBalance[]>('/accounting/initial-balances', tenantId)); } catch (err) { fail(err, 'Error cargando saldos iniciales'); }
  }, [tenantId]);

  useEffect(() => {
    setError('');
    if (group === 'resumen' || group === 'declaraciones') loadDashboard();
    if (group === 'cierre') loadPeriods();
    if (group === 'ecf') loadEcf();
    if (group === 'catalogo') loadAccounts();
    if (group === 'operacion') {
      if (opSub === 'compras') { loadPurchases(); loadDashboard(); }
      if (opSub === 'movimientos') { loadEntries(); loadDashboard(); }
      if (opSub === 'conciliaciones') loadRecs();
    }
  }, [group, opSub, loadDashboard, loadPeriods, loadEcf, loadPurchases, loadEntries, loadRecs, loadAccounts]);

  // ── actions ──
  const lookupPurchaseRnc = async (raw: string) => {
    const clean = raw.replace(/\D/g, '');
    if (clean.length !== 9 && clean.length !== 11) return;
    setRncLoading(true);
    try {
      const d = await apiFetch<{ found: boolean; name?: string }>(`/ecf/rnc-lookup/${clean}`, tenantId);
      if (d.found && d.name) setPurchaseForm((f) => ({ ...f, supplierName: d.name! }));
    } catch { /* ignore */ } finally { setRncLoading(false); }
  };

  const submitReview = async (status: 'APPROVED' | 'OBSERVED') => {
    if (!reviewTarget) return;
    setSaving(true);
    try {
      await apiFetch(`/accounting/reconciliations/${reviewTarget.id}/review`, tenantId, { method: 'POST', body: JSON.stringify({ status, reviewNotes: reviewNotes || undefined }) });
      setReviewTarget(null); setReviewNotes('');
      flash(status === 'APPROVED' ? 'Conciliación aprobada' : 'Conciliación observada');
      loadRecs();
    } catch (err) { fail(err, 'Error guardando revisión'); } finally { setSaving(false); }
  };

  const savePurchase = async () => {
    setSaving(true); setError('');
    try {
      const subtotal = parseFloat(purchaseForm.subtotal) || 0;
      const itbis = parseFloat(purchaseForm.itbis) || 0;
      const total = parseFloat(purchaseForm.total) || subtotal + itbis;
      await apiFetch('/accounting/purchases', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          supplierRnc: purchaseForm.supplierRnc, supplierName: purchaseForm.supplierName, ncf: purchaseForm.ncf,
          expenseCategory: purchaseForm.expenseCategory, date: purchaseForm.date, subtotal, itbis,
          itbisRetenido: parseFloat(purchaseForm.itbisRetenido) || 0, isrRetenido: parseFloat(purchaseForm.isrRetenido) || 0,
          total, notes: purchaseForm.notes || undefined,
        }),
      });
      setPurchaseForm({ ...EMPTY_PURCHASE }); setShowPurchaseForm(false);
      flash('Compra registrada'); loadPurchases();
    } catch (err) { fail(err, 'Error registrando compra'); } finally { setSaving(false); }
  };

  const deletePurchase = async (id: string) => {
    if (!confirm('¿Eliminar esta compra?')) return;
    try { await apiFetch(`/accounting/purchases/${id}`, tenantId, { method: 'DELETE' }); loadPurchases(); } catch (err) { fail(err, 'Error eliminando compra'); }
  };

  const saveEntry = async () => {
    setSaving(true); setError('');
    try {
      await apiFetch('/accounting/entries', tenantId, {
        method: 'POST',
        body: JSON.stringify({ date: entryForm.date, type: entryForm.type, category: entryForm.category, amount: parseFloat(entryForm.amount) || 0, description: entryForm.description }),
      });
      setEntryForm({ date: new Date().toISOString().slice(0, 10), type: 'EXPENSE', category: '', amount: '', description: '' });
      setShowEntryForm(false); loadEntries(); loadDashboard(); flash('Movimiento registrado');
    } catch (err) { fail(err, 'Error registrando movimiento'); } finally { setSaving(false); }
  };
  const deleteEntry = async (id: string) => {
    if (!confirm('¿Eliminar este movimiento?')) return;
    try { await apiFetch(`/accounting/entries/${id}`, tenantId, { method: 'DELETE' }); loadEntries(); loadDashboard(); } catch (err) { fail(err, 'Error'); }
  };

  const loadReport = async (kind: string, preview: string) => {
    setError(''); setReportLoading(kind);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await apiFetch<any>(`/accounting/reports/${preview}?year=${year}&month=${month}`, tenantId);
      setReport({ kind, data });
    } catch (err) { fail(err, `Error generando reporte ${kind}`); } finally { setReportLoading(''); }
  };

  const downloadReport = async (kind: string, format: 'txt' | 'xlsx') => {
    try {
      await apiDownload(`/accounting/reports/${kind}/export?year=${year}&month=${month}&format=${format}`, tenantId, `${kind}_${year}${String(month).padStart(2, '0')}.${format}`);
    } catch (err) { fail(err, 'Error descargando'); }
  };

  const periodAction = async (action: 'close' | 'approve' | 'reopen') => {
    setError(''); setSaving(true);
    try {
      await apiFetch(`/accounting/periods/${year}/${month}/${action}`, tenantId, { method: 'POST' });
      flash(action === 'close' ? 'Período cerrado' : action === 'approve' ? 'Período aprobado — listo para presentar en DGII' : 'Período reabierto');
      loadPeriods();
    } catch (err) { fail(err, 'Error en el período'); } finally { setSaving(false); }
  };

  const retryEcf = async (id: string) => {
    try { await apiFetch(`/ecf/submissions/${id}/retry`, tenantId, { method: 'POST' }); flash('Reintento encolado — se procesa en menos de 30 segundos'); loadEcf(); }
    catch (err) { fail(err, 'Error reintentando emisión'); }
  };

  // ── catálogo de cuentas actions ──
  const saveAccount = async () => {
    setSavingAccount(true); setError('');
    try {
      if (accountFormMode === 'edit' && selectedAccount) {
        await apiFetch(`/accounting/accounts/${selectedAccount.id}`, tenantId, {
          method: 'PATCH',
          body: JSON.stringify({ name: accountForm.name, description: accountForm.description || null, accountUse: accountForm.accountUse || null, nature: accountForm.nature, isMovement: accountForm.isMovement }),
        });
        flash('Cuenta actualizada');
        setDetailAccount((d) => d?.id === selectedAccount.id ? { ...d, name: accountForm.name, description: accountForm.description || null, accountUse: accountForm.accountUse || null, nature: accountForm.nature, isMovement: accountForm.isMovement } : d);
      } else {
        await apiFetch('/accounting/accounts', tenantId, {
          method: 'POST',
          body: JSON.stringify({ code: accountForm.code, name: accountForm.name, type: accountForm.type, nature: accountForm.nature, isMovement: accountForm.isMovement, description: accountForm.description || null, accountUse: accountForm.accountUse || null, parentId: accountForm.parentId || null }),
        });
        flash(accountFormMode === 'subcuenta' ? 'Subcuenta creada' : 'Cuenta creada');
      }
      setShowAccountForm(false); setSelectedAccount(null); loadAccounts();
    } catch (err) { fail(err, 'Error guardando cuenta'); } finally { setSavingAccount(false); }
  };

  const importStandardCoa = async () => {
    if (!confirm('Esto agrega el plan de cuentas estándar RD (PCGA/NIIF) a tu catálogo. Las cuentas existentes NO se tocan. ¿Continuar?')) return;
    setImportingCoa(true); setError('');
    try {
      const r = await apiFetch<{ created: number; skipped: number }>('/accounting/accounts/import-standard', tenantId, { method: 'POST' });
      flash(`Plan importado: ${r.created} cuentas nuevas, ${r.skipped} ya existían`);
      loadAccounts();
    } catch (err) { fail(err, 'Error importando catálogo'); } finally { setImportingCoa(false); }
  };

  const saveInitialBalance = async () => {
    if (!ibForm.accountId || !ibForm.amount) return;
    setSavingAccount(true); setError('');
    try {
      await apiFetch(`/accounting/initial-balances/${ibForm.accountId}`, tenantId, {
        method: 'PUT',
        body: JSON.stringify({ amount: parseFloat(ibForm.amount), asOf: ibForm.asOf }),
      });
      flash('Saldo inicial guardado'); loadAccounts(); loadInitialBalances();
      setIbForm((f) => ({ ...f, accountId: '', amount: '' }));
    } catch (err) { fail(err, 'Error guardando saldo inicial'); } finally { setSavingAccount(false); }
  };

  const deleteInitialBalance = async (accountId: string) => {
    try {
      await apiFetch(`/accounting/initial-balances/${accountId}`, tenantId, { method: 'DELETE' });
      flash('Saldo inicial eliminado'); loadAccounts(); loadInitialBalances();
    } catch (err) { fail(err, 'Error eliminando saldo'); }
  };

  // Build tree from flat list
  const buildTree = (flat: Account[]): Account[] => {
    const byId = new Map(flat.map((a) => [a.id, { ...a, _children: [] as Account[] }]));
    const roots: (Account & { _children: Account[] })[] = [];
    for (const a of byId.values()) {
      if (a.parentId && byId.has(a.parentId)) byId.get(a.parentId)!._children.push(a);
      else roots.push(a);
    }
    return roots;
  };

  // ── chrome ──
  const periodSelector = (
    <div className="flex items-center gap-2">
      <select value={month} onChange={(e) => setMonth(parseInt(e.target.value))} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm">
        {MONTH_NAMES.map((name, i) => <option key={i} value={i + 1}>{name}</option>)}
      </select>
      <select value={year} onChange={(e) => setYear(parseInt(e.target.value))} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm">
        {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => <option key={y} value={y}>{y}</option>)}
      </select>
    </div>
  );

  const GROUPS: SegItem[] = [
    { key: 'resumen', label: 'Resumen', icon: <span>📊</span> },
    { key: 'declaraciones', label: 'Declaraciones DGII', icon: <span>📑</span> },
    { key: 'libros', label: 'Libros y Estados', icon: <span>📘</span> },
    { key: 'bancos', label: 'Bancos', icon: <span>🏦</span> },
    { key: 'gastos', label: 'Pagos y gastos', icon: <span>💸</span> },
    { key: 'catalogo', label: 'Catálogo de cuentas', icon: <span>🗂️</span> },
    { key: 'operacion', label: 'Operación', icon: <span>🧾</span> },
    { key: 'cierre', label: 'Cierre', icon: <span>🔒</span> },
    ...(isAdmin ? [{ key: 'ecf', label: 'e-CF', icon: <span>⚡</span> }] : []),
  ];

  return (
    <AdminShell title="Contabilidad" subtitle="Declaraciones DGII, libros contables y cierre fiscal" actions={periodSelector}>
      <div className="space-y-6">
        {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>}
        {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">✓ {notice}</div>}

        <SegmentedNav items={GROUPS} active={group} onChange={(k) => setGroup(k as Group)} />

        <AnimatePresence mode="wait">
          <FadeIn key={group}>
            {/* ─── RESUMEN ─── */}
            {group === 'resumen' && (
              <div className="space-y-6">
                <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Stagger.Item><Stat label={`Ventas · ${dashboard?.period ?? ''}`} value={money(dashboard?.ventas.total)} sub={`${dashboard?.ventas.count ?? 0} ventas`} icon="💰" tone="indigo" /></Stagger.Item>
                  <Stagger.Item><Stat label="ITBIS cobrado" value={money(dashboard?.ventas.itbisCobrado)} sub="en ventas" icon="🧾" /></Stagger.Item>
                  <Stagger.Item><Stat label="Compras del mes" value={money(dashboard?.compras.total)} sub={`ITBIS: ${money(dashboard?.compras.itbisAdelantado)}`} icon="📦" /></Stagger.Item>
                  <Stagger.Item><Stat label={(dashboard?.balance ?? 0) >= 0 ? 'ITBIS a pagar (pre-IT1)' : 'ITBIS a favor (pre-IT1)'} value={money(Math.abs(dashboard?.balance ?? 0))} sub="cobrado − adelantado" icon="⚖️" tone={(dashboard?.balance ?? 0) >= 0 ? 'rose' : 'emerald'} accent={(dashboard?.balance ?? 0) >= 0 ? 'text-rose-600' : 'text-emerald-600'} /></Stagger.Item>
                </Stagger>

                {(dashboard?.cartera || dashboard?.movimientosManuales) && (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Stat label="Cartera por cobrar" value={money(dashboard?.cartera?.porCobrar ?? 0)} sub="crédito pendiente" accent="text-indigo-600" />
                    <Stat label="Cobrado este mes" value={money(dashboard?.cartera?.cobradoMes ?? 0)} sub="abonos de crédito" />
                    <Stat label="Otros ingresos" value={money(dashboard?.movimientosManuales?.ingresos ?? 0)} sub="movimientos manuales" />
                    <Stat label="Otros gastos" value={money(dashboard?.movimientosManuales?.gastos ?? 0)} sub="movimientos manuales" accent="text-rose-600" />
                  </div>
                )}

                {dashboard && (
                  <Reveal delay={0.1}>
                    <SoftCard>
                      <SectionHeader title="Checklist del contable" description="Lo que falta antes de declarar este mes" />
                      <div className="mt-4 grid gap-3 sm:grid-cols-3">
                        <ChecklistItem count={dashboard.alertas.conciliacionesPendientes} ok="Cajas conciliadas" bad="conciliación(es) pendiente(s)" onClick={() => { setGroup('operacion'); setOpSub('conciliaciones'); }} />
                        <ChecklistItem count={dashboard.alertas.ventasFiscalesSinNcf} ok="Ventas fiscales con NCF" bad="venta(s) fiscal(es) sin NCF" onClick={() => setGroup('declaraciones')} />
                        <ChecklistItem count={dashboard.alertas.ecfFallidos} ok="Sin e-CF fallidas" bad="emisión(es) e-CF fallida(s)" onClick={() => isAdmin && setGroup('ecf')} />
                      </div>
                    </SoftCard>
                  </Reveal>
                )}
              </div>
            )}

            {/* ─── DECLARACIONES DGII ─── */}
            {group === 'declaraciones' && (
              <div className="space-y-6">
                <SectionHeader title={`Declaraciones · ${MONTH_NAMES[month - 1]} ${year}`} description="Genera y descarga los formatos que exige la DGII. El .txt se importa en el software de la DGII; el Excel es para revisar." />
                <Stagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {FORMATOS.map((f) => (
                    <Stagger.Item key={f.kind}>
                      <SoftCard hover className={`flex h-full flex-col gap-4 ${report?.kind === f.kind ? 'ring-2 ring-indigo-200' : ''}`}>
                        <div className="flex items-start gap-3">
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-xl">{f.icon}</span>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900">{f.title}</p>
                            <p className="text-xs text-slate-500">{f.sub}</p>
                          </div>
                        </div>
                        <div className="mt-auto flex flex-wrap gap-2">
                          <Button size="sm" variant="primary" onClick={() => loadReport(f.kind, f.preview)} disabled={reportLoading === f.kind}>
                            {reportLoading === f.kind ? 'Generando…' : 'Generar'}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => downloadReport(f.kind, 'txt')} title="Archivo para la DGII">⬇ TXT</Button>
                          <Button size="sm" variant="ghost" onClick={() => downloadReport(f.kind, 'xlsx')} title="Excel legible">⬇ Excel</Button>
                        </div>
                      </SoftCard>
                    </Stagger.Item>
                  ))}
                </Stagger>

                {report && (
                  <Reveal>
                    {report.kind === 'it1' ? (
                      <SoftCard>
                        <SectionHeader title={`IT-1 · ${MONTH_NAMES[month - 1]} ${year}`} description="Resumen de ITBIS del período. El contador verifica y presenta." />
                        <div className="mt-4 grid gap-4 sm:grid-cols-3">
                          <Stat label="ITBIS cobrado (ventas)" value={money(report.data.ventas.itbisCobrado)} sub={`${report.data.ventas.count} ventas`} />
                          <Stat label="ITBIS adelantado (compras)" value={money(report.data.compras.itbisAdelantado)} sub={`${report.data.compras.count} compras`} />
                          <Stat label={report.data.balance >= 0 ? 'A pagar en IT-1' : 'A favor en IT-1'} value={money(Math.abs(report.data.balance))} accent={report.data.balance >= 0 ? 'text-rose-600' : 'text-emerald-600'} tone={report.data.balance >= 0 ? 'rose' : 'emerald'} icon="⚖️" />
                        </div>
                      </SoftCard>
                    ) : (
                      <ReportPreview kind={report.kind} data={report.data} month={month} year={year} />
                    )}
                  </Reveal>
                )}
              </div>
            )}

            {/* ─── LIBROS Y ESTADOS ─── */}
            {group === 'libros' && <LedgerPanel tenantId={tenantId} canManage={isAdmin} />}

            {/* ─── BANCOS ─── */}
            {group === 'bancos' && <BankingPanel tenantId={tenantId} canManage={isAdmin} />}

            {group === 'gastos' && <ExpensesPanel tenantId={tenantId} canManage={isAdmin} />}

            {/* ─── CATÁLOGO DE CUENTAS ─── */}
            {group === 'catalogo' && (
              <div className="space-y-3">
                {/* Top bar */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-800">Catálogo de cuentas</h2>
                    <p className="text-sm text-slate-500">Configura y personaliza las cuentas contables del plan de cuentas</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" size="sm" onClick={() => { setShowInitialBalances(true); loadInitialBalances(); }}>Saldos iniciales</Button>
                    {isAdmin && <Button variant="ghost" size="sm" onClick={importStandardCoa} disabled={importingCoa}>{importingCoa ? 'Importando…' : 'Importar catálogo estándar'}</Button>}
                    {isAdmin && <Button size="sm" onClick={() => { setSelectedAccount(null); setAccountFormMode('create'); setAccountForm({ code: '', name: '', type: 'ASSET', nature: 'DEBIT', isMovement: true, description: '', accountUse: '', parentId: '' }); setShowAccountForm(true); }}>+ Nueva cuenta</Button>}
                  </div>
                </div>

                {/* Split layout: tree left, detail right */}
                <div className={`flex gap-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-all`}>
                  {/* Tree panel */}
                  <div className={`min-w-0 flex-1 overflow-auto transition-all ${detailAccount ? 'border-r border-slate-100' : ''}`}>
                    {/* Table header */}
                    <div className="grid grid-cols-[minmax(180px,2fr)_1fr_0.8fr_0.8fr] gap-0 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-slate-400 sticky top-0 z-10">
                      <span>Nombre de la cuenta</span>
                      <span>Uso de cuenta</span>
                      <span>Tipo</span>
                      <span>Naturaleza</span>
                    </div>
                    {accounts.length === 0 ? (
                      <div className="px-5 py-10 text-center">
                        <p className="text-sm font-medium text-slate-600">Sin cuentas aún</p>
                        <p className="mt-1 text-xs text-slate-400">Haz clic en &quot;Importar catálogo estándar&quot; para cargar el plan de cuentas PCGA/NIIF</p>
                      </div>
                    ) : (
                      <AccountTree
                        nodes={buildTree(accounts) as (Account & { _children: Account[] })[]}
                        depth={0}
                        expanded={expandedCodes}
                        selected={detailAccount?.id ?? null}
                        onToggle={(code) => setExpandedCodes((s) => { const n = new Set(s); n.has(code) ? n.delete(code) : n.add(code); return n; })}
                        onSelect={(a) => setDetailAccount((prev) => prev?.id === a.id ? null : a)}
                      />
                    )}
                  </div>

                  {/* Detail panel (right side — like Alegra) */}
                  {detailAccount && (
                    <div className="w-72 shrink-0 flex flex-col border-l border-slate-100">
                      {/* Header */}
                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{detailAccount.code}</p>
                          <p className="mt-0.5 truncate text-sm font-semibold text-slate-800">{detailAccount.name}</p>
                        </div>
                        <button onClick={() => setDetailAccount(null)} className="shrink-0 mt-0.5 text-slate-300 hover:text-slate-600 text-lg leading-none">×</button>
                      </div>
                      {/* Fields */}
                      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
                        <DetailField label="Nombre" value={detailAccount.name} />
                        <DetailField label="Tipo de cuenta" value={detailAccount.isMovement ? 'Cuenta de movimiento' : 'Cuenta mayor'} />
                        <DetailField label="Naturaleza" value={detailAccount.nature === 'DEBIT' ? 'Débito' : 'Crédito'} />
                        <DetailField label="Uso de la cuenta" value={detailAccount.accountUse ?? '—'} />
                        <DetailField label="Descripción" value={detailAccount.description ?? '—'} />
                        {detailAccount.initialBalance && (
                          <DetailField label="Saldo inicial" value={money(parseFloat(detailAccount.initialBalance.amount))} />
                        )}
                      </div>
                      {/* Actions */}
                      <div className="border-t border-slate-100 px-4 py-3 flex gap-2">
                        {isAdmin && (
                          <>
                            <button
                              onClick={() => {
                                setAccountFormMode('subcuenta');
                                setSelectedAccount(null);
                                setAccountForm({ code: '', name: '', type: detailAccount.type, nature: detailAccount.nature, isMovement: true, description: '', accountUse: detailAccount.accountUse ?? '', parentId: detailAccount.id });
                                setShowAccountForm(true);
                              }}
                              className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors"
                            >
                              + Subcuenta
                            </button>
                            <button
                              onClick={() => {
                                setAccountFormMode('edit');
                                setSelectedAccount(detailAccount);
                                setAccountForm({ code: detailAccount.code, name: detailAccount.name, type: detailAccount.type, nature: detailAccount.nature, isMovement: detailAccount.isMovement, description: detailAccount.description ?? '', accountUse: detailAccount.accountUse ?? '', parentId: detailAccount.parentId ?? '' });
                                setShowAccountForm(true);
                              }}
                              className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors"
                            >
                              ✏ Editar
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Drawer: cuenta form */}
                <Drawer
                  open={showAccountForm}
                  onClose={() => { setShowAccountForm(false); setSelectedAccount(null); }}
                  title={accountFormMode === 'edit' ? 'Editar cuenta' : accountFormMode === 'subcuenta' ? `Nueva subcuenta de "${detailAccount?.name}"` : 'Nueva cuenta'}
                >
                  <div className="space-y-4">
                    {accountFormMode !== 'edit' && (
                      <>
                        <Field label="Código"><input className={inputClass} value={accountForm.code} onChange={(e) => setAccountForm((f) => ({ ...f, code: e.target.value }))} placeholder="ej. 11211" /></Field>
                        {accountFormMode === 'create' && (
                          <>
                            <Field label="Tipo de cuenta">
                              <select className={inputClass} value={accountForm.type} onChange={(e) => setAccountForm((f) => ({ ...f, type: e.target.value }))}>
                                <option value="ASSET">Activo</option>
                                <option value="LIABILITY">Pasivo</option>
                                <option value="EQUITY">Patrimonio</option>
                                <option value="INCOME">Ingreso</option>
                                <option value="EXPENSE">Gasto / Costo</option>
                              </select>
                            </Field>
                            <Field label="Cuenta padre (opcional)">
                              <select className={inputClass} value={accountForm.parentId} onChange={(e) => setAccountForm((f) => ({ ...f, parentId: e.target.value }))}>
                                <option value="">— Sin padre (cuenta raíz) —</option>
                                {accounts.filter((a) => !a.isMovement).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                              </select>
                            </Field>
                          </>
                        )}
                      </>
                    )}
                    <Field label="Nombre"><input className={inputClass} value={accountForm.name} onChange={(e) => setAccountForm((f) => ({ ...f, name: e.target.value }))} /></Field>
                    <Field label="Naturaleza">
                      <select className={inputClass} value={accountForm.nature} onChange={(e) => setAccountForm((f) => ({ ...f, nature: e.target.value }))}>
                        <option value="DEBIT">Débito</option>
                        <option value="CREDIT">Crédito</option>
                      </select>
                    </Field>
                    {accountFormMode !== 'edit' && (
                      <Field label="Nivel">
                        <select className={inputClass} value={accountForm.isMovement ? 'movement' : 'major'} onChange={(e) => setAccountForm((f) => ({ ...f, isMovement: e.target.value === 'movement' }))}>
                          <option value="movement">Cuenta de movimiento (recibe asientos)</option>
                          <option value="major">Cuenta mayor (solo agrupa)</option>
                        </select>
                      </Field>
                    )}
                    <Field label="Uso de cuenta (opcional)"><input className={inputClass} value={accountForm.accountUse} onChange={(e) => setAccountForm((f) => ({ ...f, accountUse: e.target.value }))} placeholder="ej. Bancos tipo efectivo" /></Field>
                    <Field label="Descripción (opcional)"><textarea className={inputClass} rows={2} value={accountForm.description} onChange={(e) => setAccountForm((f) => ({ ...f, description: e.target.value }))} /></Field>
                    <div className="flex gap-2 pt-2">
                      <Button onClick={saveAccount} disabled={savingAccount} className="flex-1">{savingAccount ? 'Guardando…' : 'Guardar'}</Button>
                      <Button variant="ghost" onClick={() => { setShowAccountForm(false); setSelectedAccount(null); }}>Cancelar</Button>
                    </div>
                  </div>
                </Drawer>

                {/* Drawer: saldos iniciales */}
                <Drawer open={showInitialBalances} onClose={() => setShowInitialBalances(false)} title="Saldos iniciales">
                  <div className="space-y-5">
                    <p className="text-sm text-slate-500">Los saldos de apertura definen el balance de las cuentas antes de comenzar a registrar en Automatos.</p>
                    <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Registrar o actualizar saldo</p>
                      <Field label="Cuenta">
                        <select className={inputClass} value={ibForm.accountId} onChange={(e) => setIbForm((f) => ({ ...f, accountId: e.target.value }))}>
                          <option value="">— Selecciona una cuenta —</option>
                          {accounts.filter((a) => a.isMovement).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                        </select>
                      </Field>
                      <Field label="Monto"><input type="number" step="0.01" className={inputClass} value={ibForm.amount} onChange={(e) => setIbForm((f) => ({ ...f, amount: e.target.value }))} placeholder="0.00" /></Field>
                      <Field label="Fecha de apertura"><input type="date" className={inputClass} value={ibForm.asOf} onChange={(e) => setIbForm((f) => ({ ...f, asOf: e.target.value }))} /></Field>
                      <Button onClick={saveInitialBalance} disabled={savingAccount || !ibForm.accountId || !ibForm.amount} className="w-full">{savingAccount ? 'Guardando…' : 'Guardar saldo'}</Button>
                    </div>
                    {initialBalances.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Saldos registrados</p>
                        {initialBalances.map((b) => (
                          <div key={b.accountId} className="flex items-center justify-between rounded-xl border border-slate-100 bg-white px-4 py-2.5">
                            <div>
                              <p className="text-sm font-medium text-slate-800">{b.account.code} · {b.account.name}</p>
                              <p className="text-xs text-slate-500">{b.account.nature === 'DEBIT' ? 'Débito' : 'Crédito'} · {new Date(b.asOf).toLocaleDateString('es-DO')}</p>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="font-semibold tabular-nums text-slate-800">{money(parseFloat(b.amount))}</span>
                              <button onClick={() => deleteInitialBalance(b.accountId)} className="text-xs text-rose-500 hover:text-rose-700">✕</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </Drawer>
              </div>
            )}

            {/* ─── OPERACIÓN ─── */}
            {group === 'operacion' && (
              <div className="space-y-5">
                <SegmentedNav
                  layoutId="op-indicator"
                  items={[
                    { key: 'compras', label: 'Compras / Gastos' },
                    { key: 'movimientos', label: 'Movimientos' },
                    { key: 'conciliaciones', label: 'Conciliaciones' },
                  ]}
                  active={opSub}
                  onChange={(k) => setOpSub(k as OpSub)}
                />

                {opSub === 'compras' && (
                  <div className="space-y-4">
                    <SectionHeader
                      title="Compras y gastos"
                      description="Comprobantes de proveedor que alimentan el Formato 606"
                      actions={<Button onClick={() => setShowPurchaseForm(true)}>+ Registrar compra</Button>}
                    />
                    {purchases.length === 0 ? (
                      <SoftCard><EmptyState icon="🧾" title={`Sin compras en ${MONTH_NAMES[month - 1]} ${year}`} hint="Registra la primera con el botón de arriba." /></SoftCard>
                    ) : (
                      <TableShell>
                        <thead className={theadClass}><tr>
                          <th className={thClass}>Fecha</th><th className={thClass}>Proveedor</th><th className={thClass}>NCF</th>
                          <th className={thClass}>Cat.</th><th className={thNum}>Subtotal</th><th className={thNum}>ITBIS</th><th className={thNum}>Total</th><th className={thClass} />
                        </tr></thead>
                        <tbody>
                          {purchases.map((p) => (
                            <tr key={p.id} className={trClass}>
                              <td className={tdClass}>{new Date(p.date).toLocaleDateString('es-DO')}</td>
                              <td className={tdClass}><p className="font-medium text-slate-800">{p.supplierName}</p><p className="text-xs text-slate-400">{p.supplierRnc}</p></td>
                              <td className={`${tdClass} font-mono text-xs`}>{p.ncf}</td>
                              <td className={tdClass}>{p.expenseCategory}</td>
                              <td className={tdNum}>{money(p.subtotal)}</td>
                              <td className={tdNum}>{money(p.itbis)}</td>
                              <td className={`${tdNum} font-semibold`}>{money(p.total)}</td>
                              <td className={tdClass}><button onClick={() => deletePurchase(p.id)} className="text-slate-300 hover:text-rose-500">✕</button></td>
                            </tr>
                          ))}
                        </tbody>
                      </TableShell>
                    )}
                  </div>
                )}

                {opSub === 'movimientos' && (
                  <div className="space-y-4">
                    <SectionHeader
                      title="Movimientos manuales"
                      description="Ingresos, gastos o ajustes que no vienen de ventas ni compras"
                      actions={isAdmin ? <Button onClick={() => setShowEntryForm(true)}>+ Nuevo movimiento</Button> : undefined}
                    />
                    {entries.length === 0 ? (
                      <SoftCard><EmptyState icon="📒" title="Sin movimientos este mes" hint="Ej. pago de luz sin NCF, ajuste de caja." /></SoftCard>
                    ) : (
                      <TableShell>
                        <thead className={theadClass}><tr>
                          <th className={thClass}>Fecha</th><th className={thClass}>Tipo</th><th className={thClass}>Categoría</th><th className={thClass}>Descripción</th><th className={thNum}>Monto</th><th className={thClass} />
                        </tr></thead>
                        <tbody>
                          {entries.map((e) => (
                            <tr key={e.id} className={trClass}>
                              <td className={tdClass}>{new Date(e.date).toLocaleDateString('es-DO')}</td>
                              <td className={tdClass}><Pill tone={e.type === 'INCOME' ? 'emerald' : e.type === 'EXPENSE' ? 'rose' : 'slate'}>{e.type === 'INCOME' ? 'Ingreso' : e.type === 'EXPENSE' ? 'Gasto' : 'Ajuste'}</Pill></td>
                              <td className={tdClass}>{e.category}</td>
                              <td className={`${tdClass} text-slate-500`}>{e.description ?? '—'}</td>
                              <td className={`${tdNum} font-semibold`}>{money(Number(e.amount))}</td>
                              <td className={tdClass}>{isAdmin && <button onClick={() => deleteEntry(e.id)} className="text-slate-300 hover:text-rose-500">✕</button>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </TableShell>
                    )}
                  </div>
                )}

                {opSub === 'conciliaciones' && (
                  <div className="space-y-4">
                    <SectionHeader title="Conciliaciones de caja" description="Revisa los cierres de caja de los cajeros" />
                    {recs.length === 0 ? (
                      <SoftCard><EmptyState icon="💵" title="No hay cierres de caja registrados" /></SoftCard>
                    ) : (
                      <TableShell>
                        <thead className={theadClass}><tr>
                          <th className={thClass}>Fecha</th><th className={thClass}>Cajero</th><th className={thNum}>Esperado</th><th className={thNum}>Contado</th><th className={thNum}>Diferencia</th><th className={thClass}>Estado</th><th className={thClass} />
                        </tr></thead>
                        <tbody>
                          {recs.map((r) => (
                            <tr key={r.id} className={trClass}>
                              <td className={tdClass}>{new Date(r.createdAt).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' })}</td>
                              <td className={`${tdClass} font-medium`}>{r.cashSession.user.name}</td>
                              <td className={tdNum}>{money(r.expectedCash)}</td>
                              <td className={tdNum}>{money(r.countedCash)}</td>
                              <td className={`${tdNum} font-semibold ${r.difference === 0 ? 'text-emerald-600' : r.difference > 0 ? 'text-amber-600' : 'text-rose-600'}`}>{r.difference === 0 ? '✓ 0.00' : money(r.difference)}</td>
                              <td className={tdClass}><StatusPill status={r.status} /></td>
                              <td className={tdClass}>{r.status === 'PENDING_REVIEW' && <Button size="sm" onClick={() => { setReviewTarget(r); setReviewNotes(''); }}>Revisar</Button>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </TableShell>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ─── CIERRE MENSUAL ─── */}
            {group === 'cierre' && (
              <div className="space-y-5">
                <SoftCard>
                  <SectionHeader title={`Cierre · ${MONTH_NAMES[month - 1]} ${year}`} description="Cerrar congela los totales → el contador verifica y aprueba → descarga los TXT y presenta en DGII." />
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button variant="primary" onClick={() => periodAction('close')} disabled={saving}>🔒 Cerrar período</Button>
                    <Button variant="secondary" onClick={() => periodAction('approve')} disabled={saving}>✓ Aprobar</Button>
                    {isAdmin && <Button variant="ghost" onClick={() => periodAction('reopen')} disabled={saving}>Reabrir</Button>}
                  </div>
                </SoftCard>
                {periods.length === 0 ? (
                  <SoftCard><EmptyState icon="🔒" title="Aún no hay períodos cerrados" /></SoftCard>
                ) : (
                  <TableShell>
                    <thead className={theadClass}><tr>
                      <th className={thClass}>Período</th><th className={thClass}>Estado</th><th className={thNum}>Ventas</th><th className={thNum}>ITBIS Balance</th><th className={thNum}>Dif. Cajas</th><th className={thClass}>Cerrado</th><th className={thClass}>Aprobado</th>
                    </tr></thead>
                    <tbody>
                      {periods.map((p) => {
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        const snap = (p.snapshot ?? {}) as Record<string, any>;
                        return (
                          <tr key={p.id} className={trClass}>
                            <td className={`${tdClass} font-semibold`}>{MONTH_NAMES[p.month - 1]} {p.year}</td>
                            <td className={tdClass}><StatusPill status={p.status} /></td>
                            <td className={tdNum}>{money(snap.ventas?.total)}</td>
                            <td className={tdNum}>{money(snap.itbisBalance)}</td>
                            <td className={tdNum}>{money(snap.diferenciaCajas)}</td>
                            <td className={`${tdClass} text-xs`}>{p.closedAt ? new Date(p.closedAt).toLocaleDateString('es-DO') : '—'}</td>
                            <td className={`${tdClass} text-xs`}>{p.approvedAt ? new Date(p.approvedAt).toLocaleDateString('es-DO') : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </TableShell>
                )}
              </div>
            )}

            {/* ─── e-CF ─── */}
            {group === 'ecf' && isAdmin && (
              <EcfSection tenantId={tenantId} subs={ecfSubs} onRetry={retryEcf} onReload={loadEcf} flash={flash} fail={fail} />
            )}
          </FadeIn>
        </AnimatePresence>
      </div>

      {/* Drawer: registrar compra (campos agrupados) */}
      <Drawer
        open={showPurchaseForm}
        onClose={() => setShowPurchaseForm(false)}
        title="Registrar compra / gasto"
        description="Comprobante de proveedor para el Formato 606"
        footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setShowPurchaseForm(false)}>Cancelar</Button><Button onClick={savePurchase} disabled={saving}>{saving ? 'Guardando…' : 'Guardar compra'}</Button></div>}
      >
        <div className="space-y-6">
          <div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Proveedor</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="RNC / Cédula" hint={rncLoading ? 'Buscando en la DGII…' : 'Autocompleta el nombre'}>
                <input value={purchaseForm.supplierRnc} onChange={(e) => setPurchaseForm({ ...purchaseForm, supplierRnc: e.target.value })} onBlur={(e) => lookupPurchaseRnc(e.target.value)} placeholder="9 u 11 dígitos" className={inputClass} />
              </Field>
              <Field label="Nombre / Razón social">
                <input value={purchaseForm.supplierName} onChange={(e) => setPurchaseForm({ ...purchaseForm, supplierName: e.target.value })} className={inputClass} />
              </Field>
            </div>
          </div>
          <div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Comprobante</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="NCF"><input value={purchaseForm.ncf} onChange={(e) => setPurchaseForm({ ...purchaseForm, ncf: e.target.value })} placeholder="B0100000001" className={inputClass} /></Field>
              <Field label="Fecha"><input type="date" value={purchaseForm.date} onChange={(e) => setPurchaseForm({ ...purchaseForm, date: e.target.value })} className={inputClass} /></Field>
              <Field label="Categoría de gasto (DGII)" className="sm:col-span-2">
                <select value={purchaseForm.expenseCategory} onChange={(e) => setPurchaseForm({ ...purchaseForm, expenseCategory: e.target.value })} className={inputClass}>
                  {Object.entries(categories).map(([code, name]) => <option key={code} value={code}>{code} — {name}</option>)}
                </select>
              </Field>
            </div>
          </div>
          <div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Montos</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Subtotal (sin ITBIS)"><input type="number" step="0.01" value={purchaseForm.subtotal} onChange={(e) => setPurchaseForm({ ...purchaseForm, subtotal: e.target.value })} className={inputClass} /></Field>
              <Field label="ITBIS"><input type="number" step="0.01" value={purchaseForm.itbis} onChange={(e) => setPurchaseForm({ ...purchaseForm, itbis: e.target.value })} className={inputClass} /></Field>
              <Field label="ITBIS retenido"><input type="number" step="0.01" value={purchaseForm.itbisRetenido} onChange={(e) => setPurchaseForm({ ...purchaseForm, itbisRetenido: e.target.value })} className={inputClass} /></Field>
              <Field label="ISR retenido"><input type="number" step="0.01" value={purchaseForm.isrRetenido} onChange={(e) => setPurchaseForm({ ...purchaseForm, isrRetenido: e.target.value })} className={inputClass} /></Field>
              <Field label="Total" hint="Si lo dejas vacío = subtotal + ITBIS"><input type="number" step="0.01" value={purchaseForm.total} onChange={(e) => setPurchaseForm({ ...purchaseForm, total: e.target.value })} className={inputClass} /></Field>
              <Field label="Nota"><input value={purchaseForm.notes} onChange={(e) => setPurchaseForm({ ...purchaseForm, notes: e.target.value })} className={inputClass} /></Field>
            </div>
          </div>
        </div>
      </Drawer>

      {/* Drawer: movimiento manual */}
      <Drawer
        open={showEntryForm}
        onClose={() => setShowEntryForm(false)}
        title="Nuevo movimiento"
        description="Ingreso, gasto o ajuste manual"
        width="max-w-md"
        footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setShowEntryForm(false)}>Cancelar</Button><Button onClick={saveEntry} disabled={saving || !entryForm.date || !entryForm.category || !entryForm.amount}>{saving ? 'Guardando…' : 'Registrar'}</Button></div>}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Fecha"><input type="date" value={entryForm.date} onChange={(e) => setEntryForm({ ...entryForm, date: e.target.value })} className={inputClass} /></Field>
          <Field label="Tipo">
            <select value={entryForm.type} onChange={(e) => setEntryForm({ ...entryForm, type: e.target.value as AccountingEntry['type'] })} className={inputClass}>
              <option value="EXPENSE">Gasto</option><option value="INCOME">Ingreso</option><option value="ADJUSTMENT">Ajuste</option>
            </select>
          </Field>
          <Field label="Categoría" className="sm:col-span-2"><input value={entryForm.category} onChange={(e) => setEntryForm({ ...entryForm, category: e.target.value })} placeholder="Ej. Luz, Alquiler" className={inputClass} /></Field>
          <Field label="Monto"><input type="number" step="0.01" value={entryForm.amount} onChange={(e) => setEntryForm({ ...entryForm, amount: e.target.value })} className={inputClass} /></Field>
          <Field label="Descripción (opcional)" className="sm:col-span-2"><input value={entryForm.description} onChange={(e) => setEntryForm({ ...entryForm, description: e.target.value })} className={inputClass} /></Field>
        </div>
      </Drawer>

      {/* Review modal */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={() => setReviewTarget(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-white shadow-float">
            <div className="border-b border-slate-200 px-6 py-4">
              <h3 className="text-base font-semibold text-slate-900">Revisar conciliación</h3>
              <p className="text-xs text-slate-500">{reviewTarget.cashSession.user.name} · {new Date(reviewTarget.createdAt).toLocaleString('es-DO')}</p>
            </div>
            <div className="space-y-4 p-6">
              <div className="grid grid-cols-3 gap-3 rounded-xl bg-slate-50 p-3 text-center text-sm">
                <div><p className="text-xs text-slate-500">Esperado</p><p className="font-semibold tabular-nums">{money(reviewTarget.expectedCash)}</p></div>
                <div><p className="text-xs text-slate-500">Contado</p><p className="font-semibold tabular-nums">{money(reviewTarget.countedCash)}</p></div>
                <div><p className="text-xs text-slate-500">Diferencia</p><p className={`font-semibold tabular-nums ${reviewTarget.difference === 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{money(reviewTarget.difference)}</p></div>
              </div>
              <Field label="Nota de revisión"><textarea value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} rows={2} placeholder="Ej. faltante justificado" className={inputClass} /></Field>
              <div className="flex gap-2">
                <Button variant="ghost" className="flex-1" onClick={() => setReviewTarget(null)}>Cancelar</Button>
                <Button variant="danger" className="flex-1" onClick={() => submitReview('OBSERVED')} disabled={saving}>Observar</Button>
                <Button variant="secondary" className="flex-1" onClick={() => submitReview('APPROVED')} disabled={saving}>Aprobar</Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}

function ChecklistItem({ count, ok, bad, onClick }: { count: number; ok: string; bad: string; onClick?: () => void }) {
  const done = count === 0;
  return (
    <button onClick={onClick} disabled={done}
      className={`flex items-center gap-2 rounded-xl border p-3.5 text-left text-sm transition-colors ${done ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'}`}>
      <span>{done ? '✓' : '⚠️'}</span>
      <span>{done ? ok : `${count} ${bad}`}</span>
    </button>
  );
}

function StatusPill({ status }: { status: string }) {
  const map: Record<string, { tone: 'slate' | 'emerald' | 'amber' | 'rose' | 'indigo' | 'blue'; label: string }> = {
    PENDING_REVIEW: { tone: 'amber', label: 'Pendiente' },
    APPROVED: { tone: 'emerald', label: 'Aprobada' },
    OBSERVED: { tone: 'rose', label: 'Observada' },
    OPEN: { tone: 'slate', label: 'Abierto' },
    CLOSED: { tone: 'indigo', label: 'Cerrado' },
  };
  const s = map[status] ?? { tone: 'slate' as const, label: status };
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

// Vista previa legible de un formato DGII (606/607/608/623) — columnas elegidas, no crudas.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ReportPreview({ kind, data, month, year }: { kind: string; data: any; month: number; year: number }) {
  const rows: Record<string, unknown>[] = (data.rows ?? []).slice(0, 100);
  const cols: { key: string; label: string; num?: boolean }[] =
    kind === '606' ? [
      { key: 'fecha', label: 'Fecha' }, { key: 'proveedor', label: 'Proveedor' }, { key: 'ncf', label: 'NCF' },
      { key: 'tipoBienServicio', label: 'Cat.' }, { key: 'montoFacturado', label: 'Monto', num: true },
      { key: 'itbisFacturado', label: 'ITBIS', num: true }, { key: 'itbisRetenido', label: 'Ret. ITBIS', num: true },
      { key: 'isrRetenido', label: 'Ret. ISR', num: true }, { key: 'total', label: 'Total', num: true },
    ] : kind === '607' ? [
      { key: 'fecha', label: 'Fecha' }, { key: 'cliente', label: 'Cliente' }, { key: 'ncf', label: 'NCF' },
      { key: 'montoFacturado', label: 'Monto', num: true }, { key: 'itbisFacturado', label: 'ITBIS', num: true }, { key: 'total', label: 'Total', num: true },
    ] : kind === '608' ? [
      { key: 'ncf', label: 'NCF' }, { key: 'fecha', label: 'Fecha' }, { key: 'motivo', label: 'Motivo' }, { key: 'total', label: 'Total', num: true },
    ] : [
      { key: 'fecha', label: 'Fecha' }, { key: 'proveedor', label: 'Proveedor' }, { key: 'ncf', label: 'NCF' },
      { key: 'montoFacturado', label: 'Monto', num: true }, { key: 'itbisRetenido', label: 'Ret. ITBIS', num: true }, { key: 'isrRetenido', label: 'Ret. ISR', num: true },
    ];
  const isMoney = (k: string) => ['montoFacturado', 'itbisFacturado', 'itbisRetenido', 'isrRetenido', 'total'].includes(k);
  const fmtDateCell = (v: unknown) => {
    const s = String(v ?? '');
    return /^\d{8}$/.test(s) ? `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}` : s;
  };
  return (
    <SoftCard padded={false}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
        <div>
          <p className="font-semibold text-slate-900">Formato {kind} · {MONTH_NAMES[month - 1]} {year}</p>
          <p className="text-xs text-slate-500">
            {data.count} registro(s){kind === '607' && data.salesWithoutNcf > 0 && <span className="ml-2 font-medium text-amber-600">⚠️ {data.salesWithoutNcf} sin NCF no incluidas</span>}
          </p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className={theadClass}><tr>{cols.map((c) => <th key={c.key} className={c.num ? thNum : thClass}>{c.label}</th>)}</tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={cols.length} className="px-5 py-10 text-center text-slate-400">Sin registros en el período</td></tr>
            ) : rows.map((row, i) => (
              <tr key={i} className={trClass}>
                {cols.map((c) => (
                  <td key={c.key} className={c.num ? tdNum : tdClass}>
                    {c.key === 'fecha' ? fmtDateCell(row[c.key]) : isMoney(c.key) ? money(Number(row[c.key])) : String(row[c.key] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.rows?.length > 100 && <p className="px-5 py-3 text-xs text-slate-400">Mostrando 100 de {data.rows.length}. Descarga el archivo para ver todo.</p>}
    </SoftCard>
  );
}

// ── e-CF: config + submissions (restilizado con primitivos del sistema) ──
function EcfSection({
  tenantId, subs, onRetry, onReload, flash, fail,
}: {
  tenantId: string;
  subs: EcfSubmission[];
  onRetry: (id: string) => void;
  onReload: () => void;
  flash: (m: string) => void;
  fail: (e: unknown, f: string) => void;
}) {
  const [config, setConfig] = useState<{ enabled: boolean; pronesoftBusinessId: string | null; pronesoftRnc: string | null; platformEnabled: boolean } | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<{ enabled: boolean; pronesoftBusinessId: string | null; pronesoftRnc: string | null; platformEnabled: boolean }>('/ecf/config', tenantId)
      .then((c) => { setConfig(c); setEnabled(c.enabled); }).catch(() => {});
  }, [tenantId]);

  const save = async () => {
    setSaving(true);
    try { await apiFetch('/ecf/config', tenantId, { method: 'PUT', body: JSON.stringify({ enabled }) }); flash('Configuración e-CF guardada'); onReload(); }
    catch (err) { fail(err, 'Error guardando configuración e-CF'); } finally { setSaving(false); }
  };

  const linked = Boolean(config?.pronesoftBusinessId);
  return (
    <div className="space-y-5">
      <SoftCard>
        <SectionHeader title="Facturación electrónica (Pronesoft)" description="Emisión real de e-CF ante la DGII. Las credenciales las administra el proveedor del sistema; aquí solo activas/desactivas." />
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-600">Emisión de e-CF</p>
            <button onClick={() => setEnabled((v) => !v)} className={`w-full rounded-xl border px-3 py-2.5 text-sm font-semibold ${enabled ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>{enabled ? '✓ Habilitado' : 'Deshabilitado'}</button>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-600">Vínculo con tu empresa</p>
            <div className={`rounded-xl border px-3 py-2.5 text-sm font-semibold ${linked ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-amber-300 bg-amber-50 text-amber-700'}`}>{linked ? '✓ Empresa vinculada' : 'Pendiente de vincular'}</div>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-600">Plataforma</p>
            <div className={`rounded-xl border px-3 py-2.5 text-sm font-semibold ${config?.platformEnabled ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>{config?.platformEnabled ? '✓ Activa' : 'No configurada'}</div>
          </div>
        </div>
        {!linked && <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">Para emitir e-CF, el proveedor del sistema debe vincular tu empresa y registrar tus secuencias de e-NCF.</p>}
        <div className="mt-4"><Button onClick={save} disabled={saving}>{saving ? 'Guardando…' : 'Guardar configuración'}</Button></div>
      </SoftCard>

      {subs.length === 0 ? (
        <SoftCard><EmptyState icon="⚡" title="Sin emisiones e-CF aún" /></SoftCard>
      ) : (
        <TableShell>
          <thead className={theadClass}><tr>
            <th className={thClass}>Factura</th><th className={thClass}>NCF</th><th className={thNum}>Total</th><th className={thClass}>Estado</th><th className={thClass}>e-NCF</th><th className={thClass}>DGII</th><th className={thClass}>Intentos</th><th className={thClass}>Último error</th><th className={thClass} />
          </tr></thead>
          <tbody>
            {subs.map((s) => (
              <tr key={s.id} className={trClass}>
                <td className={`${tdClass} font-mono text-xs`}>{s.sale.invoiceNumber}</td>
                <td className={`${tdClass} font-mono text-xs`}>{s.sale.ncf}</td>
                <td className={tdNum}>{money(s.sale.total)}</td>
                <td className={tdClass}><StatusPill status={s.status} /></td>
                <td className={`${tdClass} font-mono text-xs`}>{s.encf ?? '—'}</td>
                <td className={tdClass}>
                  {s.legalStatus ? <Pill tone={s.legalStatus === 'ACCEPTED' ? 'emerald' : s.legalStatus === 'REJECTED' ? 'rose' : 'amber'}>{s.legalStatus}</Pill> : s.status === 'SENT' ? <span className="text-xs text-slate-400">procesando…</span> : '—'}
                </td>
                <td className={`${tdClass} text-center`}>{s.attempts}</td>
                <td className={`${tdClass} max-w-[200px] truncate text-xs text-rose-500`}>{s.lastError}</td>
                <td className={tdClass}>{s.status === 'FAILED' && <Button size="sm" onClick={() => onRetry(s.id)}>Reintentar</Button>}</td>
              </tr>
            ))}
          </tbody>
        </TableShell>
      )}
    </div>
  );
}

// ── Catálogo de cuentas: árbol jerárquico ──

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-0.5 text-sm text-slate-700">{value}</p>
    </div>
  );
}

function AccountRow({
  account, depth, expanded, selected, onToggle, onSelect,
}: {
  account: Account & { _children?: Account[] };
  depth: number;
  expanded: Set<string>;
  selected: string | null;
  onToggle: (code: string) => void;
  onSelect: (a: Account) => void;
}) {
  const children = (account as Account & { _children?: Account[] })._children ?? [];
  const hasChildren = children.length > 0;
  const isOpen = expanded.has(account.code);
  const isSelected = selected === account.id;

  const fontWeight = depth === 0 ? 'font-semibold' : depth === 1 ? 'font-medium' : 'font-normal';
  const textColor = depth === 0 ? 'text-slate-900' : 'text-slate-700';

  return (
    <>
      <button
        onClick={() => onSelect(account)}
        className={`w-full grid grid-cols-[minmax(180px,2fr)_1fr_0.8fr_0.8fr] gap-0 border-b border-slate-50 py-2 text-left text-sm transition-colors ${isSelected ? 'bg-indigo-50' : 'hover:bg-slate-50/70'}`}
        style={{ paddingLeft: `${16 + depth * 20}px`, paddingRight: '16px' }}
      >
        {/* Name + expand toggle */}
        <div className="flex min-w-0 items-center gap-1.5">
          {hasChildren ? (
            <span
              onClick={(e) => { e.stopPropagation(); onToggle(account.code); }}
              className={`shrink-0 inline-flex h-4 w-4 items-center justify-center text-[9px] text-slate-400 hover:text-slate-600 transition-transform ${isOpen ? 'rotate-90' : ''}`}
            >▶</span>
          ) : (
            <span className="w-4 shrink-0" />
          )}
          <span className={`truncate ${fontWeight} ${textColor}`}>{account.name}</span>
          {!account.active && <span className="ml-1 shrink-0 rounded bg-slate-100 px-1 text-[10px] text-slate-400">inactiva</span>}
        </div>
        {/* Uso de cuenta */}
        <div className="flex items-center truncate text-slate-500 text-xs pr-2">{account.accountUse ?? '—'}</div>
        {/* Tipo */}
        <div className="flex items-center">
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${account.isMovement ? 'bg-indigo-50 text-indigo-600' : 'bg-slate-100 text-slate-500'}`}>
            {account.isMovement ? 'Movimiento' : 'Mayor'}
          </span>
        </div>
        {/* Naturaleza */}
        <div className="flex items-center">
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${account.nature === 'DEBIT' ? 'bg-sky-50 text-sky-600' : 'bg-amber-50 text-amber-600'}`}>
            {account.nature === 'DEBIT' ? 'Débito' : 'Crédito'}
          </span>
        </div>
      </button>
      {isOpen && children.map((child) => (
        <AccountRow key={child.id} account={child as Account & { _children?: Account[] }} depth={depth + 1} expanded={expanded} selected={selected} onToggle={onToggle} onSelect={onSelect} />
      ))}
    </>
  );
}

function AccountTree({
  nodes, depth, expanded, selected, onToggle, onSelect,
}: {
  nodes: (Account & { _children: Account[] })[];
  depth: number;
  expanded: Set<string>;
  selected: string | null;
  onToggle: (code: string) => void;
  onSelect: (a: Account) => void;
}) {
  return (
    <>
      {nodes.map((n) => (
        <AccountRow key={n.id} account={n} depth={depth} expanded={expanded} selected={selected} onToggle={onToggle} onSelect={onSelect} />
      ))}
    </>
  );
}
