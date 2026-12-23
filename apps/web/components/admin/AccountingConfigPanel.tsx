'use client';

import { useState } from 'react';

type AccountingTab = 'registros' | 'configuracion' | 'periodos' | 'tipos-entrada' | 'numeraciones';

const TABS: { key: AccountingTab; label: string }[] = [
  { key: 'registros', label: 'Registros Contables' },
  { key: 'configuracion', label: 'Configuración Contable' },
  { key: 'periodos', label: 'Control de Periodos Contable' },
  { key: 'tipos-entrada', label: 'Tipos de Entrada de Diario' },
  { key: 'numeraciones', label: 'Numeraciones Contable' },
];

export function AccountingConfigPanel({ tenantId }: { tenantId: string }) {
  const [active, setActive] = useState<AccountingTab>('registros');
  void tenantId;

  return (
    <div className="space-y-5">
      {/* Tab nav */}
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 pb-0">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setActive(t.key)}
            className={`shrink-0 px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap border-b-2 -mb-px ${
              active === t.key
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Empty placeholder for all tabs */}
      <div className="flex flex-col items-center justify-center py-20 text-slate-400">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-10 w-10 mb-3 text-slate-300" aria-hidden="true">
          <path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" />
        </svg>
        <p className="text-sm font-medium text-slate-500">Próximamente</p>
        <p className="text-xs text-slate-400 mt-1">Esta sección está en construcción.</p>
      </div>
    </div>
  );
}
