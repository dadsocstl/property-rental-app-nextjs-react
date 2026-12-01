'use client';

import BankVerifyStep from '@/components/apply/BankVerifyStep';
import VerifyStep from '@/components/apply/VerifyStep';
import FlatIcon from '@/components/FlatIcon';
import { Field, Select, StatusBadge, humanize, money } from '@/components/admin/primitives';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { refreshDb } from '@/hooks/use-data';
import { useVerificationConfig } from '@/hooks/use-apply';
import * as apps from '@/lib/applications';
import { DEMO_DATA } from '@/lib/dev';
import { cn } from '@/lib/utils';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'react-toastify';

const { APPLICATION_STEPS, DOCUMENT_KINDS, EMPLOYMENT_STATUSES, REFERENCE_RELATIONSHIPS } = apps;
const dollars = (cents) => (cents ? String(cents / 100) : '');

/** Initial form values for every step, from what the draft already holds. */
function initialValues(app) {
  const d = app.details ?? {};
  return {
    1: {
      firstName: app.first_name ?? '', lastName: app.last_name ?? '', email: app.email ?? '', phone: app.phone ?? '',
      desiredMoveIn: app.desired_move_in ?? '', notes: app.notes ?? '',
      currentStreet: d.personal?.currentStreet ?? '', currentCity: d.personal?.currentCity ?? '',
      currentState: d.personal?.currentState ?? '', currentZip: d.personal?.currentZip ?? '',
    },
    2: { rentalHistory: (d.rentalHistory ?? []).map((h) => ({ ...h, rent: dollars(h.rentCents) })) },
    3: {
      employmentStatus: d.employment?.status ?? '', employer: app.employer ?? '', title: d.employment?.title ?? '',
      startedOn: d.employment?.startedOn ?? '', monthlyIncome: dollars(app.monthly_income_cents),
      otherIncome: dollars(d.employment?.otherIncomeCents), otherIncomeSource: d.employment?.otherIncomeSource ?? '',
    },
    4: { coApplicants: d.coApplicants ?? [], occupants: d.occupants ?? [] },
    5: { pets: d.pets ?? [], vehicles: d.vehicles ?? [] },
    6: { references: d.references ?? [] },
  };
}

function TextField({ id, label, value, onChange, hint, className, ...props }) {
  return (
    <Field label={label} htmlFor={id} hint={hint} className={className}>
      <Input id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...props} />
    </Field>
  );
}

/** Repeating rows (rental history, references, pets…). */
function ListEditor({ legend, items, onChange, fields, max, empty, addLabel }) {
  const update = (index, key, value) => onChange(items.map((item, i) => (i === index ? { ...item, [key]: value } : item)));
  return (
    <fieldset className='flex flex-col gap-3'>
      <legend className='mb-2 font-display text-base font-bold'>{legend}</legend>
      {items.length === 0 && <p className='text-sm text-muted-foreground'>{empty}</p>}
      {items.map((item, index) => (
        <div key={index} className='grid gap-3 rounded-xl border border-border/70 bg-card/40 p-4 sm:grid-cols-2'>
          {fields.map((f) =>
            f.options ? (
              <Field key={f.key} label={f.label} htmlFor={`${legend}-${index}-${f.key}`}>
                <Select id={`${legend}-${index}-${f.key}`} value={item[f.key] ?? ''} onChange={(e) => update(index, f.key, e.target.value)}>
                  <option value=''>Choose…</option>
                  {f.options.map((o) => (
                    <option key={o} value={o}>
                      {humanize(o)}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <TextField
                key={f.key}
                id={`${legend}-${index}-${f.key}`}
                label={f.label}
                value={item[f.key]}
                onChange={(v) => update(index, f.key, v)}
                type={f.type}
                placeholder={f.placeholder}
                inputMode={f.inputMode}
              />
            )
          )}
          <div className='sm:col-span-2'>
            <Button type='button' size='sm' variant='ghost' className='text-destructive' onClick={() => onChange(items.filter((_, i) => i !== index))}>
              <FlatIcon name='trash' /> Remove
            </Button>
          </div>
        </div>
      ))}
      {items.length < max && (
        <div>
          <Button type='button' variant='outline' size='sm' onClick={() => onChange([...items, {}])}>
            <FlatIcon name='plus' /> {addLabel}
          </Button>
        </div>
      )}
    </fieldset>
  );
}

function Stepper({ current, furthest, onPick }) {
  return (
    <nav aria-label='Application steps'>
      <ol className='flex flex-wrap gap-2'>
        {APPLICATION_STEPS.map(({ step, label }) => {
          const reachable = step <= furthest;
          return (
            <li key={step}>
              <button
                type='button'
                disabled={!reachable}
                aria-current={current === step ? 'step' : undefined}
                onClick={() => onPick(step)}
                className={cn(
                  'rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset ring-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
                  current === step ? 'bg-primary text-primary-foreground ring-primary' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <span className='tabular-nums'>{step}.</span> {label}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function DocumentsStep({ app }) {
  const [kind, setKind] = useState('pay_stub');
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  async function act(work) {
    setBusy(true);
    try {
      const result = await work();
      await refreshDb();
      if (result?.message) toast.success(result.message);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className='flex flex-col gap-4'>
      <p className='text-pretty text-sm text-muted-foreground'>
        List the supporting documents you can share (pay stubs, an offer letter, a reference letter). Uploads attach through
        the document library; until then, list the document and the landlord will ask for it. Do not upload ID documents or
        Social Security cards: identity is checked by Plaid.
      </p>
      <ul className='flex flex-col gap-2' aria-label='Documents'>
        {app.documents.length === 0 && <li className='text-sm text-muted-foreground'>No documents yet.</li>}
        {app.documents.map((d) => (
          <li key={d.id} className='flex items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2 text-sm'>
            <span>
              <span className='font-medium'>{d.file_name}</span> <span className='text-muted-foreground'>· {humanize(d.kind)}</span>
            </span>
            <Button type='button' size='sm' variant='ghost' disabled={busy} onClick={() => act(() => apps.removeApplicationDocument(d.id))}>
              Remove<span className='sr-only'> {d.file_name}</span>
            </Button>
          </li>
        ))}
      </ul>
      <div className='grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end'>
        <Field label='Type' htmlFor='doc-kind'>
          <Select id='doc-kind' value={kind} onChange={(e) => setKind(e.target.value)}>
            {DOCUMENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {humanize(k)}
              </option>
            ))}
          </Select>
        </Field>
        <TextField id='doc-name' label='Document name' value={fileName} onChange={setFileName} placeholder='e.g. October pay stub.pdf' />
        <Button
          type='button'
          disabled={busy || !fileName.trim()}
          onClick={() => act(async () => {
            const r = await apps.addApplicationDocument(app.id, { kind, fileName });
            setFileName('');
            return r;
          })}
        >
          Add
        </Button>
      </div>
    </div>
  );
}

function VerifyStepPanel({ app }) {
  const { data: config } = useVerificationConfig();
  const applicant = { firstName: app.first_name, lastName: app.last_name, email: app.email ?? '', phone: app.phone ?? '' };
  const identity = app.idv ?? (app.idv_status !== 'not_started' ? { status: app.idv_status } : null);
  const income = app.income_status === 'verified' ? { status: 'verified', ...(app.income ?? {}), monthlyCents: app.income_verified_cents } : null;
  const bank = { status: app.bank_status, institution: app.bank_institution, subtype: app.bank_account_subtype, mask: app.bank_mask, nameMatch: app.bank_name_match };

  // Live, the server writes results onto the draft itself; demo mode stores what the routes returned.
  const saved = (kind) => async (result) => {
    try {
      if (DEMO_DATA) await apps.saveDemoVerification(app.id, kind, result);
    } catch (e) {
      toast.error(e.message);
    }
    await refreshDb();
  };

  async function useSample() {
    const now = new Date().toISOString();
    await apps.saveDemoVerification(app.id, 'identity', { method: 'plaid_idv', status: 'verified', steps: { documentary_verification: 'success', selfie_check: 'success', kyc_check: 'success' }, nameMatches: true, completedAt: now });
    await apps.saveDemoVerification(app.id, 'bank', { status: 'verified', method: 'instant_auth', institution: 'First Platypus Bank (sandbox)', subtype: 'checking', mask: '0000', nameMatch: 'match', accountName: 'Plaid Checking' });
    await refreshDb();
    toast.success('Sample verification added (demo data)');
  }

  return (
    <div className='flex flex-col gap-4'>
      <VerifyStep
        kind='identity'
        applicant={applicant}
        applicantId={app.id}
        applicationId={app.id}
        value={identity}
        onChange={saved('identity')}
        unavailable={config && !config.identity ? 'Identity verification is not available right now.' : undefined}
      />
      <VerifyStep
        kind='income'
        applicant={applicant}
        applicantId={app.id}
        applicationId={app.id}
        value={income}
        onChange={saved('income')}
        unavailable={config && !config.income ? 'Income verification is not available right now.' : undefined}
      />
      {config?.bank === false ? (
        <p className='text-sm text-muted-foreground'>Bank verification is not available right now.</p>
      ) : (
        <BankVerifyStep applicationId={app.id} value={bank} onChange={saved('bank')} />
      )}
      {DEMO_DATA && (
        <div className='rounded-xl border border-dashed border-border p-4 text-sm'>
          <p className='mb-2 text-muted-foreground'>Demo mode: skip Plaid and attach a sample verified identity and bank account.</p>
          <Button type='button' variant='secondary' size='sm' onClick={useSample}>
            Use sample verification
          </Button>
        </div>
      )}
    </div>
  );
}

function SignStep({ app }) {
  const router = useRouter();
  const [consent, setConsent] = useState(Boolean(app.consent_screening_at));
  const [signature, setSignature] = useState(app.esign_name ?? '');
  const [share, setShare] = useState(Boolean(app.share_profile));
  const [busy, setBusy] = useState(false);
  const identityOk = ['verified', 'review'].includes(app.idv_status);
  const d = app.details ?? {};

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await apps.signApplication(app.id, { consent, signature, shareProfile: share });
      const result = await apps.submitApplicationDraft(app.id);
      await refreshDb();
      toast.success(result.message);
      router.push('/applications');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  const rows = [
    ['Applicant', `${app.first_name} ${app.last_name}`],
    ['Unit', app.property_name ? `${app.property_name} · ${app.unit_name}` : '—'],
    ['Stated income', app.monthly_income_cents ? `${money(app.monthly_income_cents)}/mo` : '—'],
    ['Rental history', `${d.rentalHistory?.length ?? 0} address(es)`],
    ['Household', `${d.coApplicants?.length ?? 0} co-applicant(s), ${d.occupants?.length ?? 0} other occupant(s)`],
    ['Pets / vehicles', `${d.pets?.length ?? 0} / ${d.vehicles?.length ?? 0}`],
    ['References', `${d.references?.length ?? 0}`],
    ['Documents', `${app.documents.length}`],
  ];
  return (
    <form onSubmit={submit} className='flex flex-col gap-5'>
      <section aria-labelledby='review-h' className='flex flex-col gap-2'>
        <h3 id='review-h' className='font-display text-base font-bold'>
          Review
        </h3>
        <dl className='grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2'>
          {rows.map(([k, v]) => (
            <div key={k} className='flex justify-between gap-2 border-b border-border/40 py-1'>
              <dt className='text-muted-foreground'>{k}</dt>
              <dd className='text-right'>{v}</dd>
            </div>
          ))}
          <div className='flex justify-between gap-2 border-b border-border/40 py-1'>
            <dt className='text-muted-foreground'>Identity</dt>
            <dd><StatusBadge status={app.idv_status} /></dd>
          </div>
          <div className='flex justify-between gap-2 border-b border-border/40 py-1'>
            <dt className='text-muted-foreground'>Bank</dt>
            <dd>{app.bank_mask ? `${app.bank_institution ?? 'Bank'} ••${app.bank_mask}` : <StatusBadge status={app.bank_status} />}</dd>
          </div>
        </dl>
        {!identityOk && (
          <p role='alert' className='text-sm text-destructive'>
            Verify your identity (step 8) before submitting.
          </p>
        )}
      </section>

      <section aria-labelledby='consent-h' className='flex flex-col gap-3 rounded-xl border border-border/70 bg-card/40 p-4 text-sm'>
        <h3 id='consent-h' className='font-display text-base font-bold'>
          Screening authorization
        </h3>
        <p className='text-pretty leading-relaxed text-muted-foreground'>
          I authorize the landlord to review this application and the verification results from Plaid (identity, income and bank
          account status), and to contact the references I listed. I certify the information is true and complete. I understand
          that if I am denied based on information in a consumer report, I will receive a notice naming the source and my right to
          a free copy and to dispute it.
        </p>
        <label className='flex items-start gap-2'>
          <input type='checkbox' className='mt-1 size-4 accent-primary' checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
          <span>I agree to the screening authorization above.</span>
        </label>
        <label className='flex items-start gap-2'>
          <input type='checkbox' className='mt-1 size-4 accent-primary' checked={share} onChange={(e) => setShare(e.target.checked)} />
          <span>
            Share my renter profile with this landlord (verification badges, income-to-rent ratio, rental history cities, on-time
            payments and reviews; never your SSN, date of birth, bank numbers or ID). You can change this any time.
          </span>
        </label>
        <TextField
          id='esign'
          label='Type your full legal name to sign'
          value={signature}
          onChange={setSignature}
          autoComplete='name'
          hint={`Must include ${app.first_name} ${app.last_name}. Typing your name is your electronic signature.`}
          required
        />
      </section>

      <div>
        <Button type='submit' disabled={busy || !consent || !signature.trim() || !identityOk}>
          {busy ? 'Submitting…' : 'Sign and submit application'}
        </Button>
      </div>
    </form>
  );
}

/** The multi-step application. Every "Save and continue" stores the step on the draft (resume any time). */
export default function ApplicationWizard({ app }) {
  const router = useRouter();
  const [step, setStep] = useState(Math.min(9, Math.max(1, Number(app.current_step) || 1)));
  const [values, setValues] = useState(() => initialValues(app));
  const [busy, setBusy] = useState(false);
  const furthest = Math.max(step, Number(app.current_step) || 1);
  const v = values[step] ?? {};
  const set = (key) => (value) => setValues((all) => ({ ...all, [step]: { ...all[step], [key]: value } }));
  const meta = APPLICATION_STEPS[step - 1];

  async function save(event) {
    event?.preventDefault();
    setBusy(true);
    try {
      if (step <= 6) await apps.saveApplicationStep(app.id, step, values[step]);
      await refreshDb();
      setStep((s) => Math.min(9, s + 1));
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    if (!window.confirm('Discard this draft? Everything you entered will be deleted.')) return;
    try {
      await apps.discardDraft(app.id);
      await refreshDb();
      router.push('/applications');
    } catch (e) {
      toast.error(e.message);
    }
  }

  return (
    <div className='flex flex-col gap-6'>
      <Stepper current={step} furthest={furthest} onPick={setStep} />
      <form onSubmit={save} className='flex flex-col gap-5' aria-labelledby='step-title'>
        <h2 id='step-title' className='font-display text-xl font-bold'>
          {meta.step}. {meta.label}
        </h2>

        {step === 1 && (
          <div className='grid gap-4 sm:grid-cols-2'>
            <TextField id='a-first' label='First name' value={v.firstName} onChange={set('firstName')} autoComplete='given-name' required />
            <TextField id='a-last' label='Last name' value={v.lastName} onChange={set('lastName')} autoComplete='family-name' required />
            <TextField id='a-email' label='Email' type='email' value={v.email} onChange={set('email')} autoComplete='email' required />
            <TextField id='a-phone' label='Phone' type='tel' value={v.phone} onChange={set('phone')} autoComplete='tel' />
            <TextField id='a-street' label='Current street address' value={v.currentStreet} onChange={set('currentStreet')} autoComplete='street-address' className='sm:col-span-2' />
            <TextField id='a-city' label='City' value={v.currentCity} onChange={set('currentCity')} autoComplete='address-level2' />
            <div className='grid grid-cols-2 gap-4'>
              <TextField id='a-state' label='State' value={v.currentState} onChange={set('currentState')} autoComplete='address-level1' />
              <TextField id='a-zip' label='ZIP' value={v.currentZip} onChange={set('currentZip')} autoComplete='postal-code' inputMode='numeric' />
            </div>
            <TextField id='a-move' label='Desired move-in' type='date' value={v.desiredMoveIn} onChange={set('desiredMoveIn')} />
            <Field label='Anything the landlord should know?' htmlFor='a-notes' className='sm:col-span-2'>
              <Textarea id='a-notes' rows={3} value={v.notes ?? ''} onChange={(e) => set('notes')(e.target.value)} />
            </Field>
            <p className='text-xs text-muted-foreground sm:col-span-2'>
              We do not ask for your Social Security number or date of birth. Identity is checked by Plaid in step 8.
            </p>
          </div>
        )}

        {step === 2 && (
          <ListEditor
            legend='Previous and current homes'
            items={v.rentalHistory ?? []}
            onChange={set('rentalHistory')}
            max={5}
            addLabel='Add an address'
            empty='Add where you have lived in the last few years.'
            fields={[
              { key: 'street', label: 'Street' },
              { key: 'city', label: 'City' },
              { key: 'state', label: 'State' },
              { key: 'rent', label: 'Monthly rent ($)', inputMode: 'decimal' },
              { key: 'from', label: 'From (YYYY-MM)', type: 'month' },
              { key: 'to', label: 'To (YYYY-MM, blank if current)', type: 'month' },
              { key: 'landlordName', label: 'Landlord or manager' },
              { key: 'landlordPhone', label: 'Landlord phone', type: 'tel' },
              { key: 'reasonForLeaving', label: 'Reason for leaving' },
            ]}
          />
        )}

        {step === 3 && (
          <div className='grid gap-4 sm:grid-cols-2'>
            <Field label='Employment status' htmlFor='e-status'>
              <Select id='e-status' value={v.employmentStatus ?? ''} onChange={(e) => set('employmentStatus')(e.target.value)}>
                <option value=''>Choose…</option>
                {EMPLOYMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {humanize(s)}
                  </option>
                ))}
              </Select>
            </Field>
            <TextField id='e-employer' label='Employer' value={v.employer} onChange={set('employer')} autoComplete='organization' />
            <TextField id='e-title' label='Job title' value={v.title} onChange={set('title')} />
            <TextField id='e-start' label='Started (YYYY-MM)' type='month' value={v.startedOn} onChange={set('startedOn')} />
            <TextField id='e-income' label='Monthly income before tax ($)' inputMode='decimal' value={v.monthlyIncome} onChange={set('monthlyIncome')} />
            <TextField id='e-other' label='Other monthly income ($)' inputMode='decimal' value={v.otherIncome} onChange={set('otherIncome')} />
            <TextField
              id='e-other-src'
              label='Other income source'
              value={v.otherIncomeSource}
              onChange={set('otherIncomeSource')}
              hint='Any lawful source counts, including vouchers and benefits.'
            />
          </div>
        )}

        {step === 4 && (
          <div className='flex flex-col gap-6'>
            <ListEditor
              legend='Co-applicants (adults on the lease)'
              items={v.coApplicants ?? []}
              onChange={set('coApplicants')}
              max={3}
              addLabel='Add a co-applicant'
              empty='Applying alone? Skip this.'
              fields={[
                { key: 'firstName', label: 'First name' },
                { key: 'lastName', label: 'Last name' },
                { key: 'email', label: 'Email (we will invite them)', type: 'email' },
              ]}
            />
            <ListEditor
              legend='Other occupants'
              items={v.occupants ?? []}
              onChange={set('occupants')}
              max={8}
              addLabel='Add an occupant'
              empty='Anyone else who will live there. Names only.'
              fields={[{ key: 'name', label: 'Name' }]}
            />
          </div>
        )}

        {step === 5 && (
          <div className='flex flex-col gap-6'>
            <ListEditor
              legend='Pets'
              items={v.pets ?? []}
              onChange={set('pets')}
              max={4}
              addLabel='Add a pet'
              empty='No pets? Skip this. Assistance animals are not pets; you do not need to list them here.'
              fields={[
                { key: 'type', label: 'Type' },
                { key: 'breed', label: 'Breed' },
                { key: 'weightLbs', label: 'Weight (lbs)', inputMode: 'numeric' },
              ]}
            />
            <ListEditor
              legend='Vehicles'
              items={v.vehicles ?? []}
              onChange={set('vehicles')}
              max={4}
              addLabel='Add a vehicle'
              empty='For parking. Skip if none.'
              fields={[
                { key: 'make', label: 'Make' },
                { key: 'model', label: 'Model' },
                { key: 'plate', label: 'Plate' },
              ]}
            />
          </div>
        )}

        {step === 6 && (
          <ListEditor
            legend='References'
            items={v.references ?? []}
            onChange={set('references')}
            max={4}
            addLabel='Add a reference'
            empty='A former landlord and an employer are most helpful.'
            fields={[
              { key: 'name', label: 'Name' },
              { key: 'relationship', label: 'Relationship', options: REFERENCE_RELATIONSHIPS },
              { key: 'phone', label: 'Phone', type: 'tel' },
              { key: 'email', label: 'Email', type: 'email' },
            ]}
          />
        )}

        {step === 7 && <DocumentsStep app={app} />}
        {step === 8 && <VerifyStepPanel app={app} />}

        {step < 9 && (
          <div className='flex flex-wrap items-center gap-2'>
            {step > 1 && (
              <Button type='button' variant='outline' onClick={() => setStep(step - 1)}>
                Back
              </Button>
            )}
            <Button type='submit' disabled={busy}>
              {busy ? 'Saving…' : step <= 6 ? 'Save and continue' : 'Continue'}
            </Button>
            <Button type='button' variant='ghost' className='ml-auto text-destructive' onClick={discard}>
              Discard draft
            </Button>
          </div>
        )}
      </form>
      {step === 9 && (
        <>
          <SignStep app={app} />
          <div>
            <Button type='button' variant='outline' onClick={() => setStep(8)}>
              Back
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
