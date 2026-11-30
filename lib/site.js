export const SITE_NAME = 'Timeless Carat Properties';

const normalize = (value) => {
  const trimmed = value.trim().replace(/\/+$/, '');
  return /^https?:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
};

/** Public base URL of the deployment, without a trailing slash. Falls back to Vercel's URL, then localhost. */
export function getSiteUrl() {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_DOMAIN;
  if (explicit) return normalize(explicit);
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercel) return `https://${vercel}`;
  return 'http://localhost:3000';
}

/** Absolute URL for a path, preferring the configured site URL and falling back to the current origin in the browser. */
export function absoluteUrl(path = '/') {
  const configured = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_DOMAIN;
  const base = configured
    ? normalize(configured)
    : typeof window !== 'undefined'
      ? window.location.origin
      : getSiteUrl();
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}
