'use client';

import { useState } from 'react';
import { useAuth } from '../../../../../lib/auth-context';
import { apiFetch, apiDownload } from '../../../../../lib/api';
import { AdminShell } from '../../../../../components/admin/AdminShell';
import { formatCurrency } from '../../../../../lib/format';

const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const NOW = new Date();

interface Row608 { ncf: string; fecha: string; razon: string; factura: string; total: number }
interface Report608 { period: string; count: number; rows: Row608[] }

export default function Page608() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const [year, setYear] = useState(NOW.getFullYear());
  const [month, setMonth] = useState(NOW.getMonth() + 1);
  const [report, setReport] = useState<Report608 | null>(null);
  const [loading, setLoading] = useState(false);

  async function generate() {
    setLoading(true);
    try {
      const data = await apiFetch<Report608>(`/accounting/reports/608?year=${year}&month=${month}`, tenantId);
      setReport(data);
    } finally { setLoading(false); }
  }

  async function download(fmt: 'txt' | 'xlsx') {
    await apiDownload(`/accounting/reports/608/export?year=${year}&month=${month}&format=${fmt}`, tenantId,
      `608_${year}${String(month).padStart(2,'0')}.${fmt}`);
  }

  return (
    <AdminShell
      title="Formato 608 — NCF Anulados"
      subtitle="Comprobantes fiscales cancelados durante el período."
      breadcrumb={[{ label: 'Reportes', href: '/admin/reports' }, { label: 'Fiscales', href: '/admin/reports/fiscales' }, { label: '608' }]}
    >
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
            <button onClick={() => download('txt')} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50">⬇ .txt (DGII)</button>
            <button onClick={() => download('xlsx')} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50">⬇ Excel</button>
          </>
        )}
      </div>

      {report && (
        <>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs uppercase tracking-wide text-slate-400">NCF Anulados</p>
            <p className="mt-1.5 text-3xl font-bold tabular-nums text-red-600">{report.count}</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3">Factura</th>
                  <th className="px-4 py-3">NCF</th>
                  <th className="px-4 py-3">Fecha anulación</th>
                  <th className="px-4 py-3">Razón</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {report.rows.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-400">Sin comprobantes anulados en este período.</td></tr>
                )}
                {report.rows.map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{r.factura}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-red-500">{r.ncf}</td>
                    <td className="px-4 py-2.5 text-slate-500">{r.fecha}</td>
                    <td className="px-4 py-2.5 text-slate-500">{r.razon || '—'}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-red-600 font-medium">{formatCurrency(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </AdminShell>
  );
}
