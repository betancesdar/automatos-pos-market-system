'use client';

import { useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { AdminShell } from '../../../components/admin/AdminShell';
import { TenantSettingsPanel } from '../../../components/admin/TenantSettingsPanel';
import { ReceiptSettingsPanel } from '../../../components/admin/ReceiptSettingsPanel';
import { TeamPanel } from '../../../components/admin/TeamPanel';
import { TaxesPanel } from '../../../components/admin/TaxesPanel';
import { TemplatesPanel } from '../../../components/admin/TemplatesPanel';
import { AccountingConfigPanel } from '../../../components/admin/AccountingConfigPanel';
import { NotificationsPanel } from '../../../components/admin/NotificationsPanel';

type SettingsTab = 'general' | 'receipt' | 'templates' | 'team' | 'taxes' | 'accounting' | 'notifications';

interface SettingsCard {
  key: SettingsTab;
  title: string;
  description: string;
  icon: React.ReactNode;
}

function CardIcon({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
      {children}
    </div>
  );
}

const StoreIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
    <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" /><polyline points="9 22 9 12 15 12 15 22" />
  </svg>
);
const PrinterIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
    <polyline points="6 9 6 2 18 2 18 9" /><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2" /><rect x="6" y="14" width="12" height="8" />
  </svg>
);
const FileIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
    <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /><polyline points="10 9 9 9 8 9" />
  </svg>
);
const ChevronRightIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

export default function SettingsPage() {
  const { user, can } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const [tab, setTab] = useState<SettingsTab | null>(null);

  const CARDS: SettingsCard[] = [
    {
      key: 'general',
      title: 'Empresa',
      description: 'Nombre, RNC, logo, datos fiscales y secuencias NCF.',
      icon: <CardIcon><StoreIcon /></CardIcon>,
    },
    {
      key: 'receipt',
      title: 'Recibos / Impresora',
      description: 'Configuración del recibo térmico y conexión de impresora.',
      icon: <CardIcon><PrinterIcon /></CardIcon>,
    },
    {
      key: 'templates',
      title: 'Plantillas de impresión',
      description: 'Personaliza el diseño de facturas, cotizaciones y conduces.',
      icon: <CardIcon><FileIcon /></CardIcon>,
    },
    {
      key: 'taxes',
      title: 'DGII',
      description: 'ITBIS, retenciones, reportes DGII y configuración fiscal avanzada.',
      icon: (
        <CardIcon>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
            <rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" /><path d="M7 8h.01M11 8h.01M7 12h10" />
          </svg>
        </CardIcon>
      ),
    },
    {
      key: 'team',
      title: 'Equipo & Accesos',
      description: 'Usuarios, roles y permisos de tu negocio en un solo lugar.',
      icon: (
        <CardIcon>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
            <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" /><circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 00-3-3.87" /><path d="M16 3.13a4 4 0 010 7.75" />
          </svg>
        </CardIcon>
      ),
    },
    {
      key: 'accounting',
      title: 'Configuración Contable',
      description: 'Registros, periodos, tipos de entrada y numeraciones contables.',
      icon: (
        <CardIcon>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
            <path d="M2 3h6a4 4 0 014 4v14a3 3 0 00-3-3H2z" /><path d="M22 3h-6a4 4 0 00-4 4v14a3 3 0 013-3h7z" />
          </svg>
        </CardIcon>
      ),
    },
    {
      key: 'notifications',
      title: 'Notificaciones y Comunicaciones',
      description: 'Centro de alertas, notificaciones y canales de comunicación.',
      icon: (
        <CardIcon>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5" aria-hidden="true">
            <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 01-3.46 0" />
          </svg>
        </CardIcon>
      ),
    },
  ];

  const activeCard = CARDS.find((c) => c.key === tab);

  return (
    <AdminShell title="Configuración" subtitle="Personaliza tu negocio, usuarios y preferencias">
      {/* Card grid — always visible */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {CARDS.map((card) => (
          <button
            key={card.key}
            onClick={() => setTab(tab === card.key ? null : card.key)}
            className={`flex items-start gap-4 rounded-2xl border p-5 text-left transition-all duration-150 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              tab === card.key
                ? 'border-indigo-300 bg-indigo-50 shadow-sm shadow-indigo-100'
                : 'border-slate-200 bg-white shadow-sm hover:border-slate-300'
            }`}
          >
            <div className="shrink-0">{card.icon}</div>
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-semibold ${tab === card.key ? 'text-indigo-700' : 'text-slate-900'}`}>
                {card.title}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 leading-relaxed">{card.description}</p>
            </div>
            <ChevronRightIcon />
          </button>
        ))}
      </div>

      {/* Panel content — only shown when a card is selected */}
      {tab && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">{activeCard?.title}</h3>
              <p className="text-sm text-slate-500">{activeCard?.description}</p>
            </div>
            <button
              onClick={() => setTab(null)}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
              aria-label="Cerrar"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          {tab === 'general' && <TenantSettingsPanel tenantId={tenantId} />}
          {tab === 'receipt' && <ReceiptSettingsPanel tenantId={tenantId} />}
          {tab === 'templates' && <TemplatesPanel tenantId={tenantId} />}
          {tab === 'taxes' && <TaxesPanel tenantId={tenantId} />}
          {tab === 'team' && <TeamPanel tenantId={tenantId} showRoles={can('roles.manage')} />}
          {tab === 'accounting' && <AccountingConfigPanel tenantId={tenantId} />}
          {tab === 'notifications' && <NotificationsPanel tenantId={tenantId} />}
        </div>
      )}
    </AdminShell>
  );
}
