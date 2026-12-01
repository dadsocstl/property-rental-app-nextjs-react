import 'server-only';

// Server-only ElevenLabs access. ELEVENLABS_API_KEY never leaves the server; browsers get a short-lived
// signed URL (text chat over WebSocket) or conversation token (voice over WebRTC) for the agent id.
// The agent id is safe to expose and has a public fallback when ELEVENLABS_AGENT_ID is unset.

const API_BASE = 'https://api.elevenlabs.io/v1';

/** Public, non-secret agent id used when ELEVENLABS_AGENT_ID is not set. Never used to stand in for the API key. */
export const DEFAULT_ELEVENLABS_AGENT_ID = 'agent_0501m8nffy4pec6bfr2rwapgmchb';

export function elevenLabsAgentId() {
  const fromEnv = String(process.env.ELEVENLABS_AGENT_ID ?? '').trim();
  return fromEnv || DEFAULT_ELEVENLABS_AGENT_ID;
}

export const isElevenLabsConfigured = () => Boolean(process.env.ELEVENLABS_API_KEY);

async function request(path) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY },
    cache: 'no-store',
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    console.error('ElevenLabs request failed', response.status, body.slice(0, 300));
    throw new Error('The assistant is unavailable right now');
  }
  return response.json();
}

const agentQuery = () => `agent_id=${encodeURIComponent(elevenLabsAgentId())}`;

export async function signedUrl() {
  return (await request(`/convai/conversation/get-signed-url?${agentQuery()}`)).signed_url;
}

export async function conversationToken() {
  return (await request(`/convai/conversation/token?${agentQuery()}`)).token;
}
