'use client';

import { AdminShell } from '../../../../components/admin/AdminShell';
import { RecurringSalesPanel } from '../../../../components/admin/RecurringSalesPanel';
import { useAuth } from '../../../../lib/auth-context';

export default function RecurringSalesPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const canManage = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  return (
    <AdminShell title="Ventas recurrentes">
      <RecurringSalesPanel tenantId={tenantId} canManage={canManage} />
    </AdminShell>
  );
}
