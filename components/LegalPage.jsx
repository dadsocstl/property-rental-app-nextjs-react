import { AlertTriangle } from 'lucide-react';

/** Layout for the Terms and Privacy pages, with the review notice the owner must clear before launch. */
export default function LegalPage({ title, updated, children }) {
  return (
    <article className='container max-w-3xl py-16'>
      <div role='note' className='mb-8 flex gap-3 rounded-lg border border-amber-500/60 bg-amber-500/10 p-4 text-sm leading-relaxed'>
        <AlertTriangle className='mt-0.5 size-5 shrink-0 text-amber-500' aria-hidden='true' />
        <p>
          <strong>Draft — needs legal review.</strong> This page describes how the site works today but has not been
          reviewed by a lawyer. Items in [BRACKETS] must be completed by Timeless Carat Properties before launch.
        </p>
      </div>
      <h1 className='font-display text-4xl font-bold'>{title}</h1>
      <p className='mt-2 text-sm text-muted-foreground'>Effective date: {updated}</p>
      <div className='legal-copy mt-10 flex flex-col gap-8 text-[15px] leading-relaxed text-muted-foreground [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-semibold [&_h2]:text-foreground [&_li]:ml-5 [&_li]:list-disc [&_ul]:flex [&_ul]:flex-col [&_ul]:gap-1.5 [&_section]:flex [&_section]:flex-col [&_section]:gap-3 [&_a]:text-primary [&_a]:underline'>
        {children}
      </div>
    </article>
  );
}
