'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import { BrandLogo } from '../BrandLogo';

// ── Flat SVG icon set (stroke-based, 24×24, all lowercase names) ──────────────
function Icon({ name, className = 'h-[18px] w-[18px]' }: { name: string; className?: string }) {
  const paths: Record<string, React.ReactNode> = {
    dashboard: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    income: <><path d="M12 20V4" /><path d="m6 10 6-6 6 6" /><path d="M4 20h16" /></>,
    cart: <><circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.68 13.39a2 2 0 002 1.61h9.72a2 2 0 002-1.61L23 6H6" /></>,
    box: <><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" /><polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" /></>,
    users: <><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 00-3-3.87" /><path d="M16 3.13a4 4 0 010 7.75" /></>,
    card: <><rect x="1" y="4" width="22" height="16" rx="2" ry="2" /><line x1="1" y1="10" x2="23" y2="10" /></>,
    clock: <><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></>,
    chart: <><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /></>,
    gear: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" /></>,
    store: <><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></>,
    logout: <><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></>,
    user: <><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" /><circle cx="12" cy="7" r="4" /></>,
    shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></>,
    chevrondown: <><polyline points="6 9 12 15 18 9" /></>,
    chevronright: <><polyline points="9 18 15 12 9 6" /></>,
    menu: <><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="18" x2="21" y2="18" /></>,
    close: <><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>,
    panel: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><line x1="9.5" y1="4" x2="9.5" y2="20" /></>,
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
      strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {paths[name] ?? <circle cx="12" cy="12" r="8" />}
    </svg>
  );
}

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
  { href: '/admin', label: 'Resumen', icon: 'dashboard' },
  {
    label: 'Ingresos', icon: 'income', children: [
      { href: '/admin/sales', label: 'Facturas de venta' },
      { href: '/admin/sales/recurring', label: 'Ventas recurrentes' },
      { href: '/admin/sales/payments', label: 'Pagos recibidos' },
      { href: '/admin/sales/credit-notes', label: 'Notas de crédito' },
      { href: '/admin/sales/debit-notes', label: 'Notas de débito' },
      { href: '/admin/quotes', label: 'Cotizaciones' },
      { href: '/admin/sales/conduces', label: 'Conduces' },
    ],
  },
  {
    label: 'Compras', icon: 'cart', children: [
      { href: '/admin/purchasing', label: 'Facturas de proveedores' },
      { href: '/admin/expenses', label: 'Pagos y gastos' },
      { href: '/admin/expenses/minor', label: 'Gastos menores' },
      { href: '/admin/expenses/recurring', label: 'Pagos recurrentes' },
      { href: '/admin/purchasing/credit-notes', label: 'Notas de crédito' },
      { href: '/admin/purchasing/orders', label: 'Órdenes de compra' },
      { href: '/admin/purchasing/comprobantes', label: 'Recepción de comprobantes' },
    ],
  },
  { href: '/admin/inventory', label: 'Inventario', icon: 'box' },
  { href: '/admin/customers', label: 'Contactos', icon: 'users' },
  { href: '/admin/credit', label: 'Crédito', icon: 'card' },
  { href: '/admin/shifts', label: 'Turnos & Caja', icon: 'clock' },
  { href: '/admin/accounting', label: 'Contabilidad', icon: 'chart' },
  { href: '/admin/reports', label: 'Reportes', icon: 'chart' },
  { href: '/admin/settings', label: 'Configuración', icon: 'gear' },
];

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
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const isActive = (href?: string) => {
    if (!href) return false;
    return pathname === href.split('?')[0];
  };
  const groupActive = (item: NavItem) => item.children?.some((c) => isActive(c.href)) ?? false;

  useEffect(() => {
    try { setCollapsed(window.localStorage.getItem('mm_admin_collapsed') === '1'); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    const active = NAV.find((n) => groupActive(n));
    if (active) setOpenGroups((s) => new Set(s).add(active.label));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggleCollapsed = () => setCollapsed((c) => {
    const next = !c;
    try { window.localStorage.setItem('mm_admin_collapsed', next ? '1' : '0'); } catch { /* ignore */ }
    return next;
  });
  const toggleGroup = (label: string) => setOpenGroups((s) => {
    const n = new Set(s); n.has(label) ? n.delete(label) : n.add(label); return n;
  });
  const go = (href?: string) => { if (href) { router.push(href); setMobileOpen(false); } };

  // Initials from user name
  const initials = user?.name
    ? user.name.split(' ').slice(0, 2).map((w) => w[0]).join('').toUpperCase()
    : '?';

  const NavLinks = ({ compact }: { compact: boolean }) => (
    <nav className="space-y-0.5 px-1">
      {NAV.map((item) => {
        if (!item.children) {
          const on = isActive(item.href);
          return (
            <button key={item.label} title={compact ? item.label : undefined} onClick={() => go(item.href)}
              className={`flex w-full items-center rounded-lg text-sm font-medium transition-all duration-150 ${compact ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2.5'} ${on ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
              <Icon name={item.icon} />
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
              onClick={() => {
                if (compact) {
                  setCollapsed(false);
                  try { window.localStorage.setItem('mm_admin_collapsed', '0'); } catch { /* ignore */ }
                  setOpenGroups((s) => new Set(s).add(item.label));
                } else { toggleGroup(item.label); }
              }}
              className={`flex w-full items-center rounded-lg text-sm font-medium transition-all duration-150 ${compact ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2.5'} ${gActive ? 'text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
              <Icon name={item.icon} />
              {!compact && (
                <>
                  <span className="flex-1 truncate text-left">{item.label}</span>
                  <span className={`text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}>
                    <Icon name="chevrondown" className="h-3.5 w-3.5" />
                  </span>
                </>
              )}
            </button>
            {!compact && open && (
              <div className="mb-1 ml-5 mt-0.5 space-y-0.5 border-l border-slate-100 pl-2">
                {item.children.map((c) => {
                  const on = isActive(c.href);
                  return (
                    <button key={c.label} onClick={() => !c.soon && go(c.href)} disabled={c.soon}
                      className={`flex w-full items-center justify-between rounded-md px-3 py-1.5 text-[13px] transition-colors ${on ? 'bg-indigo-50 font-semibold text-indigo-700' : c.soon ? 'cursor-default text-slate-300' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}>
                      <span className="truncate text-left">{c.label}</span>
                      {c.soon && <span className="ml-2 shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-slate-400">Pronto</span>}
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
    <div className="mt-auto shrink-0 border-t border-slate-100 px-1 pt-3">
      <button onClick={() => router.push('/pos')} title={compact ? 'Ir al POS' : undefined}
        className={`flex w-full items-center rounded-lg text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors ${compact ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2.5'}`}>
        <Icon name="store" />
        {!compact && <span>Ir al POS</span>}
      </button>
    </div>
  );

  const Brand = ({ compact, onToggle }: { compact: boolean; onToggle?: () => void }) => (
    <div className={`mb-3 flex shrink-0 items-center ${compact ? 'justify-center px-1' : 'gap-2 px-1'}`}>
      {compact ? (
        <button onClick={onToggle} title="Expandir menú" className="rounded-lg p-0.5 transition-colors hover:bg-slate-100">
          <BrandLogo className="h-10 w-10" priority />
        </button>
      ) : (
        <>
          <BrandLogo className="h-12 w-12" priority />
          <span className="flex-1 truncate text-[15px] font-bold tracking-tight text-slate-900">Automatos</span>
          {onToggle && (
            <button onClick={onToggle} title="Colapsar menú"
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600">
              <Icon name="panel" className="h-5 w-5" />
            </button>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 font-sans text-slate-900 antialiased">
      {/* Sidebar (desktop) */}
      <aside className={`hidden h-full shrink-0 flex-col border-r border-slate-200 bg-white py-3 transition-[width] duration-300 ease-out lg:flex ${collapsed ? 'w-[64px]' : 'w-[220px]'}`}>
        <div className="px-2">
          <Brand compact={collapsed} onToggle={toggleCollapsed} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
          <NavLinks compact={collapsed} />
        </div>
        <SideFooter compact={collapsed} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 flex h-full w-[220px] flex-col border-r border-slate-200 bg-white py-3">
            <div className="mb-3 flex shrink-0 items-center justify-between px-3">
              <div className="flex items-center gap-2">
                <BrandLogo className="h-9 w-9" />
                <span className="text-sm font-bold text-slate-900">Automatos</span>
              </div>
              <button onClick={() => setMobileOpen(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                <Icon name="close" className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <NavLinks compact={false} />
            </div>
            <SideFooter compact={false} />
          </aside>
        </div>
      )}

      {/* Main content column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Topbar */}
        <header className="z-40 shrink-0 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex items-center justify-between gap-4">
            {/* Left: mobile menu + title */}
            <div className="flex min-w-0 items-center gap-3">
              <button onClick={() => setMobileOpen(true)}
                className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 lg:hidden"
                aria-label="Abrir menú">
                <Icon name="menu" className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                {breadcrumb && breadcrumb.length > 0 && (
                  <nav className="mb-0.5 flex items-center gap-1 text-xs text-slate-400">
                    {breadcrumb.map((crumb, i) => (
                      <span key={i} className="flex items-center gap-1">
                        {i > 0 && <Icon name="chevronright" className="h-3 w-3 shrink-0 text-slate-300" />}
                        {crumb.href
                          ? <a href={crumb.href} className="truncate text-indigo-500 hover:underline">{crumb.label}</a>
                          : <span className="truncate text-slate-500">{crumb.label}</span>}
                      </span>
                    ))}
                  </nav>
                )}
                <h2 className="truncate text-lg font-bold tracking-tight text-slate-900">{title}</h2>
                {subtitle && <p className="truncate text-sm text-slate-400">{subtitle}</p>}
              </div>
            </div>

            {/* Right: actions + user chip */}
            <div className="flex shrink-0 items-center gap-2">
              {actions}

              {/* User dropdown */}
              <div ref={userMenuRef} className="relative">
                <button
                  onClick={() => setUserMenuOpen((v) => !v)}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-semibold text-white">
                    {initials}
                  </span>
                  <span className="hidden max-w-[120px] truncate sm:block">{user?.name ?? 'Usuario'}</span>
                  <Icon name="chevrondown" className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${userMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {userMenuOpen && (
                  <div className="absolute right-0 top-full z-50 mt-1.5 w-56 origin-top-right rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg shadow-slate-200/60">
                    {/* User info */}
                    <div className="border-b border-slate-100 px-4 pb-2.5 pt-1.5">
                      <p className="truncate text-sm font-semibold text-slate-900">{user?.name}</p>
                      {user?.email && <p className="truncate text-xs text-slate-400">{user.email}</p>}
                    </div>
                    {/* Links */}
                    <div className="mt-1 space-y-0.5 px-1.5">
                      <button onClick={() => { go('/admin/settings'); setUserMenuOpen(false); }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors">
                        <Icon name="gear" className="h-4 w-4 text-slate-400" />
                        Configuración
                      </button>
                      <button onClick={() => { go('/admin/settings'); setUserMenuOpen(false); }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors">
                        <Icon name="user" className="h-4 w-4 text-slate-400" />
                        Mi perfil
                      </button>
                    </div>
                    <div className="mt-1 border-t border-slate-100 pt-1 px-1.5">
                      <button onClick={() => { setUserMenuOpen(false); logout(); }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 transition-colors">
                        <Icon name="logout" className="h-4 w-4" />
                        Cerrar sesión
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-screen-2xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}

// ── Shared presentational primitives ─────────────────────────────────────────

export function MetricCard({
  label, value, sub, accent = 'text-slate-900', icon,
}: {
  label: string; value: string | number; sub?: string; accent?: string; icon?: string;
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
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${isVoid ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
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
