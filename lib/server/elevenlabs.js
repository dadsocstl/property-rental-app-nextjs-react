import 'server-only';

// Server-only ElevenLabs access. ELEVENLABS_API_KEY never leaves the server; browsers get a short-lived
// signed URL (text chat over WebSocket) or conversation token (voice over WebRTC) for ELEVENLABS_AGENT_ID.

const API_BASE = 'https://api.elevenlabs.io/v1';

export const isElevenLabsConfigured = () => Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_AGENT_ID);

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

const agentQuery = () => `agent_id=${encodeURIComponent(process.env.ELEVENLABS_AGENT_ID)}`;

export async function signedUrl() {
  return (await request(`/convai/conversation/get-signed-url?${agentQuery()}`)).signed_url;
}

export async function conversationToken() {
  return (await request(`/convai/conversation/token?${agentQuery()}`)).token;
}
