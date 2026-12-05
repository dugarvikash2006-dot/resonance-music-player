declare const process: { env?: Record<string, string | undefined> } | undefined;

const LASTFM_API_BASE = 'https://ws.audioscrobbler.com/2.0/';
const ALLOWED_METHODS = new Set(['track.getsimilar', 'artist.getsimilar']);

function jsonResponse(body: unknown, status: number, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

export async function GET(request: Request): Promise<Response> {
  const apiKey = typeof process !== 'undefined' ? process?.env?.LASTFM_API_KEY : undefined;
  if (!apiKey) {
    return jsonResponse(
      { error: 'LASTFM_API_KEY is not configured in Vercel environment variables.' },
      501,
    );
  }

  const url = new URL(request.url);
  const method = (url.searchParams.get('method') ?? 'track.getsimilar').toLowerCase();
  if (!ALLOWED_METHODS.has(method)) {
    return jsonResponse({ error: 'Unsupported Last.fm method.' }, 400);
  }

  const artist = url.searchParams.get('artist')?.trim() ?? '';
  const track = url.searchParams.get('track')?.trim() ?? '';
  if (!artist || (method === 'track.getsimilar' && !track)) {
    return jsonResponse({ error: 'Missing required artist or track parameter.' }, 400);
  }

  const rawLimit = Number(url.searchParams.get('limit') ?? '12');
  const limit = Number.isFinite(rawLimit) ? Math.min(25, Math.max(1, Math.round(rawLimit))) : 12;

  const upstreamParams = new URLSearchParams({
    method,
    artist,
    autocorrect: '1',
    limit: String(limit),
    api_key: apiKey,
    format: 'json',
  });
  if (track) {
    upstreamParams.set('track', track);
  }

  try {
    const upstream = await fetch(`${LASTFM_API_BASE}?${upstreamParams.toString()}`);
    if (!upstream.ok) {
      return jsonResponse({ error: `Last.fm upstream error (${upstream.status}).` }, 502);
    }
    const payload = (await upstream.json()) as Record<string, unknown>;
    const hasApiError = typeof payload?.error === 'number';
    return jsonResponse(
      payload,
      hasApiError ? 400 : 200,
      hasApiError
        ? { 'Cache-Control': 'no-store' }
        : { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
    );
  } catch {
    return jsonResponse({ error: 'Failed to reach Last.fm.' }, 502);
  }
}
