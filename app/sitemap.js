import { getSiteUrl } from '@/lib/site';

// Static public routes. (Listing pages could be added from the live database later.)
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
