import { publicErrorMessage } from '@/lib/server/errors';
import { isDatabaseConfigured, sql, withEngine } from '@/lib/server/pg';
import { clientIp, rateLimit } from '@/lib/server/route-guard';
import { absoluteUrl } from '@/lib/site';
import { json } from '@/lib/workflows/http';
import { sendMessage } from '@/lib/workflows/notify';

export const dynamic = 'force-dynamic';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Website / listing inquiry: { property_id, name, email, message? }. Creates a CRM lead in the listing's
 * organization (as the workflow engine), notifies its managers, and emails the prospect a link to the
 * self-serve prescreen and tour booking. Rate-limited per IP; nothing about the prospect beyond name, email
 * and their message is collected here.
 */
export async function POST(request) {
  if (!isDatabaseConfigured()) return json({ error: 'Inquiries need the live database' }, 503);
  const limited = await rateLimit(`inquiry:${clientIp(request)}`, { max: 5, windowSeconds: 3600 });
  if (limited) return limited;
  const b = await request.json().catch(() => ({}));
  const name = String(b.name ?? '').trim().slice(0, 120);
  const email = String(b.email ?? '').trim().slice(0, 320);
  if (!name || !EMAIL.test(email)) return json({ error: 'Name and a valid email are required' }, 400);
  try {
    const result = await withEngine(async () => {
      const property = await sql.one("SELECT id, org_id, name, owner FROM public.properties WHERE id = ?::uuid AND listing_status = 'published'", [b.property_id]);
      if (!property) throw new Error('That listing is not available');
      const [first, ...rest] = name.split(' ');
      const lead = await sql.one(
        `INSERT INTO public.crm_leads (org_id, first_name, last_name, email, source, stage, notes, last_contacted_at)
         VALUES (?, ?, ?, ?, 'website', 'new', ?, now()) RETURNING id`,
        [property.org_id, first.slice(0, 100), (rest.join(' ') || '-').slice(0, 100), email, `Inquiry about ${property.name}: ${String(b.message ?? '').slice(0, 1500)}`]
      );
      await sql.run(`INSERT INTO public.crm_activities (lead_id, kind, body) VALUES (?, 'inquiry', ?)`, [lead.id, String(b.message ?? 'Website inquiry').slice(0, 2000)]);
      await sql.run(
        `INSERT INTO public.notifications (org_id, user_id, kind, title, body, link, dedupe_key) VALUES (?, ?, 'lead', 'New inquiry', ?, '/admin/crm', ?)
         ON CONFLICT (dedupe_key) DO NOTHING`,
        [property.org_id, property.owner, `${name} asked about ${property.name}.`, `lead:${lead.id}`]
      );
      return { property, leadId: lead.id };
    });
    const link = absoluteUrl(`/prescreen?property=${result.property.id}`);
    await sendMessage(withEngine, {
      orgId: result.property.org_id, propertyId: result.property.id, leadId: result.leadId, recipientKind: 'lead', channel: 'email', to: email,
      subject: `Thanks for your interest in ${result.property.name}`,
      body: `Hi ${name.split(' ')[0]},\n\nThanks for reaching out about ${result.property.name}. You can see the published rental criteria, check availability in about two minutes, and book a tour here:\n${link}\n\nOur criteria are the same for every applicant. Reply to this email with any questions.\n\nTimeless Carat Properties`,
      purpose: 'inquiry_reply',
    });
    return json({ ok: true, prescreen_link: link });
  } catch (error) {
    return json({ error: publicErrorMessage(error) }, 400);
  }
}
