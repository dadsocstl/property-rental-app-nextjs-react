'use client';

import FlatIcon from '@/components/FlatIcon';
import { Field, StatusBadge, humanize, money, shortDate, titleCase } from '@/components/admin/primitives';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import RenterProfileCard from '@/components/profile/RenterProfileCard';
import ReviewCard from '@/components/reviews/ReviewCard';
import { useAdminAction } from '@/hooks/use-admin';
import { useApplicantDetail, useApplicantProfile, useTenantReviews } from '@/hooks/use-applications';
import { fillAdverseAction, hasOpenPlaceholders } from '@/lib/adverse-action';
import * as admin from '@/lib/admin';
import { DECISION_REASONS, STATUS_LABELS, decideApplicationWithReason, markAdverseActionSent } from '@/lib/applications';
import { useState } from 'react';

const IDV_STEP_LABELS = {
  documentary_verification: 'Photo ID',
  selfie_check: 'Selfie match',
  kyc_check: 'Identity records',
  watchlist_screening: 'Watchlist screening',
  risk_check: 'Fraud risk',
};

const INCOME_BAR = 3;

function parse(json) {
  try {
    return json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
}

function Check({ ok, children }) {
  return (
    <li className='flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium'>
      <FlatIcon name={ok ? 'check-circle' : 'cross-circle'} className={ok ? 'text-primary' : 'text-destructive'} />
      {children}
    </li>
  );
}

function Panel({ icon, title, status, children }) {
  return (
    <section className='flex flex-col gap-3 rounded-xl border border-border/70 bg-card/40 p-4'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h3 className='flex items-center gap-2 font-display text-base font-bold'>
          <FlatIcon name={icon} className='text-primary' />
          {title}
        </h3>
        <StatusBadge status={status} />
      </div>
      {children}
    </section>
  );
}

function IdentityPanel({ app }) {
  const idv = parse(app.idv_json);
  return (
    <Panel icon='shield-check' title='Identity' status={app.idv_status}>
      {!idv ? (
        <p className='text-sm text-muted-foreground'>This applicant was entered by hand and has not been verified with Plaid.</p>
      ) : (
        <>
          <ul className='flex flex-wrap gap-2' aria-label='Identity checks'>
            {idv.method === 'plaid_idv'
              ? Object.entries(IDV_STEP_LABELS)
                  .filter(([key]) => idv.steps?.[key] && idv.steps[key] !== 'not_applicable')
                  .map(([key, label]) => (
                    <Check key={key} ok={idv.steps[key] === 'success'}>
                      {label} {idv.steps[key] === 'success' ? 'passed' : humanize(idv.steps[key])}
                    </Check>
                  ))
              : [
                  ['name', 'Name'],
                  ['email', 'Email'],
                  ['phone', 'Phone'],
                ].map(([key, label]) => (
                  <Check key={key} ok={Boolean(idv.checks?.[key])}>
                    {label} {idv.checks?.[key] ? 'matched' : 'not matched'}
                  </Check>
                ))}
            {idv.method === 'plaid_idv' && idv.nameMatches !== null && (
              <Check ok={idv.nameMatches}>Name {idv.nameMatches ? 'matches application' : 'differs from application'}</Check>
            )}
          </ul>
          <p className='text-sm text-muted-foreground'>
            {idv.method === 'plaid_idv' ? 'Plaid Identity Verification' : 'Bank account ownership via Plaid Identity'} ·{' '}
            {shortDate(app.idv_checked_at)}
            {idv.institution ? ` · ${idv.institution}` : ''}
          </p>
          {app.idv_status === 'review' && (
            <p className='text-sm text-primary'>Plaid flagged this for a manual look. Confirm the details before approving.</p>
          )}
        </>
      )}
    </Panel>
  );
}

function IncomePanel({ app }) {
  const income = parse(app.income_json);
  const rent = app.market_rent_cents;
  const verified = app.income_verified_cents;
  const ratio = rent && verified ? verified / rent : null;
  return (
    <Panel icon='bank' title='Income' status={app.income_status}>
      <dl className='grid grid-cols-3 gap-3 text-sm'>
        <div>
          <dt className='text-xs uppercase tracking-wide text-muted-foreground'>Stated</dt>
          <dd className='tabular-nums'>{app.monthly_income_cents ? money(app.monthly_income_cents) : '—'}</dd>
        </div>
        <div>
          <dt className='text-xs uppercase tracking-wide text-muted-foreground'>Verified</dt>
          <dd className='tabular-nums font-semibold'>{verified ? money(verified) : 'Not verified'}</dd>
        </div>
        <div>
          <dt className='text-xs uppercase tracking-wide text-muted-foreground'>Rent</dt>
          <dd className='tabular-nums'>{rent ? money(rent) : '—'}</dd>
        </div>
      </dl>
      {ratio !== null && (
        <p className={`text-sm ${ratio < INCOME_BAR ? 'font-semibold text-primary' : ''}`}>
          Verified income is {ratio.toFixed(1)}× rent{ratio < INCOME_BAR ? `, below the usual ${INCOME_BAR}× bar` : ''}.
        </p>
      )}
      {income?.sources?.length > 0 && (
        <ul className='flex flex-col gap-1.5 text-sm'>
          {income.sources.map((source, i) => (
            <li key={`${source.description}-${i}`} className='flex flex-wrap items-baseline justify-between gap-2'>
              <span>
                {source.description}
                <span className='text-muted-foreground'>
                  {' '}
                  · {titleCase(source.category)} · {humanize(source.payFrequency)}
                </span>
              </span>
              <span className='tabular-nums'>{money(source.monthlyCents)}/mo</span>
            </li>
          ))}
        </ul>
      )}
      {income && (
        <p className='text-sm text-muted-foreground'>
          Plaid Income · last {income.days} days · {shortDate(app.income_checked_at)}
        </p>
      )}
    </Panel>
  );
}

function BankPanel({ app }) {
  return (
    <Panel icon='bank' title='Bank account' status={app.bank_status ?? 'not_started'}>
      {app.bank_mask ? (
        <p className='text-sm'>
          {app.bank_institution ?? 'Bank'} · {app.bank_account_subtype ?? 'account'} ending <span className='tabular-nums'>••{app.bank_mask}</span>
          {app.bank_name_match && app.bank_name_match !== 'unknown' && <span className='text-muted-foreground'> · account name {app.bank_name_match}</span>}
          <span className='block text-xs text-muted-foreground'>Plaid Auth · {shortDate(app.bank_checked_at)}. Full account numbers are never shown or stored.</span>
        </p>
      ) : (
        <p className='text-sm text-muted-foreground'>No bank account verified.</p>
      )}
    </Panel>
  );
}

function AnswersPanel({ applicationId }) {
  const { data: detail } = useApplicantDetail(applicationId);
  if (!detail) return null;
  const d = detail.details ?? {};
  const list = (items, render) => (items?.length ? <ul className='list-inside list-disc'>{items.map((x, i) => <li key={i}>{render(x)}</li>)}</ul> : <p className='text-muted-foreground'>None</p>);
  return (
    <details className='rounded-xl border border-border/70 bg-card/40 p-4 text-sm'>
      <summary className='cursor-pointer font-display text-base font-bold'>Application answers & documents</summary>
      <div className='mt-3 grid gap-4 sm:grid-cols-2'>
        <div>
          <h4 className='font-semibold'>Rental history</h4>
          {list(d.rentalHistory, (h) => `${[h.street, h.city, h.state].filter(Boolean).join(', ')} · ${h.from ?? '?'}–${h.to ?? 'now'}${h.rentCents ? ` · ${money(h.rentCents)}` : ''}${h.landlordName ? ` · ${h.landlordName} ${h.landlordPhone ?? ''}` : ''}`)}
        </div>
        <div>
          <h4 className='font-semibold'>Employment</h4>
          <p>{[humanize(d.employment?.status), detail.employer, d.employment?.title].filter(Boolean).join(' · ') || '—'}</p>
          {d.employment?.otherIncomeCents ? <p>Other income {money(d.employment.otherIncomeCents)}/mo ({d.employment.otherIncomeSource ?? '—'})</p> : null}
        </div>
        <div>
          <h4 className='font-semibold'>Co-applicants & occupants</h4>
          {list([...(d.coApplicants ?? []).map((c) => `${c.firstName} ${c.lastName} (co-applicant)`), ...(d.occupants ?? []).map((o) => o.name)], (x) => x)}
        </div>
        <div>
          <h4 className='font-semibold'>Pets & vehicles</h4>
          {list([...(d.pets ?? []).map((p) => [p.type, p.breed, p.weightLbs && `${p.weightLbs} lbs`].filter(Boolean).join(' · ')), ...(d.vehicles ?? []).map((v) => [v.make, v.model, v.plate].filter(Boolean).join(' '))], (x) => x)}
        </div>
        <div>
          <h4 className='font-semibold'>References</h4>
          {list(d.references, (r) => `${r.name} · ${humanize(r.relationship)}${r.phone ? ` · ${r.phone}` : ''}${r.email ? ` · ${r.email}` : ''}`)}
        </div>
        <div>
          <h4 className='font-semibold'>Documents</h4>
          {list(detail.documents, (x) => `${x.file_name} (${humanize(x.kind)})`)}
        </div>
        <p className='text-xs text-muted-foreground sm:col-span-2'>
          Signed by {detail.esign_name ?? '—'} on {shortDate(detail.esign_at)} · screening consent {shortDate(detail.consent_screening_at)}
        </p>
      </div>
    </details>
  );
}

function ProfilePanel({ app }) {
  const { data, error } = useApplicantProfile(app.submitted_by ? app.id : null);
  const { data: reviews } = useTenantReviews(data?.shared ? app.submitted_by : null);
  if (!app.submitted_by) return null;
  return (
    <details className='rounded-xl border border-border/70 bg-card/40 p-4'>
      <summary className='cursor-pointer font-display text-base font-bold'>Renter profile & landlord reviews</summary>
      <div className='mt-3 flex flex-col gap-3'>
        {error && <p role='alert' className='text-sm text-destructive'>{error.message}</p>}
        {data && !data.shared && <p className='text-sm text-muted-foreground'>{data.reason}</p>}
        {data?.shared && <RenterProfileCard profile={data.profile} />}
        {(reviews ?? []).map((r) => (
          <ReviewCard key={r.id} review={r} />
        ))}
      </div>
    </details>
  );
}

function AdverseActionDialog({ app, open, onOpenChange }) {
  const { run, pending } = useAdminAction();
  const reason = DECISION_REASONS.find((r) => r.value === app.decision_reason)?.label ?? '[[REASON_SUMMARY]]';
  const [text, setText] = useState(() =>
    fillAdverseAction({
      APPLICANT_NAME: `${app.first_name} ${app.last_name}`,
      PROPERTY_ADDRESS: app.property_name ? `${app.property_name}, ${app.unit_name}` : null,
      DECISION_DATE: shortDate(app.decided_at),
      REASON_SUMMARY: `Principal reason: ${reason}.`,
    })
  );
  const unfinished = hasOpenPlaceholders(text);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='max-h-[90vh] overflow-y-auto sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle>Adverse action notice (template)</DialogTitle>
          <DialogDescription>
            Required by the FCRA when a denial relies on a consumer report. This is a stub for legal review: fill every [[PLACEHOLDER]],
            send it to the applicant yourself, then mark it sent.
          </DialogDescription>
        </DialogHeader>
        <Textarea aria-label='Notice text' rows={18} value={text} onChange={(e) => setText(e.target.value)} className='font-mono text-xs' />
        <div className='flex flex-wrap items-center gap-2'>
          <Button type='button' variant='outline' onClick={() => navigator.clipboard?.writeText(text)}>Copy text</Button>
          <Button
            type='button'
            disabled={pending || unfinished || Boolean(app.adverse_action_sent_at)}
            onClick={async () => (await run(() => markAdverseActionSent(app.id))) && onOpenChange(false)}
          >
            Mark as sent
          </Button>
          {unfinished && <span className='text-xs text-muted-foreground'>Fill all placeholders first.</span>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Decision({ app, onDone }) {
  const { run, pending } = useAdminAction();
  const [note, setNote] = useState(app.decision_note ?? '');
  const [reason, setReason] = useState(app.decision_reason ?? '');
  const [notice, setNotice] = useState(false);
  const locked = Boolean(app.tenant_id);
  const online = Boolean(app.submitted_by);
  const adverseDue = (app.adverse_action_required === true || app.adverse_action_required === 1) && !app.adverse_action_sent_at;

  async function decide(status) {
    const result = await run(() =>
      online ? decideApplicationWithReason(app.id, status, reason, note) : admin.decideApplication(app.id, status, note)
    );
    if (result?.adverseActionRequired) setNotice(true);
    else if (result) onDone();
  }

  return (
    <section className='flex flex-col gap-3'>
      {online && (
        <Field label='Reason category (required to deny)' htmlFor='decision-reason' hint='Screening-based denials require an FCRA adverse action notice.'>
          <select
            id='decision-reason'
            className='h-10 rounded-md border border-input bg-background px-3 text-sm'
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={locked}
          >
            <option value=''>Choose…</option>
            {DECISION_REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label='Note to the applicant' htmlFor='decision-note' hint='Required when declining, so you can tell them why.'>
        <Textarea id='decision-note' rows={3} value={note} onChange={(e) => setNote(e.target.value)} disabled={locked} />
      </Field>
      <div className='flex flex-wrap gap-2'>
        <Button type='button' disabled={pending || locked} onClick={() => decide('approved')}>
          Approve
        </Button>
        <Button type='button' variant='secondary' disabled={pending || locked} onClick={() => decide('screening')}>
          Keep screening
        </Button>
        <Button
          type='button'
          variant='outline'
          className='text-destructive'
          disabled={pending || locked || !note.trim() || (online && !reason)}
          onClick={() => decide('declined')}
        >
          Deny
        </Button>
        {(adverseDue || app.adverse_action_sent_at) && (
          <Button type='button' variant='ghost' onClick={() => setNotice(true)}>
            {app.adverse_action_sent_at ? `Notice sent ${shortDate(app.adverse_action_sent_at)}` : 'Adverse action notice due'}
          </Button>
        )}
      </div>
      {notice && <AdverseActionDialog app={app} open={notice} onOpenChange={(o) => { setNotice(o); if (!o) onDone(); }} />}
    </section>
  );
}

export default function ApplicationReview({ app, open, onOpenChange }) {
  if (!app) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='max-h-[90vh] overflow-y-auto sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle className='flex flex-wrap items-center gap-2'>
            {app.first_name} {app.last_name}
            <StatusBadge status={app.status} label={STATUS_LABELS[app.status]} />
            {(app.is_sample === true || app.is_sample === 1) && <span className='text-xs font-normal text-muted-foreground'>(sample)</span>}
          </DialogTitle>
          <DialogDescription>
            {[app.email, app.phone].filter(Boolean).join(' · ') || 'No contact details'}
            {app.property_name ? ` · ${app.property_name} · ${app.unit_name}` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className='flex flex-col gap-4'>
          <dl className='grid grid-cols-3 gap-3 text-sm'>
            <div>
              <dt className='text-xs uppercase tracking-wide text-muted-foreground'>Employer</dt>
              <dd>{app.employer || '—'}</dd>
            </div>
            <div>
              <dt className='text-xs uppercase tracking-wide text-muted-foreground'>Move-in</dt>
              <dd className='tabular-nums'>{shortDate(app.desired_move_in)}</dd>
            </div>
            <div>
              <dt className='text-xs uppercase tracking-wide text-muted-foreground'>Applied</dt>
              <dd className='tabular-nums'>{shortDate(app.created_at)}</dd>
            </div>
          </dl>
          {app.notes && <p className='rounded-lg bg-muted p-3 text-sm'>{app.notes}</p>}
          <IdentityPanel app={app} />
          <IncomePanel app={app} />
          <BankPanel app={app} />
          {app.submitted_by && <AnswersPanel applicationId={app.id} />}
          <ProfilePanel app={app} />
          <Decision key={app.id} app={app} onDone={() => onOpenChange(false)} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
