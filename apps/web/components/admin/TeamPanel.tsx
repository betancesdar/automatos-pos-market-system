'use client';

import { useState } from 'react';
import { EmployeesPanel } from './EmployeesPanel';
import { RolesPanel } from './RolesPanel';

type TeamTab = 'users' | 'roles';

const tabs: { key: TeamTab; label: string; icon: React.ReactNode }[] = [
  {
    key: 'users',
    label: 'Usuarios',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
        <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" /><circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 00-3-3.87" /><path d="M16 3.13a4 4 0 010 7.75" />
      </svg>
    ),
  },
  {
    key: 'roles',
    label: 'Roles y permisos',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    ),
  },
];

export function TeamPanel({ tenantId, showRoles }: { tenantId: string; showRoles: boolean }) {
  const [active, setActive] = useState<TeamTab>('users');

  return (
    <div className="space-y-5">
      {/* Segmented nav */}
      <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
        {tabs.filter((t) => t.key === 'users' || showRoles).map((t) => (
          <button
            key={t.key}
            onClick={() => setActive(t.key)}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              active === t.key
                ? 'bg-white text-indigo-700 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* Panel content */}
      <div>
        {active === 'users' && <EmployeesPanel tenantId={tenantId} />}
        {active === 'roles' && <RolesPanel tenantId={tenantId} />}
      </div>
    </div>
  );
}
