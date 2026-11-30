'use client';

import DemoTryCards from '@/components/DemoTryCards';
import { useSession } from '@/context/SessionContext';
import { DEMO_LOGIN_ENABLED } from '@/lib/dev';

/** Home-page “Try the demo” cards. Hidden when the flag is off or the visitor is already signed in. */
export default function DemoTrySection() {
  const { status, signIn, signInDemo, user } = useSession();
  if (!DEMO_LOGIN_ENABLED || user || status === 'loading') return null;
  return (
    <section className='mx-auto w-full max-w-6xl px-4 py-8'>
      <div className='rounded-2xl border border-border/70 bg-card/60 p-6 shadow-sm'>
        <DemoTryCards onPick={(persona) => (signInDemo ? signInDemo(persona) : signIn({ mode: 'demo', persona }))} />
      </div>
    </section>
  );
}
