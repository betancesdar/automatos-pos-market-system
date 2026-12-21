'use client';

import { AdminShell } from '../../../../components/admin/AdminShell';
import { RecurringPaymentsPanel } from '../../../../components/admin/RecurringPaymentsPanel';
import { useAuth } from '../../../../lib/auth-context';

export default function RecurringPaymentsPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const canManage = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  return (
    <AdminShell title="Pagos recurrentes">
      <RecurringPaymentsPanel tenantId={tenantId} canManage={canManage} />
    </AdminShell>
  );
}
