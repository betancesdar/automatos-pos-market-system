'use client';

import { useState } from 'react';
import { useAuth } from '../../../../../lib/auth-context';
import { apiFetch, apiDownload } from '../../../../../lib/api';
import { AdminShell } from '../../../../../components/admin/AdminShell';
import { formatCurrency } from '../../../../../lib/format';

const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const NOW = new Date();

interface Row606 {
  rncCedula: string; tipoId: string; tipoBienServicio: string; ncf: string;
  fecha: string; montoFacturado: number; itbisFacturado: number;
  itbisRetenido: number; isrRetenido: number; proveedor: string;
}

interface Report606 {
  period: string; count: number;
  totals: { montoFacturado: number; itbis: number; itbisRetenido: number; isrRetenido: number };
  rows: Row606[];
}

export default function Page606() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const [year, setYear] = useState(NOW.getFullYear());
  const [month, setMonth] = useState(NOW.getMonth() + 1);
  const [report, setReport] = useState<Report606 | null>(null);
  const [loading, setLoading] = useState(false);

  async function generate() {
    setLoading(true);
    try {
      const data = await apiFetch<Report606>(`/accounting/reports/606?year=${year}&month=${month}`, tenantId);
      setReport(data);
    } finally { setLoading(false); }
  }

  async function download(fmt: 'txt' | 'xlsx') {
    await apiDownload(`/accounting/reports/606/export?year=${year}&month=${month}&format=${fmt}`, tenantId,
      `606_${year}${String(month).padStart(2,'0')}.${fmt}`);
  }

  return (
    <AdminShell
      title="Formato 606 — Compras y Gastos"
      subtitle="Comprobantes de compra para declarar ante la DGII."
      breadcrumb={[{ label: 'Reportes', href: '/admin/reports' }, { label: 'Fiscales', href: '/admin/reports/fiscales' }, { label: '606' }]}
    >
      {/* Selector de período */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500">Año</label>
          <select value={year} onChange={e => setYear(+e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400">
            {[NOW.getFullYear()-1, NOW.getFullYear()].map(y => <option key={y}>{y}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500">Mes</label>
          <select value={month} onChange={e => setMonth(+e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400">
            {MESES.map((m, i) => <option key={i+1} value={i+1}>{m}</option>)}
          </select>
        </div>
        <button onClick={generate} disabled={loading}
          className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50">
          {loading ? 'Generando…' : 'Generar reporte'}
        </button>
        {report && (
          <>
            <button onClick={() => download('txt')}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50">
              ⬇ .txt (DGII)
            </button>
            <button onClick={() => download('xlsx')}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50">
              ⬇ Excel
            </button>
          </>
        )}
      </div>

      {report && (
        <>
          {/* Totales */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {[
              { label: 'Registros', value: report.count.toLocaleString('es-DO'), accent: 'text-slate-900' },
              { label: 'Monto Facturado', value: formatCurrency(report.totals.montoFacturado), accent: 'text-slate-900' },
              { label: 'ITBIS Facturado', value: formatCurrency(report.totals.itbis), accent: 'text-orange-600' },
              { label: 'ITBIS Retenido', value: formatCurrency(report.totals.itbisRetenido), accent: 'text-red-600' },
            ].map(c => (
              <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-xs uppercase tracking-wide text-slate-400">{c.label}</p>
                <p className={`mt-1.5 text-2xl font-bold tabular-nums ${c.accent}`}>{c.value}</p>
              </div>
            ))}
          </div>

          {/* Tabla */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3">RNC/Cédula</th>
                  <th className="px-4 py-3">Proveedor</th>
                  <th className="px-4 py-3">NCF</th>
                  <th className="px-4 py-3">Categoría</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3 text-right">Monto</th>
                  <th className="px-4 py-3 text-right">ITBIS</th>
                  <th className="px-4 py-3 text-right">ITBIS Ret.</th>
                  <th className="px-4 py-3 text-right">ISR Ret.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {report.rows.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-sm text-slate-400">Sin compras registradas en este período.</td></tr>
                )}
                {report.rows.map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{r.rncCedula}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900 max-w-[180px] truncate">{r.proveedor}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{r.ncf}</td>
                    <td className="px-4 py-2.5 text-slate-500">{r.tipoBienServicio}</td>
                    <td className="px-4 py-2.5 text-slate-500">{r.fecha}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-900">{formatCurrency(r.montoFacturado)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-orange-600">{formatCurrency(r.itbisFacturado)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-red-500">{formatCurrency(r.itbisRetenido)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-red-500">{formatCurrency(r.isrRetenido)}</td>
                  </tr>
                ))}
              </tbody>
              {report.rows.length > 0 && (
                <tfoot className="border-t-2 border-slate-200 bg-slate-50">
                  <tr className="text-xs font-bold uppercase text-slate-600">
                    <td colSpan={5} className="px-4 py-3">Totales</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(report.totals.montoFacturado)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-orange-600">{formatCurrency(report.totals.itbis)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-red-500">{formatCurrency(report.totals.itbisRetenido)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-red-500">{formatCurrency(report.totals.isrRetenido)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </>
      )}
    </AdminShell>
  );
}
