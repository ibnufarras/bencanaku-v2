import {
  fetchWithFallback, formatWib, formatAge, escapeHtml, buildWhatsAppUrl,
  renderNav, renderFooter, statusBadge,
} from './core.js';

const MINUTE = 60_000;
const TSUNAMI = {
  potential: ['badge--stale', 'Tsunami potential reported'],
  none: ['badge--ok', 'No tsunami potential reported'],
  unknown: ['badge--unavailable', 'Tsunami information unclear'],
};

const $ = (id) => document.getElementById(id);
const show = (value, unit) => (Number.isFinite(value) ? `${value}${unit}` : '—');
const when = (time) => (time ? `${formatWib(time)} (${formatAge(time)})` : 'Unavailable');

function sourceLink(source) {
  if (!source?.name) return 'Unavailable';
  const name = escapeHtml(source.name);
  return String(source.url).startsWith('https://')
    ? `<a href="${escapeHtml(source.url)}" target="_blank" rel="noopener">${name}</a>`
    : name;
}

function renderSummary(result, quakes) {
  const latest = result.envelope?.sourceUpdatedAt ?? quakes[0]?.time;
  const status = quakes.length ? result.status : 'unavailable';
  $('summary-card').dataset.status = status;
  $('summary-data').innerHTML = `<div class="status-line">${statusBadge(status)}</div>
    <p>Scope: <strong>${escapeHtml(result.data?.scope ?? 'Unavailable')}</strong></p>
    <p><strong>Latest event:</strong> ${escapeHtml(when(latest))}<br>
    <strong>Last checked:</strong> ${escapeHtml(when(result.fetchedAt))}</p>
    <p>Source: ${sourceLink(result.envelope?.source)}</p>`;
}

function shareText(quake, result) {
  return [
    `Earthquake${Number.isFinite(quake.magnitude) ? ` M${quake.magnitude}` : ''}`,
    quake.time && `Time: ${formatWib(quake.time)}`,
    Number.isFinite(quake.depthKm) && `Depth: ${quake.depthKm} km`,
    quake.regionOriginal && `Official BMKG text: ${quake.regionOriginal}`,
    quake.tsunamiTextOriginal,
    'Source: BMKG',
    result.status !== 'ok' && `Delayed data, last checked ${formatWib(result.fetchedAt)}. Check BMKG.`,
    `${location.origin}/earthquakes`,
  ].filter(Boolean).join('\n');
}

function quakeCard(quake, result) {
  const [badge, label] = TSUNAMI[quake.tsunami] ?? TSUNAMI.unknown;
  const hasMap = Number.isFinite(quake.lat) && Number.isFinite(quake.lon);
  const point = hasMap ? `${quake.lat}/${quake.lon}` : '';
  const map = hasMap
    ? `<p><a href="https://www.openstreetmap.org/?mlat=${quake.lat}&mlon=${quake.lon}#map=7/${point}" target="_blank" rel="noopener">Open map</a></p>`
    : '';
  const distance = quake.distanceKm > 0 ? show(quake.distanceKm, ' km') : '—';
  const text = `<p><strong>Official BMKG text</strong><br>
    <span lang="id">${escapeHtml(quake.regionOriginal ?? 'Location unavailable')}<br>
    ${escapeHtml(quake.tsunamiTextOriginal ?? 'Tsunami information unavailable')}</span></p>`;

  return `<article class="card" data-status="${result.status}">
    <h2>M ${escapeHtml(show(quake.magnitude, ''))}</h2>
    <p><span class="badge ${badge}">${label}</span></p>
    <p>${escapeHtml(when(quake.time))}<br>
    Depth: ${escapeHtml(show(quake.depthKm, ' km'))}<br>
    Distance to East Jakarta: ${escapeHtml(distance)}</p>
    ${quake.tsunami === 'potential' ? `<div class="disclaimer">${text}<p>Check the event time and current BMKG information.</p></div>` : text}
    ${map}
    <a class="btn-wa" href="${escapeHtml(buildWhatsAppUrl(shareText(quake, result)))}" target="_blank" rel="noopener">Share to WhatsApp</a>
  </article>`;
}

async function refresh() {
  const result = await fetchWithFallback('/api/earthquakes', 'bnc:earthquakes', 5 * MINUTE);
  const quakes = result.data?.quakes ?? [];
  renderSummary(result, quakes);
  $('quake-list').innerHTML = quakes.length
    ? quakes.map((q) => quakeCard(q, result)).join('')
    : '<section class="card wide" data-status="unavailable"><p>BMKG earthquake data is not available right now. This does not mean no earthquake has occurred. Check BMKG.</p></section>';
}

renderNav('earthquakes');
renderFooter();
refresh();
setInterval(refresh, 5 * MINUTE);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
