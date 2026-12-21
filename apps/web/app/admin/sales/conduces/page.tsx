'use client';
import { AdminShell } from '../../../../components/admin/AdminShell';
import { ConducesPanel } from '../../../../components/admin/ConducesPanel';
import { useAuth } from '../../../../lib/auth-context';

export default function ConducesPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const canManage = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  return (
    <AdminShell title="Conduces">
      <ConducesPanel tenantId={tenantId} canManage={canManage} />
    </AdminShell>
  );
}
