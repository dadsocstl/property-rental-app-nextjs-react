'use server';

// Generated wrappers: each Server Action verifies the Supabase session and runs the lib/core function as
// that user (Row Level Security applies). Hand-written ones live in lib/actions/custom-*.js.
import * as core from '@/lib/core/data';
import { runAction } from '@/lib/server/action';
import { enrichSavedProperty } from '@/lib/property-data/enrich.js';
import { ensureManagedOrganization } from '@/lib/server/org-bootstrap';

export async function getProperties(...args) {
  return runAction(() => core.getProperties(...args), { access: 'public' });
}

export async function getRecentProperties(...args) {
  return runAction(() => core.getRecentProperties(...args), { access: 'public' });
}

export async function getFeaturedProperties(...args) {
  return runAction(() => core.getFeaturedProperties(...args), { access: 'public' });
}

export async function getPropertyById(...args) {
  return runAction(() => core.getPropertyById(...args), { access: 'public' });
}

export async function searchProperties(...args) {
  return runAction(() => core.searchProperties(...args), { access: 'public' });
}

export async function getPropertiesByOwner(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction((claims) => core.getPropertiesByOwner(claims.sub, ...args));
}

export async function addProperty(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction(async (claims) => {
    await ensureManagedOrganization(claims, (await core.getSessionUser())?.name);
    const id = await core.addProperty(claims.sub, ...args);
    const data = args[0] ?? {};
    try {
      await enrichSavedProperty(id, {
        ...(data.location ?? {}),
        type: data.type,
        beds: data.beds,
        baths: data.baths,
        square_feet: data.square_feet,
      });
    } catch (error) {
      console.warn('Property data enrichment skipped', error);
    }
    return id;
  });
}

export async function updateProperty(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction((claims) => core.updateProperty(claims.sub, ...args));
}

export async function deleteProperty(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction((claims) => core.deleteProperty(claims.sub, ...args));
}

export async function isBookmarked(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction((claims) => core.isBookmarked(claims.sub, ...args));
}

export async function toggleBookmark(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction((claims) => core.toggleBookmark(claims.sub, ...args));
}

export async function getBookmarkedProperties(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction((claims) => core.getBookmarkedProperties(claims.sub, ...args));
}

export async function addMessage(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction((claims) => core.addMessage(claims.sub, ...args));
}

export async function getMessages(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction((claims) => core.getMessages(claims.sub, ...args));
}

export async function getUnreadMessageCount(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction((claims) => core.getUnreadMessageCount(claims.sub, ...args));
}

export async function toggleMessageRead(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction((claims) => core.toggleMessageRead(claims.sub, ...args));
}

export async function deleteMessage(_userId, ...args) {
  // The caller's id comes from the verified session, never from the browser.
  return runAction((claims) => core.deleteMessage(claims.sub, ...args));
}
