'use client';

import Link from 'next/link';
import { AdminShell } from '../../../components/admin/AdminShell';

interface ReportCategory {
  href: string;
  icon: string;
  color: string;
  iconBg: string;
  title: string;
  count: number;
  description: string;
  available: boolean;
}

const CATEGORIES: ReportCategory[] = [
  {
    href: '/admin/reports/ventas',
    icon: '💰',
    color: 'text-emerald-700',
    iconBg: 'bg-emerald-50 border-emerald-100',
    title: 'Ventas',
    count: 6,
    description: 'Resumen, productos top, por cajero, categoría y zona.',
    available: true,
  },
  {
    href: '/admin/reports/fiscales',
    icon: '🧾',
    color: 'text-orange-700',
    iconBg: 'bg-orange-50 border-orange-100',
    title: 'Fiscales',
    count: 5,
    description: 'Formatos 606, 607, 608, IT-1 y Retenciones (DGII).',
    available: true,
  },
  {
    href: '#',
    icon: '📦',
    color: 'text-indigo-700',
    iconBg: 'bg-indigo-50 border-indigo-100',
    title: 'Inventario',
    count: 4,
    description: 'Stock actual, bajo mínimo, sin precio y sin categoría.',
    available: false,
  },
  {
    href: '#',
    icon: '👥',
    color: 'text-violet-700',
    iconBg: 'bg-violet-50 border-violet-100',
    title: 'Clientes',
    count: 3,
    description: 'Cuentas por cobrar, mora y top clientes.',
    available: false,
  },
  {
    href: '#',
    icon: '📊',
    color: 'text-sky-700',
    iconBg: 'bg-sky-50 border-sky-100',
    title: 'Contables',
    count: 4,
    description: 'Estado de resultados, balance general y libros.',
    available: false,
  },
];

const QUICK_ACCESS = [
  { href: '/admin/reports/fiscales/it1', label: 'Reporte IT-1', icon: '🧾', tag: 'Fiscal' },
  { href: '/admin/reports/fiscales/606', label: 'Formato 606', icon: '📋', tag: 'Fiscal' },
  { href: '/admin/reports/fiscales/607', label: 'Formato 607', icon: '📋', tag: 'Fiscal' },
  { href: '/admin/reports/ventas', label: 'Resumen de ventas', icon: '💰', tag: 'Ventas' },
];

export default function ReportsHubPage() {
  return (
    <AdminShell
      title="Reportes"
      subtitle="Visión completa de la información contable, administrativa y fiscal de tu empresa."
    >
      {/* Categorías */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-700">Clasificación por categoría</h2>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {CATEGORIES.map((cat) => (
            <div key={cat.title}>
              {cat.available ? (
                <Link href={cat.href}
                  className="group flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-all duration-150 hover:border-slate-300 hover:shadow-md">
                  <div className={`flex h-11 w-11 items-center justify-center rounded-xl border text-2xl ${cat.iconBg}`}>
                    {cat.icon}
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900 group-hover:text-indigo-700 transition-colors">{cat.title}</p>
                    <p className="text-xs text-slate-400">{cat.count} Reportes</p>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">{cat.description}</p>
                </Link>
              ) : (
                <div className="flex flex-col gap-3 rounded-xl border border-slate-100 bg-slate-50 p-5 opacity-60 cursor-not-allowed">
                  <div className={`flex h-11 w-11 items-center justify-center rounded-xl border text-2xl ${cat.iconBg}`}>
                    {cat.icon}
                  </div>
                  <div>
                    <p className="font-semibold text-slate-700">{cat.title}</p>
                    <p className="text-xs text-slate-400">{cat.count} Reportes</p>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{cat.description}</p>
                  <span className="inline-block w-fit rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-500">Próximamente</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Acceso rápido */}
      <section>
        <h2 className="mb-4 text-base font-semibold text-slate-700">Acceso rápido</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {QUICK_ACCESS.map((item) => (
            <Link key={item.href} href={item.href}
              className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm transition-all hover:border-indigo-300 hover:shadow-md group">
              <span className="text-xl">{item.icon}</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-900 group-hover:text-indigo-700 truncate">{item.label}</p>
                <p className="text-xs text-slate-400">{item.tag}</p>
              </div>
              <span className="text-slate-300 group-hover:text-indigo-400 transition-colors">→</span>
            </Link>
          ))}
        </div>
      </section>
    </AdminShell>
  );
}
