// Browser side of the site assistant. Credentials come from /api/elevenlabs/session, which holds the
// ElevenLabs API key on the server; nothing secret is stored in the browser.

export const ASSISTANT_NAME = 'Timeless Carat Properties Assistant';

async function startCredentials(mode) {
  const response = await fetch('/api/elevenlabs/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error ?? 'The assistant is unavailable right now');
  return json;
}

export const getSignedUrl = async () => (await startCredentials('text')).signedUrl;
export const getConversationToken = async () => (await startCredentials('voice')).conversationToken;

export const getAssistantConfig = () => fetch('/api/elevenlabs/config').then((res) => res.json());
