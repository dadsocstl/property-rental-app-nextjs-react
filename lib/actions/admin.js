'use server';

// Generated wrappers: each Server Action verifies the Supabase session and runs the lib/core function as
// that user (Row Level Security applies). Hand-written ones live in lib/actions/custom-*.js.
import * as core from '@/lib/core/admin';
import { elevated } from '@/lib/db';
import { runAction } from '@/lib/server/action';
import { enrichSavedProperty } from '@/lib/property-data/enrich.js';
import { sql } from '@/lib/server/pg';

export async function getOverview(...args) {
  return runAction(() => core.getOverview(...args));
}

export async function getLandlords(...args) {
  return runAction(() => core.getLandlords(...args));
}

// Team access is per organization in live mode: these read and write memberships (RLS: admins of the
// current organization only), not a global role.
export async function getUsers() {
  return runAction(async () => {
    await core.requireAdmin();
    return sql.query(
      `SELECT u.id, u.username, u.email, m.role, m.created_at, m.property_ids,
         (SELECT COUNT(*) FROM public.properties p WHERE p.owner = u.id AND p.org_id = m.org_id) AS listing_count
       FROM public.memberships m JOIN public.profiles u ON u.id = m.user_id
       WHERE m.org_id = (SELECT private.current_org_id())
       ORDER BY CASE m.role WHEN 'admin' THEN 0 WHEN 'landlord' THEN 1 ELSE 2 END, lower(u.username)`
    );
  });
}

const MEMBER_ROLES = ['admin', 'landlord', 'tenant'];

async function changeRole(userId, role) {
  const me = await core.requireAdmin();
  // "Remove admin" in the console keeps the person as a landlord of their own properties.
  const nextRole = role === 'user' ? 'landlord' : core.oneOf(role, MEMBER_ROLES, 'Role');
  const target = await sql.one(
    `SELECT u.username, m.role FROM public.memberships m JOIN public.profiles u ON u.id = m.user_id
     WHERE m.org_id = (SELECT private.current_org_id()) AND m.user_id = ?`,
    [userId]
  );
  if (!target) throw new Error('Only administrators of this organization can change roles');
  if (target.role === nextRole) return { message: `${target.username} already has that role` };
  if (target.role === 'admin') {
    if (userId === me) throw new Error('You cannot remove your own admin access');
    const { count } = await sql.one(
      "SELECT COUNT(*) AS count FROM public.memberships WHERE org_id = (SELECT private.current_org_id()) AND role = 'admin'"
    );
    if (count <= 1) throw new Error('At least one administrator is required');
  }
  await sql.run('UPDATE public.memberships SET role = ? WHERE org_id = (SELECT private.current_org_id()) AND user_id = ?', [
    nextRole,
    userId,
  ]);
  return { message: `${target.username} is now ${nextRole === 'admin' ? 'an administrator' : `a ${nextRole}`}` };
}

export async function setUserRole(userId, role) {
  return runAction(() => changeRole(String(userId ?? ''), String(role ?? '')));
}

/** Adds an existing account (by email) to the current organization. */
export async function addMember(email, role = 'landlord') {
  return runAction(async () => {
    await core.requireAdmin();
    const nextRole = core.oneOf(String(role), ['admin', 'landlord'], 'Role');
    const address = String(email ?? '').trim().toLowerCase();
    // Profiles outside the organization are not visible to the admin through RLS, so the lookup by exact
    // email runs with server privileges and returns only the id.
    const target = await elevated(() => sql.one('SELECT id, username FROM public.profiles WHERE lower(email) = ?', [address]));
    if (!target) throw new Error('No account with that email has signed in yet');
    const inserted = await sql.run(
      `INSERT INTO public.memberships (org_id, user_id, role) VALUES ((SELECT private.current_org_id()), ?, ?)
       ON CONFLICT (org_id, user_id) DO NOTHING`,
      [target.id, nextRole]
    );
    if (!inserted) return changeRole(target.id, nextRole);
    return { message: `${target.username} added as ${nextRole === 'admin' ? 'an administrator' : 'a landlord'}` };
  });
}


export async function getUnits(...args) {
  return runAction(() => core.getUnits(...args));
}

export async function getListingsForUnits(...args) {
  return runAction(() => core.getListingsForUnits(...args));
}

export async function addUnit(...args) {
  return runAction(async () => {
    const result = await core.addUnit(...args);
    const values = args[0] ?? {};
    if (values.propertyId) {
      try {
        const property = await sql.one(
          'SELECT street, city, state, zipcode, type, beds, baths, square_feet FROM public.properties WHERE id = ?',
          [values.propertyId]
        );
        if (property) {
          await enrichSavedProperty(values.propertyId, {
            street: property.street,
            city: property.city,
            state: property.state,
            zipcode: property.zipcode,
            type: property.type,
            beds: values.bedrooms ?? property.beds,
            baths: values.bathrooms ?? property.baths,
            square_feet: values.sqft ?? property.square_feet,
          });
        }
      } catch (error) {
        console.warn('Property data enrichment skipped', error);
      }
    }
    return result;
  });
}

export async function setUnitStatus(...args) {
  return runAction(() => core.setUnitStatus(...args));
}

export async function updateUnit(...args) {
  return runAction(() => core.updateUnit(...args));
}

export async function deleteUnit(...args) {
  return runAction(() => core.deleteUnit(...args));
}

export async function getPortfolio(...args) {
  return runAction(() => core.getPortfolio(...args));
}

export async function getPropertyDetail(...args) {
  return runAction(() => core.getPropertyDetail(...args));
}

export async function getVacancies(...args) {
  return runAction(() => core.getVacancies(...args));
}

export async function setListingStatus(...args) {
  return runAction(() => core.setListingStatus(...args));
}

export async function setListingFeatured(...args) {
  return runAction(() => core.setListingFeatured(...args));
}

export async function removeProperty(...args) {
  return runAction(() => core.removeProperty(...args));
}

export async function getTenants(...args) {
  return runAction(() => core.getTenants(...args));
}

export async function addTenant(...args) {
  return runAction(() => core.addTenant(...args));
}

export async function updateTenant(...args) {
  return runAction(() => core.updateTenant(...args));
}

export async function deleteTenant(...args) {
  return runAction(() => core.deleteTenant(...args));
}

export async function getLeases(...args) {
  return runAction(() => core.getLeases(...args));
}

export async function createLease(...args) {
  return runAction(() => core.createLease(...args));
}

export async function endLease(...args) {
  return runAction(() => core.endLease(...args));
}

export async function updateLease(...args) {
  return runAction(() => core.updateLease(...args));
}

export async function deleteLease(...args) {
  return runAction(() => core.deleteLease(...args));
}

export async function getCharges(...args) {
  return runAction(() => core.getCharges(...args));
}

export async function getChargePayments(...args) {
  return runAction(() => core.getChargePayments(...args));
}

export async function generateCharges(...args) {
  return runAction(() => core.generateCharges(...args));
}

export async function recordPayment(...args) {
  return runAction(() => core.recordPayment(...args));
}

export async function deletePayment(...args) {
  return runAction(() => core.deletePayment(...args));
}

export async function setChargeWaived(...args) {
  return runAction(() => core.setChargeWaived(...args));
}

export async function getVendors(...args) {
  return runAction(() => core.getVendors(...args));
}

export async function addVendor(...args) {
  return runAction(() => core.addVendor(...args));
}

export async function updateVendor(...args) {
  return runAction(() => core.updateVendor(...args));
}

export async function deleteVendor(...args) {
  return runAction(() => core.deleteVendor(...args));
}

export async function getWorkOrders(...args) {
  return runAction(() => core.getWorkOrders(...args));
}

export async function addWorkOrder(...args) {
  return runAction(() => core.addWorkOrder(...args));
}

export async function updateWorkOrder(...args) {
  return runAction(() => core.updateWorkOrder(...args));
}

export async function deleteWorkOrder(...args) {
  return runAction(() => core.deleteWorkOrder(...args));
}

export async function getWorkOrderEvents(...args) {
  return runAction(() => core.getWorkOrderEvents(...args));
}

export async function addWorkOrderComment(...args) {
  return runAction(() => core.addWorkOrderComment(...args));
}

export async function getApplications(...args) {
  return runAction(() => core.getApplications(...args));
}

export async function addApplication(...args) {
  return runAction(() => core.addApplication(...args));
}

export async function setApplicationStatus(...args) {
  return runAction(() => core.setApplicationStatus(...args));
}

export async function decideApplication(...args) {
  return runAction(() => core.decideApplication(...args));
}

export async function convertApplication(...args) {
  return runAction(() => core.convertApplication(...args));
}
