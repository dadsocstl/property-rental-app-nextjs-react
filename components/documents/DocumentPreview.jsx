'use client';

import { Button } from '@/components/ui/button';
import { getDocumentFileUrl } from '@/lib/documents';
import { Download, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';

export default function DocumentPreview({ document: doc, version, onDownload }) {
  const [state, setState] = useState({ loading: true, url: null, mime: null, error: null });

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, url: null, mime: null, error: null });
    getDocumentFileUrl(doc.id, { version })
      .then((file) => {
        if (cancelled) return;
        setState({ loading: false, url: file.url, mime: file.mime, error: null, filename: file.filename });
      })
      .catch((error) => {
        if (!cancelled) setState({ loading: false, url: null, mime: null, error: error.message });
      });
    return () => {
      cancelled = true;
    };
  }, [doc.id, version]);

  if (state.loading) {
    return (
      <div className='flex h-80 items-center justify-center gap-2 text-muted-foreground' role='status'>
        <Loader2 className='size-5 animate-spin' aria-hidden='true' />
        <span>Loading preview…</span>
      </div>
    );
  }
  if (state.error) {
    return (
      <div className='flex h-40 flex-col items-center justify-center gap-3 text-sm text-muted-foreground'>
        <p>{state.error}</p>
        <Button variant='outline' onClick={() => onDownload?.(doc)}>
          <Download /> Download
        </Button>
      </div>
    );
  }

  const mime = state.mime || doc.mime_type || '';
  if (mime === 'application/pdf' || state.url?.endsWith('.pdf')) {
    return (
      <iframe
        title={`Preview of ${doc.title}`}
        src={state.url}
        className='h-[32rem] w-full rounded-lg border border-border bg-white'
      />
    );
  }
  if (mime.startsWith('image/') && !mime.includes('heic') && !mime.includes('heif')) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={state.url} alt={`Preview of ${doc.title}`} className='max-h-[32rem] w-full rounded-lg object-contain bg-muted' />
    );
  }
  if (mime.includes('wordprocessingml') || mime.includes('officedocument')) {
    return <DocxPreview url={state.url} title={doc.title} onDownload={onDownload} doc={doc} />;
  }
  return (
    <div className='flex h-40 flex-col items-center justify-center gap-3 text-sm text-muted-foreground'>
      <p>Preview is not available for this file type. Download it to open it on your device.</p>
      <Button variant='outline' onClick={() => onDownload?.(doc)}>
        <Download /> Download
      </Button>
    </div>
  );
}

function DocxPreview({ url, title, onDownload, doc }) {
  const [html, setHtml] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mammoth = await import('mammoth');
        const res = await fetch(url);
        const buffer = await res.arrayBuffer();
        const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
        if (!cancelled) setHtml(result.value || '<p>This document has no previewable text.</p>');
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not preview the Word document.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (error) {
    return (
      <div className='flex h-40 flex-col items-center justify-center gap-3 text-sm text-muted-foreground'>
        <p>{error}</p>
        <Button variant='outline' onClick={() => onDownload?.(doc)}>
          <Download /> Download {title}
        </Button>
      </div>
    );
  }
  if (!html) {
    return (
      <div className='flex h-40 items-center justify-center text-muted-foreground' role='status'>
        Preparing Word preview…
      </div>
    );
  }
  return (
    <div
      className='prose prose-sm max-h-[32rem] max-w-none overflow-auto rounded-lg border border-border bg-white p-6 text-foreground'
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
