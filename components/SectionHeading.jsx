const SectionHeading = ({ eyebrow, index, title, as = 'h2', children }) => {
  const Heading = as === 'h1' ? 'h1' : 'h2';
  return (
    <div className='flex min-w-0 flex-col gap-3'>
      {eyebrow && (
        <div className='flex min-w-0 items-center gap-3'>
          {index && <span className='shrink-0 font-serif text-sm italic tracking-[0.2em] text-accent'>{index}</span>}
          <span className='editorial-rule h-px w-8 shrink-0' aria-hidden='true' />
          <p className='min-w-0 break-words text-xs font-semibold uppercase tracking-[0.22em] text-primary sm:tracking-[0.26em]'>
            {eyebrow}
          </p>
        </div>
      )}
      <Heading className='min-w-0 text-balance break-words font-display text-2xl font-bold tracking-tight sm:text-4xl md:text-5xl'>
        {title}
      </Heading>
      {children && <p className='max-w-xl break-words leading-relaxed text-muted-foreground'>{children}</p>}
    </div>
  );
};

export default SectionHeading;
