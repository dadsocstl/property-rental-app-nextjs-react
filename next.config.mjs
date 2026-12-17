import { assertEnv } from './lib/env.mjs';

// Fail the build early on malformed or leaked keys; missing optional keys only warn.
if (process.argv.includes('build')) assertEnv('build');

const isDev = process.env.NODE_ENV === 'development';

// Supabase project (auth, storage, realtime). Falls back to the *.supabase.co wildcard before it is configured.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL) : null;
const supabaseOrigins = supabaseUrl
  ? `${supabaseUrl.origin} wss://${supabaseUrl.host}`
  : 'https://*.supabase.co wss://*.supabase.co';

// Third-party origins the app talks to: Stripe (card payments), Plaid (bank + identity), Mapbox and Google
// Geocoding (property map), ElevenLabs/LiveKit (site assistant), Supabase (accounts, photos), Vercel Analytics.
// Voice: the ElevenLabs SDK loads its audio worklets from blob: URLs (script-src blob:) and, when it has to
// resample, a pinned libsamplerate worklet from jsDelivr; WebRTC media runs via wss://livekit.rtc.elevenlabs.io.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ''} https://js.stripe.com https://cdn.plaid.com https://va.vercel-scripts.com blob: https://cdn.jsdelivr.net/npm/@alexanderolsen/libsamplerate-js@2.1.2/`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseOrigins} https://api.stripe.com https://*.plaid.com https://api.mapbox.com https://events.mapbox.com https://maps.googleapis.com https://api.elevenlabs.io https://*.elevenlabs.io wss://api.elevenlabs.io wss://*.elevenlabs.io https://*.livekit.cloud wss://*.livekit.cloud https://vitals.vercel-insights.com https://tiles.arcgis.com https://*.arcgis.com https://git.alethelabs.dev`,
  "frame-src 'self' blob: https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com https://cdn.plaid.com https://*.plaid.com",
  "worker-src 'self' blob:",
  "media-src 'self' blob: data: https://*.elevenlabs.io",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://git.alethelabs.dev",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  // Camera: Plaid identity verification selfie. Microphone: ElevenLabs voice concierge. Payment: Stripe.
  {
    key: 'Permissions-Policy',
    value: 'camera=(self "https://cdn.plaid.com"), microphone=(self), geolocation=(), payment=(self "https://js.stripe.com"), usb=(), interest-cohort=()',
  },
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
  // Report-only until it has been verified against live Stripe/Plaid/Mapbox keys; see MAINTENANCE_LOG.md.
  { key: 'Content-Security-Policy-Report-Only', value: csp },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Build-time flag (never the URL itself): lets the browser bundle fall back to sample data when this
  // deployment has no database configured. See lib/dev.js.
  env: { NEXT_PUBLIC_DATABASE_CONNECTED: process.env.DATABASE_URL ? 'true' : 'false' },
  poweredByHeader: false,
  serverExternalPackages: ['unpdf'],
  images: {
    // Demo photos are bundled under /public; live listing photos are served from Supabase Storage.
    remotePatterns: supabaseUrl
      ? [{ protocol: 'https', hostname: supabaseUrl.hostname, pathname: '/storage/v1/object/public/**' }]
      : [],
    formats: ['image/avif', 'image/webp'],
    dangerouslyAllowSVG: false,
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
