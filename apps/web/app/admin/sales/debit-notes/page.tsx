'use client';
import { AdminShell } from '../../../../components/admin/AdminShell';
import { DebitNotesPanel } from '../../../../components/admin/DebitNotesPanel';
import { useAuth } from '../../../../lib/auth-context';

export default function DebitNotesPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const canManage = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  return (
    <AdminShell title="Notas de débito">
      <DebitNotesPanel tenantId={tenantId} canManage={canManage} />
    </AdminShell>
  );
}
