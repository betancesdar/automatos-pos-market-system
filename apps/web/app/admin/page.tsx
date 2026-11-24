'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { useAuth } from '../../lib/auth-context';
import { apiFetch, downloadFile, LicenseBlockedError } from '../../lib/api';
import { formatCurrency } from '../../lib/format';
import { AdminShell } from '../../components/admin/AdminShell';
import { ReceiptPrinter } from '../../components/ReceiptPrinter';
import { Stat, SoftCard, Button, Pill, DataTable, type Column } from '../../components/ui';

interface FinancialSummary {
  totalSales: number;
  grossRevenue: number;
  totalCost: number;
  netProfit: number;
  grossMarginPercent: number;
  totalItbis: number;
  cashDrawerLogs?: { id: string; expectedCash: number; countedCash: number; discrepancy: number; createdAt: string }[];
}

interface TopProductEntry { name: string; totalQty: number; totalRevenue: number }
interface TopProducts { byVolume: TopProductEntry[]; byRevenue: TopProductEntry[] }
interface LowStockProduct { id: string; name: string; stock: number; urgency: string }
interface NcfRecord { id: string; ncf: string; ncfType: string; total: number; itbis: number; clientRnc: string | null; createdAt: string }

function UrgencyBadge({ urgency }: { urgency: string }) {
  const styles: Record<string, string> = {
    CRITICAL: 'bg-red-50 text-red-700 border-red-200',
    HIGH: 'bg-orange-50 text-orange-700 border-orange-200',
    MEDIUM: 'bg-amber-50 text-amber-700 border-amber-200',
    OUT_OF_STOCK: 'bg-red-100 text-red-800 border-red-300',
    LOW: 'bg-yellow-50 text-yellow-700 border-yellow-200',
  };
  return (
    <span className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${styles[urgency] ?? styles.MEDIUM}`}>
      {urgency}
    </span>
  );
}

export default function AdminDashboard() {
  const { user, setLicenseBlocked } = useAuth();
  const router = useRouter();
  const tenantId = user?.tenantId ?? '';

  const [finance, setFinance] = useState<FinancialSummary | null>(null);
  const [topProducts, setTopProducts] = useState<TopProducts | null>(null);
  const [peakHours, setPeakHours] = useState<{ label: string; salesCount: number }[]>([]);
  const [lowStock, setLowStock] = useState<{ products: LowStockProduct[] } | null>(null);
  const [ncfLog, setNcfLog] = useState<NcfRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const fetchAll = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const [fin, top, peak, stock, ncf] = await Promise.all([
        apiFetch<FinancialSummary>('/finance/daily', tenantId),
        apiFetch<TopProducts>('/analytics/top-products', tenantId),
        apiFetch<{ label: string; salesCount: number }[]>('/analytics/peak-hours', tenantId),
        apiFetch<{ products: LowStockProduct[] }>('/analytics/low-stock', tenantId),
        apiFetch<{ records: NcfRecord[] }>('/finance/ncf-log', tenantId),
      ]);
      setFinance(fin);
      setTopProducts(top);
      setPeakHours(Array.isArray(peak) ? peak.filter((h) => h.salesCount > 0) : []);
      setLowStock(stock);
      setNcfLog(ncf?.records ?? []);
    } catch (err) {
      if (err instanceof LicenseBlockedError) setLicenseBlocked(err.message);
      else console.error('Dashboard fetch error', err);
    } finally {
      setLoading(false);
    }
  }, [tenantId, setLicenseBlocked]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const handleExport607 = async (format: 'json' | 'csv') => {
    setExporting(true);
    try {
      const res = await fetch(`/api/proxy/finance/report/607/export?tenantId=${tenantId}&format=${format}`, {
        credentials: 'include',
      });
      const data = await res.json();
      if (format === 'csv') downloadFile(data.content, data.filename, 'text/csv');
      else downloadFile(JSON.stringify(data.content, null, 2), data.filename, 'application/json');
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Error al exportar');
    } finally {
      setExporting(false);
    }
  };

  const ncfColumns: Column<NcfRecord>[] = [
    { key: 'ncf', header: 'NCF', sortable: true, value: (r) => r.ncf, render: (r) => <span className="font-mono font-semibold text-indigo-600">{r.ncf}</span> },
    { key: 'type', header: 'Tipo', value: (r) => r.ncfType, render: (r) => <Pill>{r.ncfType === 'CREDITO_FISCAL' ? 'B01' : r.ncfType === 'GUBERNAMENTAL' ? 'B15' : 'B02'}</Pill> },
    { key: 'rnc', header: 'RNC Cliente', value: (r) => r.clientRnc ?? '', render: (r) => <span className="font-mono text-slate-500">{r.clientRnc || '—'}</span> },
    { key: 'total', header: 'Total', align: 'right', sortable: true, value: (r) => r.total, render: (r) => <span className="font-semibold text-emerald-600">{formatCurrency(r.total)}</span> },
    { key: 'itbis', header: 'ITBIS', align: 'right', value: (r) => r.itbis, render: (r) => <span className="text-amber-600">{formatCurrency(r.itbis)}</span> },
    { key: 'date', header: 'Fecha', sortable: true, value: (r) => r.createdAt, render: (r) => <span className="text-xs text-slate-500">{new Date(r.createdAt).toLocaleString('es-DO')}</span> },
  ];

  return (
    <AdminShell
      title="Resumen"
      subtitle="Vista general del negocio · hoy"
      actions={<Button variant="ghost" onClick={fetchAll} disabled={loading}>{loading ? 'Cargando…' : '↻ Actualizar'}</Button>}
    >
      <ReceiptPrinter />

      {/* KPIs */}
      <section>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <Stat label="Ingresos brutos" value={formatCurrency(finance?.grossRevenue)} accent="text-emerald-600" icon="💰" tone="emerald" />
          <Stat label="Costos" value={formatCurrency(finance?.totalCost)} accent="text-rose-600" icon="📉" tone="rose" />
          <Stat label="Margen de ganancia" value={`${finance?.grossMarginPercent ?? 0}%`} accent="text-indigo-600" sub={`Ganancia: ${formatCurrency(finance?.netProfit)}`} icon="📈" tone="indigo" />
          <Stat label="ITBIS colectado" value={formatCurrency(finance?.totalItbis)} accent="text-amber-600" sub="DGII · 18%" icon="🧾" tone="amber" />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Stat label="Ventas del día" value={finance?.totalSales ?? '—'} icon="🛒" />
          <Stat label="Ganancia neta" value={formatCurrency(finance?.netProfit)} accent={finance?.netProfit && finance.netProfit > 0 ? 'text-emerald-600' : 'text-rose-600'} icon="✨" tone={finance?.netProfit && finance.netProfit > 0 ? 'emerald' : 'rose'} />
        </div>
      </section>

      {/* Quick links */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          { href: '/admin/inventory', label: 'Inventario', icon: '📦' },
          { href: '/admin/sales', label: 'Facturas', icon: '🧾' },
          { href: '/admin/shifts', label: 'Turnos & Caja', icon: '💵' },
          { href: '/admin/reports', label: 'Reportes', icon: '📈' },
        ].map((l) => (
          <button key={l.href} onClick={() => router.push(l.href)}
            className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft transition-all hover:-translate-y-0.5 hover:shadow-float">
            <span className="text-2xl">{l.icon}</span>
            <span className="text-sm font-semibold text-slate-700">{l.label}</span>
          </button>
        ))}
      </section>

      {/* Peak hours */}
      <section>
        <h3 className="mb-4 text-lg font-bold text-slate-900">Horas Pico de Ventas <span className="text-sm font-normal text-slate-400">· últimos 30 días</span></h3>
        <SoftCard>
          {peakHours.length === 0 ? (
            <p className="py-12 text-center text-slate-400">Sin datos de ventas todavía.</p>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={peakHours} margin={{ left: -10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 11 }} />
                <YAxis tick={{ fill: '#64748b', fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: '#fff', border: '1px solid #e2e8f0', borderRadius: 8 }} />
                <Bar dataKey="salesCount" fill="#6366f1" radius={[4, 4, 0, 0]} name="Ventas" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </SoftCard>
      </section>

      {/* Top products + low stock */}
      <section className="grid gap-6 lg:grid-cols-2">
        <SoftCard>
          <h3 className="mb-4 text-sm font-semibold text-slate-700">Top Productos por Unidades</h3>
          <ul className="space-y-3">
            {(topProducts?.byVolume ?? []).map((p, i) => (
              <li key={i} className="flex items-center gap-3">
                <span className="w-5 text-sm font-bold text-slate-400">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{p.name}</div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100">
                    <div className="h-1.5 rounded-full bg-indigo-500"
                      style={{ width: `${Math.min(100, (p.totalQty / (topProducts?.byVolume[0]?.totalQty || 1)) * 100)}%` }} />
                  </div>
                </div>
                <span className="text-sm font-semibold text-indigo-600">{p.totalQty} uds</span>
              </li>
            ))}
            {(topProducts?.byVolume?.length ?? 0) === 0 && <p className="py-6 text-center text-slate-400">Sin datos.</p>}
          </ul>
        </SoftCard>

        <SoftCard>
          <h3 className="mb-4 text-sm font-semibold text-slate-700">Alertas de Stock Bajo ({lowStock?.products?.length ?? 0})</h3>
          <ul className="space-y-2">
            {(lowStock?.products ?? []).slice(0, 8).map((p) => (
              <li key={p.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2">
                <span className="text-sm font-medium">{p.name}</span>
                <div className="flex items-center gap-3">
                  <span className="text-lg font-bold tabular-nums">{p.stock}</span>
                  <UrgencyBadge urgency={p.urgency} />
                </div>
              </li>
            ))}
            {(lowStock?.products?.length ?? 0) === 0 && <p className="py-6 text-center text-slate-400">Todo el inventario está saludable.</p>}
          </ul>
        </SoftCard>
      </section>

      {/* Fiscal / NCF */}
      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold text-slate-900">Registro NCF <span className="text-sm font-normal text-slate-400">· comprobantes fiscales</span></h3>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => handleExport607('csv')} disabled={exporting}>607 (CSV)</Button>
            <Button size="sm" onClick={() => handleExport607('json')} disabled={exporting}>607 (JSON)</Button>
          </div>
        </div>
        <DataTable
          columns={ncfColumns}
          rows={ncfLog}
          getRowId={(r) => r.id}
          searchPlaceholder="Buscar NCF o RNC…"
          noun="comprobantes"
          emptyIcon="🧾"
          emptyTitle="No hay comprobantes emitidos"
        />
      </section>
    </AdminShell>
  );
}
