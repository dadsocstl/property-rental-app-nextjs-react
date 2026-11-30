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

  // Hidden until the server has ELEVENLABS_API_KEY and ELEVENLABS_AGENT_ID, and only for signed-in live
  // accounts: the assistant answers from the user's own data, so it needs to know who is asking.
  if (!config?.enabled || DEMO_DATA || !session?.user) return null;

  return (
    <>
      {everOpened ? (
        <section
          aria-label='Virtual assistant'
          className={cn(
            'fixed bottom-20 right-4 z-50 h-[min(36rem,calc(100dvh-6.5rem))] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl',
            open ? 'flex' : 'hidden'
          )}
        >
          <AgentChatPanel onClose={() => setOpen(false)} />
        </section>
      ) : null}

      <Button
        type='button'
        size='lg'
        onClick={toggle}
        aria-expanded={open}
        className='fixed bottom-4 right-4 z-50 shadow-xl'
      >
        {open ? <X aria-hidden='true' /> : <MessageSquare aria-hidden='true' />}
        {open ? 'Close' : 'Ask our assistant'}
      </Button>
    </>
  );
}
