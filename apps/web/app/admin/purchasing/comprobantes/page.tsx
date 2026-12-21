'use client';

import { AdminShell } from '../../../../components/admin/AdminShell';
import EcfReceptionPanel from '../../../../components/admin/EcfReceptionPanel';
import { useAuth } from '../../../../lib/auth-context';

export default function EcfReceptionPage() {
  const { user } = useAuth();
  const tenantId = user?.tenantId ?? '';

  return (
    <AdminShell title="Recepción de comprobantes">
      <EcfReceptionPanel tenantId={tenantId} />
    </AdminShell>
  );
}
