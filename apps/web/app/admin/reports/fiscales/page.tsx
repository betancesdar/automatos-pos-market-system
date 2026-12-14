'use client';

import Link from 'next/link';
import { AdminShell } from '../../../../components/admin/AdminShell';

const FISCAL_REPORTS = [
  {
    href: '/admin/reports/fiscales/606',
    code: '606',
    icon: '📋',
    title: 'Formato 606',
    description: 'Compras y gastos — reporta tus comprobantes de compra ante la DGII.',
    color: 'border-l-orange-400',
  },
  {
    href: '/admin/reports/fiscales/607',
    code: '607',
    icon: '📋',
    title: 'Formato 607',
    description: 'Ventas — reporta los comprobantes fiscales emitidos a clientes.',
    color: 'border-l-emerald-400',
  },
  {
    href: '/admin/reports/fiscales/608',
    code: '608',
    icon: '🚫',
    title: 'Formato 608',
    description: 'NCF anulados — comprobantes fiscales cancelados durante el período.',
    color: 'border-l-red-400',
  },
  {
    href: '/admin/reports/fiscales/it1',
    code: 'IT-1',
    icon: '🧾',
    title: 'Reporte IT-1',
    description: 'Declaración mensual de ITBIS con Anexo A — presenta en la DGII el día 20.',
    color: 'border-l-indigo-400',
  },
  {
    href: '/admin/reports/fiscales/623',
    code: '623',
    icon: '📌',
    title: 'Retenciones (IR-17)',
    description: 'Retenciones de ITBIS e ISR practicadas a proveedores.',
    color: 'border-l-violet-400',
  },
];

export default function FiscalesHubPage() {
  return (
    <AdminShell
      title="Reportes Fiscales"
      subtitle="Formatos DGII para declaraciones mensuales y anuales."
      breadcrumb={[{ label: 'Reportes', href: '/admin/reports' }, { label: 'Fiscales' }]}
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {FISCAL_REPORTS.map((r) => (
          <Link key={r.code} href={r.href}
            className={`group flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm border-l-4 ${r.color} transition-all hover:shadow-md hover:-translate-y-0.5`}>
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{r.icon}</span>
                <div>
                  <p className="font-bold text-slate-900 group-hover:text-indigo-700 transition-colors">{r.title}</p>
                  <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 uppercase tracking-wide">{r.code}</span>
                </div>
              </div>
              <span className="text-slate-300 group-hover:text-indigo-400 transition-colors text-lg">→</span>
            </div>
            <p className="text-sm text-slate-500 leading-relaxed">{r.description}</p>
          </Link>
        ))}
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">
        <strong>Plazos DGII:</strong> Los formatos 606, 607 y 608 se presentan en los primeros 15 días del mes siguiente.
        El IT-1 y pago de ITBIS vence el día 20 del mes siguiente al período declarado.
      </div>
    </AdminShell>
  );
}
