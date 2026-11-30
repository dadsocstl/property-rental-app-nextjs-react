import { getSiteUrl } from '@/lib/site';

// Listings live in each visitor's browser database, so only the public, static routes can be listed here.
export default function sitemap() {
  const base = getSiteUrl();
  const pages = [
    { path: '/', changeFrequency: 'daily', priority: 1 },
    { path: '/properties', changeFrequency: 'daily', priority: 0.8 },
    { path: '/terms', changeFrequency: 'yearly', priority: 0.3 },
    { path: '/privacy', changeFrequency: 'yearly', priority: 0.3 },
  ];
  return pages.map(({ path, changeFrequency, priority }) => ({
    url: `${base}${path}`,
    changeFrequency,
    priority,
  }));
}
