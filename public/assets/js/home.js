import {
  fetchWithFallback, formatWib, formatAge, escapeHtml, buildWhatsAppUrl,
  renderNav, renderFooter, statusBadge, statusLine,
} from './core.js';

const MINUTE = 60_000;
const INTENSITY = {
  none: 'No measurable rain', light: 'Light rain', moderate: 'Moderate rain',
  heavy: 'Heavy rain', very_heavy: 'Very heavy rain', extreme: 'Extreme rain',
};

const $ = (id) => document.getElementById(id);
const show = (value, unit) => (Number.isFinite(value) ? `${value}${unit}` : 'Unavailable');

function render(card, status, html) {
  $(`${card}-card`).dataset.status = status;
  $(`${card}-data`).innerHTML = html;
}

function unavailable(card, message) {
  render(card, 'unavailable', `${statusLine({ status: 'unavailable', fetchedAt: null })}<p>${escapeHtml(message)}</p>`);
}

async function loadFlood() {
  const result = await fetchWithFallback('/api/flood', 'bnc:flood', 20 * MINUTE);
  const rain = result.data?.rain;
  const total = rain?.next24hTotalMm;
  shareRain(result, total);
  if (!rain) return unavailable('flood', 'Rainfall forecast is unavailable. Check BMKG and Pantau Banjir Jakarta.');

  const peakAt = rain.peakHourAt ? ` (hour ending ${formatWib(rain.peakHourAt)})` : '';
  const warning = result.status === 'stale'
    ? `<p><strong>Old forecast.</strong> This 24-hour window starts at ${escapeHtml(formatWib(result.fetchedAt))}, so part of it may have passed.</p>`
    : '';
  render('flood', result.status, `${statusLine(result)}${warning}
    <p>Forecast rain, next 24 hours from fetch time<span class="value">${escapeHtml(show(total, ' mm'))}</span></p>
    <p>Intensity: <strong>${INTENSITY[rain.intensity] ?? 'Unavailable'}</strong><br>
    Peak hourly rain: <strong>${escapeHtml(show(rain.peakHourlyMm, ' mm'))}</strong>${escapeHtml(peakAt)}</p>`);
}

function shareRain(result, total) {
  const page = `${location.origin}/`;
  const current = result.status === 'ok' && Number.isFinite(total);
  const text = current
    ? `East Jakarta model rain forecast: ${total} mm in the 24 hours from ${formatWib(result.fetchedAt)} (${INTENSITY[result.data.rain.intensity] ?? 'intensity unavailable'}). Not an official flood warning. ${page}`
    : `Bencanaku has no current rain forecast for East Jakarta. Check Pantau Banjir Jakarta (https://pantaubanjir.jakarta.go.id) and BMKG (https://www.bmkg.go.id). ${page}`;
  $('share').href = buildWhatsAppUrl(text);
}

async function loadWeather() {
  const result = await fetchWithFallback('/api/weather', 'bnc:weather', 20 * MINUTE);
  const now = result.data?.current;
  if (!now) return unavailable('weather', 'Weather data is unavailable.');

  render('weather', result.status, `${statusLine(result)}
    <span class="value">${escapeHtml(show(now.temperatureC, ' °C'))}</span>
    <p>Feels like ${escapeHtml(show(now.feelsLikeC, ' °C'))}<br>
    Humidity ${escapeHtml(show(now.humidityPct, '%'))}<br>
    Precipitation ${escapeHtml(show(now.precipitationMm, ' mm'))}</p>
    <p>Model estimate for ${escapeHtml(formatWib(now.time))}</p>`);
}

async function loadQuake() {
  const result = await fetchWithFallback('/api/earthquakes', 'bnc:earthquakes', 5 * MINUTE);
  const quake = result.data?.quakes?.[0];
  if (!quake) return unavailable('quake', 'Earthquake data is unavailable. Check BMKG.');

  const hasMap = Number.isFinite(quake.lat) && Number.isFinite(quake.lon);
  const map = hasMap
    ? `<p><a href="https://www.openstreetmap.org/?mlat=${Number(quake.lat)}&mlon=${Number(quake.lon)}#map=7/${Number(quake.lat)}/${Number(quake.lon)}" target="_blank" rel="noopener">Open map</a></p>`
    : '';
  const alert = quake.tsunami === 'potential'
    ? '<p class="disclaimer"><strong>BMKG text mentions tsunami potential. Follow official instructions now.</strong></p>'
    : '';

  render('quake', result.status, `
    <div class="status-line">${statusBadge(result.status)}<span>Last checked ${escapeHtml(formatWib(result.fetchedAt))} (${escapeHtml(formatAge(result.fetchedAt))})</span></div>
    ${alert}
    <span class="value">M ${escapeHtml(show(quake.magnitude, ''))}</span>
    <p><strong>Latest event:</strong> ${escapeHtml(formatWib(quake.time))} (${escapeHtml(formatAge(quake.time))})<br>
    Depth ${escapeHtml(show(quake.depthKm, ' km'))}, ${escapeHtml(show(quake.distanceKm, ' km'))} from East Jakarta</p>
    <p><strong>Official BMKG text</strong><br>
    <span lang="id">${escapeHtml(quake.regionOriginal ?? 'Location unavailable')}<br>
    ${escapeHtml(quake.tsunamiTextOriginal ?? 'Tsunami information unavailable')}</span></p>
    ${map}
    <p>List covers ${escapeHtml(result.data.scope)} only.</p>`);
}

function refresh() {
  loadFlood();
  loadWeather();
  loadQuake();
}

renderNav('home');
renderFooter();
refresh();
// re-run so an open tab relabels old data as delayed
setInterval(refresh, 5 * MINUTE);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
