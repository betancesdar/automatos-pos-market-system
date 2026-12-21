'use client';

import { AdminShell } from '../../../../components/admin/AdminShell';
import { PurchaseOrdersPanel } from '../../../../components/admin/PurchaseOrdersPanel';
import { useAuth } from '../../../../lib/auth-context';

export default function PurchaseOrdersPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const canManage = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';

  return (
    <AdminShell title="Órdenes de compra">
      <PurchaseOrdersPanel tenantId={tenantId} canManage={canManage} />
    </AdminShell>
  );
}
