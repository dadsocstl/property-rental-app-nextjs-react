import { getSiteUrl } from '@/lib/site';

// Listings live in each visitor's browser database, so only the public, static routes can be listed here.
export default function sitemap() {
  const base = getSiteUrl();
  return ['/', '/properties'].map((path) => ({
    url: `${base}${path}`,
    changeFrequency: 'daily',
    priority: path === '/' ? 1 : 0.8,
  }));
}
