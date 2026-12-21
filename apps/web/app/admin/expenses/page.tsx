'use client';

import { AdminShell } from '../../../components/admin/AdminShell';
import { ExpensesPanel } from '../../../components/admin/ExpensesPanel';
import { useAuth } from '../../../lib/auth-context';

export default function ExpensesPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const canManage = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  return (
    <AdminShell title="Pagos y gastos">
      <ExpensesPanel tenantId={tenantId} canManage={canManage} />
    </AdminShell>
  );
}
