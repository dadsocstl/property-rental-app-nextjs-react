import { randomUUID } from 'node:crypto';
import { DEMO_DATA } from '@/lib/dev';
import { publicErrorMessage } from '@/lib/server/errors';
import { isDatabaseConfigured, isDeniedError, logDenied, withUser } from '@/lib/server/pg';
import { preferredOrgId } from '@/lib/server/org';
import { rateLimit } from '@/lib/server/route-guard';
import { createSupabaseServerClient, getVerifiedClaims } from '@/lib/supabase/server';
import { json } from '@/lib/workflows/http';
import { fileTenantMaintenance } from '@/lib/workflows/intake';

export const dynamic = 'force-dynamic';

// In-app maintenance intake with photos (multipart: title, description, priority, photos[] up to 3 images,
// 5 MB each). Files the ticket as the signed-in tenant, stores photos in the private maintenance-photos
// bucket under "<user>/<ticket>/", and hands them to vision triage in memory. Returns safety instructions
// immediately when the description matches a life-safety hazard.

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic']);
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic' };

export async function POST(request) {
  if (DEMO_DATA || !isDatabaseConfigured()) return json({ error: 'Photo intake needs the live database' }, 503);
  const claims = await getVerifiedClaims();
  if (!claims) return json({ error: 'Sign in first' }, 401);
  const limited = await rateLimit(`maintenance-intake:${claims.sub}`, { max: 10, windowSeconds: 3600 });
  if (limited) return limited;

  const form = await request.formData().catch(() => null);
  if (!form) return json({ error: 'Send the form as multipart/form-data' }, 400);
  const title = String(form.get('title') ?? '').trim();
  const description = String(form.get('description') ?? '').trim();
  const priority = String(form.get('priority') ?? 'normal');
  if (!title) return json({ error: 'Describe the problem in a short title' }, 400);
  const files = form.getAll('photos').filter((f) => typeof f === 'object' && f.size > 0).slice(0, 3);
  const images = [];
  for (const file of files) {
    if (!IMAGE_TYPES.has(file.type)) return json({ error: 'Photos must be JPEG, PNG, WebP or HEIC' }, 400);
    if (file.size > 5 * 1024 * 1024) return json({ error: 'Each photo must be 5 MB or smaller' }, 400);
    images.push({ file, mimeType: file.type, buffer: Buffer.from(await file.arrayBuffer()) });
  }
  try {
    const result = await withUser(
      claims,
      () =>
        fileTenantMaintenance({
          title, description, priority, source: 'app',
          // Vision models accept JPEG/PNG/WebP; HEIC photos are stored but not sent to the model.
          images: images.filter((i) => i.mimeType !== 'image/heic').map((i) => ({ mimeType: i.mimeType, base64: i.buffer.toString('base64') })),
        }),
      { orgId: await preferredOrgId() }
    );
    const supabase = await createSupabaseServerClient();
    const stored = [];
    for (const image of images) {
      const path = `${claims.sub}/${result.workOrderId}/${randomUUID()}.${EXT[image.mimeType]}`;
      const { error } = await supabase.storage.from('maintenance-photos').upload(path, image.buffer, { contentType: image.mimeType, upsert: false });
      if (error) console.error('maintenance photo upload failed', error.message);
      else stored.push(path);
    }
    return json({
      ok: true,
      ticket_id: result.workOrderId,
      photos: stored.length,
      emergency: result.safety.emergency,
      instructions: result.safety.instructions,
    });
  } catch (error) {
    if (isDeniedError(error)) await logDenied(claims, 'automation:maintenance', error);
    return json({ error: publicErrorMessage(error) }, isDeniedError(error) ? 403 : 400);
  }
}
