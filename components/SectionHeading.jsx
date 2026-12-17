const SectionHeading = ({ eyebrow, index, title, children }) => (
  <div className='flex flex-col gap-3'>
    {eyebrow && (
      <div className='flex items-center gap-3'>
        {index && <span className='font-serif text-sm italic tracking-[0.2em] text-accent'>{index}</span>}
        <span className='editorial-rule h-px w-8' aria-hidden='true' />
        <p className='text-xs font-semibold uppercase tracking-[0.26em] text-primary'>{eyebrow}</p>
      </div>
    )}
    <h2 className='text-balance font-display text-4xl font-bold tracking-tight md:text-5xl'>{title}</h2>
    {children && <p className='max-w-xl leading-relaxed text-muted-foreground'>{children}</p>}
  </div>
);

export default SectionHeading;
