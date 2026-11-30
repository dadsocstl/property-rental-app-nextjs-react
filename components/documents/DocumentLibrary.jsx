'use client';

import DocumentPreview from '@/components/documents/DocumentPreview';
import ReceiptsView from '@/components/documents/ReceiptsView';
import TemplatesView from '@/components/documents/TemplatesView';
import {
  PageHeader,
  QueryState,
  TableShell,
  Td,
  Th,
  humanize,
  money,
  shortDate,
} from '@/components/admin/primitives';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useSession } from '@/context/SessionContext';
import {
  useDocumentAction,
  useDocumentLinks,
  useDocumentShares,
  useDocumentVersions,
  useDocuments,
  useShareTargets,
} from '@/hooks/use-documents';
import {
  ACCEPT_ATTRIBUTE,
  DOCUMENT_CATEGORIES,
  SHARE_ROLES,
  categoryLabel,
  formatBytes,
  getDocumentFileUrl,
  restoreDocument,
  revokeDocumentShare,
  shareDocument,
  softDeleteDocument,
  updateDocument,
  uploadDocument,
} from '@/lib/documents';
import { cn } from '@/lib/utils';
import { Folder, RotateCcw, Share2, Trash2, Upload, X } from 'lucide-react';
import { useMemo, useState, useCallback } from 'react';
import { toast } from 'react-toastify';

const TABS = [
  ['library', 'Library'],
  ['receipts', 'Receipts'],
  ['templates', 'Templates'],
  ['trash', 'Trash'],
];

export default function DocumentLibrary({
  title = 'Documents',
  description = 'Store leases, receipts, insurance certificates and other files. Each person only sees what they are allowed to.',
  variant = 'manager',
}) {
  const { session } = useSession();
  const role = session?.user?.role;
  const isManager = role === 'admin' || role === 'landlord';
  const [tab, setTab] = useState('library');
  const [filters, setFilters] = useState({ q: '', category: '', propertyId: '', unitId: '', leaseId: '', from: '', to: '' });
  const [openId, setOpenId] = useState(null);
  const [uploading, setUploading] = useState(false);

  const queryFilters = useMemo(() => {
    const next = {
      q: filters.q || undefined,
      category: filters.category || undefined,
      propertyId: filters.propertyId || undefined,
      unitId: filters.unitId || undefined,
      leaseId: filters.leaseId || undefined,
      from: filters.from || undefined,
      to: filters.to || undefined,
    };
    if (tab === 'trash') {
      next.includeDeleted = true;
      next.onlyDeleted = true;
    }
    if (tab === 'receipts') next.category = 'receipt';
    return next;
  }, [filters, tab]);

  const { data, error, isLoading } = useDocuments(queryFilters, tab === 'library' || tab === 'trash');
  const list = data;
  const { data: links } = useDocumentLinks();
  const { run, pending } = useDocumentAction();

  const tabs = TABS.filter(([id]) => (id === 'trash' ? isManager : true));
  const openDoc = (list ?? []).find((d) => d.id === openId) ?? null;

  return (
    <div id='documents' className='flex flex-col gap-6'>
      <PageHeader title={title} description={description}>
        {tab !== 'templates' && (
          <UploadButton
            variant={variant}
            links={links}
            busy={uploading || pending}
            onUpload={async (files, meta, { documentId } = {}) => {
              setUploading(true);
              try {
                for (const file of files) {
                  await uploadDocument(file, meta, { documentId });
                }
                toast.success(files.length === 1 ? 'Document uploaded.' : `${files.length} documents uploaded.`);
                const { refreshDb } = await import('@/hooks/use-data');
                await refreshDb();
              } catch (err) {
                toast.error(err.message);
              } finally {
                setUploading(false);
              }
            }}
          />
        )}
      </PageHeader>

      <div className='flex flex-wrap gap-1 border-b border-border/60' role='tablist' aria-label='Document views'>
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type='button'
            role='tab'
            aria-selected={tab === id}
            className={cn(
              'rounded-t-lg px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground',
              tab === id && 'bg-secondary text-foreground'
            )}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'templates' && <TemplatesView />}

      {tab === 'receipts' && (
        <QueryState error={error} isLoading={false}>
          <ReceiptsView filters={queryFilters} onOpen={(doc) => setOpenId(doc.id)} />
        </QueryState>
      )}

      {(tab === 'library' || tab === 'trash') && (
        <>
          <FilterBar filters={filters} setFilters={setFilters} links={links} />
          <QueryState error={error} isLoading={isLoading}>
            <DocumentTable
              rows={list ?? []}
              empty={
                tab === 'trash'
                  ? 'The trash is empty.'
                  : 'No documents yet. Upload a PDF, a Word file or a receipt photo to get started.'
              }
              onOpen={setOpenId}
            />
          </QueryState>
        </>
      )}

      {openDoc && (
        <DocumentDialog
          doc={openDoc}
          isManager={isManager}
          links={links}
          pending={pending}
          onClose={() => setOpenId(null)}
          onSave={(values) => run(() => updateDocument(openDoc.id, values))}
          onDelete={() => run(() => softDeleteDocument(openDoc.id)).then((ok) => ok && setOpenId(null))}
          onRestore={() => run(() => restoreDocument(openDoc.id))}
          onVersion={async (file) => {
            try {
              await uploadDocument(file, {}, { documentId: openDoc.id });
              toast.success('New version uploaded.');
              const { refreshDb } = await import('@/hooks/use-data');
              await refreshDb();
            } catch (err) {
              toast.error(err.message);
            }
          }}
        />
      )}
    </div>
  );
}

function FilterBar({ filters, setFilters, links }) {
  const set = (key) => (event) => setFilters((f) => ({ ...f, [key]: event.target.value }));
  return (
    <div className='grid gap-3 rounded-xl border border-border/60 bg-card/40 p-4 sm:grid-cols-2 lg:grid-cols-4'>
      <label className='flex flex-col gap-1 text-sm sm:col-span-2'>
        Search title, tag or vendor
        <input
          type='search'
          className='rounded-md border border-input bg-background px-3 py-2'
          value={filters.q}
          onChange={set('q')}
          placeholder='Search…'
        />
      </label>
      <label className='flex flex-col gap-1 text-sm'>
        Category
        <select className='rounded-md border border-input bg-background px-3 py-2' value={filters.category} onChange={set('category')}>
          <option value=''>All categories</option>
          {DOCUMENT_CATEGORIES.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className='flex flex-col gap-1 text-sm'>
        Property
        <select className='rounded-md border border-input bg-background px-3 py-2' value={filters.propertyId} onChange={set('propertyId')}>
          <option value=''>All properties</option>
          {(links?.properties ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className='flex flex-col gap-1 text-sm'>
        Unit
        <select className='rounded-md border border-input bg-background px-3 py-2' value={filters.unitId} onChange={set('unitId')}>
          <option value=''>All units</option>
          {(links?.units ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.property_name ? `${u.property_name} · ${u.name}` : u.name}
            </option>
          ))}
        </select>
      </label>
      <label className='flex flex-col gap-1 text-sm'>
        Lease
        <select className='rounded-md border border-input bg-background px-3 py-2' value={filters.leaseId} onChange={set('leaseId')}>
          <option value=''>All leases</option>
          {(links?.leases ?? []).map((l) => (
            <option key={l.id} value={l.id}>
              {[l.property_name, l.unit_name, l.first_name, l.last_name].filter(Boolean).join(' · ')}
            </option>
          ))}
        </select>
      </label>
      <label className='flex flex-col gap-1 text-sm'>
        From
        <input type='date' className='rounded-md border border-input bg-background px-3 py-2' value={filters.from} onChange={set('from')} />
      </label>
      <label className='flex flex-col gap-1 text-sm'>
        To
        <input type='date' className='rounded-md border border-input bg-background px-3 py-2' value={filters.to} onChange={set('to')} />
      </label>
    </div>
  );
}

function DocumentTable({ rows, empty, onOpen }) {
  const today = new Date().toISOString().slice(0, 10);
  const grouped = useMemo(() => {
    const map = new Map();
    for (const row of rows) {
      const key = row.category || 'other';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }
    return [...map.entries()];
  }, [rows]);

  if (!rows.length) {
    return (
      <div className='flex flex-col items-center gap-2 rounded-xl border border-dashed border-border p-10 text-center'>
        <Folder className='size-8 text-muted-foreground' aria-hidden='true' />
        <p className='max-w-md text-sm text-muted-foreground'>{empty}</p>
      </div>
    );
  }

  return (
    <div className='flex flex-col gap-6'>
      {grouped.map(([category, items]) => (
        <section key={category} className='flex flex-col gap-2'>
          <h2 className='text-sm font-semibold uppercase tracking-wider text-muted-foreground'>
            {categoryLabel(category)} · {items.length}
          </h2>
          <TableShell label={categoryLabel(category)}>
            <thead>
              <tr>
                <Th>Title</Th>
                <Th>Linked to</Th>
                <Th>Updated</Th>
                <Th>Size</Th>
                <Th>
                  <span className='sr-only'>Status</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => {
                const expiring = row.expires_on && row.expires_on <= new Date(Date.now() + 60 * 86400_000).toISOString().slice(0, 10);
                const expired = row.expires_on && row.expires_on < today;
                return (
                  <tr key={row.id} className='cursor-pointer hover:bg-secondary/40' onClick={() => onOpen(row.id)}>
                    <Td>
                      <button type='button' className='text-left font-medium hover:underline' onClick={() => onOpen(row.id)}>
                        {row.title}
                      </button>
                      {row.is_sample && <span className='ml-2 text-xs uppercase tracking-wider text-muted-foreground'>Sample</span>}
                      {row.vendor_name && <p className='text-sm text-muted-foreground'>{row.vendor_name}</p>}
                    </Td>
                    <Td className='text-muted-foreground'>
                      {[row.property_name, row.unit_name].filter(Boolean).join(' · ') || '—'}
                    </Td>
                    <Td>{shortDate(row.updated_at || row.created_at)}</Td>
                    <Td className='tabular-nums'>{row.size_bytes != null ? formatBytes(row.size_bytes) : '—'}</Td>
                    <Td>
                      {expired && (
                        <span className='inline-flex items-center rounded-full bg-destructive/15 px-2.5 py-0.5 text-xs font-semibold text-destructive ring-1 ring-inset ring-destructive/40'>
                          Expired {shortDate(row.expires_on)}
                        </span>
                      )}
                      {!expired && expiring && (
                        <span className='inline-flex items-center rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-semibold text-primary ring-1 ring-inset ring-primary/40'>
                          Expires {shortDate(row.expires_on)}
                        </span>
                      )}
                      {row.category === 'receipt' && row.amount_cents != null && (
                        <span className='text-sm tabular-nums'>{money(row.amount_cents, { precise: true })}</span>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </TableShell>
        </section>
      ))}
    </div>
  );
}

function UploadButton({ onUpload, links, busy, variant }) {
  const [open, setOpen] = useState(false);
  const [drag, setDrag] = useState(false);
  const [files, setFiles] = useState([]);
  const [meta, setMeta] = useState({
    title: '',
    category: variant === 'renter' ? 'receipt' : 'other',
    propertyId: '',
    unitId: '',
    leaseId: '',
    vendorName: '',
    amount: '',
    receiptDate: '',
    taxCategory: 'supplies',
    expiresOn: '',
    tags: '',
  });

  const addFiles = (list) => setFiles((current) => [...current, ...[...list]]);

  async function submit(event) {
    event.preventDefault();
    if (!files.length) {
      toast.error('Choose at least one file.');
      return;
    }
    const payload = {
      title: meta.title || files[0].name.replace(/\.[^.]+$/, ''),
      category: meta.category,
      propertyId: meta.propertyId || undefined,
      unitId: meta.unitId || undefined,
      leaseId: meta.leaseId || undefined,
      vendorName: meta.vendorName || undefined,
      amountCents: meta.amount ? Math.round(Number(meta.amount) * 100) : undefined,
      receiptDate: meta.receiptDate || undefined,
      taxCategory: meta.category === 'receipt' ? meta.taxCategory : undefined,
      expiresOn: meta.expiresOn || undefined,
      tags: meta.tags ? meta.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
    };
    await onUpload(files, payload);
    setFiles([]);
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button onClick={() => setOpen(true)}>
        <Upload /> Upload
      </Button>
      <DialogContent className='max-h-[90vh] overflow-y-auto sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>Upload documents</DialogTitle>
          <DialogDescription>PDF, Word (.docx) or receipt photos (JPG, PNG, HEIC), up to 25 MB each.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className='flex flex-col gap-4'>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              addFiles(e.dataTransfer.files);
            }}
            className={cn(
              'flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center text-sm',
              drag ? 'border-primary bg-primary/5' : 'border-border'
            )}
          >
            <Upload className='size-6 text-muted-foreground' aria-hidden='true' />
            <p>Drag and drop files here, or</p>
            <label className='cursor-pointer font-medium text-primary underline-offset-4 hover:underline'>
              browse
              <input
                type='file'
                multiple
                accept={ACCEPT_ATTRIBUTE}
                className='sr-only'
                onChange={(e) => {
                  addFiles(e.target.files ?? []);
                  e.target.value = '';
                }}
              />
            </label>
            {files.length > 0 && (
              <ul className='mt-2 w-full text-left text-sm'>
                {files.map((file, i) => (
                  <li key={`${file.name}-${i}`} className='flex items-center justify-between gap-2 py-1'>
                    <span className='truncate'>
                      {file.name} · {formatBytes(file.size)}
                    </span>
                    <button type='button' className='text-muted-foreground hover:text-foreground' onClick={() => setFiles((f) => f.filter((_, j) => j !== i))} aria-label={`Remove ${file.name}`}>
                      <X className='size-4' />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className='grid gap-3 sm:grid-cols-2'>
            <label className='flex flex-col gap-1 text-sm sm:col-span-2'>
              Title
              <input className='rounded-md border border-input bg-background px-3 py-2' value={meta.title} onChange={(e) => setMeta({ ...meta, title: e.target.value })} placeholder='Uses the file name if left blank' />
            </label>
            <label className='flex flex-col gap-1 text-sm'>
              Category
              <select className='rounded-md border border-input bg-background px-3 py-2' value={meta.category} onChange={(e) => setMeta({ ...meta, category: e.target.value })}>
                {DOCUMENT_CATEGORIES.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className='flex flex-col gap-1 text-sm'>
              Tags
              <input className='rounded-md border border-input bg-background px-3 py-2' value={meta.tags} onChange={(e) => setMeta({ ...meta, tags: e.target.value })} placeholder='comma, separated' />
            </label>
            <label className='flex flex-col gap-1 text-sm'>
              Property
              <select className='rounded-md border border-input bg-background px-3 py-2' value={meta.propertyId} onChange={(e) => setMeta({ ...meta, propertyId: e.target.value })}>
                <option value=''>Not linked</option>
                {(links?.properties ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className='flex flex-col gap-1 text-sm'>
              Unit
              <select className='rounded-md border border-input bg-background px-3 py-2' value={meta.unitId} onChange={(e) => setMeta({ ...meta, unitId: e.target.value })}>
                <option value=''>Not linked</option>
                {(links?.units ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.property_name ? `${u.property_name} · ${u.name}` : u.name}
                  </option>
                ))}
              </select>
            </label>
            {meta.category === 'receipt' && (
              <>
                <label className='flex flex-col gap-1 text-sm'>
                  Vendor
                  <input className='rounded-md border border-input bg-background px-3 py-2' value={meta.vendorName} onChange={(e) => setMeta({ ...meta, vendorName: e.target.value })} />
                </label>
                <label className='flex flex-col gap-1 text-sm'>
                  Amount (USD)
                  <input type='number' min='0' step='0.01' className='rounded-md border border-input bg-background px-3 py-2' value={meta.amount} onChange={(e) => setMeta({ ...meta, amount: e.target.value })} />
                </label>
                <label className='flex flex-col gap-1 text-sm'>
                  Receipt date
                  <input type='date' className='rounded-md border border-input bg-background px-3 py-2' value={meta.receiptDate} onChange={(e) => setMeta({ ...meta, receiptDate: e.target.value })} />
                </label>
              </>
            )}
            {(meta.category === 'insurance_coi' || meta.category === 'lease' || meta.category === 'permit') && (
              <label className='flex flex-col gap-1 text-sm'>
                Expires
                <input type='date' className='rounded-md border border-input bg-background px-3 py-2' value={meta.expiresOn} onChange={(e) => setMeta({ ...meta, expiresOn: e.target.value })} />
              </label>
            )}
          </div>
          <DialogFooter>
            <Button type='button' variant='outline' onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type='submit' disabled={busy}>
              {busy ? 'Uploading…' : 'Upload'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DocumentDialog({ doc, isManager, links, pending, onClose, onSave, onDelete, onRestore, onVersion }) {
  const [title, setTitle] = useState(doc.title);
  const [tags, setTags] = useState((doc.tags ?? []).join(', '));
  const [category, setCategory] = useState(doc.category);
  const { data: versions } = useDocumentVersions(doc.id);
  const { data: shares } = useDocumentShares(doc.id);
  const { data: targets } = useShareTargets();
  const { run } = useDocumentAction();
  const [shareUser, setShareUser] = useState('');
  const [shareRole, setShareRole] = useState('');

  const download = useCallback(async () => {
    try {
      const file = await getDocumentFileUrl(doc.id, { download: true });
      const a = document.createElement('a');
      a.href = file.url;
      a.download = file.filename || doc.title;
      a.target = '_blank';
      a.rel = 'noreferrer';
      a.click();
    } catch (error) {
      toast.error(error.message);
    }
  }, [doc]);

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className='max-h-[92vh] overflow-y-auto sm:max-w-3xl'>
        <DialogHeader>
          <DialogTitle className='pr-8'>{doc.title}</DialogTitle>
          <DialogDescription>
            {categoryLabel(doc.category)}
            {doc.is_sample ? ' · Sample' : ''}
            {doc.current_version ? ` · Version ${doc.current_version}` : ''}
            {doc.size_bytes != null ? ` · ${formatBytes(doc.size_bytes)}` : ''}
          </DialogDescription>
        </DialogHeader>

        <DocumentPreview document={doc} onDownload={download} />

        <form
          className='grid gap-3 sm:grid-cols-2'
          onSubmit={(event) => {
            event.preventDefault();
            onSave({ title, tags: tags.split(',').map((t) => t.trim()).filter(Boolean), category });
          }}
        >
          <label className='flex flex-col gap-1 text-sm sm:col-span-2'>
            Title
            <input className='rounded-md border border-input bg-background px-3 py-2' value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className='flex flex-col gap-1 text-sm'>
            Category
            <select className='rounded-md border border-input bg-background px-3 py-2' value={category} onChange={(e) => setCategory(e.target.value)}>
              {DOCUMENT_CATEGORIES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className='flex flex-col gap-1 text-sm'>
            Tags
            <input className='rounded-md border border-input bg-background px-3 py-2' value={tags} onChange={(e) => setTags(e.target.value)} />
          </label>
          <div className='flex flex-wrap gap-2 sm:col-span-2'>
            <Button type='submit' size='sm' disabled={pending}>
              Save details
            </Button>
            <Button type='button' size='sm' variant='outline' onClick={download}>
              Download
            </Button>
            <label className='inline-flex'>
              <span className='sr-only'>Upload a new version</span>
              <input
                type='file'
                accept={ACCEPT_ATTRIBUTE}
                className='sr-only'
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) onVersion(file);
                }}
              />
              <Button type='button' size='sm' variant='outline' asChild>
                <span>New version</span>
              </Button>
            </label>
          </div>
        </form>

        <section className='flex flex-col gap-2'>
          <h3 className='text-sm font-semibold'>Versions</h3>
          <ul className='text-sm text-muted-foreground'>
            {(versions ?? []).length === 0 && <li>No versions yet.</li>}
            {(versions ?? []).map((v) => (
              <li key={v.id} className='flex justify-between gap-3 py-1'>
                <span>
                  Version {v.version}
                  {v.original_filename ? ` · ${v.original_filename}` : ''}
                  {v.uploaded_by_name ? ` · ${v.uploaded_by_name}` : ''}
                </span>
                <span>
                  {shortDate(v.created_at)} · {formatBytes(v.size_bytes)}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className='flex flex-col gap-3'>
          <h3 className='text-sm font-semibold'>Sharing</h3>
          <ul className='text-sm'>
            {(shares ?? []).length === 0 && <li className='text-muted-foreground'>Not shared with anyone else.</li>}
            {(shares ?? []).map((s) => (
              <li key={s.id} className='flex items-center justify-between gap-2 py-1'>
                <span>
                  {s.grantee_name || s.grantee_email || humanize(s.grantee_role)}
                  {s.can_write ? ' (can edit)' : ''}
                </span>
                <Button size='sm' variant='ghost' onClick={() => run(() => revokeDocumentShare(s.id))}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
          <form
            className='flex flex-wrap items-end gap-2'
            onSubmit={(event) => {
              event.preventDefault();
              if (!shareUser && !shareRole) return;
              run(() => shareDocument(doc.id, { userId: shareUser || undefined, role: shareRole || undefined })).then((ok) => {
                if (ok) {
                  setShareUser('');
                  setShareRole('');
                }
              });
            }}
          >
            <label className='flex flex-col gap-1 text-sm'>
              Person
              <select className='rounded-md border border-input bg-background px-3 py-2' value={shareUser} onChange={(e) => { setShareUser(e.target.value); setShareRole(''); }}>
                <option value=''>Choose…</option>
                {(targets ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.username || t.email}
                  </option>
                ))}
              </select>
            </label>
            <label className='flex flex-col gap-1 text-sm'>
              Or role
              <select className='rounded-md border border-input bg-background px-3 py-2' value={shareRole} onChange={(e) => { setShareRole(e.target.value); setShareUser(''); }}>
                <option value=''>Choose…</option>
                {SHARE_ROLES.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <Button type='submit' size='sm' variant='outline'>
              <Share2 /> Share
            </Button>
          </form>
        </section>

        <DialogFooter className='justify-between'>
          <div>
            {doc.deleted_at
              ? isManager && (
                  <Button variant='outline' onClick={onRestore} disabled={pending}>
                    <RotateCcw /> Restore
                  </Button>
                )
              : (
                  <Button variant='outline' onClick={onDelete} disabled={pending}>
                    <Trash2 /> Move to trash
                  </Button>
                )}
          </div>
          <Button variant='outline' onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
