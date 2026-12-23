'use client';

export function NotificationsPanel({ tenantId }: { tenantId: string }) {
  void tenantId;

  return (
    <div className="flex flex-col items-center justify-center py-24 text-slate-400">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-12 w-12 mb-4 text-slate-300" aria-hidden="true">
        <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 01-3.46 0" />
      </svg>
      <p className="text-sm font-semibold text-slate-500">Notificaciones y Centro de Comunicaciones</p>
      <p className="text-xs text-slate-400 mt-1.5 text-center max-w-xs">Esta sección está en construcción. Pronto podrás configurar alertas y canales de comunicación.</p>
    </div>
  );
}
