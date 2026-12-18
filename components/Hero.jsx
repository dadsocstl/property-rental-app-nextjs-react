'use client';

import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ArrowDown, Compass, FileCheck2, ShieldCheck, Sparkles } from 'lucide-react';
import Image from 'next/image';
import { useRef } from 'react';
import PropertySearchForm from './PropertySearchForm';

gsap.registerPlugin(useGSAP, ScrollTrigger);

const HEADLINE = ['Find', 'the', 'perfect', 'rental.'];

const PILLARS = [
  { icon: Compass, label: 'True-Cost Intelligence', detail: 'Utilities, transit & flood layers' },
  { icon: ShieldCheck, label: 'Fair Housing Screened', detail: 'Transparent renter protection' },
  { icon: Sparkles, label: 'Direct Off-Market Match', detail: 'Zero-spam mutual opt-in' },
  { icon: FileCheck2, label: 'Escrow & Lease Clarity', detail: 'Plain-English audit tools' },
];

const Hero = () => {
  const root = useRef(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap
          .timeline({ defaults: { ease: 'expo.out' } })
          .from('[data-hero-image]', { scale: 1.15, duration: 2.2, ease: 'power2.out' }, 0)
          .from('[data-word]', { yPercent: 110, duration: 1.2, stagger: 0.09 }, 0.15)
          .from('[data-underline]', { scaleX: 0, transformOrigin: 'left center', duration: 1 }, 0.7)
          .from('[data-hero-fade]', { autoAlpha: 0, y: 24, duration: 0.9, stagger: 0.09 }, 0.75)
          .from('[data-hero-pillar]', { autoAlpha: 0, y: 18, duration: 0.7, stagger: 0.07 }, 1.05);

        gsap.to('[data-hero-image]', {
          yPercent: 12,
          ease: 'none',
          scrollTrigger: { trigger: root.current, start: 'top top', end: 'bottom top', scrub: true },
        });
      });
      return () => mm.revert();
    },
    { scope: root }
  );

  return (
    <section ref={root} className='relative isolate overflow-hidden'>
      <div className='absolute inset-0 -z-10'>
        <Image
          data-hero-image
          src='/images/hero-dusk.png'
          alt=''
          fill
          priority
          sizes='100vw'
          className='object-cover'
        />
        <div className='absolute inset-0 bg-gradient-to-r from-background via-background/85 to-background/20' />
        <div className='ambient-grid absolute inset-0 opacity-35' />
        <div className='absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-background via-background/70 to-transparent' />
      </div>

      <div className='container flex min-h-[580px] min-w-0 flex-col justify-center gap-6 py-16 sm:min-h-[680px] sm:gap-8 sm:py-24 md:min-h-[84vh]'>
        <div data-hero-fade className='flex items-center gap-4'>
          <span className='font-serif text-sm italic tracking-[0.22em] text-accent'>01</span>
          <span className='editorial-rule h-px w-12' aria-hidden='true' />
          <p className='text-xs font-semibold uppercase tracking-[0.28em] text-primary sm:text-sm'>
            Apartments · Cabins · Lofts · Homes
          </p>
        </div>

        <h1 className='max-w-4xl break-words font-display text-4xl font-bold leading-[0.98] sm:text-6xl md:text-7xl lg:text-[5.5rem]'>
          {HEADLINE.map((word) => (
            <span key={word} className='mr-[0.22em] inline-block overflow-hidden pb-2 align-bottom'>
              <span data-word className='inline-block'>
                {word === 'perfect' ? (
                  <span className='relative font-serif font-semibold italic tracking-normal text-primary'>
                    {word}
                    <span
                      data-underline
                      aria-hidden='true'
                      className='absolute -bottom-1 left-0 h-1 w-full rounded-full bg-gradient-to-r from-primary to-accent'
                    />
                  </span>
                ) : (
                  word
                )}
              </span>
            </span>
          ))}
        </h1>

        <p data-hero-fade className='max-w-xl text-pretty text-lg leading-relaxed text-muted-foreground'>
          Discover places to stay for a weekend or a year. Compare true monthly costs, review plain-English lease terms,
          message owners directly, and list your own property in minutes.
        </p>

        <div data-hero-fade className='w-full max-w-3xl'>
          <PropertySearchForm />
        </div>

        <div className='mt-4 grid max-w-4xl grid-cols-1 gap-3 border-t border-border/50 pt-6 sm:grid-cols-2 lg:grid-cols-4'>
          {PILLARS.map(({ icon: Icon, label, detail }) => (
            <div
              key={label}
              data-hero-pillar
              className='flex items-start gap-3 rounded-xl border border-border/40 bg-background/45 px-3.5 py-3 backdrop-blur-md'
            >
              <Icon className='mt-0.5 size-4 shrink-0 text-primary' aria-hidden='true' />
              <div className='min-w-0'>
                <p className='text-xs font-semibold tracking-wide text-foreground'>{label}</p>
                <p className='text-[11px] text-muted-foreground'>{detail}</p>
              </div>
            </div>
          ))}
        </div>

        <div data-hero-fade className='hidden items-center gap-2 pt-2 text-[11px] uppercase tracking-[0.26em] text-muted-foreground/80 md:flex'>
          <ArrowDown className='size-3.5 text-primary' aria-hidden='true' />
          <span>Scroll to explore residences</span>
        </div>
      </div>
    </section>
  );
};

export default Hero;
