'use client';

import { AdminShell } from '../../../../components/admin/AdminShell';
import { MinorExpensesPanel } from '../../../../components/admin/MinorExpensesPanel';
import { useAuth } from '../../../../lib/auth-context';

export default function MinorExpensesPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const canManage = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  return (
    <AdminShell title="Gastos menores">
      <MinorExpensesPanel tenantId={tenantId} canManage={canManage} />
    </AdminShell>
  );
}
