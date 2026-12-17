'use client';

import { MessageSquare, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import useSWR from 'swr';

import { Button } from '@/components/ui/button';
import { useSession } from '@/context/SessionContext';
import { DEMO_DATA } from '@/lib/dev';
import { getAssistantConfig } from '@/lib/elevenlabs';
import { cn } from '@/lib/utils';

const AgentChatPanel = dynamic(() => import('@/components/agent-chat/AgentChatPanel'), { ssr: false });

export default function AgentChatLauncher() {
  const { data: config } = useSWR('elevenlabs-config', getAssistantConfig, { revalidateOnFocus: false });
  const { session } = useSession();
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const toggle = () => {
    setEverOpened(true);
    setOpen((value) => !value);
  };

  // Always visible. Live ElevenLabs conversations need a signed-in (including demo persona) user, the
  // server-only API key, and a real auth session — not the in-browser sample-data fallback.
  const live = Boolean(config?.live && session?.user && !DEMO_DATA);

  return (
    <>
      {everOpened ? (
        <section
          aria-label='Virtual assistant'
          className={cn(
            'fixed bottom-20 right-4 z-[45] h-[min(36rem,calc(100dvh-6.5rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl',
            open ? 'flex' : 'hidden'
          )}
        >
          <AgentChatPanel onClose={() => setOpen(false)} mode={live ? 'live' : 'faq'} liveConfigured={Boolean(config?.live)} />
        </section>
      ) : null}

      <Button
        type='button'
        size='lg'
        onClick={toggle}
        aria-expanded={open}
        className='fixed bottom-4 right-4 z-[45] shadow-xl'
      >
        {open ? <X aria-hidden='true' /> : <MessageSquare aria-hidden='true' />}
        {open ? 'Close' : 'Ask our assistant'}
      </Button>
    </>
  );
}
