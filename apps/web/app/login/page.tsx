'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import { BrandLogo } from '../../components/BrandLogo';
import { BrandLogoWhite } from '../../components/BrandLogoWhite';

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5" stroke="currentColor"
      strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="2.5 8.5 5.5 11.5 13.5 4.5" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-[18px] w-[18px]" aria-hidden="true">
      <path fillRule="evenodd" d="M3.28 2.22a.75.75 0 00-1.06 1.06l14.5 14.5a.75.75 0 101.06-1.06l-1.745-1.745a10.029 10.029 0 003.3-4.38 1.651 1.651 0 000-1.185A10.004 10.004 0 009.999 3a9.956 9.956 0 00-4.744 1.194L3.28 2.22zM7.752 6.69l1.092 1.092a2.5 2.5 0 013.374 3.373l1.091 1.092a4 4 0 00-5.557-5.557z" clipRule="evenodd" />
      <path d="M10.748 13.93l2.523 2.524a9.987 9.987 0 01-3.27.547c-4.258 0-7.894-2.66-9.337-6.41a1.651 1.651 0 010-1.186A10.007 10.007 0 012.839 6.02L6.07 9.252a4 4 0 004.678 4.678z" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-[18px] w-[18px]" aria-hidden="true">
      <path d="M10 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" />
      <path fillRule="evenodd" d="M.664 10.59a1.651 1.651 0 010-1.186A10.004 10.004 0 0110 3c4.257 0 7.893 2.66 9.336 6.41.147.381.146.804 0 1.186A10.004 10.004 0 0110 17c-4.257 0-7.893-2.66-9.336-6.41zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd" />
    </svg>
  );
}

function FeatureChip({ text, className }: { text: string; className?: string }) {
  return (
    <div className={`flex w-fit items-center gap-2.5 rounded-2xl border border-white/[0.15] bg-white/[0.08] px-4 py-2.5 backdrop-blur-sm ${className ?? ''}`}>
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/60 text-green-300">
        <CheckIcon />
      </span>
      <span className="whitespace-nowrap text-[13px] font-medium text-white/90">{text}</span>
    </div>
  );
}

function LoginForm() {
  const { login, user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = searchParams.get('redirect') || '/admin';

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user) {
      const dest =
        user.role === 'SUPER_ADMIN' ? '/superadmin' :
        user.role === 'CASHIER' ? '/pos' : redirect;
      router.replace(dest);
    }
  }, [user, router, redirect]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const session = await login(identifier, password);
      const dest =
        session.role === 'SUPER_ADMIN' ? '/superadmin' :
        session.role === 'CASHIER' ? '/pos' : redirect;
      router.replace(dest);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al iniciar sesión');
    } finally {
      setSubmitting(false);
    }
  };

  if (user) return null;

  return (
    <div className="flex h-screen overflow-hidden font-sans antialiased">

      {/* ── Left panel: brand + animated depth ───────────────────────── */}
      <div
        className="relative hidden overflow-hidden lg:flex lg:w-[55%]"
        style={{ background: 'linear-gradient(145deg,#080714 0%,#100d2a 55%,#0c0a22 100%)' }}
      >
        {/* Dot-grid overlay */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.09) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
          }}
        />

        {/* Animated orbs */}
        <div className="pointer-events-none absolute -left-28 -top-28 h-[560px] w-[560px] rounded-full bg-indigo-600/[0.38] blur-[110px] animate-blob" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 h-[480px] w-[480px] rounded-full bg-violet-600/[0.32] blur-[100px] animate-blob-delay" />
        <div className="pointer-events-none absolute left-[32%] top-[42%] h-[380px] w-[380px] rounded-full bg-purple-700/[0.28] blur-[90px] animate-blob-delay-2" />

        {/* Panel content */}
        <div className="relative flex flex-1 flex-col p-10 xl:p-14">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <BrandLogoWhite className="h-22 w-22" priority />
            <span className="text-[36px] font-bold tracking-tight text-white">automatos</span>
          </div>

          {/* Center headline + chips */}
          <div className="flex flex-1 flex-col justify-center">
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-indigo-400">
              Sistema ERP &amp; POS
            </p>
            <h2 className="mb-5 text-4xl font-black leading-[1.05] tracking-tight text-white xl:text-5xl">
              Todo tu negocio,<br />
              <span className="text-indigo-400">un solo lugar.</span>
            </h2>
            <p className="mb-10 max-w-[280px] text-[13px] leading-relaxed text-white/60">
              Facturas NCF, Facturacion Eletronica inventario, contabilidad y reportes DGII para negocios dominicanos.
            </p>

            {/* Feature chips — staggered float entry */}
            <div className="space-y-3">
              <FeatureChip className="login-chip-1" text="NCF automatizado — B01, B02, B14 y más" />
              <FeatureChip className="login-chip-2 ml-6" text="Inventario y POS en tiempo real" />
              <FeatureChip className="login-chip-3 ml-12" text="Maneja tu negocion con ayuda de la Inteligencia Artificial" />
              <FeatureChip className="login-chip-4 ml-18" text="Facturación electrónica y Contabilidad Automatizada" />
            </div>
          </div>

          {/* Footer */}
          <p className="text-xs text-white/40">
            © {new Date().getFullYear()} Ebtech Group Corp · Hecho en República Dominicana listo para el mundo
          </p>
        </div>
      </div>

      {/* ── Right panel: form ─────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto bg-white px-6 py-10 lg:px-12">
        {/* Mobile header (logo + name, hidden on desktop) */}
        <div className="mb-8 flex flex-col items-center lg:hidden">
          <BrandLogo className="mb-2 h-18 w-18" priority />
          <span className="text-lg font-bold text-slate-900">automatos</span>
        </div>

        <div className="login-panel-enter w-full max-w-[340px]">
          {/* Desktop mini-brand */}
          <div className="mb-7 hidden items-center gap-2.5 lg:flex">
            <BrandLogo className="h-16 w-16" />
            <span className="text-sm font-bold text-slate-800">automatos</span>
          </div>

          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">
            Bienvenido de vuelta
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">Ingresa a tu cuenta para continuar</p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4">
            {error && (
              <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                <svg className="mt-0.5 h-4 w-4 shrink-0 text-red-500" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                  <path fillRule="evenodd" d="M8 15A7 7 0 108 1a7 7 0 000 14zm0-9a1 1 0 00-1 1v3a1 1 0 002 0V7a1 1 0 00-1-1zm0 6.5a.75.75 0 100-1.5.75.75 0 000 1.5z" clipRule="evenodd" />
                </svg>
                {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="identifier" className="block text-sm font-medium text-slate-700">
                Usuario o correo
              </label>
              <input
                id="identifier"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 caret-indigo-600 outline-none placeholder:text-slate-400 transition-all duration-150 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-500/[0.12]"
                placeholder="tu@correo.com o tu usuario"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                Contraseña
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 pr-11 text-sm text-slate-900 caret-indigo-600 outline-none placeholder:text-slate-400 transition-all duration-150 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-500/[0.12]"
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition-colors hover:text-slate-600"
                  aria-label={showPw ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showPw ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-1 w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white shadow-sm shadow-indigo-600/25 outline-none transition-all duration-150 hover:bg-indigo-500 hover:shadow-indigo-500/30 focus-visible:ring-4 focus-visible:ring-indigo-500/40 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {submitting ? (
                <span className="flex items-center justify-center gap-2">
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  Entrando…
                </span>
              ) : 'Iniciar sesión'}
            </button>
          </form>

          <p className="mt-8 text-center text-xs text-slate-400">
            ¿Problemas para ingresar? Contacta a tu administrador.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="flex h-screen items-center justify-center bg-white text-sm text-slate-400">
        Cargando…
      </div>
    }>
      <LoginForm />
    </Suspense>
  );
}
