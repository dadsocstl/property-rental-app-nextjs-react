import { getSiteUrl } from '@/lib/site';

export default function robots() {
  const base = getSiteUrl();
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/api', '/renter', '/profile', '/messages', '/apply'] }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
