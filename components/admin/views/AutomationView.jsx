'use client';

import { EmptyRow, PageHeader, QueryState, StatusBadge, TableShell, Td, Th, humanize } from '@/components/admin/primitives';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useState } from 'react';
import { toast } from 'react-toastify';
import useSWR from 'swr';

const fetcher = async (url) => {
  const response = await fetch(url, { cache: 'no-store' });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'Could not load automation data');
  return body;
};

async function send(url, { method = 'POST', body, form } = {}) {
  const response = await fetch(url, {
    method,
    headers: form ? undefined : { 'Content-Type': 'application/json' },
    body: form ?? JSON.stringify(body ?? {}),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error ?? 'Request failed');
  return json;
}

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');

const WORKFLOWS = [
  { key: 'maintenance_triage', title: 'Maintenance triage', blurb: 'Safety check, photo triage, DIY steps or dispatch to the on-call contractor.' },
  { key: 'post_call', title: 'Voice & chat follow-up', blurb: 'ElevenLabs post-call analysis files missed tickets and flags frustrated callers.' },
  { key: 'rent_reminder', title: 'Rent collection', blurb: 'Daily 9:00 AM ledger check; friendly reminders, formal notices to the review queue.' },
  { key: 'applicant_prescreen', title: 'Applicant prescreen', blurb: 'Published criteria applied identically; qualified applicants book tours.' },
  { key: 'document_ingest', title: 'Lease & FAQ knowledge', blurb: 'Leases and building rules indexed for cited answers.' },
];

const STATUS_FOR_BADGE = { succeeded: 'completed', failed: 'overdue', queued: 'open', running: 'in_progress', cancelled: 'cancelled' };

function Section({ id, title, description, children }) {
  return (
    <section aria-labelledby={id} className='flex flex-col gap-4'>
      <div className='flex flex-col gap-1'>
        <h2 id={id} className='text-xl font-semibold'>
          {title}
        </h2>
        {description && <p className='text-sm text-muted-foreground'>{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Readiness({ configured }) {
  const items = [
    ['AI model', configured.ai, configured.ai ? `${configured.ai_provider} · ${configured.ai_model}` : 'rule-based fallbacks only'],
    ['Embeddings (lease answers)', configured.embeddings],
    ['ElevenLabs agent', configured.elevenlabs_agent],
    ['ElevenLabs post-call webhook', configured.elevenlabs_webhook],
    ['Email (Resend)', configured.email],
    ['SMS (Twilio)', configured.sms],
    ['Inbound SMS', configured.twilio_inbound],
    ['Voice alerts', configured.voice],
    ['Teams alerts', configured.teams],
    ['Database webhooks', configured.database_webhooks],
    ['Vercel cron', configured.vercel_cron],
  ];
  return (
    <ul className='grid gap-2 sm:grid-cols-2 lg:grid-cols-3'>
      {items.map(([label, ok, note]) => (
        <li key={label} className='flex items-start gap-2 rounded-lg border border-border/60 bg-card/40 px-3 py-2 text-sm'>
          <span aria-hidden='true' className={ok ? 'text-primary' : 'text-muted-foreground'}>
            {ok ? '●' : '○'}
          </span>
          <span>
            <span className='font-medium'>{label}</span>
            <span className='block text-xs text-muted-foreground'>{note ?? (ok ? 'Configured' : 'Not configured')}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function WorkflowCards({ stats }) {
  const by = (key) => Object.fromEntries((stats ?? []).filter((s) => s.workflow === key).map((s) => [s.status, s.n]));
  return (
    <ul className='grid gap-3 md:grid-cols-2 xl:grid-cols-3'>
      {WORKFLOWS.map((w) => {
        const s = by(w.key);
        return (
          <li key={w.key} className='flex flex-col gap-2 rounded-xl border border-border/70 bg-card/40 p-4'>
            <h3 className='font-semibold'>{w.title}</h3>
            <p className='text-sm text-muted-foreground'>{w.blurb}</p>
            <p className='text-xs text-muted-foreground'>
              Last 7 days: {s.succeeded ?? 0} done · {s.failed ?? 0} failed · {(s.queued ?? 0) + (s.running ?? 0)} in progress
            </p>
          </li>
        );
      })}
    </ul>
  );
}

function ReviewItem({ item, onDone }) {
  const [subject, setSubject] = useState(item.draft_subject ?? '');
  const [body, setBody] = useState(item.draft_body ?? '');
  const [pending, setPending] = useState(false);
  const decide = async (action) => {
    setPending(true);
    try {
      await send(`/api/automation/reviews/${item.id}`, {
        body: {
          action,
          subject: subject !== (item.draft_subject ?? '') ? subject : null,
          body: body !== (item.draft_body ?? '') ? body : null,
        },
      });
      toast.success(action === 'approve' ? 'Approved and sending' : 'Rejected');
      onDone();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setPending(false);
    }
  };
  const tenant = [item.first_name, item.last_name].filter(Boolean).join(' ');
  return (
    <li className='flex flex-col gap-3 rounded-xl border border-border/70 bg-card/40 p-4'>
      <div className='flex flex-wrap items-center gap-2'>
        <StatusBadge status={item.priority} />
        <span className='text-xs uppercase tracking-wider text-muted-foreground'>{humanize(item.kind)}</span>
        <span className='text-xs text-muted-foreground'>{when(item.created_at)}</span>
      </div>
      <div>
        <p className='font-medium'>{item.title}</p>
        <p className='text-sm text-muted-foreground'>
          {item.reason}
          {tenant ? ` · ${tenant}` : ''}
        </p>
        {item.context?.question && <p className='mt-1 text-sm'>Question: “{item.context.question}”</p>}
      </div>
      {item.channel !== 'none' && (
        <div className='flex flex-col gap-2'>
          <label className='flex flex-col gap-1 text-sm'>
            <span>Subject</span>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} className='h-9 rounded-md border border-input bg-background px-3 text-sm' />
          </label>
          <label className='flex flex-col gap-1 text-sm'>
            <span>Message ({humanize(item.channel)})</span>
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={6} maxLength={5000} />
          </label>
        </div>
      )}
      <div className='flex flex-wrap gap-2'>
        <Button size='sm' disabled={pending} onClick={() => decide('approve')}>
          {item.channel === 'none' ? 'Mark reviewed' : 'Approve & send'}
        </Button>
        <Button size='sm' variant='outline' disabled={pending} onClick={() => decide('reject')}>
          Reject
        </Button>
      </div>
    </li>
  );
}

function SlotForm({ properties, onDone }) {
  const [propertyId, setPropertyId] = useState(properties?.[0]?.id ?? '');
  const [start, setStart] = useState('');
  const [count, setCount] = useState(4);
  const [pending, setPending] = useState(false);
  return (
    <form
      className='flex flex-wrap items-end gap-2'
      onSubmit={async (event) => {
        event.preventDefault();
        setPending(true);
        try {
          const r = await send('/api/automation/showings', { body: { property_id: propertyId, starts_at: new Date(start).toISOString(), duration_minutes: 30, count } });
          toast.success(`${r.created} tour slot(s) added`);
          onDone();
        } catch (error) {
          toast.error(error.message);
        } finally {
          setPending(false);
        }
      }}
    >
      <label className='flex flex-col gap-1 text-sm'>
        <span>Property</span>
        <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className='h-9 rounded-md border border-input bg-background px-2 text-sm'>
          {(properties ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className='flex flex-col gap-1 text-sm'>
        <span>First slot</span>
        <input type='datetime-local' required value={start} onChange={(e) => setStart(e.target.value)} className='h-9 rounded-md border border-input bg-background px-2 text-sm' />
      </label>
      <label className='flex flex-col gap-1 text-sm'>
        <span>30-min slots</span>
        <input type='number' min={1} max={8} value={count} onChange={(e) => setCount(Number(e.target.value))} className='h-9 w-20 rounded-md border border-input bg-background px-2 text-sm' />
      </label>
      <Button type='submit' size='sm' disabled={pending || !propertyId || !start}>
        Add tour slots
      </Button>
    </form>
  );
}

function IngestForm({ properties, onDone }) {
  const [pending, setPending] = useState(false);
  return (
    <form
      className='grid gap-2 md:grid-cols-2'
      onSubmit={async (event) => {
        event.preventDefault();
        setPending(true);
        try {
          const r = await send('/api/automation/ingest', { form: new FormData(event.currentTarget) });
          toast.success(`Indexed ${r.chunks} passages`);
          event.currentTarget?.reset?.();
          onDone();
        } catch (error) {
          toast.error(error.message);
        } finally {
          setPending(false);
        }
      }}
    >
      <label className='flex flex-col gap-1 text-sm'>
        <span>Title (cited in answers)</span>
        <input name='title' maxLength={200} placeholder='House rules 2026' className='h-9 rounded-md border border-input bg-background px-3 text-sm' />
      </label>
      <label className='flex flex-col gap-1 text-sm'>
        <span>Kind</span>
        <select name='source_kind' defaultValue='building_rules' className='h-9 rounded-md border border-input bg-background px-2 text-sm'>
          <option value='building_rules'>Building rules</option>
          <option value='faq'>FAQ</option>
          <option value='policy'>Policy</option>
          <option value='lease'>Lease (needs a lease id)</option>
        </select>
      </label>
      <label className='flex flex-col gap-1 text-sm'>
        <span>Property (blank = whole organization, admins only)</span>
        <select name='property_id' defaultValue='' className='h-9 rounded-md border border-input bg-background px-2 text-sm'>
          <option value=''>All properties</option>
          {(properties ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className='flex flex-col gap-1 text-sm'>
        <span>Lease id (only for a tenant&apos;s own lease)</span>
        <input name='lease_id' inputMode='numeric' className='h-9 rounded-md border border-input bg-background px-3 text-sm' />
      </label>
      <label className='flex flex-col gap-1 text-sm md:col-span-2'>
        <span>File (PDF, DOCX, TXT, MD) or paste text below</span>
        <input type='file' name='file' accept='.pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown' className='text-sm' />
      </label>
      <Textarea name='text' rows={4} placeholder='Or paste the text here' className='md:col-span-2' />
      <label className='flex items-center gap-2 text-sm'>
        <input type='checkbox' name='replace' value='true' /> Replace an earlier version with the same title
      </label>
      <div>
        <Button type='submit' size='sm' disabled={pending}>
          {pending ? 'Indexing…' : 'Index for the assistant'}
        </Button>
      </div>
    </form>
  );
}

function SettingsForm({ settings, onDone }) {
  const s = settings ?? {};
  const [pending, setPending] = useState(false);
  return (
    <form
      className='grid gap-3 md:grid-cols-2'
      onSubmit={async (event) => {
        event.preventDefault();
        const f = new FormData(event.currentTarget);
        setPending(true);
        try {
          await send('/api/automation/settings', {
            body: {
              timezone: f.get('timezone'),
              formal_notice_auto_send: f.get('formal_notice_auto_send') === 'on',
              quiet_hours_start: f.get('quiet_hours_start'),
              quiet_hours_end: f.get('quiet_hours_end'),
              sms_enabled: f.get('sms_enabled') === 'on',
              email_enabled: f.get('email_enabled') === 'on',
              voice_alerts_enabled: f.get('voice_alerts_enabled') === 'on',
              teams_alerts: f.get('teams_alerts') === 'on',
              count_all_lawful_income: f.get('count_all_lawful_income') === 'on',
              pm_alert_email: f.get('pm_alert_email'),
              pm_alert_phone: f.get('pm_alert_phone'),
              gas_utility_phone: f.get('gas_utility_phone'),
              reminder_days: f.get('reminder_days'),
              formal_days: f.get('formal_days'),
            },
          });
          toast.success('Settings saved');
          onDone();
        } catch (error) {
          toast.error(error.message);
        } finally {
          setPending(false);
        }
      }}
    >
      {[
        ['timezone', 'Time zone', s.timezone ?? 'America/Chicago'],
        ['quiet_hours_start', 'Quiet hours start (no SMS/calls)', String(s.quiet_hours_start ?? '21:00').slice(0, 5)],
        ['quiet_hours_end', 'Quiet hours end', String(s.quiet_hours_end ?? '08:00').slice(0, 5)],
        ['reminder_days', 'Friendly reminder on days late', (s.reminder_days ?? [1, 3]).join(', ')],
        ['formal_days', 'Formal notice on days late', (s.formal_days ?? [5, 10]).join(', ')],
        ['pm_alert_email', 'Emergency alert email', s.pm_alert_email ?? ''],
        ['pm_alert_phone', 'Emergency alert phone (+1…)', s.pm_alert_phone ?? ''],
        ['gas_utility_phone', 'Gas utility emergency number', s.gas_utility_phone ?? ''],
      ].map(([name, label, value]) => (
        <label key={name} className='flex flex-col gap-1 text-sm'>
          <span>{label}</span>
          <input name={name} defaultValue={value} className='h-9 rounded-md border border-input bg-background px-3 text-sm' />
        </label>
      ))}
      {[
        ['formal_notice_auto_send', 'Send formal notices without approval', s.formal_notice_auto_send ?? false],
        ['email_enabled', 'Email enabled', s.email_enabled ?? true],
        ['sms_enabled', 'SMS enabled (only to tenants who opted in)', s.sms_enabled ?? true],
        ['voice_alerts_enabled', 'ElevenLabs voice call for emergencies', s.voice_alerts_enabled ?? false],
        ['teams_alerts', 'Post emergencies to Microsoft Teams', s.teams_alerts ?? false],
        ['count_all_lawful_income', 'Count vouchers and all lawful income (source-of-income protection)', s.count_all_lawful_income ?? true],
      ].map(([name, label, checked]) => (
        <label key={name} className='flex items-center gap-2 text-sm'>
          <input type='checkbox' name={name} defaultChecked={checked} /> {label}
        </label>
      ))}
      <div className='md:col-span-2'>
        <Button type='submit' size='sm' disabled={pending}>
          Save settings
        </Button>
      </div>
    </form>
  );
}

export default function AutomationView() {
  const { data, error, isLoading, mutate } = useSWR('/api/automation/dashboard', fetcher, { refreshInterval: 30000 });
  const refresh = () => mutate();
  return (
    <div className='flex flex-col gap-10'>
      <PageHeader
        title='Automation'
        description='AI workflows for maintenance, tenant questions, rent follow-up and prescreening. Drafted notices wait here for your approval.'
      >
        <Button size='sm' variant='outline' onClick={refresh}>
          Refresh
        </Button>
      </PageHeader>
      <QueryState error={error} isLoading={isLoading} onRetry={refresh}>
        {data && (
          <>
            <Section id='automation-status' title='Workflow status'>
              <WorkflowCards stats={data.stats} />
              <Readiness configured={data.configured} />
            </Section>

            <Section
              id='automation-review'
              title={`Review queue (${data.reviews.length})`}
              description='Formal rent notices, questions the assistant could not answer confidently, low-confidence triage and follow-ups. Edit the draft, then approve or reject.'
            >
              {data.reviews.length === 0 ? (
                <p className='rounded-xl border border-dashed border-border/70 p-8 text-center text-muted-foreground'>Nothing waiting for review.</p>
              ) : (
                <ul className='grid gap-3 lg:grid-cols-2'>
                  {data.reviews.map((item) => (
                    <ReviewItem key={item.id} item={item} onDone={refresh} />
                  ))}
                </ul>
              )}
            </Section>

            <Section id='automation-runs' title='Recent workflow runs'>
              <TableShell label='Recent workflow runs'>
                <thead>
                  <tr>
                    <Th>Workflow</Th>
                    <Th>Trigger</Th>
                    <Th>Subject</Th>
                    <Th>Status</Th>
                    <Th>Result</Th>
                    <Th>Started</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.runs.length === 0 && <EmptyRow colSpan={6}>No runs yet.</EmptyRow>}
                  {data.runs.map((r) => (
                    <tr key={r.id} className='hover:bg-secondary/20'>
                      <Td className='font-medium'>{humanize(r.workflow)}</Td>
                      <Td>{humanize(r.trigger)}</Td>
                      <Td>{r.subject_table ? `${humanize(r.subject_table)} #${r.subject_id}` : '—'}</Td>
                      <Td>
                        <StatusBadge status={STATUS_FOR_BADGE[r.status] ?? r.status} />
                        {r.attempts > 1 && <span className='ml-2 text-xs text-muted-foreground'>try {r.attempts}</span>}
                      </Td>
                      <Td className='max-w-xs truncate text-xs text-muted-foreground'>
                        {r.error ?? (r.output ? Object.entries(r.output).filter(([, v]) => v !== null && typeof v !== 'object').map(([k, v]) => `${humanize(k)}: ${v}`).join(' · ') : '—')}
                      </Td>
                      <Td className='whitespace-nowrap text-xs'>{when(r.created_at)}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            </Section>

            <Section id='automation-ai' title='Recent AI runs' description='Inputs are stored as a hash only. Safety overrides are rule-based and always win.'>
              <TableShell label='Recent AI runs'>
                <thead>
                  <tr>
                    <Th>Workflow</Th>
                    <Th>Purpose</Th>
                    <Th>Model</Th>
                    <Th>Status</Th>
                    <Th className='text-right'>Confidence</Th>
                    <Th className='text-right'>Latency</Th>
                    <Th className='text-right'>Cost</Th>
                    <Th>When</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.aiRuns.length === 0 && <EmptyRow colSpan={8}>No AI runs yet.</EmptyRow>}
                  {data.aiRuns.map((r) => (
                    <tr key={r.id} className='hover:bg-secondary/20'>
                      <Td>{humanize(r.workflow)}</Td>
                      <Td>{humanize(r.purpose)}</Td>
                      <Td className='text-xs'>{r.model}</Td>
                      <Td>
                        {r.safety_override ? <StatusBadge status='urgent' className='mr-1' /> : null}
                        <span className='text-xs'>{humanize(r.status)}</span>
                      </Td>
                      <Td className='text-right tabular-nums'>{r.confidence == null ? '—' : Number(r.confidence).toFixed(2)}</Td>
                      <Td className='text-right tabular-nums'>{r.latency_ms == null ? '—' : `${r.latency_ms} ms`}</Td>
                      <Td className='text-right tabular-nums'>{r.cost_usd == null ? '—' : `$${Number(r.cost_usd).toFixed(4)}`}</Td>
                      <Td className='whitespace-nowrap text-xs'>{when(r.created_at)}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            </Section>

            <Section id='automation-comms' title='Messages' description='Every message the workflows sent, held for quiet hours, or blocked for missing consent.'>
              <TableShell label='Messages'>
                <thead>
                  <tr>
                    <Th>Channel</Th>
                    <Th>To</Th>
                    <Th>Purpose</Th>
                    <Th>Subject</Th>
                    <Th>Status</Th>
                    <Th>When</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.comms.length === 0 && <EmptyRow colSpan={6}>No messages yet.</EmptyRow>}
                  {data.comms.map((c) => (
                    <tr key={c.id} className='hover:bg-secondary/20'>
                      <Td>
                        {humanize(c.channel)}
                        {c.direction === 'inbound' ? ' (in)' : ''}
                      </Td>
                      <Td className='text-xs'>
                        {humanize(c.recipient_kind)} {c.to_masked ?? ''}
                      </Td>
                      <Td>{humanize(c.purpose)}</Td>
                      <Td className='max-w-xs truncate'>{c.subject ?? '—'}</Td>
                      <Td className='text-xs'>{humanize(c.status)}</Td>
                      <Td className='whitespace-nowrap text-xs'>{when(c.created_at)}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            </Section>

            <Section id='automation-tours' title='Tours' description='Qualified applicants book these slots themselves from the prescreen link or the assistant.'>
              <SlotForm properties={data.properties} onDone={refresh} />
              <TableShell label='Upcoming tours'>
                <thead>
                  <tr>
                    <Th>Property</Th>
                    <Th>Time</Th>
                    <Th>Status</Th>
                    <Th>Booked by</Th>
                    <Th className='text-right'>
                      <span className='sr-only'>Actions</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {data.showings.length === 0 && <EmptyRow colSpan={5}>No tour slots yet.</EmptyRow>}
                  {data.showings.map((s) => (
                    <tr key={s.id} className='hover:bg-secondary/20'>
                      <Td>{s.property_name}</Td>
                      <Td className='whitespace-nowrap'>{when(s.starts_at)}</Td>
                      <Td>
                        <StatusBadge status={s.status === 'booked' ? 'assigned' : s.status} />
                      </Td>
                      <Td>{s.booked_name ?? '—'}</Td>
                      <Td className='text-right'>
                        {s.status === 'open' && (
                          <Button
                            size='sm'
                            variant='ghost'
                            onClick={() => send('/api/automation/showings', { body: { cancel_id: s.id } }).then(refresh, (e) => toast.error(e.message))}
                          >
                            Cancel
                          </Button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            </Section>

            <Section
              id='automation-knowledge'
              title='Assistant knowledge'
              description='Leases and building rules the assistant cites. Tenants only ever see passages from their own lease and their own property.'
            >
              <IngestForm properties={data.properties} onDone={refresh} />
              <TableShell label='Indexed documents'>
                <thead>
                  <tr>
                    <Th>Title</Th>
                    <Th>Kind</Th>
                    <Th>Scope</Th>
                    <Th className='text-right'>Passages</Th>
                    <Th>Indexed</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.corpus.length === 0 && <EmptyRow colSpan={5}>Nothing indexed yet.</EmptyRow>}
                  {data.corpus.map((d) => (
                    <tr key={`${d.title}:${d.property_id}:${d.lease_id}`}>
                      <Td className='font-medium'>{d.title}</Td>
                      <Td>{humanize(d.source_kind)}</Td>
                      <Td className='text-xs'>{d.lease_id ? `Lease #${d.lease_id}` : d.property_id ? (data.properties.find((p) => p.id === d.property_id)?.name ?? 'Property') : 'Organization'}</Td>
                      <Td className='text-right tabular-nums'>{d.chunks}</Td>
                      <Td className='whitespace-nowrap text-xs'>{when(d.indexed_at)}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            </Section>

            {data.role === 'admin' && (
              <Section id='automation-settings' title='Settings' description='Formal notices wait for approval unless you turn on auto-send. SMS and calls respect quiet hours and consent.'>
                <SettingsForm settings={data.settings} onDone={refresh} />
              </Section>
            )}
          </>
        )}
      </QueryState>
    </div>
  );
}
