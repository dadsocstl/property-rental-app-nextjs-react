'use client';

import { useEffect, useRef } from 'react';

/**
 * Hairline editorial reading-progress indicator pinned to the top viewport edge.
 * Automatically stays static when prefers-reduced-motion is enabled.
 */
const ScrollProgress = () => {
  const barRef = useRef(null);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return undefined;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return undefined;

    let raf = 0;
    const update = () => {
      raf = 0;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      bar.style.transform = `scaleX(${ratio})`;
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <div aria-hidden='true' className='pointer-events-none fixed inset-x-0 top-0 z-50 h-[2px] bg-transparent'>
      <div
        ref={barRef}
        className='h-full origin-left scale-x-0 bg-gradient-to-r from-primary/60 via-primary to-accent will-change-transform'
      />
    </div>
  );
};

export default ScrollProgress;
