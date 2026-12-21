'use client';

import { AdminShell } from '../../../../components/admin/AdminShell';
import { PurchaseCreditNotesPanel } from '../../../../components/admin/PurchaseCreditNotesPanel';
import { useAuth } from '../../../../lib/auth-context';

export default function PurchaseCreditNotesPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const canManage = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  return (
    <AdminShell title="Notas de crédito a proveedores">
      <PurchaseCreditNotesPanel tenantId={tenantId} canManage={canManage} />
    </AdminShell>
  );
}
