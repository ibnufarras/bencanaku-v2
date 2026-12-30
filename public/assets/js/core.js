const MAX_STALE_MS = 24 * 3600_000; // same limit as functions/_lib/response.js
const TIMEOUT_MS = 10_000;

/**
 * Never rejects. Resolves to { status, data, fetchedAt, envelope, error, fromDevice }.
 * status is judged from the age of fetchedAt, not only from what the server says.
 * maxAgeMs must exceed the server cache TTL (e.g. quakes 5 min, weather/flood 20 min).
 */
export async function fetchWithFallback(url, cacheKey, maxAgeMs) {
  let live = null;
  let error = null;
  try {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: abort.signal });
      const body = await res.json(); // 503 responses still carry the envelope
      if (isUsable(body)) live = body;
      else error = body?.error ?? { code: 'NO_DATA' };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    error = { code: 'NETWORK_ERROR' };
  }

  const saved = readSaved(cacheKey);
  const useSaved = saved && (!live || Date.parse(saved.fetchedAt) > Date.parse(live.fetchedAt));
  const envelope = useSaved ? saved : live;
  if (live && !useSaved) save(cacheKey, live);

  const age = envelope ? Date.now() - Date.parse(envelope.fetchedAt) : Infinity;
  if (age > MAX_STALE_MS) {
    return { status: 'unavailable', data: null, fetchedAt: null, envelope: null, error: error ?? { code: 'TOO_OLD' }, fromDevice: false };
  }
  const fresh = !useSaved && envelope.status === 'ok' && age <= maxAgeMs;
  return {
    status: fresh ? 'ok' : 'stale',
    data: envelope.data,
    fetchedAt: envelope.fetchedAt,
    envelope,
    error: error ?? envelope.error,
    fromDevice: Boolean(useSaved),
  };
}

function isUsable(body) {
  return Boolean(body?.data) && Number.isFinite(Date.parse(body.fetchedAt));
}

function readSaved(key) {
  try {
    const body = JSON.parse(localStorage.getItem(key));
    return isUsable(body) ? body : null;
  } catch {
    return null;
  }
}

function save(key, body) {
  try {
    localStorage.setItem(key, JSON.stringify(body));
  } catch {
    // storage full or blocked: the page still works with live data
  }
}

const wib = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function formatWib(isoString) {
  const time = Date.parse(isoString);
  return Number.isFinite(time) ? `${wib.format(time)} WIB` : 'Unknown time';
}

export function formatAge(isoString) {
  const time = Date.parse(isoString);
  if (!Number.isFinite(time)) return 'age unknown';
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / 1440)} d ago`;
}

export function escapeHtml(str) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(str ?? '').replace(/[&<>"']/g, (ch) => map[ch]);
}

export function buildWhatsAppUrl(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

const LABELS = { ok: 'Data updated', stale: 'Delayed / cached', unavailable: 'Unavailable' };

export function statusBadge(status) {
  const key = Object.hasOwn(LABELS, status) ? status : 'unavailable';
  return `<span class="badge badge--${key}">${LABELS[key]}</span>`;
}

/** Badge plus fetch time. Takes a fetchWithFallback result. */
export function statusLine({ status, fetchedAt }) {
  const when = fetchedAt ? `Fetched ${formatWib(fetchedAt)} (${formatAge(fetchedAt)})` : 'No recent data';
  return `<div class="status-line">${statusBadge(status)}<span>${escapeHtml(when)}</span></div>`;
}

// Clean URLs: Cloudflare Pages serves /flood from flood.html
const PAGES = [
  ['home', '/', 'Home'],
  ['flood', '/flood', 'Flood & Rain'],
  ['weather', '/weather', 'Weather'],
  ['earthquakes', '/earthquakes', 'Earthquakes'],
];

/** Fills <nav id="site-nav" class="site-nav">. */
export function renderNav(activePage) {
  const items = PAGES.map(([id, href, label]) => {
    const current = id === activePage ? ' aria-current="page"' : '';
    return `<li><a href="${href}"${current}>${escapeHtml(label)}</a></li>`;
  });
  document.getElementById('site-nav').innerHTML = `<ul>${items.join('')}</ul>`;
}

/** Fills <footer id="site-footer" class="site-footer">. */
export function renderFooter() {
  document.getElementById('site-footer').innerHTML = `<div>
    <p>Bencanaku is not an official warning system. In an emergency, follow instructions from BMKG, BPBD and local authorities.</p>
    <a href="/about">About, data sources and limits</a>
  </div>`;
}
