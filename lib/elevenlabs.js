// Browser side of the site assistant. Credentials come from /api/elevenlabs/session, which holds the
// ElevenLabs API key on the server and only answers signed-in users. Along with the single-use credential it
// returns the dynamic variables for the agent (name, organization, role and a signed tool token that lets the
// agent's server tools act as this user under RLS).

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

/** { signedUrl, dynamicVariables, userId } for a text (WebSocket) conversation. */
export const getTextSession = () => startCredentials('text');
/** { conversationToken, dynamicVariables, userId } for a voice (WebRTC) conversation. */
export const getVoiceSession = () => startCredentials('voice');

export const getAssistantConfig = () => fetch('/api/elevenlabs/config').then((res) => res.json());
