'use client';

import { Button } from '@/components/ui/button';
import { useSession } from '@/context/SessionContext';
import {
  categoryLabel,
  normalizeTemplateManifest,
  startFromTemplate,
  TEMPLATES_MANIFEST_URL,
  templateFileUrl,
} from '@/lib/documents';
import { useDocumentAction } from '@/hooks/use-documents';
import { Download, FilePlus2, FileText } from 'lucide-react';
import { useMemo } from 'react';
import useSWR from 'swr';

const fetcher = async (url) => {
  const res = await fetch(url, { cache: 'no-store' });
  if (res.status === 404) return { templates: [], missing: true };
  if (!res.ok) throw new Error('Could not load the template library.');
  return res.json();
};

export default function TemplatesView() {
  const { session } = useSession();
  const role = session?.user?.role;
  const { data, error, isLoading } = useSWR(TEMPLATES_MANIFEST_URL, fetcher, { revalidateOnFocus: false });
  const { run, pending } = useDocumentAction();

  const templates = useMemo(() => {
    const all = normalizeTemplateManifest(data);
    if (!role) return all;
    return all.filter((t) => !t.roles.length || t.roles.includes(role) || role === 'admin');
  }, [data, role]);

  if (isLoading) {
    return (
      <div role='status' aria-busy='true' className='grid gap-4 sm:grid-cols-2'>
        <span className='sr-only'>Loading templates…</span>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className='h-36 animate-pulse rounded-xl bg-muted' aria-hidden='true' />
        ))}
      </div>
    );
  }

  if (error) {
    return <p className='text-sm text-destructive'>{error.message}</p>;
  }

  if (!templates.length) {
    return (
      <div className='flex flex-col gap-2 rounded-xl border border-dashed border-border p-8 text-center'>
        <h3 className='font-display text-xl font-bold'>No templates for this account</h3>
        <p className='mx-auto max-w-lg text-pretty text-sm leading-relaxed text-muted-foreground'>
          There are no templates assigned to your role. You can still upload your own documents from the Library tab.
        </p>
      </div>
    );
  }

  const legal = typeof data?.legal_footer === 'string' ? data.legal_footer : null;

  return (
    <div className='flex flex-col gap-4'>
    <ul className='grid gap-4 sm:grid-cols-2'>
      {templates.map((template) => {
        const pdf = template.files.find((f) => f.format === 'pdf');
        const docx = template.files.find((f) => f.format === 'docx');
        const preview = template.files.find((f) => f.format === 'preview' || f.format === 'png' || f.format === 'jpg');
        return (
          <li key={template.id} className='flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/50 p-5'>
            <div className='flex items-start gap-3'>
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={templateFileUrl(preview.path)} alt='' className='size-16 rounded-lg object-cover' />
              ) : (
                <span className='flex size-16 items-center justify-center rounded-lg bg-secondary text-primary' aria-hidden='true'>
                  <FileText className='size-7' />
                </span>
              )}
              <div className='min-w-0'>
                <h3 className='font-semibold'>{template.title}</h3>
                <p className='text-xs uppercase tracking-wider text-muted-foreground'>{categoryLabel(template.category)}</p>
                {template.description && <p className='mt-1 text-sm text-muted-foreground'>{template.description}</p>}
              </div>
            </div>
            <div className='mt-auto flex flex-wrap gap-2'>
              {docx && (
                <Button size='sm' variant='outline' asChild>
                  <a href={templateFileUrl(docx.path)} download>
                    <Download /> DOCX
                  </a>
                </Button>
              )}
              {pdf && (
                <Button size='sm' variant='outline' asChild>
                  <a href={templateFileUrl(pdf.path)} download>
                    <Download /> PDF
                  </a>
                </Button>
              )}
              {(docx || pdf) && (
                <Button
                  size='sm'
                  disabled={pending}
                  onClick={() => run(() => startFromTemplate(template, docx ? 'docx' : 'pdf'))}
                >
                  <FilePlus2 /> Start from this
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
      {legal && <p className='text-sm text-muted-foreground'>{legal}</p>}
    </div>

  );
}
