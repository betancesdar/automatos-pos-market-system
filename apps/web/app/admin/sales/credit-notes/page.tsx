'use client';
import { AdminShell } from '../../../../components/admin/AdminShell';
import { SalesCreditNotesPanel } from '../../../../components/admin/SalesCreditNotesPanel';
import { useAuth } from '../../../../lib/auth-context';

export default function SalesCreditNotesPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const canManage = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  return (
    <AdminShell title="Notas de crédito">
      <SalesCreditNotesPanel tenantId={tenantId} canManage={canManage} />
    </AdminShell>
  );
}
