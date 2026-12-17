import { WireframeCard, WireframeGrid, WireframePage } from '@/components/layout/Wireframe';
import SectionHeading from '@/components/SectionHeading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ArrowRight, Compass, Droplets, Footprints, Landmark, MapPin } from 'lucide-react';
import Link from 'next/link';

export const metadata = {
  title: 'St. Louis Neighborhood Guides',
  description:
    'Editorial guides to St. Louis rental neighborhoods paired with Walk Score, FEMA flood zone, and HUD Fair Market Rent data readiness.',
};

const NEIGHBORHOODS = [
  {
    index: '01',
    name: 'Central West End',
    zip: '63108',
    vibe: 'Historic brick walk-ups, medical corridor, Forest Park edge',
    character:
      'Tree-lined boulevards, century-old four-families, and walkable cafés bordering Forest Park, BJC HealthCare, and Cortex.',
    transitNote: 'MetroLink Red & Blue lines (Central West End station) plus high-frequency bus corridors.',
    femaNote: 'Upland urban core; verify parcel-level NFHL zone on each listing.',
  },
  {
    index: '02',
    name: 'Tower Grove South',
    zip: '63116',
    vibe: 'Victorian bungalows, international dining, park-centered living',
    character:
      'Classic South City brick cottages and two-family flats anchored by Tower Grove Park and South Grand Boulevard.',
    transitNote: 'South Grand #70 bus corridor and dedicated neighborhood bike routes.',
    femaNote: 'Mostly minimal-risk upland; parcel-level FEMA NFHL lookup runs live per address.',
  },
  {
    index: '03',
    name: 'Cherokee Street & Benton Park',
    zip: '63118',
    vibe: 'Adaptive-reuse lofts, antique row, independent studios',
    character:
      'Restored 19th-century commercial storefronts, sunlit upper-story lofts, and lively local restaurants near Benton Park.',
    transitNote: 'Direct Jefferson & Gravois bus corridors connecting downtown and South City.',
    femaNote: 'Parcel-level FEMA National Flood Hazard Layer checked live on every listing.',
  },
  {
    index: '04',
    name: 'Lafayette Square & Soulard',
    zip: '63104',
    vibe: 'Second Empire townhomes, historic market, cobblestone charm',
    character:
      'Painted-lady townhomes around Lafayette Park and historic red-brick residences steps from Soulard Farmers Market.',
    transitNote: 'Quick access to downtown, I-44/I-55, and Chouteau bike infrastructure.',
    femaNote: 'Proximity to riverfront industrial tracts makes parcel-level FEMA NFHL verification essential.',
  },
];

export default function NeighborhoodsPage() {
  const walkScoreLive = Boolean(process.env.WALKSCORE_API_KEY);
  const hudLive = Boolean(process.env.HUD_USER_TOKEN);

  return (
    <WireframePage>
      <div className='flex flex-col gap-6 rounded-2xl border border-border/70 bg-card/60 p-6 md:p-10'>
        <SectionHeading
          index='01'
          eyebrow='Neighborhood Intelligence'
          title='St. Louis Neighborhood Guides'
        >
          Every residence sits inside a real civic context. Explore key St. Louis corridors alongside live public-data
          layers for flood risk, walkability, and HUD Fair Market Rents — with zero invented scores.
        </SectionHeading>

        <div className='grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3 [&>*]:min-w-0'>
          <div className='flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/60 px-4 py-3'>
            <span className='flex items-center gap-2 text-xs font-medium text-foreground'>
              <Droplets className='size-4 shrink-0 text-primary' aria-hidden='true' />
              FEMA NFHL Flood Layer
            </span>
            <Badge className='bg-primary/20 text-primary border border-primary/40'>Live (Public)</Badge>
          </div>
          <div className='flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/60 px-4 py-3'>
            <span className='flex items-center gap-2 text-xs font-medium text-foreground'>
              <Footprints className='size-4 shrink-0 text-primary' aria-hidden='true' />
              Walk Score API
            </span>
            <Badge variant={walkScoreLive ? 'default' : 'outline'} className={walkScoreLive ? 'bg-primary/20 text-primary border border-primary/40' : 'text-muted-foreground'}>
              {walkScoreLive ? 'Connected' : 'Awaiting Key'}
            </Badge>
          </div>
          <div className='flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/60 px-4 py-3'>
            <span className='flex items-center gap-2 text-xs font-medium text-foreground'>
              <Landmark className='size-4 shrink-0 text-primary' aria-hidden='true' />
              HUD Fair Market Rents
            </span>
            <Badge variant={hudLive ? 'default' : 'outline'} className={hudLive ? 'bg-primary/20 text-primary border border-primary/40' : 'text-muted-foreground'}>
              {hudLive ? 'Connected' : 'Awaiting Key'}
            </Badge>
          </div>
        </div>
      </div>

      <WireframeGrid cols='2'>
        {NEIGHBORHOODS.map((n) => (
          <WireframeCard key={n.zip} className='luxury-card flex flex-col justify-between gap-5'>
            <div className='flex flex-col gap-3'>
              <div className='flex items-center justify-between gap-2'>
                <div className='flex items-center gap-2.5'>
                  <span className='font-serif text-sm italic tracking-[0.2em] text-accent'>{n.index}</span>
                  <span className='editorial-rule h-px w-6' aria-hidden='true' />
                  <span className='inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-[0.2em] text-primary'>
                    <MapPin className='size-3.5' aria-hidden='true' /> ZIP {n.zip}
                  </span>
                </div>
                <Badge variant='outline'>St. Louis, MO</Badge>
              </div>
              <h2 className='font-display text-2xl font-bold'>{n.name}</h2>
              <p className='text-xs font-medium uppercase tracking-wider text-accent'>{n.vibe}</p>
              <p className='text-sm leading-relaxed text-muted-foreground'>{n.character}</p>

              <dl className='mt-2 grid grid-cols-1 gap-2.5 border-t border-border/60 pt-4 text-xs'>
                <div className='rounded-lg bg-background/50 p-3'>
                  <dt className='font-semibold uppercase tracking-wider text-foreground'>Transit & Mobility</dt>
                  <dd className='mt-1 leading-relaxed text-muted-foreground'>{n.transitNote}</dd>
                </div>
                <div className='rounded-lg bg-background/50 p-3'>
                  <dt className='font-semibold uppercase tracking-wider text-foreground'>FEMA Flood Verification</dt>
                  <dd className='mt-1 leading-relaxed text-muted-foreground'>{n.femaNote}</dd>
                </div>
              </dl>
            </div>

            <div className='flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4'>
              <Button asChild size='sm' variant='secondary'>
                <Link href={`/properties/search-results?location=${n.zip}&propertyType=All`}>
                  Browse {n.zip} Listings <ArrowRight className='size-3.5' />
                </Link>
              </Button>
              <Button asChild size='sm' variant='ghost'>
                <Link href='/cost-data-sources'>
                  <Compass className='size-3.5' /> Data Sources
                </Link>
              </Button>
            </div>
          </WireframeCard>
        ))}
      </WireframeGrid>
    </WireframePage>
  );
}
