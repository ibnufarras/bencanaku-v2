import {
  fetchWithFallback, formatWib, formatAge, escapeHtml, buildWhatsAppUrl,
  renderNav, renderFooter, statusLine,
} from './core.js';

const MINUTE = 60_000;
const CHECKLIST_KEY = 'bnc:checklist';
const INTENSITY = {
  none: 'No measurable rain', light: 'Light', moderate: 'Moderate',
  heavy: 'Heavy', very_heavy: 'Very heavy', extreme: 'Extreme',
};
const dayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short' });

const $ = (id) => document.getElementById(id);
const mm = (value) => (Number.isFinite(value) ? `${value} mm` : 'Unavailable');
const intensity = (key) => INTENSITY[key] ?? 'Unavailable';
const todayWib = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

function formatDay(date) {
  const time = Date.parse(`${date}T12:00:00+07:00`);
  return Number.isFinite(time) ? dayFormat.format(time) : 'Unknown date';
}

function render(card, status, html) {
  $(`${card}-card`).dataset.status = status;
  $(`${card}-data`).innerHTML = html;
}

function unavailable(card, message) {
  render(card, 'unavailable', `${statusLine({ status: 'unavailable', fetchedAt: null })}<p>${escapeHtml(message)}</p>`);
}

function renderSummary(result, rain) {
  if (!rain) return unavailable('summary', 'Rainfall forecast is unavailable. Check BMKG and Pantau Banjir Jakarta.');

  const peakAt = rain.peakHourAt ? ` (hour ending ${formatWib(rain.peakHourAt)})` : '';
  const stale = result.status === 'stale'
    ? '<p><strong>Old forecast.</strong> Part of this 24-hour window may already have passed.</p>'
    : '';
  render('summary', result.status, `${statusLine(result)}${stale}
    <span class="value">${escapeHtml(mm(rain.next24hTotalMm))}</span>
    <p>Rainfall intensity: <strong>${intensity(rain.intensity)}</strong> (not a flood risk level)<br>
    Peak hourly rain: <strong>${escapeHtml(mm(rain.peakHourlyMm))}</strong>${escapeHtml(peakAt)}</p>
    <p>The 24 hours are counted from ${escapeHtml(formatWib(result.fetchedAt))}, data age: ${escapeHtml(formatAge(result.fetchedAt))}.</p>`);
}

function renderOutlook(result, rain) {
  // an old copy can still list days that are already over
  const days = (rain?.daily ?? []).filter((d) => d.date >= todayWib());
  if (!days.length) return unavailable('outlook', '7-day outlook is unavailable.');

  const rows = days.map((d) => `<tr>
    <td>${escapeHtml(formatDay(d.date))}</td>
    <td>${Number.isFinite(d.totalMm) ? d.totalMm : '—'}</td>
    <td>${intensity(d.intensity)}</td>
  </tr>`).join('');
  render('outlook', result.status, `${statusLine(result)}
    <div class="table-wrap"><table>
      <thead><tr><th scope="col">Date</th><th scope="col">Total (mm)</th><th scope="col">Rainfall intensity</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`);
}

function renderShare(result, rain) {
  const page = `${location.origin}/flood`;
  let text = `Bencanaku has no current rain forecast for East Jakarta. Check Pantau Banjir Jakarta (https://pantaubanjir.jakarta.go.id) and BMKG (https://www.bmkg.go.id). ${page}`;
  if (result.status === 'ok' && Number.isFinite(rain?.next24hTotalMm)) {
    const peakAt = rain.peakHourAt ? ` (hour ending ${formatWib(rain.peakHourAt)})` : '';
    text = `East Jakarta model rain forecast: ${rain.next24hTotalMm} mm in the 24 hours from ${formatWib(result.fetchedAt)}. Peak hourly: ${mm(rain.peakHourlyMm)}${peakAt}. Model forecast, not an official warning. ${page}`;
  }
  $('share').href = buildWhatsAppUrl(text);
}

async function refresh() {
  const result = await fetchWithFallback('/api/flood', 'bnc:flood', 20 * MINUTE);
  const rain = result.data?.rain;
  renderSummary(result, rain);
  renderOutlook(result, rain);
  renderShare(result, rain);
}

function setupChecklist() {
  const boxes = [...$('checklist').querySelectorAll('input')];
  try {
    const saved = JSON.parse(localStorage.getItem(CHECKLIST_KEY));
    if (saved?.day === todayWib()) boxes.forEach((box, i) => { box.checked = Boolean(saved.checked[i]); });
  } catch {
    // no usable saved ticks
  }
  $('checklist').addEventListener('change', () => {
    try {
      localStorage.setItem(CHECKLIST_KEY, JSON.stringify({ day: todayWib(), checked: boxes.map((b) => b.checked) }));
    } catch {
      // storage blocked: ticks last until the page closes
    }
  });
}

renderNav('flood');
renderFooter();
setupChecklist();
refresh();
setInterval(refresh, 5 * MINUTE);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
