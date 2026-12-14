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

interface SavedReport {
  id: string; type: string; year: number; month: number; status: string; createdAt: string; updatedAt: string;
}

// Edits manuales que el usuario puede ingresar
interface Edits {
  // Anexo A
  c39TotalFacturado: number; c39Monto: number;
  c40TotalFacturado: number; c40Monto: number;
  c44: number;
  // IT-1
  c2: number; c3: number; c4: number; c5: number; c8extra: number;
  c27: number; c29saldoAnterior: number; c31pagosACuenta: number; c32compensaciones: number;
}

const EMPTY_EDITS: Edits = {
  c39TotalFacturado: 0, c39Monto: 0,
  c40TotalFacturado: 0, c40Monto: 0,
  c44: 0,
  c2: 0, c3: 0, c4: 0, c5: 0, c8extra: 0,
  c27: 0, c29saldoAnterior: 0, c31pagosACuenta: 0, c32compensaciones: 0,
};

function EditField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <input
      type="number" min="0" step="0.01"
      value={value === 0 ? '' : value}
      placeholder="0.00"
      onChange={e => onChange(parseFloat(e.target.value) || 0)}
      className="w-36 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-right text-sm font-semibold text-indigo-800 tabular-nums outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-300"
    />
  );
}

function Casilla({ num, label, value, highlight = false, indent = 0, editable = false, onEdit }:
  { num: number | string; label: string; value: number; highlight?: boolean; indent?: number; editable?: boolean; onEdit?: (v: number) => void }) {
  return (
    <div className={`flex items-center gap-3 border-b border-slate-100 py-2.5 ${highlight ? 'bg-indigo-50/60' : 'hover:bg-slate-50/40'}`}
      style={{ paddingLeft: `${16 + indent * 20}px`, paddingRight: '16px' }}>
      <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">{num}</span>
      <span className={`flex-1 text-sm ${highlight ? 'font-semibold text-indigo-900' : 'text-slate-600'}`}>{label}</span>
      {editable && onEdit ? (
        <EditField value={value} onChange={onEdit} />
      ) : (
        <span className={`w-36 text-right tabular-nums text-sm font-semibold ${highlight ? 'text-indigo-700' : value > 0 ? 'text-slate-900' : 'text-slate-300'}`}>
          {formatCurrency(value)}
        </span>
      )}
    </div>
  );
}

function CasillaDouble({ num, label, totalFacturado, monto, onTF, onMonto }:
  { num: number; label: string; totalFacturado: number; monto: number; onTF: (v: number) => void; onMonto: (v: number) => void }) {
  return (
    <div className="flex items-center gap-3 border-b border-slate-100 py-2.5 px-4 hover:bg-slate-50/40">
      <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">{num}</span>
      <span className="flex-1 text-sm text-slate-600">{label}</span>
      <div className="flex gap-2 items-center">
        <div className="text-right">
          <p className="text-[10px] text-slate-400 mb-0.5">Total facturado</p>
          <EditField value={totalFacturado} onChange={onTF} />
        </div>
        <div className="text-right">
          <p className="text-[10px] text-slate-400 mb-0.5">Monto</p>
          <EditField value={monto} onChange={onMonto} />
        </div>
      </div>
    </div>
  );
}

function Section({ title, children, defaultOpen = true }: { title: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <button onClick={() => setOpen(o => !o)}
        className="flex w-full items-center justify-between px-5 py-4 text-left hover:bg-slate-50 transition-colors">
        <span className="font-semibold text-slate-800">{title}</span>
        <span className="text-slate-400 text-sm">{open ? '▲' : '▼'}</span>
      </button>
      {open && <div className="border-t border-slate-100">{children}</div>}
    </div>
  );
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
      setEdits(EMPTY_EDITS);
      setTab('anexo');
      setShowNew(false);
    } finally { setLoading(false); }
  }

  async function loadSaved(id: string) {
    const r = await apiFetch<{ data: { it1: IT1Data; edits: Edits } }>(`/accounting/fiscal-reports/${id}`, tenantId);
    setData(r.data.it1);
    setEdits(r.data.edits ?? EMPTY_EDITS);
    setTab('anexo');
  }

  async function saveReport(status: 'DRAFT' | 'FINAL') {
    if (!data) return;
    setSaving(true);
    try {
      await apiFetch('/accounting/fiscal-reports', tenantId, {
        method: 'POST',
        body: JSON.stringify({ type: 'IT1', year: data.period.slice(0, 4) as unknown as number, month: parseInt(data.period.slice(4)), status, data: { it1: data, edits } }),
      });
      const updated = await apiFetch<SavedReport[]>('/accounting/fiscal-reports?type=IT1', tenantId);
      setSavedReports(updated);
    } finally { setSaving(false); }
  }

  async function deleteReport(id: string) {
    if (!confirm('¿Eliminar este reporte?')) return;
    await apiFetch(`/accounting/fiscal-reports/${id}`, tenantId, { method: 'DELETE' });
    setSavedReports(s => s.filter(r => r.id !== id));
    setData(null);
    setEdits(EMPTY_EDITS);
  }

  async function download(fmt: 'txt' | 'xlsx') {
    if (!data) return;
    await apiDownload(`/accounting/reports/it1/export?year=${data.period.slice(0,4)}&month=${parseInt(data.period.slice(4))}&format=${fmt}`, tenantId,
      `IT1_${data.period}.${fmt}`);
  }

  const e = (k: keyof Edits) => edits[k];
  const setE = (k: keyof Edits) => (v: number) => setEdits(prev => ({ ...prev, [k]: v }));

  // Recálculo de casillas con edits
  const c = data?.casillas;
  const noGravadas = c ? (edits.c2 + edits.c3 + edits.c4 + edits.c5 + edits.c8extra) : 0;
  const c20 = c ? c.c20 : 0;
  const c25 = c ? c.c25 : 0;
  const c26calc = Math.max(0, c20 - c25);
  const c27calc = Math.max(0, c25 - c20);
  const c29retenciones = c ? c.c33 : 0;
  const c29saldo = edits.c29saldoAnterior;
  const c31 = edits.c31pagosACuenta;
  const c32 = edits.c32compensaciones;
  const c27edit = edits.c27;
  const diferencia = Math.max(0, c26calc - c27edit - c29retenciones - c29saldo - c31 - c32);
  const nuevoSaldo = Math.max(0, c27calc + c27edit + c29saldo + c31 + c32 - c26calc);
  const aPagar = diferencia;

  return (
    <AdminShell
      title="Reporte IT-1"
      subtitle="Declaración mensual de ITBIS con Anexo A — presenta en la DGII el día 20."
      breadcrumb={[{ label: 'Reportes', href: '/admin/reports' }, { label: 'Fiscales', href: '/admin/reports/fiscales' }, { label: 'IT-1' }]}
    >
      {/* Lista de reportes guardados */}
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
                  <td className="px-5 py-3 font-semibold text-slate-900">{MESES[r.month - 1]} {r.year}</td>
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

      {/* Modal nuevo reporte / selector período cuando no hay guardados o se pide nuevo */}
      {(!data && (savedReports.length === 0 || showNew)) && (
        <div className={showNew ? 'fixed inset-0 z-50 flex items-center justify-center bg-black/40' : ''}>
          <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xl w-full max-w-sm mx-auto">
            {showNew && <button onClick={() => setShowNew(false)} className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 text-xl">×</button>}
            <h3 className="text-xl font-bold text-slate-900 mb-1">Nuevo reporte</h3>
            <p className="text-sm text-slate-500 mb-6">Selecciona el año y mes para generar tu IT-1 y Anexo A.</p>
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

      {/* Formulario del reporte */}
      {data && (
        <>
          {/* Barra de acciones */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3 shadow-sm">
            <div className="flex items-center gap-3">
              <button onClick={() => { setData(null); setEdits(EMPTY_EDITS); }}
                className="text-sm text-indigo-500 hover:underline">← Volver a IT-1</button>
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

          {/* Resumen ejecutivo */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-400">Período</p>
              <p className="mt-1.5 text-lg font-bold text-slate-900">{data.periodoDisplay}</p>
              <p className="text-xs text-red-500">Vence: {data.fechaLimite}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-400">ITBIS Cobrado</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-600">{formatCurrency(c20)}</p>
              <p className="text-xs text-slate-400">{data.ventas.withNcf} ventas con NCF</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-400">ITBIS Deducible</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-orange-600">{formatCurrency(c25)}</p>
              <p className="text-xs text-slate-400">{data.compras.count} compras</p>
            </div>
            <div className={`rounded-xl border p-4 shadow-sm ${aPagar > 0 ? 'border-red-200 bg-red-50' : 'border-emerald-200 bg-emerald-50'}`}>
              <p className="text-xs uppercase tracking-wide text-slate-500">{aPagar > 0 ? 'A Pagar' : 'Saldo a Favor'}</p>
              <p className={`mt-1.5 text-2xl font-bold tabular-nums ${aPagar > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                {formatCurrency(aPagar > 0 ? aPagar : nuevoSaldo)}
              </p>
            </div>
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

          <div className="text-xs flex items-center gap-2 text-slate-400">
            <span className="inline-block h-3 w-3 rounded bg-indigo-100 border border-indigo-200"></span>
            Campos con fondo azul son editables — ingresa valores manualmente
          </div>

          {/* ═══════════ ANEXO A ═══════════ */}
          {tab === 'anexo' && (
            <div className="space-y-4">
              <Section title="I. Datos generales">
                <div className="grid grid-cols-2 gap-4 p-5 md:grid-cols-3">
                  {[
                    { label: 'RNC/Cédula', value: data.tenant.rnc },
                    { label: 'Razón Social / Nombre Comercial', value: data.tenant.name },
                    { label: 'Teléfono', value: data.tenant.phone || '—' },
                    { label: 'Período (Mes/Año)', value: data.periodoDisplay },
                    { label: 'Fecha límite de presentación', value: data.fechaLimite },
                    { label: 'Tipo de declaración', value: 'Normal' },
                  ].map(f => (
                    <div key={f.label}>
                      <p className="text-xs text-slate-400 mb-0.5">{f.label}</p>
                      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800">{f.value}</p>
                    </div>
                  ))}
                </div>
              </Section>

              <Section title="II. Operaciones del 607 por tipo de NCF">
                <div className="p-5">
                  {data.ventasPorNcf.length === 0 ? (
                    <p className="text-sm text-slate-400">Sin ventas con comprobante en este período.</p>
                  ) : (
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-slate-100 text-left text-xs uppercase text-slate-400">
                          <th className="pb-2">NCF</th><th className="pb-2">Descripción</th>
                          <th className="pb-2 text-right">Operaciones</th><th className="pb-2 text-right">Monto neto</th>
                          <th className="pb-2 text-right">ITBIS</th><th className="pb-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {data.ventasPorNcf.map(v => (
                          <tr key={v.ncf}>
                            <td className="py-2.5 font-mono font-bold text-indigo-600">{v.ncf}</td>
                            <td className="py-2.5 text-slate-700">{v.descripcion}</td>
                            <td className="py-2.5 text-right tabular-nums">{v.count}</td>
                            <td className="py-2.5 text-right tabular-nums">{formatCurrency(v.montoFacturado)}</td>
                            <td className="py-2.5 text-right tabular-nums text-emerald-600">{formatCurrency(v.itbis)}</td>
                            <td className="py-2.5 text-right tabular-nums font-semibold">{formatCurrency(v.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t-2 border-slate-200">
                        <tr className="font-bold text-xs uppercase text-slate-600">
                          <td colSpan={2} className="py-2.5">11 — TOTAL DE OPERACIONES</td>
                          <td className="py-2.5 text-right">{data.ventas.withNcf}</td>
                          <td className="py-2.5 text-right">{formatCurrency(data.ventas.totalSinItbis)}</td>
                          <td className="py-2.5 text-right text-emerald-600">{formatCurrency(c!.c15)}</td>
                          <td className="py-2.5 text-right">{formatCurrency(data.ventas.totalConItbis)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  )}
                </div>
              </Section>

              <Section title="III. Operaciones del 607 por tipo de venta">
                <Casilla num={19} label="TOTAL DE OPERACIONES — Ventas de bienes y servicios gravados" value={data.ventas.totalConItbis} />
              </Section>

              <Section title="IV. Operaciones del 607 por tipo de ingreso">
                <Casilla num="01" label="Ingresos por operaciones de ventas de bienes y servicios" value={data.ventas.totalConItbis} />
                <Casilla num={26} label="TOTAL DE OPERACIONES POR TIPO DE INGRESO" value={data.ventas.totalConItbis} highlight />
              </Section>

              <Section title="V. Pagos computables por retenciones/percepción">
                <Casilla num={33} label="TOTAL PAGOS COMPUTABLE POR RETENCIÓN/PERCEPCIÓN" value={c!.c33} highlight />
              </Section>

              <Section title="VI. Operaciones de constructoras" defaultOpen={false}>
                <Casilla num={38} label="Operaciones no sujetas a ITBIS por servicios de construcción" value={0} />
              </Section>

              <Section title="VII. Operaciones de comisionistas">
                <div className="px-4 py-2 bg-slate-50 text-xs text-slate-400 border-b border-slate-100">
                  OPERACIONES · TOTAL FACTURADO · MONTO
                </div>
                <CasillaDouble num={39} label="Venta de bienes por comisión"
                  totalFacturado={e('c39TotalFacturado')} monto={e('c39Monto')}
                  onTF={setE('c39TotalFacturado')} onMonto={setE('c39Monto')} />
                <CasillaDouble num={40} label="Venta de servicios en nombre de terceros"
                  totalFacturado={e('c40TotalFacturado')} monto={e('c40Monto')}
                  onTF={setE('c40TotalFacturado')} onMonto={setE('c40Monto')} />
                <Casilla num={41} label="Total de operaciones comisionistas" value={e('c39TotalFacturado') + e('c40TotalFacturado')} highlight />
                <Casilla num={42} label="Operaciones no sujetas a ITBIS por comisiones" value={e('c39Monto') + e('c40Monto')} />
              </Section>

              <Section title="VIII. Datos informativos">
                <Casilla num={43} label="Total notas de crédito emitidas con más de 30 días (Art. 338 CT)" value={0} />
                <Casilla num={44} label="Total facturas en comprobantes para regímenes especiales (Proviene del formato 606)"
                  value={e('c44')} editable onEdit={setE('c44')} />
              </Section>

              <Section title="IX. ITBIS Pagado">
                <Casilla num={48} label="ITBIS NO DEDUCIBLE" value={0} />
                <Casilla num={52} label="ITBIS DEDUCIBLE NO SUJETO A PROPORCIONALIDAD" value={0} />
                <Casilla num={56} label="ITBIS DEDUCIBLE (pagado en compras locales)" value={c!.c21} highlight />
              </Section>
            </div>
          )}

          {/* ═══════════ IT-1 ═══════════ */}
          {tab === 'it1' && (
            <div className="space-y-4">
              <Section title="I. Datos generales">
                <div className="grid grid-cols-2 gap-4 p-5 md:grid-cols-3">
                  {[
                    { label: 'RNC/Cédula', value: data.tenant.rnc },
                    { label: 'Razón Social', value: data.tenant.name },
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
              </Section>

              <Section title="II. Ingreso por operaciones">
                <div className="px-4 py-2 bg-slate-50 text-xs font-semibold uppercase text-slate-500 border-b border-slate-100">A) NO GRAVADAS</div>
                <Casilla num={1} label="Ingresos por exportaciones de bienes (Art. 342 CT)" value={0} />
                <Casilla num={2} label="Ingresos por exportaciones de bienes según Art. 342 CT" value={e('c2')} editable onEdit={setE('c2')} />
                <Casilla num={3} label="Ingresos por exportaciones de servicios según Art. 344 CT y Art. 14. Reglamento 293-11" value={e('c3')} editable onEdit={setE('c3')} />
                <Casilla num={4} label="Ingresos por ventas locales de bienes o servicios exentos Art 343 y Art 344 CT" value={e('c4')} editable onEdit={setE('c4')} />
                <Casilla num={5} label="Ingresos por ventas de bienes o servicios exentos por destino" value={e('c5')} editable onEdit={setE('c5')} />
                <Casilla num={6} label="No sujetas a ITBIS por servicios de construcción" value={0} />
                <Casilla num={7} label="No sujetas a ITBIS por comisiones" value={0} />
                <Casilla num={8} label="Ingresos por ventas locales de bienes exentos según Art. 343 CT" value={e('c8extra')} editable onEdit={setE('c8extra')} />
                <Casilla num={9} label="TOTAL DE INGRESOS POR OPERACIONES NO GRAVADAS" value={noGravadas} highlight />
                <div className="px-4 py-2 bg-slate-50 text-xs font-semibold uppercase text-slate-500 border-t border-b border-slate-100">B) GRAVADAS</div>
                <Casilla num={10} label="Operaciones gravadas al 18% — ventas locales" value={c!.c10} highlight />
                <Casilla num={11} label="Operaciones gravadas al 16% (Ley No. 690-16)" value={0} />
                <Casilla num={12} label="Operaciones gravadas al 9% (Ley No. 690-16)" value={0} />
                <Casilla num={13} label="Operaciones gravadas al 8% (Ley No. 690-16)" value={0} />
                <Casilla num={14} label="Operaciones gravadas por ventas de activos depreciables (Cat. 2 y 5)" value={0} />
              </Section>

              <Section title="III. Liquidación del ITBIS">
                <Casilla num={15} label="ITBIS cobrado (18% de la casilla 10)" value={c!.c15} highlight />
                <Casilla num={16} label="ITBIS cobrado (16% de la casilla 11)" value={0} />
                <Casilla num={17} label="ITBIS cobrado (9%, Ley No. 690-16)" value={0} />
                <Casilla num={18} label="ITBIS cobrado (8%, Ley No. 690-16)" value={0} />
                <Casilla num={19} label="ITBIS cobrado por ventas de activos depreciables" value={0} />
                <Casilla num={20} label="TOTAL ITBIS COBRADO" value={c20} highlight />
                <Casilla num={21} label="ITBIS pagado en compras locales (Casilla 56 del Anexo A)" value={c25} />
                <Casilla num={22} label="ITBIS pagado por servicios deducibles" value={0} />
                <Casilla num={23} label="ITBIS pagado en importaciones" value={0} />
                <Casilla num={24} label="TOTAL ITBIS DEDUCIBLE" value={c25} highlight />
                <Casilla num={25} label="Impuesto a pagar (casillas 20 − 24, si positivo)" value={c26calc} />
                <Casilla num={26} label="Saldo a favor (casillas 24 − 20, si positivo)" value={c27calc} />
                <Casilla num={27} label="Saldo compensables autorizados (otros impuestos) y/o reembolso" value={e('c27')} editable onEdit={setE('c27')} />
                <Casilla num={28} label="Diferencia a pagar" value={Math.max(0, c26calc - e('c27'))} />
                <Casilla num={29} label="Saldo a favor anterior" value={e('c29saldoAnterior')} editable onEdit={setE('c29saldoAnterior')} />
                <Casilla num={30} label="Total de pagos computables por retenciones (Casilla 33 del Anexo A)" value={c29retenciones} />
                <Casilla num={31} label="Total de pagos computables a cuenta" value={e('c31pagosACuenta')} editable onEdit={setE('c31pagosACuenta')} />
                <Casilla num={32} label="Compensaciones y/o reembolso autorizados" value={e('c32compensaciones')} editable onEdit={setE('c32compensaciones')} />
                <Casilla num={33} label="Diferencia a pagar" value={diferencia} highlight />
                <Casilla num={34} label="NUEVO SALDO A FAVOR" value={nuevoSaldo} highlight />
              </Section>

              <Section title="IV. Penalidades" defaultOpen={false}>
                <Casilla num="Rec." label="Recargos por mora" value={0} />
                <Casilla num="Int." label="Intereses indemnizatorios" value={0} />
                <Casilla num="San." label="Sanciones" value={0} />
              </Section>

              <Section title="V. Monto a pagar — ITBIS Retenido/Percibido" defaultOpen={false}>
                <Casilla num={35} label="Servicios sujetos a retención a persona física" value={0} />
                <Casilla num={36} label="Servicios sujetos a retención a entidades no lucrativas" value={0} />
                <Casilla num={37} label="Servicios sujetos a retención a contribuyentes sociedades" value={0} />
                <Casilla num={38} label="Bienes o servicios sujetos a retención a contribuyentes acogidos al RST" value={0} />
                <Casilla num={39} label="Total bienes o servicios RST" value={0} highlight />
                <Casilla num={40} label="ITBIS retenido RST (18% casilla 38)" value={0} />
                <Casilla num={41} label="Total ITBIS percibido en venta" value={0} />
              </Section>

              <Section title="VI. Total general">
                <Casilla num={99} label="Total general (monto final a pagar a la DGII)" value={aPagar} highlight />
              </Section>

              {/* Alerta final */}
              <div className={`rounded-xl border p-5 ${aPagar > 0 ? 'border-red-200 bg-red-50' : 'border-emerald-200 bg-emerald-50'}`}>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className={`text-lg font-bold ${aPagar > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {aPagar > 0 ? `💳 Pago a la DGII: ${formatCurrency(aPagar)}` : `✅ Saldo a favor: ${formatCurrency(nuevoSaldo)}`}
                    </p>
                    <p className="text-sm text-slate-500">
                      {aPagar > 0
                        ? `Debe pagarse antes del ${data.fechaLimite} en la Oficina Virtual de la DGII.`
                        : 'El ITBIS deducible supera el cobrado. Puede acreditar el saldo al próximo período.'}
                    </p>
                  </div>
                  {aPagar > 0 && <span className="shrink-0 text-3xl">⚠️</span>}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </AdminShell>
  );
}
