'use client';

import { useState } from 'react';
import { useAuth } from '../../../lib/auth-context';
import { AdminShell } from '../../../components/admin/AdminShell';
import { TenantSettingsPanel } from '../../../components/admin/TenantSettingsPanel';
import { ReceiptSettingsPanel } from '../../../components/admin/ReceiptSettingsPanel';
import { EmployeesPanel } from '../../../components/admin/EmployeesPanel';
import { RolesPanel } from '../../../components/admin/RolesPanel';
import { TemplatesPanel } from '../../../components/admin/TemplatesPanel';
import { SegmentedNav } from '../../../components/ui';

type SettingsTab = 'general' | 'receipt' | 'templates' | 'users' | 'roles';

export default function SettingsPage() {
  const { user, can } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const [tab, setTab] = useState<SettingsTab>('general');

  const TABS = [
    { key: 'general', label: 'General', icon: '🏪' },
    { key: 'receipt', label: 'Recibos / Impresora', icon: '🧾' },
    { key: 'templates', label: 'Plantillas', icon: '📄' },
    { key: 'users', label: 'Usuarios', icon: '👥' },
    ...(can('roles.manage') ? [{ key: 'roles', label: 'Roles y permisos', icon: '🔐' }] : []),
  ];

  return (
    <AdminShell title="Configuración" subtitle="Datos del negocio, recibos térmicos y usuarios">
      <SegmentedNav layoutId="settings-tab" items={TABS} active={tab} onChange={(k) => setTab(k as SettingsTab)} />

      {tab === 'general' && (
        <section>
          <h3 className="mb-4 text-lg font-bold text-slate-900">Datos del Negocio & NCF</h3>
          <TenantSettingsPanel tenantId={tenantId} />
        </section>
      )}

      {tab === 'receipt' && (
        <section>
          <h3 className="mb-4 text-lg font-bold text-slate-900">Recibo Térmico & Impresora</h3>
          <ReceiptSettingsPanel tenantId={tenantId} />
        </section>
      )}

      {tab === 'templates' && <TemplatesPanel tenantId={tenantId} />}

      {tab === 'users' && (
        <section>
          <h3 className="mb-4 text-lg font-bold text-slate-900">Gestión de Usuarios</h3>
          <EmployeesPanel tenantId={tenantId} />
        </section>
      )}

      {tab === 'roles' && (
        <section>
          <h3 className="mb-4 text-lg font-bold text-slate-900">Roles y Permisos</h3>
          <RolesPanel tenantId={tenantId} />
        </section>
      )}
    </AdminShell>
  );
}
