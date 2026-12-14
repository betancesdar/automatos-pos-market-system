'use client';

import { useState } from 'react';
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

function Casilla({ num, label, value, highlight = false, indent = 0 }: {
  num: number | string; label: string; value: number; highlight?: boolean; indent?: number;
}) {
  return (
    <div className={`flex items-center gap-3 border-b border-slate-100 py-2.5 ${highlight ? 'bg-indigo-50/60' : 'hover:bg-slate-50/40'}`}
      style={{ paddingLeft: `${16 + indent * 20}px`, paddingRight: '16px' }}>
      <span className="w-7 shrink-0 text-center text-xs font-bold text-slate-400">{num}</span>
      <span className={`flex-1 text-sm ${highlight ? 'font-semibold text-indigo-900' : 'text-slate-600'}`}>{label}</span>
      <span className={`w-36 text-right tabular-nums text-sm font-semibold ${highlight ? 'text-indigo-700' : value > 0 ? 'text-slate-900' : 'text-slate-300'}`}>
        {formatCurrency(value)}
      </span>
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
  const [tab, setTab] = useState<'anexo' | 'it1'>('anexo');
  const [loading, setLoading] = useState(false);

  async function generate() {
    setLoading(true);
    try {
      const res = await apiFetch<IT1Data>(`/accounting/reports/it1-full?year=${year}&month=${month}`, tenantId);
      setData(res);
      setTab('anexo');
    } finally { setLoading(false); }
  }

  async function download(fmt: 'txt' | 'xlsx') {
    await apiDownload(`/accounting/reports/it1/export?year=${year}&month=${month}&format=${fmt}`, tenantId,
      `IT1_${year}${String(month).padStart(2,'0')}.${fmt}`);
  }

  const c = data?.casillas;

  return (
    <AdminShell
      title="Reporte IT-1"
      subtitle="Declaración mensual de ITBIS con Anexo A — presenta en la DGII el día 20."
      breadcrumb={[{ label: 'Reportes', href: '/admin/reports' }, { label: 'Fiscales', href: '/admin/reports/fiscales' }, { label: 'IT-1' }]}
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
          {loading ? 'Generando…' : 'Generar IT-1'}
        </button>
        {data && (
          <>
            <button onClick={() => download('txt')} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50">⬇ .txt (DGII)</button>
            <button onClick={() => download('xlsx')} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50">⬇ Excel</button>
          </>
        )}
      </div>

      {data && (
        <>
          {/* Resumen ejecutivo */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-400">Período</p>
              <p className="mt-1.5 text-lg font-bold text-slate-900">{data.periodoDisplay}</p>
              <p className="text-xs text-red-500">Vence: {data.fechaLimite}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-400">ITBIS Cobrado</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-emerald-600">{formatCurrency(c!.c15)}</p>
              <p className="text-xs text-slate-400">{data.ventas.withNcf} ventas con NCF</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-400">ITBIS Deducible</p>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-orange-600">{formatCurrency(c!.c25)}</p>
              <p className="text-xs text-slate-400">{data.compras.count} compras</p>
            </div>
            <div className={`rounded-xl border p-4 shadow-sm ${c!.aPagar > 0 ? 'border-red-200 bg-red-50' : 'border-emerald-200 bg-emerald-50'}`}>
              <p className="text-xs uppercase tracking-wide text-slate-500">{c!.aPagar > 0 ? 'A Pagar' : 'Saldo a Favor'}</p>
              <p className={`mt-1.5 text-2xl font-bold tabular-nums ${c!.aPagar > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                {formatCurrency(c!.aPagar > 0 ? c!.aPagar : c!.c34)}
              </p>
              {c!.c33 > 0 && <p className="text-xs text-slate-500">Ret: -{formatCurrency(c!.c33)}</p>}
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

          {/* ═══════════ ANEXO A ═══════════ */}
          {tab === 'anexo' && (
            <div className="space-y-4">
              <Section title="I. Datos generales">
                <div className="grid grid-cols-2 gap-4 p-5 md:grid-cols-3">
                  {[
                    { label: 'RNC/Cédula', value: data.tenant.rnc },
                    { label: 'Nombre Comercial / Razón Social', value: data.tenant.name },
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
                          <th className="pb-2">Tipo NCF</th>
                          <th className="pb-2">Descripción</th>
                          <th className="pb-2 text-right">Operaciones</th>
                          <th className="pb-2 text-right">Monto neto</th>
                          <th className="pb-2 text-right">ITBIS</th>
                          <th className="pb-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {data.ventasPorNcf.map(v => (
                          <tr key={v.ncf}>
                            <td className="py-2.5 font-mono font-bold text-indigo-600">{v.ncf}</td>
                            <td className="py-2.5 text-slate-700">{v.descripcion}</td>
                            <td className="py-2.5 text-right tabular-nums text-slate-600">{v.count}</td>
                            <td className="py-2.5 text-right tabular-nums text-slate-700">{formatCurrency(v.montoFacturado)}</td>
                            <td className="py-2.5 text-right tabular-nums text-emerald-600">{formatCurrency(v.itbis)}</td>
                            <td className="py-2.5 text-right tabular-nums font-semibold">{formatCurrency(v.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t-2 border-slate-200">
                        <tr className="font-bold text-xs uppercase text-slate-600">
                          <td colSpan={2} className="py-2.5">11 — TOTAL DE OPERACIONES</td>
                          <td className="py-2.5 text-right tabular-nums">{data.ventas.withNcf}</td>
                          <td className="py-2.5 text-right tabular-nums">{formatCurrency(data.ventas.totalSinItbis)}</td>
                          <td className="py-2.5 text-right tabular-nums text-emerald-600">{formatCurrency(c!.c15)}</td>
                          <td className="py-2.5 text-right tabular-nums">{formatCurrency(data.ventas.totalConItbis)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  )}
                </div>
              </Section>

              <Section title="III. Operaciones del 607 por tipo de venta (Monto total incl. impuestos)">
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

              <Section title="VII. Operaciones de comisionistas" defaultOpen={false}>
                <Casilla num={39} label="Venta de bienes por comisión" value={0} />
                <Casilla num={40} label="Venta de servicios en nombre de terceros" value={0} />
                <Casilla num={41} label="Total de operaciones comisionistas" value={0} highlight />
                <Casilla num={42} label="Operaciones no sujetas a ITBIS por comisiones" value={0} />
              </Section>

              <Section title="VIII. Datos informativos" defaultOpen={false}>
                <Casilla num={43} label="Total notas de crédito emitidas con más de 30 días (Art. 338 CT)" value={0} />
                <Casilla num={44} label="Total facturas en comprobantes para regímenes especiales (606)" value={0} />
              </Section>

              <Section title="IX. ITBIS Pagado (adelantado en compras)">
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
                <Casilla num={1} label="Ingresos por exportaciones (Art. 342 CT)" value={0} />
                <Casilla num={2} label="Ingresos por exportaciones de servicios (Art. 344 CT y Art. 14 Reg. 293-11)" value={0} />
                <Casilla num={3} label="Ingresos por exportaciones de bienes o servicios eventos por destino" value={0} />
                <Casilla num={4} label="Ingresos por ventas locales de bienes o servicios exentos (Art. 343 y 344 CT)" value={0} />
                <Casilla num={5} label="No sujetas a ITBIS por servicios de construcción" value={0} />
                <Casilla num={6} label="No sujetas a ITBIS por comisiones" value={0} />
                <Casilla num={7} label="Ingresos por ventas locales de bienes exentos (Art. 343 CT)" value={0} />
                <Casilla num={8} label="TOTAL DE INGRESOS POR OPERACIONES NO GRAVADAS" value={0} highlight />
                <div className="px-4 py-2 bg-slate-50 text-xs font-semibold uppercase text-slate-500 border-t border-b border-slate-100">B) GRAVADAS</div>
                <Casilla num={9} label="TOTAL DE INGRESOS POR OPERACIONES GRAVADAS" value={data.ventas.totalConItbis} />
                <Casilla num={10} label="Operaciones gravadas al 18% — ventas locales" value={c!.c10} highlight />
                <Casilla num={11} label="Operaciones gravadas al 16% (Ley No. 690-16)" value={0} />
                <Casilla num={12} label="Operaciones gravadas al 9% (Ley No. 690-16)" value={0} />
                <Casilla num={13} label="Operaciones gravadas al 8% (Ley No. 690-16)" value={0} />
                <Casilla num={14} label="Operaciones gravadas por ventas de activos depreciables (Cat. 2 y 5)" value={0} />
              </Section>

              <Section title="III. Liquidación del ITBIS">
                <Casilla num={15} label="ITBIS cobrado (18% de la casilla 10)" value={c!.c15} highlight />
                <Casilla num={16} label="ITBIS cobrado (16% de la casilla 11)" value={0} />
                <Casilla num={17} label="ITBIS cobrado (9% de la casilla 15A, Ley No. 690-16)" value={0} />
                <Casilla num={18} label="ITBIS cobrado (8% de la casilla 16A, Ley No. 690-16)" value={0} />
                <Casilla num={19} label="ITBIS cobrado por ventas de activos depreciables" value={0} />
                <Casilla num={20} label="TOTAL ITBIS COBRADO" value={c!.c20} highlight />
                <Casilla num={21} label="ITBIS pagado en compras locales (Casilla 56 del Anexo A)" value={c!.c21} />
                <Casilla num={22} label="ITBIS pagado por servicios deducibles (Casilla 56 del Anexo A)" value={0} />
                <Casilla num={23} label="ITBIS pagado en importaciones (Casilla 56 del Anexo A)" value={0} />
                <Casilla num={24} label="TOTAL ITBIS DEDUCIBLE" value={c!.c21} highlight />
                <Casilla num={25} label="Impuesto a pagar (si casillas 21-25 es positivo)" value={c!.c26} />
                <Casilla num={26} label="Saldo a favor (si casillas 21-25 es negativo)" value={c!.c27} />
                <Casilla num={27} label="Saldo compensables autorizados (otros impuestos) y/o reembolso" value={0} />
                <Casilla num={28} label="Saldo a favor anterior" value={0} />
                <Casilla num={29} label="Total de pagos computables por retenciones (Casilla 33 del Anexo A)" value={c!.c33} />
                <Casilla num={30} label="Compensaciones y/o reembolsos autorizados" value={0} />
                <Casilla num={31} label="Diferencia a pagar" value={c!.aPagar} />
                <Casilla num={32} label="NUEVO SALDO A FAVOR" value={c!.c34} highlight />
              </Section>

              <Section title="IV. Penalidades" defaultOpen={false}>
                <Casilla num="Recargos" label="Recargos por mora" value={0} />
                <Casilla num="Intereses" label="Intereses indemnizatorios" value={0} />
                <Casilla num="Sanciones" label="Sanciones" value={0} />
              </Section>

              <Section title="V. Monto a pagar — ITBIS Retenido/Percibido">
                <div className="px-4 py-2 bg-slate-50 text-xs font-semibold uppercase text-slate-500 border-b border-slate-100">A) ITBIS RETENIDO ITBIS PERCIBIDO</div>
                <Casilla num={33} label="Servicios sujetos a retención a persona física" value={0} />
                <Casilla num={34} label="Servicios sujetos a retención a entidades no lucrativas" value={0} />
                <Casilla num={35} label="Total servicios sujetos a retención a personas físicas y entidades no lucrativas" value={0} />
                <Casilla num={36} label="Servicios sujetos a retención a contribuyentes sociedades (Norma No. 07-09)" value={0} />
                <Casilla num={37} label="Servicios sujetos a retención a sociedades (Norma No. 03-05 y 07-07)" value={0} />
                <Casilla num={38} label="Bienes o servicios sujetos a retención a contribuyentes acogidos al RST (Op. gravadas al 18%)" value={0} />
                <Casilla num={39} label="Total bienes o servicios sujetos a retención a contribuyentes acogidos al RST" value={0} highlight />
                <Casilla num={40} label="ITBIS retenido a contribuyentes acogidos al RST (18% de la casilla 38)" value={0} />
                <Casilla num={41} label="Total ITBIS percibido en venta" value={0} />
                <div className="px-4 py-2 bg-slate-50 text-xs font-semibold uppercase text-slate-500 border-t border-b border-slate-100">B) PENALIDADES</div>
                <Casilla num="Rec." label="Recargos indemnizatorios" value={0} />
                <Casilla num="Int." label="Intereses" value={0} />
                <div className="px-4 py-2 bg-slate-50 text-xs font-semibold uppercase text-slate-500 border-t border-b border-slate-100">C) MONTO A PAGAR</div>
                <Casilla num={42} label="Total monto a pagar" value={0} highlight />
              </Section>

              <Section title="VI. Total general">
                <Casilla num={99} label="Total general (monto final a pagar a la DGII)" value={c!.aPagar} highlight />
              </Section>

              {/* Alerta final */}
              <div className={`rounded-xl border p-5 ${c!.aPagar > 0 ? 'border-red-200 bg-red-50' : 'border-emerald-200 bg-emerald-50'}`}>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className={`text-lg font-bold ${c!.aPagar > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {c!.aPagar > 0 ? `💳 Pago a la DGII: ${formatCurrency(c!.aPagar)}` : `✅ Saldo a favor: ${formatCurrency(c!.c34)}`}
                    </p>
                    <p className="text-sm text-slate-500">
                      {c!.aPagar > 0
                        ? `Debe pagarse antes del ${data.fechaLimite} en la Oficina Virtual de la DGII.`
                        : 'El ITBIS deducible supera el cobrado. Puede acreditar el saldo al próximo período.'}
                    </p>
                  </div>
                  {c!.aPagar > 0 && (
                    <span className="shrink-0 text-3xl">⚠️</span>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </AdminShell>
  );
}
