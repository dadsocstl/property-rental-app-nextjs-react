import { getSiteUrl } from '@/lib/site';

// Static public routes. (Listing pages could be added from the live database later.)
export default function sitemap() {
  const base = getSiteUrl();
  const pages = [
    { path: '/', changeFrequency: 'daily', priority: 1 },
    { path: '/properties', changeFrequency: 'daily', priority: 0.8 },
    { path: '/off-market', changeFrequency: 'daily', priority: 0.7 },
    { path: '/sell', changeFrequency: 'monthly', priority: 0.6 },
    { path: '/off-market/licensing', changeFrequency: 'yearly', priority: 0.3 },
    { path: '/terms', changeFrequency: 'yearly', priority: 0.3 },
    { path: '/privacy', changeFrequency: 'yearly', priority: 0.3 },
    { path: '/cost-data-sources', changeFrequency: 'monthly', priority: 0.4 },
  ];
  return pages.map(({ path, changeFrequency, priority }) => ({
    url: `${base}${path}`,
    changeFrequency,
    priority,
  }));
}
