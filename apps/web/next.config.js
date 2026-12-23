import withPWAInit from '@ducanh2912/next-pwa';

const withPWA = withPWAInit({
  dest: 'public',
  cacheOnFrontEndNav: true,
  aggressiveFrontEndNavCaching: true,
  reloadOnOnline: false,
  disable: process.env.NODE_ENV === 'development',
  workboxOptions: {
    disableDevLogs: true,
    // Cache RSC payloads (Next.js App Router fetches ?_rsc= on client navigation)
    runtimeCaching: [
      {
        urlPattern: ({ url }) => url.searchParams.has('_rsc'),
        handler: 'NetworkFirst',
        options: {
          cacheName: 'rsc-payloads',
          networkTimeoutSeconds: 5,
          expiration: { maxEntries: 64, maxAgeSeconds: 24 * 60 * 60 },
        },
      },
      {
        // Navigation requests (HTML documents) — serve last cached version offline
        urlPattern: ({ request }) => request.mode === 'navigate',
        handler: 'NetworkFirst',
        options: {
          cacheName: 'pages',
          networkTimeoutSeconds: 5,
          expiration: { maxEntries: 32, maxAgeSeconds: 24 * 60 * 60 },
        },
      },
    ],
  },
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
};

export default withPWA(nextConfig);
