'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '../../../../../lib/auth-context';
import { apiFetch, apiDownload } from '../../../../../lib/api';
import { AdminShell } from '../../../../../components/admin/AdminShell';
import { formatCurrency } from '../../../../../lib/format';

const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const NOW = new Date();

interface VentaNcf { ncf: string; descripcion: string; count: number; montoFacturado: number; itbis: number; total: number }
interface IT1Data {
  period: string; periodoDisplay: string; fechaLimite: string;
  tenant: { name: string; rnc: string; phone: string };
  ventas: { total: number; withNcf: number; sinNcf: number; totalConItbis: number; totalSinItbis: number; itbisCobrado: number };
  compras: { count: number; itbisAdelantado: number; itbisRetenido: number; isrRetenido: number };
  ventasPorNcf: VentaNcf[];
  casillas: { c10: number; c15: number; c20: number; c21: number; c25: number; c26: number; c27: number; c33: number; c34: number; aPagar: number };
}
interface SavedReport { id: string; type: string; year: number; month: number; status: string; createdAt: string; updatedAt: string }

interface Edits {
  // Anexo A II NCF manuales (3=notas débito, 9=otras+, 10=otras-)
  a3cnt: number; a3: number;
  a9cnt: number; a9: number;
  a10cnt: number; a10: number;
  // Anexo A V retenciones
  a27: number; a28: number; a29: number; a30: number; a32: number;
  // Anexo A VI constructoras (34=soloTF, 35=ambos, 36=soloMonto)
  a34TF: number;
  a35TF: number; a35M: number;
  a36M: number;
  // Anexo A VII comisionistas
  c39TF: number; c39Monto: number;
  c40TF: number; c40Monto: number;
  // Anexo A VIII datos informativos
  c44: number;
  // Anexo A IX ITBIS Pagado (l=local, s=servicios, i=importaciones)
  a45l: number; a45s: number; a45i: number;
  a46l: number; a46s: number; a46i: number;
  a47l: number; a47s: number; a47i: number;
  a49l: number; a49s: number; a49i: number;
  a50l: number; a50s: number; a50i: number;
  a51l: number; a51s: number; a51i: number;
  a53l: number; a53s: number; a53i: number;
  // IT-1 II no gravadas
  c2: number; c3: number; c4: number; c5: number; c8: number;
  // IT-1 III liquidación
  c28: number; c29: number; c31: number; c32: number;
  // IT-1 IV penalidades
  c35pct: number; c36pct: number; c37: number;
}

const EMPTY_EDITS: Edits = {
  a3cnt: 0, a3: 0, a9cnt: 0, a9: 0, a10cnt: 0, a10: 0,
  a27: 0, a28: 0, a29: 0, a30: 0, a32: 0,
  a34TF: 0, a35TF: 0, a35M: 0, a36M: 0,
  c39TF: 0, c39Monto: 0, c40TF: 0, c40Monto: 0, c44: 0,
  a45l: 0, a45s: 0, a45i: 0,
  a46l: 0, a46s: 0, a46i: 0,
  a47l: 0, a47s: 0, a47i: 0,
  a49l: 0, a49s: 0, a49i: 0,
  a50l: 0, a50s: 0, a50i: 0,
  a51l: 0, a51s: 0, a51i: 0,
  a53l: 0, a53s: 0, a53i: 0,
  c2: 0, c3: 0, c4: 0, c5: 0, c8: 0,
  c28: 0, c29: 0, c31: 0, c32: 0,
  c35pct: 0, c36pct: 0, c37: 0,
};

function EditNum({ value, onChange, pct = false, sm = false }: { value: number; onChange: (v: number) => void; pct?: boolean; sm?: boolean }) {
  return (
    <input
      type="number" min="0" step="0.01"
      value={value === 0 ? '' : value}
      placeholder="0.00"
      onChange={e => onChange(parseFloat(e.target.value) || 0)}
      className={`${pct ? 'w-20' : sm ? 'w-20' : 'w-36'} rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-right text-sm font-semibold text-indigo-800 tabular-nums outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-300`}
    />
  );
}

function Row({ num, label, value, hi = false, indent = 0, editable = false, onEdit, pct = false, suffix = '' }:
  { num: number | string; label: string; value: number; hi?: boolean; indent?: number; editable?: boolean; onEdit?: (v: number) => void; pct?: boolean; suffix?: string }) {
  return (
    <div className={`flex items-center gap-3 border-b border-slate-100 py-2 ${hi ? 'bg-slate-50' : 'hover:bg-slate-50/40'}`}
      style={{ paddingLeft: `${16 + indent * 20}px`, paddingRight: '16px' }}>
      <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">{num}</span>
      <span className={`flex-1 text-sm leading-snug ${hi ? 'font-semibold text-slate-800' : 'text-slate-600'}`}>{label}</span>
      {editable && onEdit ? (
        <EditNum value={value} onChange={onEdit} pct={pct} />
      ) : (
        <span className={`w-36 text-right tabular-nums text-sm font-semibold ${hi ? 'text-slate-900' : value !== 0 ? 'text-slate-800' : 'text-slate-300'}`}>
          {pct ? `${value.toFixed(2)}%` : formatCurrency(value)}{suffix}
        </span>
      )}
    </div>
  );
}

function RowDouble({ num, label, tf, monto, onTF, onMonto }:
  { num: number; label: string; tf: number; monto: number; onTF: (v: number) => void; onMonto: (v: number) => void }) {
  return (
    <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 hover:bg-slate-50/40">
      <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">{num}</span>
      <span className="flex-1 text-sm text-slate-600 leading-snug">{label}</span>
      <div className="flex gap-3 items-center shrink-0">
        <div className="text-right">
          <p className="text-[10px] text-slate-400 mb-0.5">Total facturado</p>
          <EditNum value={tf} onChange={onTF} />
        </div>
        <div className="text-right">
          <p className="text-[10px] text-slate-400 mb-0.5">Monto</p>
          <EditNum value={monto} onChange={onMonto} />
        </div>
      </div>
    </div>
  );
}

function RowDouble4({ num, label, local, servicios, importaciones, hi = false, onLocal, onServ, onImport }:
  { num: number; label: string; local: number; servicios: number; importaciones: number; hi?: boolean; onLocal?: (v: number) => void; onServ?: (v: number) => void; onImport?: (v: number) => void }) {
  const total = local + servicios + importaciones;
  const editable = !hi && (onLocal || onServ || onImport);
  return (
    <div className={`flex items-center gap-2 border-b border-slate-100 py-2 px-4 ${hi ? 'bg-slate-50' : 'hover:bg-slate-50/40'}`}>
      <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">{num}</span>
      <span className={`flex-1 text-sm leading-snug ${hi ? 'font-semibold text-slate-800' : 'text-slate-600'}`}>{label}</span>
      {onLocal && editable ? <EditNum value={local} onChange={onLocal} sm /> : <span className={`w-20 text-right tabular-nums text-sm font-semibold ${hi ? 'text-slate-900' : local !== 0 ? 'text-slate-800' : 'text-slate-300'}`}>{formatCurrency(local)}</span>}
      {onServ  && editable ? <EditNum value={servicios} onChange={onServ} sm /> : <span className={`w-20 text-right tabular-nums text-sm font-semibold ${hi ? 'text-slate-900' : servicios !== 0 ? 'text-slate-800' : 'text-slate-300'}`}>{formatCurrency(servicios)}</span>}
      {onImport && editable ? <EditNum value={importaciones} onChange={onImport} sm /> : <span className={`w-20 text-right tabular-nums text-sm font-semibold ${hi ? 'text-slate-900' : importaciones !== 0 ? 'text-slate-800' : 'text-slate-300'}`}>{formatCurrency(importaciones)}</span>}
      <span className={`w-20 text-right tabular-nums text-sm font-semibold ${hi ? 'text-slate-900' : total !== 0 ? 'text-slate-800' : 'text-slate-300'}`}>{formatCurrency(total)}</span>
    </div>
  );
}

function RowNcf({ num, label, count, monto, onCount, onMonto }: { num: number | string; label: string; count: number; monto: number; onCount?: (v: number) => void; onMonto?: (v: number) => void }) {
  return (
    <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 hover:bg-slate-50/40">
      <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">{num}</span>
      <span className="flex-1 text-sm text-slate-600 leading-snug">{label}</span>
      {onCount ? <EditNum value={count} onChange={onCount} sm /> : <span className={`w-20 text-right tabular-nums text-sm ${count !== 0 ? 'text-slate-800 font-medium' : 'text-slate-300'}`}>{count}</span>}
      {onMonto ? <EditNum value={monto} onChange={onMonto} /> : <span className={`w-36 text-right tabular-nums text-sm font-semibold ${monto !== 0 ? 'text-slate-800' : 'text-slate-300'}`}>{formatCurrency(monto)}</span>}
    </div>
  );
}

function Sec({ title, children, open: defaultOpen = true }: { title: string; children: React.ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <button onClick={() => setOpen(o => !o)}
        className="flex w-full items-center justify-between px-5 py-3.5 text-left hover:bg-slate-50 transition-colors">
        <span className="font-semibold text-slate-800">{title}</span>
        <span className="text-slate-400 text-xs">{open ? '▲' : '▼'}</span>
      </button>
      {open && <div className="border-t border-slate-100">{children}</div>}
    </div>
  );
}

function SubHeader({ label }: { label: string }) {
  return <div className="px-4 py-2 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-100">{label}</div>;
}

export default function PageIT1() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const [year, setYear] = useState(NOW.getFullYear());
  const [month, setMonth] = useState(NOW.getMonth() + 1);
  const [data, setData] = useState<IT1Data | null>(null);
  const [edits, setEdits] = useState<Edits>(EMPTY_EDITS);
  const [tab, setTab] = useState<'anexo' | 'it1'>('anexo');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedReports, setSavedReports] = useState<SavedReport[]>([]);
  const [showNew, setShowNew] = useState(false);

  useEffect(() => {
    if (!tenantId) return;
    apiFetch<SavedReport[]>('/accounting/fiscal-reports?type=IT1', tenantId)
      .then(setSavedReports).catch(() => {});
  }, [tenantId]);

  async function generate() {
    setLoading(true);
    try {
      const res = await apiFetch<IT1Data>(`/accounting/reports/it1-full?year=${year}&month=${month}`, tenantId);
      setData(res);
      setEdits({ ...EMPTY_EDITS, a29: res.compras.itbisRetenido, a50l: res.compras.itbisAdelantado });
      setTab('anexo'); setShowNew(false);
    } finally { setLoading(false); }
  }

  async function loadSaved(id: string) {
    const r = await apiFetch<{ data: { it1: IT1Data; edits: Edits } }>(`/accounting/fiscal-reports/${id}`, tenantId);
    setData(r.data.it1); setEdits(r.data.edits ?? EMPTY_EDITS); setTab('anexo');
  }

  async function saveReport(status: 'DRAFT' | 'FINAL') {
    if (!data) return;
    setSaving(true);
    try {
      await apiFetch('/accounting/fiscal-reports', tenantId, {
        method: 'POST',
        body: JSON.stringify({ type: 'IT1', year: parseInt(data.period.slice(0, 4)), month: parseInt(data.period.slice(4)), status, data: { it1: data, edits } }),
      });
      const updated = await apiFetch<SavedReport[]>('/accounting/fiscal-reports?type=IT1', tenantId);
      setSavedReports(updated);
    } finally { setSaving(false); }
  }

  async function deleteReport(id: string) {
    if (!confirm('¿Eliminar este reporte?')) return;
    await apiFetch(`/accounting/fiscal-reports/${id}`, tenantId, { method: 'DELETE' });
    setSavedReports(s => s.filter(r => r.id !== id));
    setData(null); setEdits(EMPTY_EDITS);
  }

  async function download(fmt: 'txt' | 'xlsx') {
    if (!data) return;
    if (fmt === 'xlsx') {
      const year = parseInt(data.period.slice(0, 4));
      const month = parseInt(data.period.slice(4));
      const impersonationToken = typeof window !== 'undefined' ? localStorage.getItem('impersonation_token') : null;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (impersonationToken) headers['Authorization'] = `Bearer ${impersonationToken}`;
      const res = await fetch(`/api/proxy/accounting/reports/it1/export-xlsx?tenantId=${encodeURIComponent(tenantId)}`, {
        method: 'POST', credentials: 'include', headers,
        body: JSON.stringify({ year, month, edits }),
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `IT1_${data.period}.xlsx`; a.click();
      URL.revokeObjectURL(url);
      return;
    }
    await apiDownload(`/accounting/reports/it1/export?year=${data.period.slice(0,4)}&month=${parseInt(data.period.slice(4))}&format=txt`, tenantId, `IT1_${data.period}.txt`);
  }

  const e = (k: keyof Edits) => edits[k];
  const setE = (k: keyof Edits) => (v: number) => setEdits(p => ({ ...p, [k]: v }));

  // ── Cálculos con edits ──────────────────────────────────────────────────
  const c = data?.casillas;
  const d = data;

  // NCF lookup helper
  function ncfRow(prefix: string) {
    const f = d?.ventasPorNcf.find(v => v.ncf === prefix);
    return { count: f?.count ?? 0, monto: f?.total ?? 0 };
  }
  // Sec II: NCF totales (casillas 1,2,4-8 auto; 3,9,10 editable)
  const AUTO_NCF = ['B01','B02','B04','B12','B14','B15','B16'];
  const c11count = AUTO_NCF.reduce((s,p)=>s+ncfRow(p).count,0) + e('a3cnt') + e('a9cnt') - e('a10cnt');
  const c11monto = AUTO_NCF.reduce((s,p)=>s+ncfRow(p).monto,0) + e('a3') + e('a9') - e('a10');

  // Sec V: Anexo A c33 total retenciones
  const aV_c33 = e('a27') + e('a28') + e('a29') + e('a30') + e('a32');

  // Sec VI: constructoras totales
  const a37TF = e('a34TF') + e('a35TF');
  const a37M  = e('a35M')  + e('a36M');

  // Sec VII: comisionistas
  const c41TF   = e('c39TF') + e('c40TF');
  const c42Monto = e('c39Monto') + e('c40Monto');

  // Sec IX: ITBIS pagado totales por fila
  const a48l = e('a45l')+e('a46l')+e('a47l'), a48s = e('a45s')+e('a46s')+e('a47s'), a48i = e('a45i')+e('a46i')+e('a47i');
  const a52l = e('a49l')+e('a50l')+e('a51l'), a52s = e('a49s')+e('a50s')+e('a51s'), a52i = e('a49i')+e('a50i')+e('a51i');
  const a56l = a52l + e('a53l'), a56s = a52s + e('a53s'), a56i = a52i + e('a53i');

  // IT-1 casillas
  const it1_c9  = e('c2')+e('c3')+e('c4')+e('c5')+e('c8');
  const it1_c11 = c?.c10 ?? 0;
  const it1_c10 = it1_c11;
  const it1_c16 = c?.c15 ?? 0;
  const it1_c21 = c?.c20 ?? 0;
  const it1_c22 = a56l;             // Anexo A c56 compras locales
  const it1_c23 = a56s;             // Anexo A c56 servicios
  const it1_c24 = a56i;             // Anexo A c56 importaciones
  const it1_c25 = a56l + a56s + a56i;
  const it1_c26 = Math.max(0, it1_c21 - it1_c25);
  const it1_c27 = Math.max(0, it1_c25 - it1_c21);
  const it1_c30 = aV_c33;           // Total retenciones del Anexo A
  const it1_c33 = Math.max(0, it1_c26 - e('c28') - e('c29') - it1_c30 - e('c31') - e('c32'));
  const it1_c34 = Math.max(0, it1_c27 + e('c28') + e('c29') + it1_c30 + e('c31') + e('c32') - it1_c26);
  const it1_c35 = Math.round(it1_c33 * e('c35pct')) / 100;
  const it1_c36 = Math.round(it1_c33 * e('c36pct')) / 100;
  const totalGeneral = it1_c33 + it1_c35 + it1_c36 + e('c37');

  return (
    <AdminShell
      title="Reporte IT-1"
      subtitle="Declaración mensual de ITBIS con Anexo A — presenta en la DGII el día 20."
      breadcrumb={[{ label: 'Reportes', href: '/admin/reports' }, { label: 'Fiscales', href: '/admin/reports/fiscales' }, { label: 'IT-1' }]}
    >
      {/* ── Lista de reportes guardados ───────────────────────────────── */}
      {savedReports.length > 0 && !data && (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
            <h3 className="font-semibold text-slate-800">Reportes IT-1 guardados</h3>
            <button onClick={() => setShowNew(true)}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
              + Nuevo Reporte
            </button>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-5 py-3">Período</th>
                <th className="px-5 py-3">Estado</th>
                <th className="px-5 py-3">Última modificación</th>
                <th className="px-5 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {savedReports.map(r => (
                <tr key={r.id} className="hover:bg-slate-50/60">
                  <td className="px-5 py-3 font-semibold">{MESES[r.month - 1]} {r.year}</td>
                  <td className="px-5 py-3">
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${r.status === 'FINAL' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                      {r.status === 'FINAL' ? '✓ Finalizado' : '✎ Borrador'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-slate-400 text-xs">{new Date(r.updatedAt).toLocaleString('es-DO')}</td>
                  <td className="px-5 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <button onClick={() => loadSaved(r.id)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">👁 Ver</button>
                      <button onClick={() => loadSaved(r.id)} className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-medium text-indigo-600 hover:bg-indigo-50">✎ Editar</button>
                      <button onClick={() => deleteReport(r.id)} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-500 hover:bg-red-50">🗑</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Modal nuevo reporte ───────────────────────────────────────── */}
      {!data && (savedReports.length === 0 || showNew) && (
        <div className={showNew ? 'fixed inset-0 z-50 flex items-center justify-center bg-black/40' : ''}>
          <div className="relative rounded-2xl border border-slate-200 bg-white p-8 shadow-xl w-full max-w-sm mx-auto">
            {showNew && (
              <button onClick={() => setShowNew(false)} className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 text-xl leading-none">×</button>
            )}
            <h3 className="text-xl font-bold text-slate-900 mb-1">Nuevo reporte IT-1</h3>
            <p className="text-sm text-slate-500 mb-6">Selecciona el año y mes para generar el Anexo A e IT-1.</p>
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">Año</label>
                <select value={year} onChange={e => setYear(+e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-indigo-400">
                  {[NOW.getFullYear()-1, NOW.getFullYear()].map(y => <option key={y}>{y}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">Mes</label>
                <select value={month} onChange={e => setMonth(+e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-indigo-400">
                  {MESES.map((m, i) => <option key={i+1} value={i+1}>{m}</option>)}
                </select>
              </div>
            </div>
            <button onClick={generate} disabled={loading}
              className="mt-6 w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
              {loading ? 'Generando…' : 'Continuar'}
            </button>
          </div>
        </div>
      )}

      {/* ── Formulario ───────────────────────────────────────────────── */}
      {data && (
        <>
          {/* Barra de acciones */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3 shadow-sm">
            <div className="flex items-center gap-3">
              <button onClick={() => { setData(null); setEdits(EMPTY_EDITS); }}
                className="text-sm text-indigo-500 hover:underline">← Volver al IT-1</button>
              <span className="text-slate-300">|</span>
              <span className="font-semibold text-slate-800">IT-1 — {data.periodoDisplay}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => download('txt')} className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">⬇ .txt DGII</button>
              <button onClick={() => download('xlsx')} className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">⬇ Excel</button>
              <button onClick={() => saveReport('DRAFT')} disabled={saving}
                className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-1.5 text-sm font-semibold text-amber-700 hover:bg-amber-100 disabled:opacity-50">
                {saving ? 'Guardando…' : '✎ Guardar borrador'}
              </button>
              <button onClick={() => saveReport('FINAL')} disabled={saving}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                {saving ? '…' : '✓ Finalizar'}
              </button>
            </div>
          </div>

          {/* Resumen */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {[
              { label: 'Período', value: data.periodoDisplay, sub: `Vence: ${data.fechaLimite}`, color: 'text-slate-900' },
              { label: 'ITBIS Cobrado', value: formatCurrency(it1_c21), sub: `${data.ventas.withNcf} ventas con NCF`, color: 'text-emerald-600' },
              { label: 'ITBIS Deducible', value: formatCurrency(it1_c25), sub: `${data.compras.count} compras`, color: 'text-orange-600' },
              { label: totalGeneral > 0 ? 'A Pagar' : 'Saldo a Favor', value: formatCurrency(Math.abs(totalGeneral > 0 ? totalGeneral : it1_c34)), sub: totalGeneral > 0 ? 'Pagar en DGII antes del día 20' : 'Acreditar al próximo período', color: totalGeneral > 0 ? 'text-red-600' : 'text-emerald-700' },
            ].map(card => (
              <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-xs uppercase tracking-wide text-slate-400">{card.label}</p>
                <p className={`mt-1.5 text-xl font-bold tabular-nums ${card.color}`}>{card.value}</p>
                <p className="text-xs text-slate-400 mt-0.5">{card.sub}</p>
              </div>
            ))}
          </div>

          {/* Tabs */}
          <div className="flex gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 w-fit">
            {(['anexo', 'it1'] as const).map(t => (
              <button key={t} onClick={() => setTab(t)}
                className={`rounded-lg px-6 py-2 text-sm font-semibold transition-all ${tab === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                {t === 'anexo' ? 'Anexo A' : 'IT-1'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="inline-block h-3 w-3 rounded bg-indigo-100 border border-indigo-200"></span>
            Campos con fondo azul son editables — ingresa valores manualmente
          </div>

          {/* ═══════════════════════ ANEXO A ═══════════════════════════ */}
          {tab === 'anexo' && (
            <div className="space-y-3">
              <Sec title="I. Datos generales">
                <div className="grid grid-cols-2 gap-4 p-5 md:grid-cols-3">
                  {[
                    { label: 'RNC/Cédula', value: data.tenant.rnc || '—' },
                    { label: 'Razón Social / Nombre Comercial', value: data.tenant.name },
                    { label: 'Teléfono', value: data.tenant.phone || '—' },
                    { label: 'Período (Mes/Año)', value: data.periodoDisplay },
                    { label: 'Fecha límite', value: data.fechaLimite },
                    { label: 'Tipo de declaración', value: 'Normal' },
                  ].map(f => (
                    <div key={f.label}>
                      <p className="text-xs text-slate-400 mb-0.5">{f.label}</p>
                      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800">{f.value}</p>
                    </div>
                  ))}
                </div>
              </Sec>

              <Sec title="II. Operaciones reportadas en el 607, Libro de ventas y factura electrónica (E-NCF) por tipo de NCF">
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 bg-slate-50">
                  <span className="w-7 shrink-0"></span>
                  <span className="flex-1 text-xs font-semibold uppercase text-slate-400">OPERACIONES</span>
                  <span className="w-20 text-right text-xs font-semibold uppercase text-slate-400">Cantidad</span>
                  <span className="w-36 text-right text-xs font-semibold uppercase text-slate-400">Monto</span>
                </div>
                {[
                  { num: 1, label: 'Comprobantes válidos para crédito fiscal (01 y 31)', prefix: 'B01' },
                  { num: 2, label: 'Comprobantes consumo (02 y 32)', prefix: 'B02' },
                ].map(r => {
                  const d2 = ncfRow(r.prefix);
                  return <RowNcf key={r.num} num={r.num} label={r.label} count={d2.count} monto={d2.monto} />;
                })}
                <RowNcf num={3} label="Comprobantes nota de débito (03 y 33)" count={e('a3cnt')} monto={e('a3')} onCount={setE('a3cnt')} onMonto={setE('a3')} />
                {[
                  { num: 4, label: 'Comprobantes nota de crédito (04 y 34)', prefix: 'B04' },
                  { num: 5, label: 'Comprobantes registro único de ingresos (12)', prefix: 'B12' },
                  { num: 6, label: 'Comprobantes registro regímenes especiales (14 y 44)', prefix: 'B14' },
                  { num: 7, label: 'Comprobantes gubernamentales (15 y 45)', prefix: 'B15' },
                  { num: 8, label: 'Comprobantes para exportaciones (16 y 46)', prefix: 'B16' },
                ].map(r => {
                  const d2 = ncfRow(r.prefix);
                  return <RowNcf key={r.num} num={r.num} label={r.label} count={d2.count} monto={d2.monto} />;
                })}
                <RowNcf num={9} label="Otras operaciones (Positivas)" count={e('a9cnt')} monto={e('a9')} onCount={setE('a9cnt')} onMonto={setE('a9')} />
                <RowNcf num={10} label="Otras operaciones (Negativas)" count={e('a10cnt')} monto={e('a10')} onCount={setE('a10cnt')} onMonto={setE('a10')} />
                <div className="flex items-center gap-3 py-2 px-4 bg-slate-50">
                  <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">11</span>
                  <span className="flex-1 text-sm font-semibold text-slate-800">TOTAL DE OPERACIONES</span>
                  <span className="w-20 text-right tabular-nums text-sm font-bold text-slate-900">{c11count}</span>
                  <span className="w-36 text-right tabular-nums text-sm font-bold text-slate-900">{formatCurrency(c11monto)}</span>
                </div>
              </Sec>

              <Sec title="III. Operaciones reportadas en el 607, Libro de ventas y factura electrónica (E-NCF) por tipo de venta (Monto total incluyendo impuestos)">
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 bg-slate-50">
                  <span className="w-7 shrink-0"></span>
                  <span className="flex-1 text-xs font-semibold uppercase text-slate-400">OPERACIONES</span>
                  <span className="w-36 text-right text-xs font-semibold uppercase text-slate-400">Monto</span>
                </div>
                <Row num={12} label="Efectivo" value={0} />
                <Row num={13} label="Cheque / Transferencia" value={0} />
                <Row num={14} label="Tarjeta débito / crédito" value={0} />
                <Row num={15} label="A crédito" value={0} />
                <Row num={16} label="Bonos o certificado de regalo" value={0} />
                <Row num={17} label="Permutas" value={0} />
                <Row num={18} label="Otras formas de venta" value={0} />
                <Row num={19} label="TOTAL DE OPERACIONES" value={data.ventas.totalConItbis} hi />
              </Sec>

              <Sec title="IV. Operaciones reportadas en el 607, Libro de ventas y factura electrónica (E-NCF) por tipo de ingreso">
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 bg-slate-50">
                  <span className="w-7 shrink-0"></span>
                  <span className="flex-1 text-xs font-semibold uppercase text-slate-400">OPERACIONES</span>
                  <span className="w-36 text-right text-xs font-semibold uppercase text-slate-400">Monto</span>
                </div>
                <Row num={20} label="Ingreso por operaciones (No Financieros)" value={data.ventas.totalConItbis} />
                <Row num={21} label="Ingresos financieros" value={0} />
                <Row num={22} label="Ingresos Extraordinarios" value={0} />
                <Row num={23} label="Ingresos por arrendamiento" value={0} />
                <Row num={24} label="Ingresos por ventas de activos depreciables" value={0} />
                <Row num={25} label="Otros ingresos" value={0} />
                <Row num={26} label="TOTAL DE OPERACIONES" value={data.ventas.totalConItbis} hi />
              </Sec>

              <Sec title="V. Pagos computables por retenciones/percepción">
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 bg-slate-50">
                  <span className="w-7 shrink-0"></span>
                  <span className="flex-1 text-xs font-semibold uppercase text-slate-400">OPERACIONES</span>
                  <span className="w-36 text-right text-xs font-semibold uppercase text-slate-400">Monto</span>
                </div>
                <Row num={27} label="Pagos computables por retenciones (Norma No. 08-04)" value={e('a27')} editable onEdit={setE('a27')} />
                <Row num={28} label="Pagos computables por ventas de pasajes de transporte aéreo (Norma No. 02-05) (BSP-IATA)" value={e('a28')} editable onEdit={setE('a28')} />
                <Row num={29} label="Pagos computables por otras retenciones (Norma No. 02-05)" value={e('a29')} editable onEdit={setE('a29')} />
                <Row num={30} label="Pagos computables por ventas de paquetes de alojamiento y ocupación" value={e('a30')} editable onEdit={setE('a30')} />
                <Row num={31} label="Crédito por retención realizada por entidades del estado" value={0} />
                <Row num={32} label="Pagos computables por ITBIS percibido" value={e('a32')} editable onEdit={setE('a32')} />
                <Row num={33} label="TOTAL PAGOS COMPUTABLE POR RETENCIÓN/PERCEPCIÓN" value={aV_c33} hi />
              </Sec>

              <Sec title="VI. Operaciones de constructoras" open={false}>
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 bg-slate-50">
                  <span className="w-7 shrink-0"></span>
                  <span className="flex-1 text-xs font-semibold uppercase text-slate-400">OPERACIONES</span>
                  <span className="w-36 text-right text-xs font-semibold uppercase text-slate-400">Total facturado</span>
                  <span className="w-36 text-right text-xs font-semibold uppercase text-slate-400">Monto</span>
                </div>
                {/* 34: solo TF editable */}
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 hover:bg-slate-50/40">
                  <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">34</span>
                  <span className="flex-1 text-sm text-slate-600">Dirección técnica (Art. 4 Norma 07-07)</span>
                  <EditNum value={e('a34TF')} onChange={setE('a34TF')} />
                  <span className="w-36 text-right text-sm text-slate-300 tabular-nums">{formatCurrency(0)}</span>
                </div>
                {/* 35: TF y Monto editables */}
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 hover:bg-slate-50/40">
                  <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">35</span>
                  <span className="flex-1 text-sm text-slate-600">Contrato de administración (Art. 4 Párrafo I, Norma 07-07)</span>
                  <EditNum value={e('a35TF')} onChange={setE('a35TF')} />
                  <EditNum value={e('a35M')} onChange={setE('a35M')} />
                </div>
                {/* 36: solo Monto editable */}
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 hover:bg-slate-50/40">
                  <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">36</span>
                  <span className="flex-1 text-sm text-slate-600">Asesorías/Honorarios</span>
                  <span className="w-36 text-right text-sm text-slate-300 tabular-nums">{formatCurrency(0)}</span>
                  <EditNum value={e('a36M')} onChange={setE('a36M')} />
                </div>
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 bg-slate-50">
                  <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">37</span>
                  <span className="flex-1 text-sm font-semibold text-slate-800">Total operaciones constructoras</span>
                  <span className="w-36 text-right text-sm font-bold text-slate-900 tabular-nums">{formatCurrency(a37TF)}</span>
                  <span className="w-36 text-right text-sm font-bold text-slate-900 tabular-nums">{formatCurrency(a37M)}</span>
                </div>
                <Row num={38} label="Operaciones no sujetas a ITBIS por servicios de construcción" value={0} />
              </Sec>

              <Sec title="VII. Operaciones de comisionistas">
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 bg-slate-50">
                  <span className="w-7 shrink-0"></span>
                  <span className="flex-1 text-xs font-semibold uppercase text-slate-400">OPERACIONES</span>
                  <span className="w-36 text-right text-xs font-semibold uppercase text-slate-400">Total facturado</span>
                  <span className="w-36 text-right text-xs font-semibold uppercase text-slate-400">Monto</span>
                </div>
                <RowDouble num={39} label="Venta de bienes por comisión"
                  tf={e('c39TF')} monto={e('c39Monto')} onTF={setE('c39TF')} onMonto={setE('c39Monto')} />
                <RowDouble num={40} label="Venta de servicios en nombre de terceros"
                  tf={e('c40TF')} monto={e('c40Monto')} onTF={setE('c40TF')} onMonto={setE('c40Monto')} />
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 bg-slate-50">
                  <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">41</span>
                  <span className="flex-1 text-sm font-semibold text-slate-800">Total de operaciones comisionistas</span>
                  <span className="w-36 text-right text-sm font-bold text-slate-900 tabular-nums">{formatCurrency(c41TF)}</span>
                  <span className="w-36 text-right text-sm font-bold text-slate-900 tabular-nums">{formatCurrency(c42Monto)}</span>
                </div>
                <Row num={42} label="Operaciones no sujetas a ITBIS por comisiones" value={c42Monto} />
              </Sec>

              <Sec title="VIII. Datos informativos">
                <Row num={43} label="Total notas de crédito emitidas con más de treinta (30) días desde la facturación (Art. 338 CT)" value={0} />
                <Row num={44} label="Total facturas en comprobantes fiscales para regímenes especiales (Proviene del formato 606)"
                  value={e('c44')} editable onEdit={setE('c44')} />
              </Sec>

              <Sec title="IX. ITBIS Pagado">
                <div className="flex items-center gap-2 border-b border-slate-100 py-2 px-4 bg-slate-50">
                  <span className="w-7 shrink-0"></span>
                  <span className="flex-1 text-xs font-semibold uppercase text-slate-400">OPERACIONES</span>
                  <span className="w-24 text-right text-xs font-semibold uppercase text-slate-400">Compras locales</span>
                  <span className="w-24 text-right text-xs font-semibold uppercase text-slate-400">Servicios</span>
                  <span className="w-24 text-right text-xs font-semibold uppercase text-slate-400">Importaciones</span>
                  <span className="w-24 text-right text-xs font-semibold uppercase text-slate-400">Total</span>
                </div>
                <SubHeader label="A) No deducible (llevado al costo / gasto)" />
                <RowDouble4 num={45} label="En operaciones de productores de bienes o servicios exentos" local={e('a45l')} servicios={e('a45s')} importaciones={e('a45i')} onLocal={setE('a45l')} onServ={setE('a45s')} onImport={setE('a45i')} />
                <RowDouble4 num={46} label="A incluir en activos (categoría 1)" local={e('a46l')} servicios={e('a46s')} importaciones={e('a46i')} onLocal={setE('a46l')} onServ={setE('a46s')} onImport={setE('a46i')} />
                <RowDouble4 num={47} label="Otros ITBIS pagados no deducibles" local={e('a47l')} servicios={e('a47s')} importaciones={e('a47i')} onLocal={setE('a47l')} onServ={setE('a47s')} onImport={setE('a47i')} />
                <RowDouble4 num={48} label="TOTAL ITBIS NO DEDUCIBLES" local={a48l} servicios={a48s} importaciones={a48i} hi />
                <SubHeader label="B) Deducible" />
                <RowDouble4 num={49} label="En la producción y/o venta de bienes exportados" local={e('a49l')} servicios={e('a49s')} importaciones={e('a49i')} onLocal={setE('a49l')} onServ={setE('a49s')} onImport={setE('a49i')} />
                <RowDouble4 num={50} label="En la producción y/o venta de bienes gravados" local={e('a50l')} servicios={e('a50s')} importaciones={e('a50i')} onLocal={setE('a50l')} onServ={setE('a50s')} onImport={setE('a50i')} />
                <RowDouble4 num={51} label="En la prestación de servicios gravados" local={e('a51l')} servicios={e('a51s')} importaciones={e('a51i')} onLocal={setE('a51l')} onServ={setE('a51s')} onImport={setE('a51i')} />
                <RowDouble4 num={52} label="TOTAL ITBIS DEDUCIBLE NO SUJETO A PROPORCIONALIDAD" local={a52l} servicios={a52s} importaciones={a52i} hi />
                <SubHeader label="C) ITBIS sujeto a proporcionalidad" />
                <RowDouble4 num={53} label="ITBIS sujeto a proporcionalidad" local={e('a53l')} servicios={e('a53s')} importaciones={e('a53i')} onLocal={setE('a53l')} onServ={setE('a53s')} onImport={setE('a53i')} />
                <RowDouble4 num={54} label="Coeficiente de proporcionalidad" local={0} servicios={0} importaciones={0} />
                <RowDouble4 num={55} label="ITBIS admitido por aplicación de proporcionalidad" local={0} servicios={0} importaciones={0} />
                <RowDouble4 num={56} label="TOTAL ITBIS DEDUCIBLE" local={a56l} servicios={a56s} importaciones={a56i} hi />
              </Sec>
            </div>
          )}

          {/* ═══════════════════════ IT-1 ══════════════════════════════ */}
          {tab === 'it1' && (
            <div className="space-y-3">
              <Sec title="I. Datos generales">
                <div className="grid grid-cols-2 gap-4 p-5 md:grid-cols-3">
                  {[
                    { label: 'RNC/Cédula', value: data.tenant.rnc || '—' },
                    { label: 'Razón Social', value: data.tenant.name },
                    { label: 'Nombre Comercial', value: data.tenant.name },
                    { label: 'Período (Mes/Año)', value: data.periodoDisplay },
                    { label: 'Fecha límite', value: data.fechaLimite },
                    { label: 'Tipo de declaración', value: 'Normal' },
                  ].map(f => (
                    <div key={f.label}>
                      <p className="text-xs text-slate-400 mb-0.5">{f.label}</p>
                      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800">{f.value}</p>
                    </div>
                  ))}
                </div>
              </Sec>

              <Sec title="II. Ingreso por operaciones">
                <Row num={1} label="TOTAL DE OPERACIONES DEL PERÍODO" value={data.ventas.totalConItbis} hi />
                <SubHeader label="A) No gravadas" />
                <Row num={2} label="Ingresos por exportaciones de bienes segun Art. 342 CT" value={e('c2')} editable onEdit={setE('c2')} />
                <Row num={3} label="Ingresos por exportaciones de servicios según Art. 344 CT y Art. 14. Reglamento 293-11" value={e('c3')} editable onEdit={setE('c3')} />
                <Row num={4} label="Ingresos por ventas locales de bienes o servicios exentos Art 343 y Art 344 CT" value={e('c4')} editable onEdit={setE('c4')} />
                <Row num={5} label="Ingresos por ventas de bienes o servicios exentos por destino" value={e('c5')} editable onEdit={setE('c5')} />
                <Row num={6} label="No sujetas a ITBIS por servicios de construcción" value={0} />
                <Row num={7} label="No sujetas a ITBIS por comisiones" value={c42Monto} />
                <Row num={8} label="Ingresos por ventas locales de bienes exentos según Art. 343 CT" value={e('c8')} editable onEdit={setE('c8')} />
                <Row num={9} label="TOTAL DE INGRESOS POR OPERACIONES NO GRAVADAS" value={it1_c9 + c42Monto} hi />
                <SubHeader label="B) Gravadas" />
                <Row num={10} label="TOTAL DE INGRESOS POR OPERACIONES GRAVADAS" value={it1_c10} hi />
                <Row num={11} label="Operaciones gravadas al 18%" value={it1_c11} />
                <Row num={12} label="Operaciones gravadas al 16% (Ley No. 690-16)" value={0} />
                <Row num={13} label="Operaciones gravadas al 9% (Ley No. 690-16)" value={0} />
                <Row num={14} label="Operaciones gravadas al 8% (Ley No. 690-16)" value={0} />
                <Row num={15} label="Operaciones gravadas por ventas de activos depreciables (Categoría 2 y 3)" value={0} />
              </Sec>

              <Sec title="III. Liquidación">
                <Row num={16} label="ITBIS cobrado (18% de la casilla 11)" value={it1_c16} />
                <Row num={17} label="ITBIS cobrado (16% de la casilla 12)" value={0} />
                <Row num={18} label="ITBIS cobrado (9% de la casilla 13) (Ley No 690-16)" value={0} />
                <Row num={19} label="ITBIS cobrado (8% de la casilla 14) (Ley No 690-16)" value={0} />
                <Row num={20} label="ITBIS cobrado por ventas de activos depreciables (Categoría 2 y 3) (18% de la casilla 15)" value={0} />
                <Row num={21} label="TOTAL DE ITBIS COBRADO" value={it1_c21} hi />
                <Row num={22} label="ITBIS pagado en compras locales (Proviene de la casilla 56 del anexo A)" value={it1_c22} />
                <Row num={23} label="ITBIS pagado por servicios deducibles (Proviene de la casilla 56 del anexo A)" value={0} />
                <Row num={24} label="ITBIS pagado en importaciones (Proviene de la casilla 56 del anexo A)" value={0} />
                <Row num={25} label="TOTAL ITBIS DEDUCIBLE" value={it1_c25} hi />
                <Row num={26} label="Impuestos a pagar (si el valor de las casillas 21-25 es positivo)" value={it1_c26} />
                <Row num={27} label="Saldo a favor (si el valor de las casillas 25-21 es positivo)" value={it1_c27} />
                <Row num={28} label="Saldo compensables autorizados (otros impuestos) y/o reembolso" value={e('c28')} editable onEdit={setE('c28')} />
                <Row num={29} label="Saldo a favor anterior" value={e('c29')} editable onEdit={setE('c29')} />
                <Row num={30} label="Total de pagos computables por retenciones (Proviene de la casilla 33 del Anexo A)" value={it1_c30} />
                <Row num={31} label="Total de pagos computables a cuenta" value={e('c31')} editable onEdit={setE('c31')} />
                <Row num={32} label="Compensaciones y/o reembolso autorizados" value={e('c32')} editable onEdit={setE('c32')} />
                <Row num={33} label="DIFERENCIA A PAGAR" value={it1_c33} hi />
                <Row num={34} label="NUEVO SALDO A FAVOR" value={it1_c34} hi />
              </Sec>

              <Sec title="IV. Penalidades" open={false}>
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 bg-slate-50">
                  <span className="w-7 shrink-0"></span>
                  <span className="flex-1 text-xs font-semibold uppercase text-slate-400">OPERACIONES</span>
                  <span className="w-20 text-right text-xs font-semibold uppercase text-slate-400">%</span>
                  <span className="w-36 text-right text-xs font-semibold uppercase text-slate-400">Monto</span>
                </div>
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 hover:bg-slate-50/40">
                  <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">35</span>
                  <span className="flex-1 text-sm text-slate-600">Recargos</span>
                  <EditNum value={e('c35pct')} onChange={setE('c35pct')} pct />
                  <span className="w-36 text-right text-sm font-semibold text-slate-800 tabular-nums">{formatCurrency(it1_c35)}</span>
                </div>
                <div className="flex items-center gap-3 border-b border-slate-100 py-2 px-4 hover:bg-slate-50/40">
                  <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">36</span>
                  <span className="flex-1 text-sm text-slate-600">Intereses indemnizatorios</span>
                  <EditNum value={e('c36pct')} onChange={setE('c36pct')} pct />
                  <span className="w-36 text-right text-sm font-semibold text-slate-800 tabular-nums">{formatCurrency(it1_c36)}</span>
                </div>
                <Row num={37} label="Sanciones" value={e('c37')} editable onEdit={setE('c37')} />
              </Sec>

              <Sec title="V. Monto a pagar" open={false}>
                <Row num={38} label="TOTAL A PAGAR" value={it1_c33 + it1_c35 + it1_c36 + e('c37')} hi />
                <SubHeader label="A) ITBIS retenido / ITBIS percibido" />
                <Row num={39} label="Servicios sujetos a retención persona física" value={0} />
                <Row num={40} label="Servicios sujetos a retención entidades no lucrativas (Según norma No. 01-11)" value={0} />
                <Row num={41} label="Total servicios sujetos a retención a personas físicas y entidades no lucrativas" value={0} hi />
                <Row num={42} label="Servicios sujetos a retención sociedades (Norma No. 07-09)" value={0} />
                <Row num={43} label="Servicios sujetos a retención sociedades (Norma No. 02-05 y 07-07)" value={0} />
                <Row num={44} label="Bienes o servicios sujetos a retención a contribuyentes acogidos al RST (Operaciones gravadas al 18%)" value={0} />
                <Row num={45} label="Bienes o servicios sujetos a retención a contribuyentes acogidos al RST (Operaciones gravadas al 16%)" value={0} />
                <Row num={46} label="Total bienes o servicios sujetos a retención a contribuyentes acogidos al RST" value={0} hi />
                <Row num={47} label="Bienes sujetos a retención de comprobantes de compras (Operaciones Gravadas al 18%) (Norma No. 08-10 y 05-19)" value={0} />
                <Row num={48} label="Bienes sujetos a retención de comprobantes de compras (Operaciones Gravadas al 16%) (Norma No. 08-10 y 05-19)" value={0} />
                <Row num={49} label="Total de bienes sujetos a retención comprobantes compras" value={0} hi />
                <Row num={50} label="ITBIS por servicios sujetos a retención personas físicas y entidades no lucrativas" value={0} />
                <Row num={51} label="ITBIS por servicios sujetos a retención sociedades (Norma No. 07-09)" value={0} />
                <Row num={52} label="ITBIS por servicios sujetos a retención sociedades (Norma No. 02-05 y 07-07)" value={0} />
                <Row num={53} label="ITBIS retenido a contribuyentes acogidos al RST (18% de la casilla 44)" value={0} />
                <Row num={54} label="ITBIS retenido a contribuyentes acogidos al RST (16% de la casilla 45)" value={0} />
                <Row num={55} label="Total ITBIS retenido a contribuyentes acogidos al RST" value={0} hi />
                <Row num={56} label="ITBIS por bienes sujetos a retención de comprobantes de compra (18% de la casilla 47) (Norma 08-10 y 05-19)" value={0} />
                <Row num={57} label="ITBIS por bienes sujetos a retención de comprobantes de compra (16% de la casilla 48) (Norma 08-10 y 05-19)" value={0} />
                <Row num={58} label="Total por bienes sujetos a retención comprobantes de compra" value={0} hi />
                <Row num={59} label="Total ITBIS percibido en venta" value={0} hi />
                <Row num={60} label="Impuesto a pagar" value={0} />
                <Row num={61} label="Pagos computables a cuenta" value={0} />
                <Row num={62} label="Diferencia a pagar" value={0} />
                <Row num={63} label="Nuevo saldo a favor" value={0} />
                <SubHeader label="B) Penalidades" />
                <Row num={64} label="Recargos" value={0} />
                <Row num={65} label="Interés indemnizatorio" value={0} />
                <Row num={66} label="Sanciones" value={0} />
                <SubHeader label="C) Monto a pagar" />
                <Row num={67} label="Total monto a pagar" value={0} hi />
              </Sec>

              <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                <div className="flex items-center gap-3 py-3.5 px-4">
                  <span className="w-7 shrink-0 text-center text-sm font-extrabold text-slate-700">68</span>
                  <span className="flex-1 text-sm font-bold text-slate-900">TOTAL GENERAL</span>
                  <span className={`w-36 text-right text-lg font-extrabold tabular-nums ${totalGeneral > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                    {formatCurrency(totalGeneral)}
                  </span>
                </div>
              </div>

              <div className={`rounded-xl border p-5 ${totalGeneral > 0 ? 'border-red-200 bg-red-50' : 'border-emerald-200 bg-emerald-50'}`}>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className={`text-lg font-bold ${totalGeneral > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {totalGeneral > 0 ? `💳 Pago a la DGII: ${formatCurrency(totalGeneral)}` : `✅ Saldo a favor: ${formatCurrency(it1_c34)}`}
                    </p>
                    <p className="text-sm text-slate-500 mt-0.5">
                      {totalGeneral > 0
                        ? `Debe pagarse antes del ${data.fechaLimite} en la Oficina Virtual de la DGII.`
                        : 'El ITBIS deducible supera el cobrado. Puede acreditar el saldo al próximo período.'}
                    </p>
                  </div>
                  {totalGeneral > 0 && <span className="shrink-0 text-3xl">⚠️</span>}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </AdminShell>
  );
}
