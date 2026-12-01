import { getSiteUrl } from '@/lib/site';

export default function robots() {
  const base = getSiteUrl();
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/api', '/renter', '/contractor', '/profile', '/messages', '/apply', '/applications'] }],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
