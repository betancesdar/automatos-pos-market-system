'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import { BrandLogo } from '../BrandLogo';

interface NavChild {
  href?: string;
  label: string;
  soon?: boolean;
}
interface NavItem {
  href?: string;
  label: string;
  icon: string;
  children?: NavChild[];
}

const NAV: NavItem[] = [
  { href: '/admin', label: 'Resumen', icon: '📊' },
  {
    label: 'Ingresos', icon: '📥', children: [
      { href: '/admin/sales', label: 'Facturas de venta' },
      { label: 'Ventas recurrentes', soon: true },
      { label: 'Pagos recibidos', soon: true },
      { label: 'Notas de crédito', soon: true },
      { label: 'Notas de débito', soon: true },
      { href: '/admin/quotes', label: 'Cotizaciones' },
      { label: 'Conduces', soon: true },
    ],
  },
  {
    label: 'Compras', icon: '🛒', children: [
      { href: '/admin/purchasing', label: 'Facturas de proveedores' },
      { href: '/admin/expenses', label: 'Pagos y gastos' },
      { href: '/admin/expenses/minor', label: 'Gastos menores' },
      { href: '/admin/expenses/recurring', label: 'Pagos recurrentes' },
      { label: 'Notas de crédito', soon: true },
      { label: 'Órdenes de compra', soon: true },
      { label: 'Recepción de comprobantes', soon: true },
    ],
  },
  { href: '/admin/inventory', label: 'Inventario', icon: '📦' },
  { href: '/admin/customers', label: 'Contactos', icon: '👥' },
  { href: '/admin/credit', label: 'Crédito', icon: '💳' },
  { href: '/admin/shifts', label: 'Turnos & Caja', icon: '💵' },
  { href: '/admin/accounting', label: 'Contabilidad', icon: '🧮' },
  { href: '/admin/reports', label: 'Reportes', icon: '📈' },
  { href: '/admin/settings', label: 'Configuración', icon: '⚙️' },
];

/** Icono de colapsar/expandir el panel lateral (estilo Alegra). */
function PanelIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2.5" stroke="currentColor" strokeWidth="1.6" />
      <line x1="9.5" y1="4" x2="9.5" y2="20" stroke="currentColor" strokeWidth="1.6" />
      {!collapsed && <path d="M15.5 9.5 L13 12 L15.5 14.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

export function AdminShell({
  title,
  subtitle,
  actions,
  breadcrumb,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  breadcrumb?: { label: string; href?: string }[];
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());

  const isActive = (href?: string) => {
    if (!href) return false;
    const path = href.split('?')[0] ?? href;
    if (path === '/admin') return pathname === '/admin';
    // exact match, or one level deeper (e.g. /admin/sales/123) but not sibling sub-routes
    const rest = pathname.slice(path.length);
    return pathname === path || (rest.startsWith('/') && !rest.slice(1).includes('/'));
  };
  const groupActive = (item: NavItem) => item.children?.some((c) => isActive(c.href)) ?? false;

  useEffect(() => {
    try { setCollapsed(window.localStorage.getItem('mm_admin_collapsed') === '1'); } catch { /* ignore */ }
  }, []);
  // Abre automáticamente el grupo que contiene la ruta activa.
  useEffect(() => {
    const active = NAV.find((n) => groupActive(n));
    if (active) setOpenGroups((s) => new Set(s).add(active.label));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const toggleCollapsed = () => setCollapsed((c) => {
    const next = !c;
    try { window.localStorage.setItem('mm_admin_collapsed', next ? '1' : '0'); } catch { /* ignore */ }
    return next;
  });
  const toggleGroup = (label: string) => setOpenGroups((s) => { const n = new Set(s); n.has(label) ? n.delete(label) : n.add(label); return n; });
  const go = (href?: string) => { if (href) { router.push(href); setMobileOpen(false); } };

  const NavLinks = ({ compact }: { compact: boolean }) => (
    <nav className="space-y-0.5">
      {NAV.map((item) => {
        if (!item.children) {
          const on = isActive(item.href);
          return (
            <button key={item.label} title={compact ? item.label : undefined} onClick={() => go(item.href)}
              className={`flex w-full items-center rounded-xl text-sm font-medium transition-colors ${compact ? 'justify-center px-0 py-2.5' : 'gap-3 px-3 py-2.5'} ${on ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/20' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
              <span className="text-base">{item.icon}</span>
              {!compact && <span className="truncate">{item.label}</span>}
            </button>
          );
        }
        const open = openGroups.has(item.label);
        const gActive = groupActive(item);
        return (
          <div key={item.label}>
            <button
              title={compact ? item.label : undefined}
              onClick={() => { if (compact) { setCollapsed(false); try { window.localStorage.setItem('mm_admin_collapsed', '0'); } catch { /* ignore */ } setOpenGroups((s) => new Set(s).add(item.label)); } else { toggleGroup(item.label); } }}
              className={`flex w-full items-center rounded-xl text-sm font-medium transition-colors ${compact ? 'justify-center px-0 py-2.5' : 'gap-3 px-3 py-2.5'} ${gActive ? 'text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
              <span className="text-base">{item.icon}</span>
              {!compact && <><span className="flex-1 truncate text-left">{item.label}</span><span className={`text-xs text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`}>›</span></>}
            </button>
            {!compact && open && (
              <div className="mb-1 ml-5 space-y-0.5 border-l border-slate-100 pl-2">
                {item.children.map((c) => {
                  const on = isActive(c.href);
                  return (
                    <button key={c.label} onClick={() => !c.soon && go(c.href)} disabled={c.soon}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] transition-colors ${on ? 'bg-indigo-50 font-semibold text-indigo-700' : c.soon ? 'cursor-default text-slate-300' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'}`}>
                      <span className="truncate text-left">{c.label}</span>
                      {c.soon && <span className="ml-2 shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-slate-400">Pronto</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  const SideFooter = ({ compact }: { compact: boolean }) => (
    <div className="mt-auto shrink-0 space-y-0.5 border-t border-slate-100 pt-3">
      <button onClick={() => router.push('/pos')} title={compact ? 'Ir al POS' : undefined}
        className={`flex w-full items-center rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 ${compact ? 'justify-center py-2.5' : 'gap-3 px-3 py-2.5'}`}>
        <span className="text-base">🛒</span>{!compact && 'Ir al POS'}
      </button>
      <button onClick={logout} title={compact ? 'Cerrar sesión' : undefined}
        className={`flex w-full items-center rounded-xl text-sm font-medium text-rose-500 hover:bg-rose-50 ${compact ? 'justify-center py-2.5' : 'gap-3 px-3 py-2.5'}`}>
        <span className="text-base">⎋</span>{!compact && 'Cerrar sesión'}
      </button>
    </div>
  );

  const Brand = ({ compact, onToggle }: { compact: boolean; onToggle?: () => void }) => (
    <div className={`mb-4 flex shrink-0 items-center ${compact ? 'justify-center' : 'gap-2 px-1'}`}>
      {compact ? (
        // Colapsado: solo el logo, clickeable para expandir (sin ícono extra).
        <button onClick={onToggle} title="Expandir menú" className="rounded-xl p-0.5 transition-colors hover:bg-slate-100">
          <BrandLogo className="h-12 w-12" priority />
        </button>
      ) : (
        <>
          <BrandLogo className="h-14 w-14" priority />
          <h1 className="flex-1 truncate text-lg font-bold tracking-tight text-slate-900">Automatos</h1>
          {onToggle && (
            <button onClick={onToggle} title="Colapsar menú" className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600">
              <PanelIcon collapsed={false} />
            </button>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 font-sans text-slate-900">
      {/* Sidebar (desktop) — fijo, altura completa; solo su nav hace scroll si hace falta */}
      <aside className={`hidden h-full shrink-0 flex-col border-r border-slate-200 bg-white p-3 transition-[width] duration-300 ease-out lg:flex ${collapsed ? 'w-[76px]' : 'w-64'}`}>
        <Brand compact={collapsed} onToggle={toggleCollapsed} />
        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]"><NavLinks compact={collapsed} /></div>
        <SideFooter compact={collapsed} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 flex h-full w-64 flex-col border-r border-slate-200 bg-white p-3">
            <div className="mb-4 flex shrink-0 items-center justify-between px-1">
              <div className="flex items-center gap-2"><BrandLogo className="h-10 w-10" /><h1 className="text-base font-bold text-slate-900">Automatos</h1></div>
              <button onClick={() => setMobileOpen(false)} className="text-slate-400">✕</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto"><NavLinks compact={false} /></div>
            <SideFooter compact={false} />
          </aside>
        </div>
      )}

      {/* Main — única columna con scroll */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-40 shrink-0 border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button onClick={() => setMobileOpen(true)} className="rounded-lg border border-slate-200 p-2 text-slate-600 lg:hidden" aria-label="Abrir menú">☰</button>
              <div>
                {breadcrumb && breadcrumb.length > 0 && (
                  <nav className="mb-1 flex items-center gap-1 text-xs text-slate-400">
                    {breadcrumb.map((crumb, i) => (
                      <span key={i} className="flex items-center gap-1">
                        {i > 0 && <span>›</span>}
                        {crumb.href
                          ? <a href={crumb.href} className="text-indigo-500 hover:underline">{crumb.label}</a>
                          : <span className="text-slate-500">{crumb.label}</span>}
                      </span>
                    ))}
                  </nav>
                )}
                <h2 className="text-xl font-bold tracking-tight text-slate-900">{title}</h2>
                {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {actions}
              {user && (
                <div className="ml-1 hidden text-right sm:block">
                  <p className="text-sm font-semibold text-slate-700">{user.name}</p>
                  <p className="text-xs text-slate-400">{user.role}</p>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-screen-2xl space-y-8 px-6 py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}

// Shared presentational primitives reused across admin pages.
export function MetricCard({
  label,
  value,
  sub,
  accent = 'text-slate-900',
  icon,
}: {
  label: string;
  value: string | number;
  sub?: string;
  accent?: string;
  icon?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        {icon && <span className="text-lg">{icon}</span>}
      </div>
      <p className={`mt-2 text-2xl font-bold tabular-nums ${accent}`}>{value}</p>
      {sub && <p className="mt-1 text-sm text-slate-400">{sub}</p>}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const isVoid = status === 'VOIDED';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        isVoid
          ? 'border-red-200 bg-red-50 text-red-700'
          : 'border-emerald-200 bg-emerald-50 text-emerald-700'
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${isVoid ? 'bg-red-500' : 'bg-emerald-500'}`} />
      {isVoid ? 'Anulada' : 'Completada'}
    </span>
  );
}

export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-slate-200 bg-white p-6 shadow-sm ${className}`}>
      {children}
    </div>
  );
}
