'use client';

import type { ReactNode } from 'react';

const money = (n: string | number) =>
  `RD$ ${Number(n).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function Money({ value, className = '' }: { value: string | number; className?: string }) {
  return <span className={`tabular-nums ${className}`}>{money(value)}</span>;
}

/** Tarjeta base del sistema: más aire, sombra suave, borde tenue. */
export function SoftCard({
  children,
  className = '',
  padded = true,
  hover = false,
}: {
  children: ReactNode;
  className?: string;
  padded?: boolean;
  hover?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border border-slate-200/80 bg-white shadow-soft ${padded ? 'p-6' : ''} ${
        hover ? 'transition-shadow duration-300 hover:shadow-float' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

/** Encabezado de sección: título + descripción + acciones, con jerarquía clara. */
export function SectionHeader({
  title,
  description,
  actions,
  className = '',
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-4 ${className}`}>
      <div className="min-w-0">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Métrica limpia (unifica MetricCard/StatCard). */
export function Stat({
  label,
  value,
  sub,
  icon,
  accent = 'text-slate-900',
  tone,
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon?: ReactNode;
  accent?: string;
  tone?: 'rose' | 'emerald' | 'amber' | 'indigo';
}) {
  const toneRing: Record<string, string> = {
    rose: 'bg-rose-50 text-rose-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    indigo: 'bg-indigo-50 text-indigo-600',
  };
  return (
    <SoftCard className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
        <p className={`mt-2 text-2xl font-semibold tabular-nums ${accent}`}>{value}</p>
        {sub && <p className="mt-1 text-xs text-slate-400">{sub}</p>}
      </div>
      {icon && (
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg ${tone ? toneRing[tone] : 'bg-slate-50 text-slate-500'}`}>
          {icon}
        </span>
      )}
    </SoftCard>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle';
const BTN: Record<ButtonVariant, string> = {
  primary: 'bg-indigo-600 text-white hover:bg-indigo-500 shadow-sm',
  secondary: 'bg-slate-900 text-white hover:bg-slate-800 shadow-sm',
  ghost: 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
  subtle: 'bg-slate-100 text-slate-600 hover:bg-slate-200',
  danger: 'bg-rose-600 text-white hover:bg-rose-500',
};

export function Button({
  children,
  onClick,
  variant = 'primary',
  size = 'md',
  disabled,
  type = 'button',
  className = '',
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
  title?: string;
}) {
  const sz = size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-4 py-2.5 text-sm';
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${sz} ${BTN[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

/** Campo de formulario consistente (label + input/select). */
export function Field({
  label,
  hint,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

export const inputClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50';

export function EmptyState({ icon = '📭', title, hint }: { icon?: string; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-16 text-center">
      <span className="text-3xl opacity-60">{icon}</span>
      <p className="text-sm font-medium text-slate-500">{title}</p>
      {hint && <p className="max-w-xs text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

/** KPI estilo Alegra: título, valor grande y sub-desglose con barras de acento. */
export function KpiCard({
  title,
  value,
  breakdown,
}: {
  title: string;
  value: string | number;
  breakdown?: { label: string; value: string | number; tone?: 'emerald' | 'rose' | 'amber' | 'indigo'; note?: string }[];
}) {
  const bar: Record<string, string> = { emerald: 'bg-emerald-500', rose: 'bg-rose-500', amber: 'bg-amber-500', indigo: 'bg-indigo-500' };
  return (
    <SoftCard hover className="flex flex-col gap-3">
      <p className="text-sm font-medium text-slate-500 underline-offset-2">{title}</p>
      <p className="text-2xl font-semibold tabular-nums text-slate-900">{value}</p>
      {breakdown && breakdown.length > 0 && (
        <div className="mt-1 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
          {breakdown.map((b, i) => (
            <div key={i} className="flex items-stretch gap-2">
              <span className={`w-1 shrink-0 rounded-full ${bar[b.tone ?? 'indigo']}`} />
              <div className="min-w-0">
                <p className="text-xs text-slate-400">{b.label}</p>
                <p className="text-sm font-semibold tabular-nums text-slate-700">{b.value}</p>
                {b.note && <p className="text-[11px] text-slate-400">{b.note}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </SoftCard>
  );
}

export function Pill({ children, tone = 'slate' }: { children: ReactNode; tone?: 'slate' | 'emerald' | 'amber' | 'rose' | 'indigo' | 'blue' }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-600',
    emerald: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
    indigo: 'bg-indigo-50 text-indigo-700',
    blue: 'bg-blue-50 text-blue-700',
  };
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}
