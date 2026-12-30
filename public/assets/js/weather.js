import {
  fetchWithFallback, formatWib, formatAge, escapeHtml, buildWhatsAppUrl,
  renderNav, renderFooter, statusLine,
} from './core.js';

const MINUTE = 60_000;
const WMO = {
  0: ['☀️', 'Clear'], 1: ['🌤️', 'Mainly clear'], 2: ['⛅', 'Partly cloudy'], 3: ['☁️', 'Overcast'],
  45: ['🌫️', 'Fog'], 48: ['🌫️', 'Rime fog'],
  51: ['🌦️', 'Light drizzle'], 53: ['🌦️', 'Drizzle'], 55: ['🌧️', 'Dense drizzle'],
  56: ['🌧️', 'Freezing drizzle'], 57: ['🌧️', 'Dense freezing drizzle'],
  61: ['🌦️', 'Light rain'], 63: ['🌧️', 'Rain'], 65: ['🌧️', 'Heavy rain'],
  66: ['🌧️', 'Freezing rain'], 67: ['🌧️', 'Heavy freezing rain'],
  71: ['🌨️', 'Light snow'], 73: ['🌨️', 'Snow'], 75: ['🌨️', 'Heavy snow'], 77: ['🌨️', 'Snow grains'],
  80: ['🌦️', 'Light showers'], 81: ['🌧️', 'Showers'], 82: ['⛈️', 'Violent showers'],
  85: ['🌨️', 'Snow showers'], 86: ['🌨️', 'Heavy snow showers'],
  95: ['⛈️', 'Thunderstorm'], 96: ['⛈️', 'Thunderstorm with hail'], 99: ['⛈️', 'Thunderstorm with heavy hail'],
};
const dayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short' });

const $ = (id) => document.getElementById(id);
const show = (value, unit = '') => (Number.isFinite(value) ? `${value}${unit}` : '—');
// ISO text of the current WIB time, for date and hour comparisons
const nowWib = () => new Date(Date.now() + 7 * 3600_000).toISOString();
const hourOf = (time) => String(time).slice(11, 16);

function condition(code, time) {
  let [icon, label] = WMO[code] ?? ['❔', 'Unknown'];
  const hour = time ? Number(hourOf(time).slice(0, 2)) : 12;
  if ((code === 0 || code === 1) && (hour < 6 || hour >= 18)) icon = '🌙';
  return `<span aria-hidden="true">${icon}</span> ${label}`;
}

function uv(value) {
  if (!Number.isFinite(value)) return '—';
  let category = 'Extreme';
  if (value < 3) category = 'Low';
  else if (value < 6) category = 'Moderate';
  else if (value < 8) category = 'High';
  else if (value < 11) category = 'Very High';
  return `${value}<br>${category}`;
}

function formatDay(date) {
  const time = Date.parse(`${date}T12:00:00+07:00`);
  return Number.isFinite(time) ? dayFormat.format(time) : 'Unknown date';
}

function render(card, status, html) {
  $(`${card}-card`).dataset.status = status;
  $(`${card}-data`).innerHTML = html;
}

function unavailable(card) {
  render(card, 'unavailable', `${statusLine({ status: 'unavailable', fetchedAt: null })}<p>Forecast unavailable. Check BMKG.</p>`);
}

const table = (headers, rows) => `<div class="table-wrap"><table>
  <thead><tr>${headers.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.join('')}</tbody>
</table></div>`;

function attribution(source) {
  if (!source?.name) return '';
  const name = escapeHtml(source.name);
  const link = String(source.url).startsWith('https://')
    ? `<a href="${escapeHtml(source.url)}" target="_blank" rel="noopener">${name}</a>`
    : name;
  return `<p>Source: ${link}</p>`;
}

function renderCurrent(result) {
  const now = result.data?.current;
  if (!now) return unavailable('current');
  const old = result.status === 'stale' ? '<p><strong>Old data.</strong> Conditions may have changed.</p>' : '';
  render('current', result.status, `${statusLine(result)}${old}
    <p><strong>East Jakarta</strong>, ${escapeHtml(formatWib(now.time))}</p>
    <span class="value">${escapeHtml(show(now.temperatureC, ' °C'))}</span>
    <p>${condition(now.weatherCode, now.time)}</p>
    <p>Feels like ${escapeHtml(show(now.feelsLikeC, ' °C'))}<br>
    Humidity ${escapeHtml(show(now.humidityPct, '%'))}<br>
    Precipitation ${escapeHtml(show(now.precipitationMm, ' mm'))}<br>
    Wind ${escapeHtml(show(now.windKmh, ' km/h'))}</p>
    <p>Data age: ${escapeHtml(formatAge(result.fetchedAt))}</p>
    ${attribution(result.envelope?.source)}`);
}

function renderHourly(result) {
  const thisHour = nowWib().slice(0, 13);
  const hours = (result.data?.hourly ?? []).filter((h) => String(h.time).slice(0, 13) >= thisHour).slice(0, 24);
  if (!hours.length) return unavailable('hourly');

  const row = (h) => `<tr>
    <td>${escapeHtml(hourOf(h.time))}</td>
    <td>${condition(h.weatherCode, h.time)}</td>
    <td>${escapeHtml(show(h.temperatureC, ' °C'))}</td>
    <td>${escapeHtml(show(h.precipitationProbabilityPct, '%'))}<br>${escapeHtml(show(h.precipitationMm, ' mm'))}</td>
  </tr>`;
  const headers = ['WIB', 'Weather', 'Temp', 'Rain'];
  const open = $('hourly-data').querySelector('details')?.open ? ' open' : '';
  const later = hours.slice(8);
  const more = later.length
    ? `<details${open}><summary>Show ${later.length} more hours</summary>${table(headers, later.map(row))}</details>`
    : '';
  render('hourly', result.status, `${statusLine(result)}${table(headers, hours.slice(0, 8).map(row))}${more}`);
}

function renderDaily(result) {
  const today = nowWib().slice(0, 10);
  const days = (result.data?.daily ?? []).filter((d) => d.date >= today);
  if (!days.length) return unavailable('daily');

  const rows = days.map((d) => `<tr>
    <td>${escapeHtml(formatDay(d.date))}</td>
    <td>${condition(d.weatherCode)}<br>${escapeHtml(show(d.tempMinC))} to ${escapeHtml(show(d.tempMaxC, ' °C'))}</td>
    <td>${escapeHtml(show(d.precipitationProbabilityPct, '%'))}<br>${escapeHtml(show(d.precipitationSumMm, ' mm'))}</td>
    <td>${uv(d.uvIndexMax)}</td>
  </tr>`);
  render('daily', result.status, `${statusLine(result)}${table(['Day', 'Weather', 'Rain', 'UV max'], rows)}`);
}

function renderShare(result) {
  const page = `${location.origin}/weather`;
  const temp = result.data?.current?.temperatureC;
  const today = result.data?.daily?.find((d) => d.date === nowWib().slice(0, 10));
  const parts = [
    Number.isFinite(temp) && `${temp} °C`,
    Number.isFinite(today?.precipitationProbabilityPct) && `rain chance today ${today.precipitationProbabilityPct}%`,
    Number.isFinite(today?.precipitationSumMm) && `rain total today ${today.precipitationSumMm} mm`,
  ].filter(Boolean);
  const text = result.status === 'ok' && parts.length
    ? `East Jakarta weather forecast: ${parts.join(', ')}. Fetched ${formatWib(result.fetchedAt)}. Model forecast, not an official warning. ${page}`
    : `Bencanaku has no current weather forecast for East Jakarta. Check BMKG: https://www.bmkg.go.id ${page}`;
  $('share').href = buildWhatsAppUrl(text);
}

async function refresh() {
  const result = await fetchWithFallback('/api/weather', 'bnc:weather', 20 * MINUTE);
  renderCurrent(result);
  renderHourly(result);
  renderDaily(result);
  renderShare(result);
}

renderNav('weather');
renderFooter();
refresh();
setInterval(refresh, 5 * MINUTE);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
