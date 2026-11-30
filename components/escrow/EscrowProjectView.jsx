'use client';

import FormDialog from '@/components/admin/FormDialog';
import { EmptyRow, Field, PageHeader, QueryState, Select, StatusBadge, TableShell, Td, Th, humanize, money, shortDate } from '@/components/admin/primitives';
import { EscrowKpis } from '@/components/admin/views/EscrowOverviewView';
import EscrowDisclosure from '@/components/escrow/EscrowDisclosure';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAdminAction } from '@/hooks/use-admin';
import { useEscrowConfig, useEscrowProject } from '@/hooks/use-escrow';
import * as escrow from '@/lib/escrow';
import { AlertTriangle, ArrowLeft, Check, FileText, Image as ImageIcon, Lock, MessageSquare } from 'lucide-react';
import Link from 'next/link';

const EVIDENCE_ICONS = { photo: ImageIcon };
const CLOSED = ['completed', 'cancelled'];
const docIds = (values) =>
  Object.keys(values)
    .filter((k) => k.startsWith('doc_'))
    .map((k) => k.slice(4))
    .join(',');

function ActionButton({ action, children, variant = 'outline', confirm, ...props }) {
  const { run, pending } = useAdminAction();
  return (
    <Button
      size='sm'
      variant={variant}
      disabled={pending || props.disabled}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        run(action);
      }}
    >
      {children}
    </Button>
  );
}

function Requirements({ m }) {
  const items = [
    m.requires_photos && 'Photos',
    m.requires_inspection && 'Inspection report',
    m.requires_lien_waiver && 'Lien waivers',
    m.requires_inspector_approval && (m.inspector_approved_at ? 'Inspector signed off' : 'Inspector sign-off'),
  ].filter(Boolean);
  if (!items.length) return null;
  return (
    <ul className='flex flex-wrap gap-1.5' aria-label='Requirements'>
      {items.map((i) => (
        <li key={i} className='rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground'>
          {i}
        </li>
      ))}
    </ul>
  );
}

/** Checkboxes for library documents on this project that are not yet tied to another milestone. */
function LibraryPicker({ documents, milestoneId, prefix }) {
  const open = documents.filter((d) => d.milestone_id === null || Number(d.milestone_id) === milestoneId);
  if (!open.length) {
    return (
      <p className='text-xs text-muted-foreground sm:col-span-2'>
        Upload signed waivers, inspection reports or invoices in{' '}
        <Link href='/contractor/documents' className='underline'>
          Documents
        </Link>{' '}
        (choose this project) and they appear here to attach.
      </p>
    );
  }
  return (
    <fieldset className='flex flex-col gap-1.5 text-sm sm:col-span-2'>
      <legend className='mb-1 font-medium'>Attach from the document library</legend>
      {open.map((d) => (
        <label key={d.id} className='flex items-center gap-2'>
          <input type='checkbox' name={`doc_${d.id}`} id={`${prefix}-${d.id}`} />
          <span>
            {d.title} <span className='text-xs text-muted-foreground'>({humanize(d.category)})</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function SubmitDialog({ m, documents }) {
  return (
    <FormDialog
      title={`Submit: ${m.title}`}
      description='Add photos, the inspection report and your invoice. Each item is filed in the project’s document library; the landlord reviews them before approving.'
      submitLabel='Submit for review'
      action={(values) => escrow.submitMilestone(m.id, { ...values, documentIds: docIds(values) })}
      trigger={<Button size='sm'>Submit work</Button>}
    >
      <Field label='Photo links' htmlFor={`ph-${m.id}`} hint='One https link per line (a shared album or cloud folder works).' className='sm:col-span-2'>
        <Textarea id={`ph-${m.id}`} name='photoLinks' rows={3} />
      </Field>
      <Field label='Inspection report' htmlFor={`il-${m.id}`}>
        <Input id={`il-${m.id}`} name='inspectionLabel' placeholder='City rough-in inspection, passed' />
      </Field>
      <Field label='Inspection link' htmlFor={`iu-${m.id}`}>
        <Input id={`iu-${m.id}`} name='inspectionLink' type='url' placeholder='https://' />
      </Field>
      <Field label='Invoice link' htmlFor={`inv-${m.id}`} className='sm:col-span-2'>
        <Input id={`inv-${m.id}`} name='invoiceLink' type='url' placeholder='https://' />
      </Field>
      <LibraryPicker documents={documents} milestoneId={m.id} prefix={`sd-${m.id}`} />
      <Field label='Notes' htmlFor={`n-${m.id}`} className='sm:col-span-2'>
        <Textarea id={`n-${m.id}`} name='notes' rows={2} />
      </Field>
    </FormDialog>
  );
}

function DecideDialog({ m, decision }) {
  const approve = decision === 'approve';
  return (
    <FormDialog
      title={approve ? `Approve ${m.title}` : `Send back ${m.title}`}
      description={approve ? 'Approving does not move money. You release funds separately once the lien waiver is in.' : 'The contractor sees your note and can resubmit.'}
      submitLabel={approve ? 'Approve' : 'Send back'}
      action={(values) => escrow.decideMilestone(m.id, { decision, note: values.note })}
      trigger={
        <Button size='sm' variant={approve ? 'default' : 'outline'}>
          {approve ? 'Approve' : 'Send back'}
        </Button>
      }
    >
      <Field label='Note' htmlFor={`dn-${m.id}-${decision}`} className='sm:col-span-2'>
        <Textarea id={`dn-${m.id}-${decision}`} name='note' rows={3} required={!approve} />
      </Field>
    </FormDialog>
  );
}

function DisputeDialog({ m }) {
  return (
    <FormDialog
      title={`Dispute ${m.title}`}
      description='A dispute pauses every release on this milestone until the landlord resolves it.'
      submitLabel='Open dispute'
      action={(values) => escrow.openDispute(m.id, { reason: values.reason })}
      trigger={
        <Button size='sm' variant='ghost'>
          Dispute
        </Button>
      }
    >
      <Field label='What is wrong?' htmlFor={`dr-${m.id}`} className='sm:col-span-2'>
        <Textarea id={`dr-${m.id}`} name='reason' rows={4} required />
      </Field>
    </FormDialog>
  );
}

function WaiverDialog({ projectId, milestone, kind, contractors, label, documents }) {
  const key = `${milestone?.id ?? 'final'}-${kind}`;
  return (
    <FormDialog
      title={`${kind === 'conditional' ? 'Conditional' : 'Unconditional'} lien waiver`}
      description={
        kind === 'conditional'
          ? 'Signed before payment: waives lien rights for this amount once the payment clears. The amount is computed from the milestone.'
          : 'Signed after the payment cleared: confirms the contractor was paid this amount.'
      }
      submitLabel='Record waiver'
      action={(values) => {
        const [documentId] = docIds(values).split(',');
        return escrow.recordLienWaiver({ ...values, documentId, projectId, milestoneId: milestone?.id ?? '', kind });
      }}
      trigger={
        <Button size='sm' variant='outline'>
          {label}
        </Button>
      }
    >
      {contractors.length > 1 ? (
        <Field label='Signed by' htmlFor={`wc-${key}`}>
          <Select id={`wc-${key}`} name='contractorId' defaultValue={contractors[0].contractor_id}>
            {contractors.map((c) => (
              <option key={c.contractor_id} value={c.contractor_id}>
                {c.company_name}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <input type='hidden' name='contractorId' value={contractors[0]?.contractor_id ?? ''} />
      )}
      <Field label='Signed on' htmlFor={`ws-${key}`}>
        <Input id={`ws-${key}`} name='signedOn' type='date' />
      </Field>
      <p className='text-xs text-muted-foreground sm:col-span-2'>
        Use the {kind === 'conditional' ? 'TCP-LW-01 / LW-03' : 'TCP-LW-02 / LW-04'} template. A waiver record is filed in the
        document library; attach the signed copy below or upload it to that record later.
      </p>
      <LibraryPicker documents={documents.filter((d) => d.category === 'lien_waiver')} milestoneId={milestone?.id ?? -1} prefix={`wd-${key}`} />
    </FormDialog>
  );
}

function SplitDialog({ m, subs }) {
  return (
    <FormDialog
      title={`Pass-through payment: ${m.title}`}
      description='Pay part of this release straight to a subcontractor (like a joint check). The GC receives the rest. Set 0 to remove.'
      submitLabel='Save split'
      action={(values) => escrow.setMilestoneSplit(m.id, values)}
      trigger={
        <Button size='sm' variant='ghost'>
          Split
        </Button>
      }
    >
      <Field label='Subcontractor' htmlFor={`sp-c-${m.id}`}>
        <Select id={`sp-c-${m.id}`} name='contractorId' required defaultValue=''>
          <option value='' disabled>
            Choose…
          </option>
          {subs.map((s) => (
            <option key={s.contractor_id} value={s.contractor_id}>
              {s.company_name} ({humanize(s.trade)})
            </option>
          ))}
        </Select>
      </Field>
      <Field label='Amount ($)' htmlFor={`sp-a-${m.id}`} hint={`Up to ${money(m.amount_cents - m.retainage_cents)} after retainage`}>
        <Input id={`sp-a-${m.id}`} name='amount' inputMode='decimal' required />
      </Field>
    </FormDialog>
  );
}

function DisputeThread({ dispute, role }) {
  return (
    <div className='flex flex-col gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4'>
      <p className='flex items-center gap-2 text-sm font-semibold'>
        <AlertTriangle className='size-4 text-destructive' aria-hidden='true' /> Dispute opened by the {dispute.opened_by_role}: releases paused
      </p>
      <ol className='flex flex-col gap-2 text-sm'>
        {(dispute.messages ?? []).map((msg) => (
          <li key={msg.id} className='rounded-lg bg-background/70 px-3 py-2'>
            <span className='text-xs font-semibold capitalize text-muted-foreground'>
              {msg.author_role} · {shortDate(msg.created_at)}
            </span>
            <p className='whitespace-pre-line'>{msg.body}</p>
          </li>
        ))}
      </ol>
      <div className='flex flex-wrap gap-2'>
        <FormDialog
          title='Reply'
          submitLabel='Post'
          action={(values) => escrow.postDisputeMessage(dispute.id, values)}
          trigger={
            <Button size='sm' variant='outline'>
              <MessageSquare /> Reply
            </Button>
          }
        >
          <Field label='Message' htmlFor={`dm-${dispute.id}`} className='sm:col-span-2'>
            <Textarea id={`dm-${dispute.id}`} name='body' rows={3} required />
          </Field>
        </FormDialog>
        {role === 'manager' && (
          <FormDialog
            title='Resolve dispute'
            description='Record how it was settled. Approving lets you release funds; resubmit sends the milestone back to the contractor.'
            submitLabel='Resolve'
            action={(values) => escrow.resolveDispute(dispute.id, values)}
            trigger={<Button size='sm'>Resolve</Button>}
          >
            <Field label='Outcome' htmlFor={`ro-${dispute.id}`}>
              <Select id={`ro-${dispute.id}`} name='outcome' defaultValue='resubmit'>
                <option value='resubmit'>Contractor fixes and resubmits</option>
                <option value='approve'>Approve the milestone as is</option>
              </Select>
            </Field>
            <Field label='Resolution' htmlFor={`rr-${dispute.id}`} className='sm:col-span-2'>
              <Textarea id={`rr-${dispute.id}`} name='resolution' rows={3} required />
            </Field>
          </FormDialog>
        )}
      </div>
    </div>
  );
}

function EvidenceChip({ e }) {
  const Icon = EVIDENCE_ICONS[e.kind] ?? FileText;
  const body = (
    <>
      <Icon className='size-3.5' aria-hidden='true' /> {e.label}
    </>
  );
  const cls = 'inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs';
  if (e.url) {
    return (
      <a href={e.url} target='_blank' rel='noopener noreferrer' className={`${cls} hover:bg-secondary/40`}>
        {body}
      </a>
    );
  }
  if (e.document_id) {
    return (
      <a href={`/api/documents/${e.document_id}/preview`} target='_blank' rel='noopener noreferrer' className={`${cls} hover:bg-secondary/40`}>
        {body}
      </a>
    );
  }
  return <span className={cls}>{body}</span>;
}

function MilestoneCard({ m, data }) {
  const { role, project, waivers, members, documents } = data;
  const manager = role === 'manager';
  const contractor = role === 'gc' || role === 'sub';
  const latest = m.submissions?.[0];
  const subs = members.filter((x) => x.role === 'sub');
  const nameOf = (id) => members.find((x) => x.contractor_id === id)?.company_name ?? 'Contractor';
  const payees = m.plan?.payees?.length
    ? m.plan.payees.map((p) => ({ contractor_id: p.contractor_id, company_name: nameOf(p.contractor_id) }))
    : members.filter((x) => x.role === 'gc' || m.splits.some((s) => s.contractor_id === x.contractor_id));
  // Each payee (the GC, plus subs on a pass-through split) signs its own waiver for its own amount.
  const missing = (kind) =>
    payees.filter((p) => !waivers.some((w) => w.milestone_id === m.id && w.contractor_id === p.contractor_id && w.kind === kind));
  const thread = m.dispute ? { ...m.dispute, messages: data.disputes.find((d) => d.id === m.dispute.id)?.messages } : null;

  return (
    <li className='flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/50 p-5'>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='flex min-w-0 flex-col gap-1'>
          <h3 className='font-semibold'>
            <span className='mr-2 tabular-nums text-muted-foreground'>{m.position}.</span>
            {m.title}
          </h3>
          {m.description && <p className='text-sm text-muted-foreground'>{m.description}</p>}
          <Requirements m={m} />
        </div>
        <div className='flex shrink-0 flex-col items-end gap-1 text-right'>
          <span className='font-display text-xl font-bold tabular-nums'>{money(m.amount_cents)}</span>
          {m.retainage_cents > 0 && <span className='text-xs text-muted-foreground'>{money(m.retainage_cents)} retainage</span>}
          <StatusBadge status={m.status} />
          {m.due_on && <span className='text-xs text-muted-foreground'>Due {shortDate(m.due_on)}</span>}
        </div>
      </div>

      {m.splits.length > 0 && (
        <p className='text-sm text-muted-foreground'>Pass-through: {m.splits.map((s) => `${s.company_name} ${money(s.amount_cents)}`).join(', ')}</p>
      )}

      {latest && (
        <div className='flex flex-col gap-2 rounded-xl bg-muted/40 p-3 text-sm'>
          <p className='flex flex-wrap items-center gap-1 text-xs text-muted-foreground'>
            Submitted by {latest.company_name ?? 'contractor'} on {shortDate(latest.created_at)} <StatusBadge status={latest.status} className='px-1.5 py-0' />
          </p>
          {latest.notes && <p className='whitespace-pre-line'>{latest.notes}</p>}
          {latest.evidence.length > 0 && (
            <ul className='flex flex-wrap gap-2' aria-label='Evidence'>
              {latest.evidence.map((e) => (
                <li key={e.id}>
                  <EvidenceChip e={e} />
                </li>
              ))}
            </ul>
          )}
          {latest.decision_note && <p className='text-xs text-muted-foreground'>Decision note: {latest.decision_note}</p>}
        </div>
      )}

      {thread && <DisputeThread dispute={thread} role={role} />}

      {manager && m.status === 'approved' && (
        <div className='rounded-xl border border-border/60 p-3 text-sm'>
          {m.blockers.length ? (
            <p className='flex items-start gap-2'>
              <Lock className='mt-0.5 size-4 shrink-0 text-muted-foreground' aria-hidden='true' />
              <span>Release blocked: {m.blockers.join('; ')}.</span>
            </p>
          ) : (
            <p className='flex items-start gap-2'>
              <Check className='mt-0.5 size-4 shrink-0 text-primary' aria-hidden='true' />
              <span>
                Ready to release {m.plan?.payees.map((p) => `${money(p.amount_cents)} to ${nameOf(p.contractor_id)}`).join(' and ')}
                {m.plan?.retained_cents ? `, holding ${money(m.plan.retained_cents)} retainage` : ''}.
              </span>
            </p>
          )}
        </div>
      )}

      <div className='flex flex-wrap gap-2'>
        {contractor && project.status === 'active' && ['pending', 'submitted'].includes(m.status) && <SubmitDialog m={m} documents={documents} />}
        {manager && m.status === 'submitted' && (
          <>
            <DecideDialog m={m} decision='approve' />
            <DecideDialog m={m} decision='reject' />
          </>
        )}
        {(role === 'inspector' || manager) && m.requires_inspector_approval && !m.inspector_approved_at && ['submitted', 'approved'].includes(m.status) && (
          <ActionButton action={() => escrow.decideMilestone(m.id, { decision: 'inspector_approve' })}>Inspector sign-off</ActionButton>
        )}
        {manager && m.status === 'approved' && (
          <ActionButton
            variant='default'
            disabled={m.blockers.length > 0}
            confirm={`Release ${money(m.amount_cents - m.retainage_cents)} for "${m.title}"? This cannot be undone.`}
            action={() => escrow.releaseMilestone(m.id)}
          >
            Release funds
          </ActionButton>
        )}
        {m.requires_lien_waiver && ['approved', 'submitted'].includes(m.status) && (manager || contractor) && missing('conditional').length > 0 && (
          <WaiverDialog projectId={project.id} milestone={m} kind='conditional' contractors={missing('conditional')} documents={documents} label='Conditional waiver' />
        )}
        {m.requires_lien_waiver && m.status === 'released' && (manager || contractor) && missing('unconditional').length > 0 && (
          <WaiverDialog projectId={project.id} milestone={m} kind='unconditional' contractors={missing('unconditional')} documents={documents} label='Unconditional waiver' />
        )}
        {manager && !['released', 'cancelled'].includes(m.status) && subs.length > 0 && <SplitDialog m={m} subs={subs} />}
        {!m.dispute && !['released', 'cancelled', 'pending'].includes(m.status) && <DisputeDialog m={m} />}
      </div>
    </li>
  );
}

function FundDialog({ data }) {
  const { project, totals } = data;
  const { data: config } = useEscrowConfig();
  const { run, pending } = useAdminAction();
  if (config?.stripe) {
    return (
      <Button
        disabled={pending}
        onClick={() =>
          run(async () => {
            const result = await escrow.fundProject(project.id);
            if (result?.url) window.location.assign(result.url);
            return result;
          })
        }
      >
        Fund escrow
      </Button>
    );
  }
  return (
    <FormDialog
      title='Record a deposit'
      description={`Record money received for this project (for example a wire into the escrow partner’s trust account). Still needed: ${money(totals.funding_needed_cents)}.`}
      submitLabel='Record deposit'
      action={(values) => escrow.fundProject(project.id, values)}
      trigger={<Button>Fund escrow</Button>}
    >
      <Field label='Amount ($)' htmlFor='fund-amount' hint={project.funding_mode === 'full' ? 'Blank = the full remaining amount.' : 'Blank = enough for the next milestone.'}>
        <Input id='fund-amount' name='amount' inputMode='decimal' />
      </Field>
      <Field label='Reference' htmlFor='fund-ref'>
        <Input id='fund-ref' name='reference' placeholder='Wire #, check #' />
      </Field>
    </FormDialog>
  );
}

function RefundDialog({ data }) {
  return (
    <FormDialog
      title='Refund held funds'
      description='Returns money not committed to open milestones. Posted as a new ledger entry; nothing is edited.'
      submitLabel='Record refund'
      action={(values) => escrow.refundHeldFunds(data.project.id, values)}
      trigger={<Button variant='ghost'>Refund</Button>}
    >
      <Field label='Amount ($)' htmlFor='rf-amount'>
        <Input id='rf-amount' name='amount' inputMode='decimal' required />
      </Field>
      <Field label='Reference' htmlFor='rf-ref'>
        <Input id='rf-ref' name='reference' />
      </Field>
    </FormDialog>
  );
}

function AddMilestoneDialog({ data }) {
  const { project, members } = data;
  return (
    <FormDialog
      title='Add milestone'
      description={`Milestones must add up to the contract (${money(project.contract_cents)}) before the project can be activated; after that, use a change order.`}
      submitLabel='Add milestone'
      action={(values) => escrow.addMilestone(project.id, values)}
      trigger={<Button variant='outline'>Add milestone</Button>}
    >
      <Field label='Title' htmlFor='am-title' className='sm:col-span-2'>
        <Input id='am-title' name='title' required />
      </Field>
      <Field label='Amount ($)' htmlFor='am-amount'>
        <Input id='am-amount' name='amount' inputMode='decimal' required />
      </Field>
      <Field label='Due' htmlFor='am-due'>
        <Input id='am-due' name='dueOn' type='date' />
      </Field>
      <Field label='Retainage override (%)' htmlFor='am-ret' hint={`Blank = the project rate (${project.retainage_bps / 100}%).`}>
        <Input id='am-ret' name='retainagePct' inputMode='decimal' />
      </Field>
      <Field label='Assigned to' htmlFor='am-assignee'>
        <Select id='am-assignee' name='assigneeContractorId' defaultValue=''>
          <option value=''>General contractor</option>
          {members
            .filter((x) => x.role === 'sub')
            .map((x) => (
              <option key={x.contractor_id} value={x.contractor_id}>
                {x.company_name}
              </option>
            ))}
        </Select>
      </Field>
      <Field label='Lien waivers' htmlFor='am-lien'>
        <Select id='am-lien' name='requiresLienWaiver' defaultValue='true'>
          <option value='true'>Required before release</option>
          <option value='false'>Not required</option>
        </Select>
      </Field>
      <fieldset className='flex flex-col gap-2 text-sm sm:col-span-2'>
        <legend className='mb-1 font-medium'>Evidence required</legend>
        <label className='flex items-center gap-2'>
          <input type='checkbox' name='requiresPhotos' defaultChecked /> Photos
        </label>
        <label className='flex items-center gap-2'>
          <input type='checkbox' name='requiresInspection' /> Inspection report
        </label>
        <label className='flex items-center gap-2'>
          <input type='checkbox' name='requiresInspectorApproval' /> Third-party inspector sign-off
        </label>
      </fieldset>
    </FormDialog>
  );
}

function ManagerActions({ data }) {
  const { project, totals, members } = data;
  const status = project.status;
  const gc = members.filter((x) => x.role === 'gc');
  return (
    <>
      {status === 'draft' && (
        <ActionButton variant='default' action={() => escrow.setProjectStatus(project.id, 'active')}>
          Activate project
        </ActionButton>
      )}
      {status === 'active' && <ActionButton action={() => escrow.setProjectStatus(project.id, 'on_hold')}>Put on hold</ActionButton>}
      {status === 'on_hold' && <ActionButton action={() => escrow.setProjectStatus(project.id, 'active')}>Resume</ActionButton>}
      {!CLOSED.includes(status) && totals.funding_needed_cents > 0 && <FundDialog data={data} />}
      {!CLOSED.includes(status) && <AddMilestoneDialog data={data} />}
      {totals.retained_cents > 0 && status === 'active' && data.milestones.every((m) => ['released', 'cancelled'].includes(m.status)) && (
        <>
          {!data.waivers.some((w) => w.milestone_id === null && w.kind === 'conditional') && gc.length > 0 && (
            <WaiverDialog projectId={project.id} kind='conditional' contractors={gc} documents={data.documents} label='Final waiver' />
          )}
          <ActionButton confirm={`Release ${money(totals.retained_cents)} retainage and mark the project complete?`} action={() => escrow.releaseRetainage(project.id)}>
            Release retainage
          </ActionButton>
        </>
      )}
      {totals.held_cents > 0 && <RefundDialog data={data} />}
    </>
  );
}

function ChangeOrderDialog({ data }) {
  return (
    <FormDialog
      title='Propose a change order'
      description='Changes to scope, price or schedule. Nothing changes until the landlord approves.'
      submitLabel='Propose'
      action={(values) => escrow.proposeChangeOrder(data.project.id, values)}
      trigger={
        <Button size='sm' variant='outline'>
          Propose change order
        </Button>
      }
    >
      <Field label='Title' htmlFor='co-title' className='sm:col-span-2'>
        <Input id='co-title' name='title' required />
      </Field>
      <Field label='Price change ($)' htmlFor='co-amount' hint='Negative for a credit.'>
        <Input id='co-amount' name='amountDelta' inputMode='decimal' defaultValue='0' />
      </Field>
      <Field label='Schedule change (days)' htmlFor='co-days'>
        <Input id='co-days' name='daysDelta' type='number' defaultValue='0' />
      </Field>
      <Field label='Applies to milestone' htmlFor='co-ms' className='sm:col-span-2'>
        <Select id='co-ms' name='milestoneId' defaultValue=''>
          <option value=''>New milestone (additions only)</option>
          {data.milestones
            .filter((m) => !['released', 'cancelled'].includes(m.status))
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.position}. {m.title}
              </option>
            ))}
        </Select>
      </Field>
      <Field label='Reason' htmlFor='co-reason' className='sm:col-span-2'>
        <Textarea id='co-reason' name='reason' rows={3} />
      </Field>
    </FormDialog>
  );
}

function ChangeOrders({ data }) {
  const manager = data.role === 'manager';
  if (!manager && data.role !== 'gc') return null;
  return (
    <section aria-labelledby='co-heading' className='flex flex-col gap-3'>
      <div className='flex items-center justify-between gap-2'>
        <h2 id='co-heading' className='text-xl font-semibold'>
          Change orders
        </h2>
        {!CLOSED.includes(data.project.status) && <ChangeOrderDialog data={data} />}
      </div>
      <TableShell label='Change orders'>
        <thead>
          <tr>
            <Th>Change</Th>
            <Th>Requested by</Th>
            <Th className='text-right'>Price</Th>
            <Th className='text-right'>Days</Th>
            <Th>Status</Th>
            <Th>
              <span className='sr-only'>Decide</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {data.changeOrders.length === 0 && <EmptyRow colSpan={6}>No change orders.</EmptyRow>}
          {data.changeOrders.map((o) => (
            <tr key={o.id}>
              <Td className='font-medium'>
                {o.title}
                {o.reason && <span className='block text-xs font-normal text-muted-foreground'>{o.reason}</span>}
              </Td>
              <Td className='text-muted-foreground'>{o.company_name ?? 'Landlord'}</Td>
              <Td className='text-right tabular-nums'>
                {o.amount_delta_cents >= 0 ? '+' : '−'}
                {money(Math.abs(o.amount_delta_cents))}
              </Td>
              <Td className='text-right tabular-nums'>{o.days_delta > 0 ? `+${o.days_delta}` : o.days_delta}</Td>
              <Td>
                <StatusBadge status={o.status} />
              </Td>
              <Td className='text-right'>
                {manager && o.status === 'proposed' && (
                  <span className='flex justify-end gap-2'>
                    <ActionButton variant='default' action={() => escrow.decideChangeOrder(o.id, true)}>
                      Approve
                    </ActionButton>
                    <ActionButton action={() => escrow.decideChangeOrder(o.id, false)}>Reject</ActionButton>
                  </span>
                )}
              </Td>
            </tr>
          ))}
        </tbody>
      </TableShell>
    </section>
  );
}

function Ledger({ entries }) {
  return (
    <section aria-labelledby='ledger-heading' className='flex flex-col gap-3'>
      <h2 id='ledger-heading' className='text-xl font-semibold'>
        Ledger
      </h2>
      <p className='text-sm text-muted-foreground'>Append-only, double-entry. Corrections are new entries; nothing is edited or deleted.</p>
      <TableShell label='Escrow ledger'>
        <thead>
          <tr>
            <Th>Date</Th>
            <Th>Entry</Th>
            <Th>Memo</Th>
            <Th>Debit → Credit</Th>
            <Th>Method</Th>
            <Th className='text-right'>Amount</Th>
          </tr>
        </thead>
        <tbody>
          {entries.length === 0 && <EmptyRow colSpan={6}>No money has moved yet.</EmptyRow>}
          {entries.map((e) => (
            <tr key={e.id}>
              <Td className='whitespace-nowrap text-muted-foreground'>{shortDate(e.created_at)}</Td>
              <Td>
                <StatusBadge status={e.entry_type} />
              </Td>
              <Td>
                {e.memo}
                {e.contractor_name && <span className='block text-xs text-muted-foreground'>{e.contractor_name}</span>}
              </Td>
              <Td className='whitespace-nowrap text-xs text-muted-foreground'>
                {humanize(e.debit_account)} → {humanize(e.credit_account)}
              </Td>
              <Td className='text-xs text-muted-foreground'>{e.method === 'stripe' ? `Stripe ${e.stripe_object_id ?? ''}` : 'Manual'}</Td>
              <Td className='text-right tabular-nums'>{money(e.amount_cents)}</Td>
            </tr>
          ))}
        </tbody>
      </TableShell>
    </section>
  );
}

function AddSubDialog({ projectId }) {
  return (
    <FormDialog
      title='Add a subcontractor'
      description='Adds your sub to this project. The landlord can then route a pass-through payment to them.'
      submitLabel='Add'
      action={(values) => escrow.addSubcontractor({ ...values, projectId })}
      trigger={
        <Button size='sm' variant='outline'>
          Add subcontractor
        </Button>
      }
    >
      <Field label='Company name' htmlFor='as-company' className='sm:col-span-2'>
        <Input id='as-company' name='companyName' required />
      </Field>
      <Field label='Email' htmlFor='as-email'>
        <Input id='as-email' name='email' type='email' />
      </Field>
      <Field label='Trade' htmlFor='as-trade'>
        <Select id='as-trade' name='trade' defaultValue='electrical'>
          {escrow.CONTRACTOR_TRADES.filter((t) => t !== 'inspection').map((t) => (
            <option key={t} value={t}>
              {humanize(t)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label='License number' htmlFor='as-license'>
        <Input id='as-license' name='licenseNumber' />
      </Field>
      <Field label='Insurance expires' htmlFor='as-coi'>
        <Input id='as-coi' name='coiExpiresOn' type='date' />
      </Field>
    </FormDialog>
  );
}

function SidePanel({ data, documentsHref }) {
  const { members, waivers, project, documents } = data;
  return (
    <aside className='flex flex-col gap-6'>
      <section aria-labelledby='team-heading' className='flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/50 p-5'>
        <h2 id='team-heading' className='text-lg font-semibold'>
          Team
        </h2>
        <ul className='flex flex-col gap-2 text-sm'>
          {members.map((x) => (
            <li key={x.contractor_id} className='flex items-center justify-between gap-2'>
              <span>
                <span className='font-medium'>{x.company_name}</span>
                <span className='block text-xs capitalize text-muted-foreground'>
                  {x.role === 'gc' ? 'General contractor' : x.role} · {humanize(x.trade)}
                </span>
              </span>
              {x.role !== 'inspector' && <span className='text-xs text-muted-foreground'>{x.payouts_enabled ? 'Payouts on' : 'Manual payouts'}</span>}
            </li>
          ))}
          {members.length === 0 && <li className='text-muted-foreground'>No contractor assigned yet.</li>}
        </ul>
        {data.role === 'gc' && <AddSubDialog projectId={project.id} />}
      </section>
      <section aria-labelledby='waivers-heading' className='flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/50 p-5'>
        <h2 id='waivers-heading' className='text-lg font-semibold'>
          Lien waivers
        </h2>
        {waivers.length === 0 ? (
          <p className='text-sm text-muted-foreground'>None recorded yet.</p>
        ) : (
          <ul className='flex flex-col gap-2 text-sm'>
            {waivers.map((w) => (
              <li key={w.id} className='flex items-center justify-between gap-2'>
                <span>
                  <span className='font-medium'>{w.company_name}</span>
                  <span className='block text-xs text-muted-foreground'>
                    {w.scope === 'final' ? 'Final' : (data.milestones.find((m) => m.id === w.milestone_id)?.title ?? 'Progress')} · {shortDate(w.signed_on)}
                  </span>
                </span>
                <span className='flex flex-col items-end gap-1'>
                  <StatusBadge status={w.kind} />
                  <span className='text-xs tabular-nums'>{money(w.through_amount_cents)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby='docs-heading' className='flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/50 p-5'>
        <div className='flex items-center justify-between gap-2'>
          <h2 id='docs-heading' className='text-lg font-semibold'>
            Documents
          </h2>
          <Link href={documentsHref} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
            Library
          </Link>
        </div>
        {documents.length === 0 ? (
          <p className='text-sm text-muted-foreground'>No files on this project yet.</p>
        ) : (
          <ul className='flex flex-col gap-1.5 text-sm'>
            {documents.slice(0, 8).map((d) => (
              <li key={d.id} className='flex items-center justify-between gap-2'>
                <span className='min-w-0 truncate'>{d.title}</span>
                <span className='shrink-0 text-xs text-muted-foreground'>{humanize(d.category)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}

/** Project detail, shared by the landlord dashboard and the contractor portal; actions follow the caller's role. */
export default function EscrowProjectView({ projectId, backHref = '/admin/escrow', backLabel = 'Escrow', documentsHref = '/admin/documents' }) {
  const { data, error, isLoading } = useEscrowProject(projectId);
  const { data: config } = useEscrowConfig();
  const project = data?.project;
  return (
    <>
      <PageHeader
        title={project ? project.title : 'Project'}
        description={
          project
            ? `${project.property_name}${project.unit_name ? ` · ${project.unit_name}` : ''} · ${humanize(project.kind)} · contract ${money(project.contract_cents)} · ${project.retainage_bps / 100}% retainage${project.target_completion_on ? ` · target ${shortDate(project.target_completion_on)}` : ''}`
            : undefined
        }
      >
        <Link href={backHref} className={buttonVariants({ variant: 'ghost' })}>
          <ArrowLeft /> {backLabel}
        </Link>
        {data?.role === 'manager' && <ManagerActions data={data} />}
      </PageHeader>

      <QueryState error={error} isLoading={isLoading}>
        {data && (
          <>
            <div className='flex flex-wrap items-center gap-3 text-sm'>
              <StatusBadge status={project.status} />
              {project.gc_name && <span className='text-muted-foreground'>GC: {project.gc_name}</span>}
              <span className='text-muted-foreground'>Funding: {project.funding_mode === 'full' ? 'whole contract up front' : 'milestone by milestone'}</span>
              {data.role !== 'manager' && <span className='text-muted-foreground'>You are the {data.role === 'gc' ? 'general contractor' : data.role === 'sub' ? 'subcontractor' : 'inspector'}</span>}
            </div>
            {data.role !== 'sub' && <EscrowKpis totals={data.totals} />}
            {data.role === 'manager' && data.totals.funding_needed_cents > 0 && !CLOSED.includes(project.status) && (
              <p role='status' className='rounded-xl border border-border/70 bg-muted/40 px-4 py-3 text-sm'>
                {money(data.totals.funding_needed_cents)} of the contract is not funded yet.
                {project.funding_mode === 'per_milestone' ? ' Fund at least the next milestone before it can be released.' : ''}
              </p>
            )}
            {project.scope && <p className='max-w-3xl whitespace-pre-line text-sm leading-relaxed'>{project.scope}</p>}

            <div className='grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'>
              <section aria-labelledby='milestones-heading' className='flex flex-col gap-3'>
                <h2 id='milestones-heading' className='text-xl font-semibold'>
                  Milestones
                </h2>
                {data.milestones.length === 0 ? (
                  <p className='rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground'>
                    {data.role === 'manager' ? 'No milestones yet. Add them so they add up to the contract amount.' : 'No milestones assigned to you yet.'}
                  </p>
                ) : (
                  <ol className='flex flex-col gap-3'>
                    {data.milestones.map((m) => (
                      <MilestoneCard key={m.id} m={m} data={data} />
                    ))}
                  </ol>
                )}
              </section>
              <SidePanel data={data} documentsHref={documentsHref} />
            </div>

            <ChangeOrders data={data} />
            {data.role !== 'sub' && <Ledger entries={data.ledger} />}
          </>
        )}
      </QueryState>
      <EscrowDisclosure demo={config?.demo} stripe={config?.stripe} />
    </>
  );
}
