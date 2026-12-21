'use client';
import { AdminShell } from '../../../../components/admin/AdminShell';
import { ReceivedPaymentsPanel } from '../../../../components/admin/ReceivedPaymentsPanel';
import { useAuth } from '../../../../lib/auth-context';

export default function ReceivedPaymentsPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const canManage = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  return (
    <AdminShell title="Pagos recibidos">
      <ReceivedPaymentsPanel tenantId={tenantId} canManage={canManage} />
    </AdminShell>
  );
}
