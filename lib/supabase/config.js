// Public Supabase settings. The publishable (or legacy anon) key is safe in the browser: every table is
// protected by Row Level Security. Never put a secret / service-role key in a NEXT_PUBLIC_ variable.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const isSupabaseConfigured = () => Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

export const PROPERTY_IMAGES_BUCKET = 'property-images';

export const DOCUMENTS_BUCKET = 'documents';
