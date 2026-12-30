import { cachedJson, toWib } from '../_lib/response.js';
import { fetchForecast, withOffset } from './weather.js';

const SOURCE = { name: 'Open-Meteo model forecast (not an official flood warning)', url: 'https://open-meteo.com' };
const WATER_LEVEL = {
  status: 'unavailable',
  valueCm: null,
  station: null,
  observedAt: null,
  officialUrl: 'https://pantaubanjir.jakarta.go.id',
};

export function onRequestGet(context) {
  return cachedJson(context, { key: 'flood-v1', ttlSeconds: 900, source: SOURCE, load });
}

async function load() {
  const json = await fetchForecast({ hourly: 'precipitation', daily: 'precipitation_sum' });
  const { hourly: h, daily: d } = json ?? {};
  if (!Array.isArray(h?.time) || !Array.isArray(d?.time) || !d.time.length) {
    throw new Error('UPSTREAM_INVALID');
  }

  // each hourly value is the sum of the preceding hour, so "next" starts strictly after now
  const now = toWib(new Date());
  const next = h.time
    .map((time, i) => ({ time: withOffset(time), mm: h.precipitation?.[i] ?? null }))
    .filter((row) => row.time > now)
    .slice(0, 24);

  // a partial window would understate the total, so report null instead
  const complete = next.length === 24 && next.every((row) => row.mm !== null);
  const total = complete ? round1(next.reduce((sum, row) => sum + row.mm, 0)) : null;
  const peak = complete ? next.reduce((a, b) => (b.mm > a.mm ? b : a)) : null;

  return {
    sourceUpdatedAt: null,
    data: {
      rain: {
        next24hTotalMm: total,
        peakHourlyMm: peak?.mm ?? null,
        peakHourAt: peak?.mm > 0 ? peak.time : null,
        intensity: intensity(total),
        daily: d.time.map((date, i) => {
          const totalMm = d.precipitation_sum?.[i] ?? null;
          return { date, totalMm, intensity: intensity(totalMm) };
        }),
      },
      waterLevel: WATER_LEVEL,
    },
  };
}

const round1 = (n) => Math.round(n * 10) / 10;

// VERIFY against BMKG thresholds (mm per day). Rain intensity only, not flood risk.
function intensity(mm) {
  if (mm === null) return 'unknown';
  if (mm < 0.5) return 'none';
  if (mm < 20) return 'light';
  if (mm < 50) return 'moderate';
  if (mm < 100) return 'heavy';
  if (mm <= 150) return 'very_heavy';
  return 'extreme';
}
