export const DEFAULT_LOCATION = { name: 'East Jakarta', lat: -6.225, lon: 106.9004 };

const MAX_STALE_SECONDS = 24 * 3600;
const RETRY_COOLDOWN_MS = 30_000;
// shortcut: per-isolate memory + per-datacenter Cache API, move to KV if stale fallback proves unreliable.
const memory = new Map();
const failures = new Map();

export function toWib(date) {
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getTime() + 7 * 3600_000).toISOString().slice(0, 19) + '+07:00';
}

export async function fetchUpstream(url, headers = {}) {
  let res;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE');
  }
  if (!res.ok) throw new Error(`UPSTREAM_HTTP_${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new Error('UPSTREAM_INVALID');
  }
}

/** load() must resolve to { sourceUpdatedAt, data } or throw Error(CODE). */
export async function cachedJson(context, { key, ttlSeconds, source, load }) {
  const cacheKey = new URL(`/__cache/${key}`, context.request.url).toString();
  // newest copy wins: another isolate may have refreshed the shared cache
  const saved = [await readCache(cacheKey), memory.get(key)]
    .filter(Boolean)
    .sort((a, b) => Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt))[0];
  const age = saved ? (Date.now() - Date.parse(saved.fetchedAt)) / 1000 : Infinity;

  if (age < ttlSeconds) return respond(saved);

  let code = failures.get(key)?.code;
  if (!code || Date.now() - failures.get(key).at > RETRY_COOLDOWN_MS) {
    try {
      const { sourceUpdatedAt, data } = await load();
      const body = envelope('ok', source, sourceUpdatedAt, toWib(new Date()), data, null);
      memory.set(key, body);
      failures.delete(key);
      context.waitUntil(writeCache(cacheKey, body));
      return respond(body);
    } catch (e) {
      code = /^UPSTREAM_[A-Z0-9_]+$/.test(e.message) ? e.message : 'INTERNAL_ERROR';
      console.error(key, code, e);
      failures.set(key, { code, at: Date.now() });
    }
  }

  if (age < MAX_STALE_SECONDS) {
    return respond({ ...saved, status: 'stale', error: { code } });
  }
  return respond(envelope('unavailable', source, null, null, null, { code }), 503);
}

function envelope(status, source, sourceUpdatedAt, fetchedAt, data, error) {
  return { status, source, sourceUpdatedAt, fetchedAt, location: DEFAULT_LOCATION, data, error };
}

function respond(body, httpStatus = 200) {
  return Response.json(body, {
    status: httpStatus,
    headers: { 'Cache-Control': body.status === 'ok' ? 'public, max-age=30' : 'no-store' },
  });
}

async function readCache(cacheKey) {
  try {
    const hit = await caches.default.match(cacheKey);
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}

async function writeCache(cacheKey, body) {
  try {
    await caches.default.put(
      cacheKey,
      Response.json(body, { headers: { 'Cache-Control': `s-maxage=${MAX_STALE_SECONDS}` } }),
    );
  } catch (e) {
    console.error('cache write failed', e);
  }
}
