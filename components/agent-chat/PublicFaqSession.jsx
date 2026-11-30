'use client';

import { SendHorizontal } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from '@/components/ui/conversation';
import { Input } from '@/components/ui/input';
import { Message, MessageContent } from '@/components/ui/message';
import { useSession } from '@/context/SessionContext';

const STARTERS = [
  'What should I do if I smell gas?',
  'How do I file a maintenance ticket?',
  'How do I pay rent?',
];

export default function PublicFaqSession({ liveConfigured = false }) {
  const { session, openSignIn } = useSession();
  const signedIn = Boolean(session?.user);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function ask(text) {
    const question = text.trim();
    if (!question || pending) return;
    setPending(true);
    setError('');
    setDraft('');
    setMessages((prev) => [...prev, { role: 'user', content: question }]);
    try {
      const response = await fetch('/api/assistant/faq', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'The FAQ assistant is unavailable right now.');
      setMessages((prev) => [...prev, { role: 'assistant', content: json.answer }]);
    } catch (err) {
      setError(err.message || 'The FAQ assistant is unavailable right now.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className='flex h-full min-h-0 flex-col'>
      <Conversation className='min-h-0 flex-1'>
        <ConversationContent>
          {messages.length === 0 ? (
            <ConversationEmptyState title='Ask a general question'>
              <p className='max-w-sm text-sm text-muted-foreground'>
                {signedIn && !liveConfigured
                  ? 'The live voice assistant is not configured yet, so I can only answer general questions. Your account tools will turn on once an ElevenLabs API key is set.'
                  : 'I can answer general questions about emergencies, maintenance, rent, messages, applications and tours.'}{' '}
                {!signedIn && 'Sign in to ask about your own lease, balance or tickets.'}
              </p>
              <div className='mt-3 flex flex-col gap-2'>
                {STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type='button'
                    className='rounded-md border border-border/80 px-3 py-1.5 text-left text-sm hover:border-primary/60 hover:bg-primary/5'
                    onClick={() => ask(starter)}
                  >
                    {starter}
                  </button>
                ))}
              </div>
              {!signedIn && (
                <Button type='button' className='mt-4' onClick={() => openSignIn?.()}>
                  Sign in to use the full assistant
                </Button>
              )}
            </ConversationEmptyState>
          ) : (
            messages.map((message, index) => (
              <Message key={`${message.role}-${index}`} from={message.role}>
                <MessageContent>{message.content}</MessageContent>
              </Message>
            ))
          )}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>
      {error && (
        <p role='alert' className='px-4 text-sm text-destructive'>
          {error}
        </p>
      )}
      <form
        className='flex gap-2 border-t border-border p-3'
        onSubmit={(event) => {
          event.preventDefault();
          ask(draft);
        }}
      >
        <Input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder='Ask a general question…'
          aria-label='Question for the FAQ assistant'
          disabled={pending}
        />
        <Button type='submit' size='icon' disabled={pending || !draft.trim()} aria-label='Send question'>
          <SendHorizontal />
        </Button>
      </form>
    </div>
  );
}
