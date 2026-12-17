'use client';

import { ChevronLeft, ChevronRight, Expand, X } from 'lucide-react';
import Image from 'next/image';
import { useCallback, useEffect, useState } from 'react';

const PropertyImages = ({ images = [] }) => {
  const [activeIdx, setActiveIdx] = useState(null);

  const count = images.length;
  const close = useCallback(() => setActiveIdx(null), []);
  const prev = useCallback(() => setActiveIdx((i) => (i === null ? null : (i - 1 + count) % count)), [count]);
  const next = useCallback(() => setActiveIdx((i) => (i === null ? null : (i + 1) % count)), [count]);

  useEffect(() => {
    if (activeIdx === null) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIdx, close, prev, next]);

  if (!count) return null;

  return (
    <section className='bg-background py-10'>
      <div className='container flex flex-col gap-5'>
        <div className='flex items-end justify-between gap-4'>
          <div>
            <p className='text-xs font-semibold uppercase tracking-[0.24em] text-primary'>Architectural Gallery</p>
            <h2 className='font-display text-2xl font-bold'>Residence photography ({count})</h2>
          </div>
          <p className='hidden text-xs text-muted-foreground sm:block'>Click any frame for full-screen view · ←/→ keys</p>
        </div>

        <div className={count === 1 ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 gap-4 sm:grid-cols-2'}>
          {images.map((image, index) => (
            <button
              key={`${image}-${index}`}
              type='button'
              onClick={() => setActiveIdx(index)}
              aria-label={`Open photo ${index + 1} of ${count}`}
              className={`group relative overflow-hidden rounded-2xl border border-border/70 bg-card text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                count === 3 && index === 2 ? 'sm:col-span-2' : ''
              }`}
            >
              <div className='relative aspect-[16/10] w-full overflow-hidden'>
                <Image
                  src={image}
                  alt={`Property photo ${index + 1}`}
                  fill
                  sizes={count === 1 ? '100vw' : '(min-width: 640px) 50vw, 100vw'}
                  className='object-cover transition-transform duration-700 ease-out group-hover:scale-105'
                />
                <span className='absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-background/80 px-3 py-1 text-xs font-medium text-foreground backdrop-blur-md'>
                  <Expand className='size-3.5 text-primary' aria-hidden='true' />
                  {String(index + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {activeIdx !== null && (
        <div
          role='dialog'
          aria-modal='true'
          aria-label='Property photo lightbox'
          className='fixed inset-0 z-[55] flex flex-col items-center justify-between bg-background/95 p-4 backdrop-blur-xl sm:p-8'
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <div className='flex w-full max-w-5xl items-center justify-between'>
            <span className='font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground'>
              {String(activeIdx + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
            </span>
            <button
              type='button'
              onClick={close}
              aria-label='Close lightbox'
              className='inline-flex size-10 items-center justify-center rounded-full border border-border bg-card text-foreground hover:border-primary'
            >
              <X className='size-5' />
            </button>
          </div>

          <div className='relative flex w-full max-w-5xl flex-1 items-center justify-center py-4'>
            {count > 1 && (
              <button
                type='button'
                onClick={prev}
                aria-label='Previous photo'
                className='absolute left-0 z-10 inline-flex size-11 items-center justify-center rounded-full border border-border bg-card/90 text-foreground hover:border-primary'
              >
                <ChevronLeft className='size-5' />
              </button>
            )}
            <div className='relative h-[60vh] w-full max-w-4xl overflow-hidden rounded-2xl border border-border/70'>
              <Image
                src={images[activeIdx]}
                alt={`Property photo ${activeIdx + 1}`}
                fill
                sizes='100vw'
                className='object-contain'
              />
            </div>
            {count > 1 && (
              <button
                type='button'
                onClick={next}
                aria-label='Next photo'
                className='absolute right-0 z-10 inline-flex size-11 items-center justify-center rounded-full border border-border bg-card/90 text-foreground hover:border-primary'
              >
                <ChevronRight className='size-5' />
              </button>
            )}
          </div>

          {count > 1 && (
            <div className='flex max-w-full gap-2 overflow-x-auto pb-1'>
              {images.map((thumb, idx) => (
                <button
                  key={`thumb-${idx}`}
                  type='button'
                  onClick={() => setActiveIdx(idx)}
                  aria-label={`Select photo ${idx + 1}`}
                  className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 transition-all ${
                    idx === activeIdx ? 'border-primary opacity-100' : 'border-transparent opacity-60 hover:opacity-90'
                  }`}
                >
                  <Image src={thumb} alt='' fill sizes='80px' className='object-cover' />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default PropertyImages;
