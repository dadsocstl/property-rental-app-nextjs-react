// Data access for components. Demo mode runs lib/core against the in-browser SQLite database; live mode
// calls the same lib/core functions as Server Actions (lib/actions) against Supabase Postgres with RLS.
// A new lib/core function needs a wrapper in lib/actions and an entry here.
import * as generated from '@/lib/actions/data';
import * as custom from '@/lib/actions/custom-data';
import * as core from '@/lib/core/data';
import { DEMO_DATA } from '@/lib/dev';
import { unwrap } from '@/lib/remote';

const remote = { ...generated, ...custom };
const live = (name) => (...args) => unwrap(remote[name](...args));
const pick = (name) => (DEMO_DATA ? core[name] : live(name));

export const getSessionUser = pick('getSessionUser');
/** Demo mode only: live accounts sign in with Supabase Auth and pay through Stripe (see app/api/stripe). */
export const signIn = (...args) => {
  if (!DEMO_DATA) throw new Error('signIn is only available in demo mode');
  return core.signIn(...args);
};
export const updateProfile = pick('updateProfile');
/** Demo mode only: live accounts sign in with Supabase Auth and pay through Stripe (see app/api/stripe). */
export const signOut = (...args) => {
  if (!DEMO_DATA) throw new Error('signOut is only available in demo mode');
  return core.signOut(...args);
};
export const getProperties = pick('getProperties');
export const getRecentProperties = pick('getRecentProperties');
export const getFeaturedProperties = pick('getFeaturedProperties');
export const getPropertyById = pick('getPropertyById');
export const searchProperties = pick('searchProperties');
export const getPropertiesByOwner = pick('getPropertiesByOwner');
export const addProperty = pick('addProperty');
export const updateProperty = pick('updateProperty');
export const deleteProperty = pick('deleteProperty');
export const isBookmarked = pick('isBookmarked');
export const toggleBookmark = pick('toggleBookmark');
export const getBookmarkedProperties = pick('getBookmarkedProperties');
export const addMessage = pick('addMessage');
export const getMessages = pick('getMessages');
export const getUnreadMessageCount = pick('getUnreadMessageCount');
export const toggleMessageRead = pick('toggleMessageRead');
export const deleteMessage = pick('deleteMessage');

/**
 * Live listings keep photos in the Supabase Storage bucket `property-images` (under the owner's own folder,
 * which the storage policies enforce) instead of as data: URLs in the database row.
 */
async function uploadListingImages(userId, images) {
  const { requireSupabaseBrowserClient } = await import('@/lib/supabase/client');
  const { PROPERTY_IMAGES_BUCKET } = await import('@/lib/supabase/config');
  const supabase = requireSupabaseBrowserClient();
  return Promise.all(
    images.map(async (image) => {
      if (!String(image).startsWith('data:')) return image;
      const blob = await (await fetch(image)).blob();
      const path = `${userId}/${crypto.randomUUID()}.jpg`;
      const { error } = await supabase.storage.from(PROPERTY_IMAGES_BUCKET).upload(path, blob, {
        contentType: blob.type || 'image/jpeg',
        cacheControl: '31536000',
      });
      if (error) throw new Error(`Could not upload a photo: ${error.message}`);
      return supabase.storage.from(PROPERTY_IMAGES_BUCKET).getPublicUrl(path).data.publicUrl;
    })
  );
}

export async function addPropertyWithImages(userId, property) {
  if (DEMO_DATA) return addProperty(userId, property);
  return addProperty(userId, { ...property, images: await uploadListingImages(userId, property.images ?? []) });
}
