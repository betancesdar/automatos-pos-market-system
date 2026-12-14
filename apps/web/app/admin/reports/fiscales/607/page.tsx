'use client';

import { useState } from 'react';
import { useAuth } from '../../../../../lib/auth-context';
import { apiFetch, apiDownload } from '../../../../../lib/api';
import { AdminShell } from '../../../../../components/admin/AdminShell';
import { formatCurrency } from '../../../../../lib/format';

const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const NOW = new Date();

interface Row607 {
  rncCedula: string; tipoId: string; ncf: string; tipoIngreso: string;
  fecha: string; montoFacturado: number; itbisFacturado: number;
  efectivo: number; tarjeta: number; transferencia: number; total: number; cliente: string; factura: string;
}

interface Report607 {
  period: string; count: number; salesWithoutNcf: number;
  totals: { montoFacturado: number; itbis: number; total: number };
  rows: Row607[];
}

export default function Page607() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const [year, setYear] = useState(NOW.getFullYear());
  const [month, setMonth] = useState(NOW.getMonth() + 1);
  const [report, setReport] = useState<Report607 | null>(null);
  const [loading, setLoading] = useState(false);

  async function generate() {
    setLoading(true);
    try {
      const data = await apiFetch<Report607>(`/accounting/reports/607?year=${year}&month=${month}`, tenantId);
      setReport(data);
    } finally { setLoading(false); }
  }

  async function download(fmt: 'txt' | 'xlsx') {
    await apiDownload(`/accounting/reports/607/export?year=${year}&month=${month}&format=${fmt}`, tenantId,
      `607_${year}${String(month).padStart(2,'0')}.${fmt}`);
  }

  return (
    <AdminShell
      title="Formato 607 — Ventas"
      subtitle="Comprobantes fiscales emitidos a clientes durante el período."
      breadcrumb={[{ label: 'Reportes', href: '/admin/reports' }, { label: 'Fiscales', href: '/admin/reports/fiscales' }, { label: '607' }]}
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
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {[
              { label: 'Con comprobante', value: report.count.toLocaleString('es-DO'), accent: 'text-slate-900' },
              { label: 'Sin comprobante', value: report.salesWithoutNcf.toLocaleString('es-DO'), accent: 'text-amber-600' },
              { label: 'Monto Neto (sin ITBIS)', value: formatCurrency(report.totals.montoFacturado), accent: 'text-slate-900' },
              { label: 'ITBIS Cobrado', value: formatCurrency(report.totals.itbis), accent: 'text-emerald-600' },
            ].map(c => (
              <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-xs uppercase tracking-wide text-slate-400">{c.label}</p>
                <p className={`mt-1.5 text-2xl font-bold tabular-nums ${c.accent}`}>{c.value}</p>
              </div>
            ))}
          </div>

          {report.salesWithoutNcf > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
              <strong>{report.salesWithoutNcf}</strong> ventas sin comprobante fiscal no aparecen en el 607. Para incluirlas, asegúrate de asignar NCF al momento de la venta.
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3">Factura</th>
                  <th className="px-4 py-3">NCF</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">RNC/Cédula</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3 text-right">Monto neto</th>
                  <th className="px-4 py-3 text-right">ITBIS</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {report.rows.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-400">Sin ventas con comprobante en este período.</td></tr>
                )}
                {report.rows.map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{r.factura}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{r.ncf}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900 max-w-[160px] truncate">{r.cliente || '—'}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-400">{r.rncCedula || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-500">{r.fecha}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{formatCurrency(r.montoFacturado)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-emerald-600">{formatCurrency(r.itbisFacturado)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-slate-900">{formatCurrency(r.total)}</td>
                  </tr>
                ))}
              </tbody>
              {report.rows.length > 0 && (
                <tfoot className="border-t-2 border-slate-200 bg-slate-50">
                  <tr className="text-xs font-bold uppercase text-slate-600">
                    <td colSpan={5} className="px-4 py-3">Totales</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(report.totals.montoFacturado)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-emerald-600">{formatCurrency(report.totals.itbis)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(report.totals.total)}</td>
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
