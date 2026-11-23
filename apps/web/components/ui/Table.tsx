'use client';

import type { ReactNode } from 'react';

/** Envoltura de tabla del sistema: cabecera clara, filas con aire, bordes tenues. */
export function TableShell({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-soft ${className}`}>
      <table className="w-full text-sm">{children}</table>
    </div>
  );
}

export const thClass = 'px-5 py-3.5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-400';
export const thNum = `${thClass} text-right`;
export const tdClass = 'px-5 py-3.5 text-slate-700';
export const tdNum = `${tdClass} text-right tabular-nums`;
export const trClass = 'border-t border-slate-100 transition-colors hover:bg-slate-50/70';
export const theadClass = 'bg-slate-50/60';
