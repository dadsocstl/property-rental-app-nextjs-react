import 'server-only';

const DEFAULT_TIMEOUT_MS = 8000;

/**
 * Server-side fetch with a timeout. Returns { ok, status, json, text, error }
 * and never throws for network / HTTP failures.
 */
export async function requestJson(url, { method = 'GET', headers = {}, body, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method,
      headers,
      body,
      signal: controller.signal,
      cache: 'no-store',
    });
    const text = await response.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        json,
        text: text.slice(0, 500),
        error: `HTTP ${response.status}`,
      };
    }
    return { ok: true, status: response.status, json, text };
  } catch (error) {
    const aborted = error?.name === 'AbortError';
    return { ok: false, status: 0, json: null, text: '', error: aborted ? 'The request timed out' : String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}
