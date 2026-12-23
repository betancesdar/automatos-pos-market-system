'use client';

import { useState, useEffect, useCallback } from 'react';
import { AnimatePresence } from 'framer-motion';
import { AdminShell } from '../../../components/admin/AdminShell';
import { useAuth } from '../../../lib/auth-context';
import { apiFetch, apiDownload } from '../../../lib/api';
import { LedgerPanel } from '../../../components/admin/LedgerPanel';
import { BankingPanel } from '../../../components/admin/BankingPanel';
import {
  SoftCard, SectionHeader, Stat, Button, Field, inputClass, EmptyState, Pill,
  SegmentedNav, Drawer, Reveal, FadeIn, Stagger,
  TableShell, thClass, thNum, tdClass, tdNum, trClass, theadClass,
  type SegItem,
} from '../../../components/ui';

type Group = 'resumen' | 'declaraciones' | 'libros' | 'bancos' | 'catalogo' | 'operacion' | 'cierre' | 'ecf';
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
  const [group, setGroup] = useState<Group>('resumen');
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
  const [searchQuery, setSearchQuery] = useState('');
  const [showCatalogMenu, setShowCatalogMenu] = useState(false);
  const [showAccountingConfigModal, setShowAccountingConfigModal] = useState(false);
  const [acctConfig, setAcctConfig] = useState<Record<string, string>>({});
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

  const exportAccountsCoa = async (format: 'xlsx' | 'csv') => {
    try { await apiDownload(`/accounting/accounts/export?format=${format}`, tenantId, `catalogo_cuentas.${format}`); }
    catch (err) { fail(err, 'Error exportando catálogo'); }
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

            {/* ─── CATÁLOGO DE CUENTAS ─── */}
            {group === 'catalogo' && (
              <div className="space-y-5">
                {/* Top header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Catálogo de cuentas</h2>
                    <p className="mt-0.5 text-sm text-slate-500">Configura y personaliza las cuentas contables que hacen parte de tu catálogo.</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={() => { setShowInitialBalances(true); loadInitialBalances(); }}>Saldos iniciales</Button>
                    <Button variant="ghost" size="sm" onClick={() => exportAccountsCoa('xlsx')}>Exportar a Excel</Button>
                    {/* 3-dot menu */}
                    <div className="relative">
                      <button
                        onClick={() => setShowCatalogMenu((v) => !v)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700 transition-colors"
                        aria-label="Más opciones"
                      >
                        <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
                          <circle cx="12" cy="5" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="12" cy="19" r="1.5" />
                        </svg>
                      </button>
                      {showCatalogMenu && (
                        <>
                          <div className="fixed inset-0 z-10" onClick={() => setShowCatalogMenu(false)} />
                          <div className="absolute right-0 top-9 z-20 w-72 rounded-2xl border border-slate-200 bg-white py-1.5 shadow-xl">
                            {isAdmin && (
                              <button
                                onClick={() => { setShowCatalogMenu(false); importStandardCoa(); }}
                                className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50 transition-colors"
                              >
                                <span className="mt-0.5 shrink-0 text-slate-400">
                                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                </span>
                                <div>
                                  <p className="text-sm font-semibold text-slate-800">Importar catálogo de cuentas</p>
                                  <p className="text-xs text-slate-500">Sube un archivo para personalizar tus cuentas</p>
                                </div>
                              </button>
                            )}
                            <div className="mx-4 my-1 border-t border-slate-100" />
                            <button
                              onClick={() => { setShowCatalogMenu(false); flash('Cuentas eliminadas: próximamente'); }}
                              className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50 transition-colors"
                            >
                              <span className="mt-0.5 shrink-0 text-slate-400">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg>
                              </span>
                              <div>
                                <p className="text-sm font-semibold text-slate-800">Cuentas eliminadas</p>
                                <p className="text-xs text-slate-500">Restaura, transfiere saldos o elimina definitivamente</p>
                              </div>
                            </button>
                            <div className="mx-4 my-1 border-t border-slate-100" />
                            <button
                              onClick={() => { setShowCatalogMenu(false); setShowAccountingConfigModal(true); }}
                              className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50 transition-colors"
                            >
                              <span className="mt-0.5 shrink-0 text-slate-400">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><circle cx="12" cy="12" r="3"/><path d="M19.07 4.93l-1.41 1.41M4.93 4.93l1.41 1.41M12 2v2M12 20v2M4.93 19.07l1.41-1.41M19.07 19.07l-1.41-1.41M2 12h2M20 12h2"/></svg>
                              </span>
                              <div>
                                <p className="text-sm font-semibold text-slate-800">Configuraciones contables</p>
                                <p className="text-xs text-slate-500">Configura las cuentas que usa cada registro</p>
                              </div>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Search + new account bar */}
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                    </span>
                    <input
                      type="text"
                      placeholder="Busca una cuenta rápidamente"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-9 text-sm shadow-sm placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                    />
                    {searchQuery && (
                      <button onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-300 hover:text-slate-600 transition-colors">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                      </button>
                    )}
                  </div>
                  {isAdmin && (
                    <Button size="sm" onClick={() => { setSelectedAccount(null); setAccountFormMode('create'); setAccountForm({ code: '', name: '', type: 'ASSET', nature: 'DEBIT', isMovement: true, description: '', accountUse: '', parentId: '' }); setShowAccountForm(true); }}>
                      + Nueva cuenta
                    </Button>
                  )}
                </div>

                {/* Table + detail panel — two separate cards that sit side by side */}
                <div className="flex gap-4 items-start">
                  {/* Tree panel — shrinks when detail opens */}
                  <div className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-all duration-300">
                    {/* Table header */}
                    <div className="grid grid-cols-[minmax(220px,2.5fr)_1fr_1.5fr] border-b border-slate-100 bg-slate-50 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-400 sticky top-0 z-10">
                      <span>Nombre de la cuenta</span>
                      <span className="flex items-center gap-1">
                        Uso de cuenta
                        <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border border-slate-300 text-[8px] leading-none cursor-help" title="El uso de cuenta indica cómo se emplea en los registros automáticos">?</span>
                      </span>
                      <span>Descripción</span>
                    </div>
                    {accounts.length === 0 ? (
                      <div className="flex flex-col items-center justify-center px-5 py-16 text-center">
                        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-50">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-8 w-8 text-slate-300" aria-hidden="true"><path d="M2 3h6a4 4 0 014 4v14a3 3 0 00-3-3H2z"/><path d="M22 3h-6a4 4 0 00-4 4v14a3 3 0 013-3h7z"/></svg>
                        </div>
                        <p className="text-sm font-semibold text-slate-700">Sin cuentas aún</p>
                        <p className="mt-1 text-xs text-slate-400 max-w-xs">Agrega cuentas manualmente o importa el plan de cuentas estándar de República Dominicana.</p>
                        {isAdmin && (
                          <button onClick={importStandardCoa} disabled={importingCoa} className="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60 transition-colors">
                            {importingCoa ? 'Importando…' : 'Importar catálogo estándar RD'}
                          </button>
                        )}
                      </div>
                    ) : searchQuery ? (
                      (() => {
                        const q = searchQuery.toLowerCase();
                        const results = accounts.filter((a) => a.name.toLowerCase().includes(q) || a.code.toLowerCase().includes(q));
                        return results.length === 0 ? (
                          <div className="px-5 py-10 text-center text-sm text-slate-400">Sin resultados para &ldquo;{searchQuery}&rdquo;</div>
                        ) : (
                          <div>
                            {results.map((a) => (
                              <button
                                key={a.id}
                                onClick={() => setDetailAccount((prev) => prev?.id === a.id ? null : a)}
                                className={`w-full grid grid-cols-[minmax(220px,2.5fr)_1fr_1.5fr] border-b border-slate-50 px-5 py-3 text-left text-sm transition-colors ${detailAccount?.id === a.id ? 'bg-indigo-50' : 'hover:bg-slate-50/70'}`}
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <span className="shrink-0 w-5" />
                                  <span className="truncate font-medium text-slate-700">{a.code} · {a.name}</span>
                                </div>
                                <div className="flex items-center truncate text-xs text-slate-400 pr-3">{a.accountUse ?? '—'}</div>
                                <div className="flex items-center truncate text-xs text-slate-400">{a.description ? a.description.slice(0, 55) + (a.description.length > 55 ? '…' : '') : '—'}</div>
                              </button>
                            ))}
                          </div>
                        );
                      })()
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

                  {/* Detail panel — separate card, self-start so it doesn't stretch */}
                  {detailAccount && (
                    <div className="w-80 shrink-0 flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm self-start sticky top-4 max-h-[calc(100vh-200px)]">
                      {/* Header */}
                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-5 py-4">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{detailAccount.code || '—'}</p>
                          <p className="mt-1 text-sm font-bold text-slate-900 leading-snug">{detailAccount.name}</p>
                        </div>
                        <button onClick={() => setDetailAccount(null)} className="shrink-0 mt-0.5 flex h-6 w-6 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-100 hover:text-slate-600 transition-colors" aria-label="Cerrar">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                        </button>
                      </div>
                      {/* Info */}
                      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
                        {!detailAccount.parentId && (
                          <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-500 leading-relaxed">
                            Esta cuenta funciona de manera automática como cuenta principal de <strong className="text-slate-700">{detailAccount.name}</strong>
                          </p>
                        )}
                        <DetailField label="Código" value={detailAccount.code || '—'} />
                        <DetailField label="Nombre de la cuenta" value={detailAccount.name} />
                        <DetailField label="Tipo de cuenta" value={detailAccount.isMovement ? 'Cuenta de movimiento' : 'Cuenta control'} />
                        <DetailField label="Naturaleza" value={detailAccount.nature === 'DEBIT' ? 'Débito' : 'Crédito'} />
                        <DetailField label="Uso de cuenta" value={detailAccount.accountUse ?? 'Sin uso contable'} />
                        {detailAccount.description && <DetailField label="Descripción" value={detailAccount.description} />}
                        {detailAccount.initialBalance && <DetailField label="Saldo inicial" value={money(parseFloat(detailAccount.initialBalance.amount))} />}
                      </div>
                      {/* Footer actions */}
                      <div className="border-t border-slate-100 px-5 py-4 space-y-3">
                        <button
                          onClick={() => { setGroup('libros'); setDetailAccount(null); }}
                          className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-600 active:bg-emerald-700 transition-colors"
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
                          Ver movimientos
                        </button>
                        {isAdmin && (
                          <div className="flex gap-2">
                            <button
                              onClick={() => { setAccountFormMode('subcuenta'); setSelectedAccount(null); setAccountForm({ code: '', name: '', type: detailAccount.type, nature: detailAccount.nature, isMovement: true, description: '', accountUse: detailAccount.accountUse ?? '', parentId: detailAccount.id }); setShowAccountForm(true); }}
                              className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors"
                            >
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                              Subcuenta
                            </button>
                            <button
                              onClick={() => { setAccountFormMode('edit'); setSelectedAccount(detailAccount); setAccountForm({ code: detailAccount.code, name: detailAccount.name, type: detailAccount.type, nature: detailAccount.nature, isMovement: detailAccount.isMovement, description: detailAccount.description ?? '', accountUse: detailAccount.accountUse ?? '', parentId: detailAccount.parentId ?? '' }); setShowAccountForm(true); }}
                              className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors"
                            >
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                              Editar
                            </button>
                            <button
                              onClick={() => flash('Más opciones próximamente')}
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 transition-colors"
                              aria-label="Más opciones"
                            >
                              <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true"><circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/></svg>
                            </button>
                          </div>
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
      {/* ── Parametrización Contable Modal ── */}
      {showAccountingConfigModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6"
          style={{ backdropFilter: 'blur(8px)', backgroundColor: 'rgba(15,23,42,0.35)' }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowAccountingConfigModal(false); }}
        >
          <div className="relative flex w-full max-w-4xl max-h-[90vh] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            {/* Header */}
            <div className="border-b border-slate-100 px-8 pt-6 pb-5">
              <p className="mb-1 text-xs font-medium text-indigo-600">Catálogo de cuentas &rsaquo; Parametrización</p>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Parametrización contable</h2>
                  <p className="mt-0.5 text-sm text-slate-500">Trabaja con las cuentas recomendadas o selecciona las que deseas usar en los registros contables de tus documentos y ajustes.</p>
                </div>
                <button onClick={() => setShowAccountingConfigModal(false)} className="shrink-0 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors" aria-label="Cerrar">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>
            </div>

            {/* Scrollable content */}
            <div className="flex-1 overflow-y-auto px-8 py-6 space-y-6">

              {/* Ventas */}
              <AcSection title="Ventas" info="Configura la cuenta de ingresos por defecto para el registro de ventas y devoluciones de tus clientes.">
                <div className="grid grid-cols-2 gap-4">
                  <AcField label="Ingresos" value={acctConfig.ventas_ingresos ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, ventas_ingresos: v }))} accounts={accounts} />
                  <AcField label="Devoluciones en ventas" value={acctConfig.ventas_devoluciones ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, ventas_devoluciones: v }))} accounts={accounts} />
                </div>
              </AcSection>

              {/* Inventario */}
              <AcSection title="Inventario" info="Selecciona la cuenta para el registro de entradas, salidas y ajustes de inventario.">
                <div className="grid grid-cols-2 gap-4">
                  <AcField label="Inventario" value={acctConfig.inventario ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, inventario: v }))} accounts={accounts} />
                  <AcField label="Ajustes de inventario" value={acctConfig.inventario_ajustes ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, inventario_ajustes: v }))} accounts={accounts} />
                </div>
              </AcSection>

              {/* Clientes y proveedores */}
              <AcSection title="Clientes y proveedores" info="Selecciona la cuenta que recibirá el movimiento de tus transacciones con clientes y proveedores.">
                <div className="grid grid-cols-2 gap-4">
                  <AcField label="Cuenta por cobrar clientes" value={acctConfig.cxc ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, cxc: v }))} accounts={accounts} />
                  <AcField label="Devoluciones de clientes" value={acctConfig.cxc_dev ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, cxc_dev: v }))} accounts={accounts} />
                  <AcField label="Cuentas de proveedores" value={acctConfig.cxp ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, cxp: v }))} accounts={accounts} />
                  <AcField label="Devoluciones de proveedores" value={acctConfig.cxp_dev ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, cxp_dev: v }))} accounts={accounts} />
                </div>
              </AcSection>

              {/* Patrimonio */}
              <AcSection title="Patrimonio" info="Configura la cuenta en la que se registrarán los resultados de la empresa y los ajustes por saldos iniciales.">
                <div className="grid grid-cols-2 gap-4">
                  <AcField label="Ganancias acumuladas" value={acctConfig.ganancias_acumuladas ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, ganancias_acumuladas: v }))} accounts={accounts} />
                  <AcField label="Utilidad del ejercicio" value={acctConfig.utilidad_ejercicio ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, utilidad_ejercicio: v }))} accounts={accounts} />
                  <AcField label="Pérdida del ejercicio" value={acctConfig.perdida_ejercicio ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, perdida_ejercicio: v }))} accounts={accounts} />
                  <AcField label="Ajustes iniciales en bancos" value={acctConfig.ajustes_bancos ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, ajustes_bancos: v }))} accounts={accounts} />
                  <AcField label="Ajustes iniciales en inventarios" value={acctConfig.ajustes_inventarios ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, ajustes_inventarios: v }))} accounts={accounts} />
                </div>
              </AcSection>

              {/* Ajustes y aproximaciones */}
              <AcSection title="Ajustes y aproximaciones" info="Configura las cuentas para registrar diferencias por variaciones en tasas de cambio y uso de decimales.">
                <div className="grid grid-cols-2 gap-4">
                  <AcField label="Ganancias por diferencia en cambio" value={acctConfig.ganancia_cambio ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, ganancia_cambio: v }))} accounts={accounts} />
                  <AcField label="Pérdidas por diferencia en cambio" value={acctConfig.perdida_cambio ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, perdida_cambio: v }))} accounts={accounts} />
                  <AcField label="Aprox. decimal en ingresos" value={acctConfig.aprox_ingresos ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, aprox_ingresos: v }))} accounts={accounts} />
                  <AcField label="Aprox. decimal en gastos" value={acctConfig.aprox_gastos ?? ''} onChange={(v) => setAcctConfig((c) => ({ ...c, aprox_gastos: v }))} accounts={accounts} />
                </div>
              </AcSection>

              {/* Impuestos y retenciones */}
              <AcSection title="Impuestos y retenciones" info="Parametriza los impuestos y retenciones que utiliza tu empresa en el registro de documentos y transacciones contables. Configúralos desde el módulo de Configuración → DGII." />

            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-8 py-5">
              <button onClick={() => setShowAccountingConfigModal(false)} className="rounded-xl border border-slate-200 px-6 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50 transition-colors">Cancelar</button>
              <button
                onClick={() => { flash('Configuración guardada'); setShowAccountingConfigModal(false); }}
                className="rounded-xl bg-indigo-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 transition-colors"
              >
                Confirmar
              </button>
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
      <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">{label}</p>
      <p className="mt-1 text-sm text-slate-700">{value}</p>
    </div>
  );
}

function acctBadgeClass(acc: Account): string {
  if (acc.type === 'ASSET') return 'bg-emerald-100 text-emerald-800 border border-emerald-200';
  if (acc.type === 'LIABILITY') return 'bg-orange-100 text-orange-800 border border-orange-200';
  if (acc.type === 'EQUITY') return 'bg-indigo-100 text-indigo-800 border border-indigo-200';
  if (acc.type === 'INCOME') return 'bg-teal-100 text-teal-800 border border-teal-200';
  if (acc.type === 'EXPENSE') {
    if (acc.code.startsWith('5')) return 'bg-rose-100 text-rose-800 border border-rose-200';
    return 'bg-amber-100 text-amber-800 border border-amber-200';
  }
  return 'bg-slate-100 text-slate-600 border border-slate-200';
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
  const isRoot = depth === 0;

  return (
    <>
      <button
        onClick={() => onSelect(account)}
        className={`w-full grid grid-cols-[minmax(220px,2.5fr)_1fr_1.5fr] border-b border-slate-50 py-3 text-left text-sm transition-colors ${isSelected ? 'bg-indigo-50' : 'hover:bg-slate-50/60'}`}
        style={{ paddingLeft: `${isRoot ? 20 : 20 + depth * 20}px`, paddingRight: '20px' }}
      >
        {/* Name + expand toggle + badge */}
        <div className="flex min-w-0 items-center gap-2">
          {hasChildren ? (
            <span
              onClick={(e) => { e.stopPropagation(); onToggle(account.code); }}
              className={`shrink-0 flex h-5 w-5 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-all duration-150 ${isOpen ? 'rotate-90' : ''}`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </span>
          ) : (
            <span className="w-5 shrink-0" />
          )}
          {isRoot ? (
            <span className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold leading-tight ${acctBadgeClass(account)}`}>
              {account.name}
            </span>
          ) : (
            <span className={`truncate ${depth <= 1 ? 'font-medium text-slate-800' : 'text-slate-600'}`}>{account.name}</span>
          )}
          {!account.active && <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-400">inactiva</span>}
        </div>
        {/* Uso de cuenta */}
        <div className="flex items-center truncate text-xs text-slate-400 pr-3">{account.accountUse ?? '—'}</div>
        {/* Descripción */}
        <div className="flex items-center truncate text-xs text-slate-400">
          {account.description ? (account.description.length > 55 ? account.description.slice(0, 55) + '…' : account.description) : '—'}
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

// ── Parametrización contable helpers ──

function AcSection({ title, info, children }: { title: string; info: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-100 bg-slate-50/60 p-5 space-y-4">
      <div className="flex items-start gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
            {title}
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 text-[8px] leading-none cursor-help text-slate-400" title={info}>?</span>
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 leading-relaxed">{info}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

function AcField({ label, value, onChange, accounts }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  accounts: Account[];
}) {
  const movementAccounts = accounts.filter((a) => a.isMovement && a.active);
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-slate-600">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 shadow-sm focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
      >
        <option value="">— Seleccionar cuenta —</option>
        {movementAccounts.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>
    </div>
  );
}
