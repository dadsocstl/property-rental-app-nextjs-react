'use client';

import { X } from 'lucide-react';

import ChatSession from '@/components/agent-chat/ChatSession';
import PublicFaqSession from '@/components/agent-chat/PublicFaqSession';
import { Button } from '@/components/ui/button';
import { ASSISTANT_NAME } from '@/lib/elevenlabs';

export default function AgentChatPanel({ onClose, mode = 'faq', liveConfigured = false }) {
  const live = mode === 'live';
  return (
    <div className='flex h-full flex-col'>
      <div className='flex items-center justify-between border-b border-border px-4 py-2.5'>
        <p className='text-xs font-semibold uppercase tracking-wider text-muted-foreground'>Virtual assistant</p>
        <Button type='button' variant='ghost' size='icon' className='h-8 w-8' onClick={onClose}>
          <X aria-hidden='true' />
          <span className='sr-only'>Close assistant</span>
        </Button>
      </div>
      <div className='flex min-h-0 flex-1 flex-col'>
        {live ? <ChatSession agent={{ name: ASSISTANT_NAME }} /> : <PublicFaqSession liveConfigured={liveConfigured} />}
      </div>
      <p className='border-t border-border px-4 py-2 text-[11px] leading-snug text-muted-foreground'>
        {live
          ? 'An AI assistant powered by ElevenLabs. It can look up only what your account can see (your lease, balance and requests, or your managed properties) and every lookup is logged. It can make mistakes. Voice and text are processed as described in our'
          : 'General questions are answered from the public FAQ. Sign in to ask about your own lease, balance or tickets. This is not legal advice. See our'}{' '}
        <a href='/privacy' className='underline underline-offset-2'>
          Privacy Policy
        </a>
        .
      </p>
    </div>
  );
}
