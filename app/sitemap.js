import { getSiteUrl } from '@/lib/site';

// Static public routes. (Listing pages could be added from the live database later.)
export default function sitemap() {
  const base = getSiteUrl();
  return ['/', '/properties', '/terms', '/privacy'].map((path) => ({
    url: `${base}${path}`,
    changeFrequency: 'daily',
    priority: path === '/' ? 1 : path === '/properties' ? 0.8 : 0.3,
  }));
}
