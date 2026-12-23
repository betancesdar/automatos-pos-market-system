import Image from 'next/image';

/**
 * Full-screen branded loading screen shown while the auth session hydrates.
 * Keeps the user oriented — they see the Automatos identity instead of a blank page.
 */
export function AppLoadingScreen() {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#080714]">
      {/* Logo */}
      <div className="mb-6 flex flex-col items-center gap-4">
        <Image
          src="/mainlogo-white.png"
          alt="Automatos"
          width={72}
          height={72}
          priority
          className="h-18 w-18 animate-pulse object-contain"
        />
        <span className="text-xl font-bold tracking-tight text-white">Automatos</span>
      </div>

      {/* Spinner */}
      <div className="relative h-8 w-8">
        <div className="absolute inset-0 animate-spin rounded-full border-2 border-white/10 border-t-indigo-400" />
      </div>

      <p className="mt-6 text-xs text-white/40">Iniciando sesión…</p>
    </div>
  );
}
