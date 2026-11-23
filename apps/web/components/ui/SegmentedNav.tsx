'use client';

import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

export interface SegItem {
  key: string;
  label: string;
  icon?: ReactNode;
}

/**
 * Navegación por secciones con indicador activo animado (layoutId). Se desplaza
 * suave entre opciones. Scroll horizontal en móvil sin romper el layout.
 */
export function SegmentedNav({
  items,
  active,
  onChange,
  layoutId = 'seg-indicator',
}: {
  items: SegItem[];
  active: string;
  onChange: (key: string) => void;
  layoutId?: string;
}) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-soft [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map((it) => {
        const on = it.key === active;
        return (
          <button
            key={it.key}
            onClick={() => onChange(it.key)}
            className={`relative shrink-0 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors ${
              on ? 'text-white' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            {on && (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-0 rounded-xl bg-indigo-600"
                transition={{ type: 'spring', stiffness: 400, damping: 32 }}
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5">
              {it.icon}
              {it.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
