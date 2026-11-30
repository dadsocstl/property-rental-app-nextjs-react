'use client';

import { LegalAdviceDisclaimer, SampleBadge } from '@/components/transparency/Disclaimer';
import RequireSession from '@/components/RequireSession';
import Spinner from '@/components/Spinner';
import { Button } from '@/components/ui/button';
import { useLeaseScan, useLeaseScans, useTransparencyAction } from '@/hooks/use-transparency';
import * as transparency from '@/lib/transparency';
import { DEMO_DATA } from '@/lib/dev';
import { LEASE_SCAN_ACCEPT, LEASE_SCAN_DISCLAIMER } from '@/lib/transparency';
import { useState } from 'react';

const TONE = {
  high: 'border-destructive/40 bg-destructive/10',
  medium: 'border-primary/30 bg-primary/10',
  low: 'border-border bg-card/40',
  info: 'border-border bg-card/40',
};

function FlagList({ flags }) {
  if (!flags?.length) {
    return <p className='text-sm text-muted-foreground'>No rule-based flags were found in the extracted text. That does not mean the lease is safe or complete.</p>;
  }
  return (
    <ul className='flex flex-col gap-3'>
      {flags.map((flag) => (
        <li key={flag.id ?? `${flag.rule_id}-${flag.char_start}`} className={`rounded-xl border p-4 ${TONE[flag.severity] ?? TONE.info}`}>
          <div className='mb-1 flex flex-wrap items-center gap-2'>
            <p className='font-display font-bold'>{flag.title}</p>
            <span className='text-xs uppercase tracking-wide text-muted-foreground'>{flag.severity} · {flag.source}</span>
          </div>
          {flag.clause_citation && <p className='text-xs text-muted-foreground'>{flag.clause_citation}</p>}
          {flag.excerpt && <blockquote className='my-2 border-l-2 border-border pl-3 text-sm italic'>{flag.excerpt}</blockquote>}
          <p className='text-sm leading-relaxed'>{flag.explanation}</p>
        </li>
      ))}
    </ul>
  );
}

function ScanDetail({ id, onDeleted }) {
  const { data, isLoading } = useLeaseScan(id);
  const { run, pending } = useTransparencyAction();
  if (isLoading) return <Spinner loading />;
  if (!data) return <p>Scan not found.</p>;
  return (
    <div className='flex flex-col gap-4'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div>
          <h2 className='font-display text-2xl font-bold'>{data.title}</h2>
          <p className='text-sm text-muted-foreground'>
            {data.file_name} · {data.status}
            {data.rules_version ? ` · rules ${data.rules_version}` : ''}
            {data.llm_used ? ' · optional model pass used' : ''}
          </p>
        </div>
        <div className='flex items-center gap-2'>
          <SampleBadge show={data.is_sample} />
          <Button
            variant='outline'
            disabled={pending}
            onClick={async () => {
              const result = await run(() => transparency.deleteLeaseScan(id));
              if (result) onDeleted?.();
            }}
          >
            Delete
          </Button>
        </div>
      </div>
      <LegalAdviceDisclaimer />
      <FlagList flags={data.flags} />
    </div>
  );
}

export default function LeaseScanView() {
  const { data: scans, isLoading, mutate } = useLeaseScans();
  const { pending } = useTransparencyAction();
  const [selected, setSelected] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);

  async function onUpload(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (DEMO_DATA) {
      setError('Uploads are disabled in demo mode. Choose the sample scan below; files stay in this browser.');
      return;
    }
    if (!agreed) {
      setError('Confirm the disclaimer before uploading.');
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.set('file', file);
      form.set('disclaimerAccepted', 'true');
      const response = await fetch('/api/lease-scans/upload', { method: 'POST', body: form });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Upload failed.');
      await mutate();
      setSelected(json.scan?.id ?? null);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  return (
    <RequireSession message='Sign in to scan a lease. Results stay private to your account.'>
      <section className='container m-auto flex max-w-3xl flex-col gap-8 px-6 py-10'>
        <header className='flex flex-col gap-2'>
          <h1 className='font-display text-3xl font-bold'>Lease clause scanner</h1>
          <LegalAdviceDisclaimer />
        </header>

        <div className='rounded-xl border border-border/70 bg-card/40 p-5'>
          <label className='flex items-start gap-2 text-sm'>
            <input type='checkbox' className='mt-1' checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>{LEASE_SCAN_DISCLAIMER}</span>
          </label>
          <div className='mt-4'>
            <input type='file' accept={LEASE_SCAN_ACCEPT} disabled={DEMO_DATA || !agreed || uploading || pending} onChange={onUpload} />
          </div>
          {DEMO_DATA ? <p className='mt-2 text-sm text-muted-foreground'>Uploads are disabled in demo mode. Choose the seeded sample scan below; files are not sent to the server.</p> : null}
          {uploading && <p className='mt-2 text-sm text-muted-foreground'>Extracting text and running the rules…</p>}
          {error && <p className='mt-2 text-sm text-destructive'>{error}</p>}
        </div>

        {isLoading ? (
          <Spinner loading />
        ) : (
          <div className='grid gap-6 md:grid-cols-[14rem_minmax(0,1fr)]'>
            <aside>
              <h2 className='mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground'>Your scans</h2>
              <ul className='flex flex-col gap-1 text-sm'>
                {(scans ?? []).map((scan) => (
                  <li key={scan.id}>
                    <button
                      type='button'
                      className={`w-full rounded-lg px-3 py-2 text-left hover:bg-secondary/60 ${selected === scan.id ? 'bg-secondary' : ''}`}
                      onClick={() => setSelected(scan.id)}
                    >
                      <span className='block font-medium'>{scan.title}</span>
                      <span className='text-xs text-muted-foreground'>
                        {String(scan.created_at).slice(0, 10)} · {scan.flag_count} flag(s)
                      </span>
                    </button>
                  </li>
                ))}
                {(scans ?? []).length === 0 && <li className='text-muted-foreground'>No scans yet.</li>}
              </ul>
            </aside>
            <div>
              {selected ? (
                <ScanDetail
                  id={selected}
                  onDeleted={() => {
                    setSelected(null);
                    mutate();
                  }}
                />
              ) : (
                <p className='text-sm text-muted-foreground'>Upload a PDF or Word lease, or pick a previous scan. Only you can see these results.</p>
              )}
            </div>
          </div>
        )}
      </section>
    </RequireSession>
  );
}
