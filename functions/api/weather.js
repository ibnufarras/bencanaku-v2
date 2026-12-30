import { DEFAULT_LOCATION, cachedJson, fetchUpstream, toWib } from '../_lib/response.js';

const SOURCE = { name: 'Open-Meteo weather model forecast', url: 'https://open-meteo.com' };

export function fetchForecast(params) {
  const query = new URLSearchParams({
    latitude: DEFAULT_LOCATION.lat,
    longitude: DEFAULT_LOCATION.lon,
    timezone: 'Asia/Jakarta',
    forecast_days: 7,
    ...params,
  });
  return fetchUpstream(`https://api.open-meteo.com/v1/forecast?${query}`);
}

// Open-Meteo returns local time without an offset: "2027-01-01T10:00"
export const withOffset = (time) => `${time}:00+07:00`;

export function onRequestGet(context) {
  return cachedJson(context, { key: 'weather-v1', ttlSeconds: 900, source: SOURCE, load });
}

async function load() {
  const json = await fetchForecast({
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,wind_speed_10m,weather_code',
    hourly: 'temperature_2m,precipitation,precipitation_probability,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,uv_index_max',
  });
  const { current: c, hourly: h, daily: d } = json ?? {};
  if (!c?.time || !Array.isArray(h?.time) || !Array.isArray(d?.time) || !d.time.length) {
    throw new Error('UPSTREAM_INVALID');
  }

  const thisHour = toWib(new Date()).slice(0, 13);
  const hourly = h.time
    .map((time, i) => ({
      time: withOffset(time),
      temperatureC: h.temperature_2m?.[i] ?? null,
      precipitationMm: h.precipitation?.[i] ?? null,
      precipitationProbabilityPct: h.precipitation_probability?.[i] ?? null,
      weatherCode: h.weather_code?.[i] ?? null,
    }))
    .filter((row) => row.time.slice(0, 13) >= thisHour)
    .slice(0, 24);
  if (!hourly.length) throw new Error('UPSTREAM_INVALID');

  return {
    sourceUpdatedAt: null, // Open-Meteo does not report the model run time here
    data: {
      current: {
        time: withOffset(c.time),
        temperatureC: c.temperature_2m ?? null,
        feelsLikeC: c.apparent_temperature ?? null,
        humidityPct: c.relative_humidity_2m ?? null,
        precipitationMm: c.precipitation ?? null,
        windKmh: c.wind_speed_10m ?? null,
        weatherCode: c.weather_code ?? null,
      },
      hourly,
      daily: d.time.map((date, i) => ({
        date,
        weatherCode: d.weather_code?.[i] ?? null,
        tempMaxC: d.temperature_2m_max?.[i] ?? null,
        tempMinC: d.temperature_2m_min?.[i] ?? null,
        precipitationSumMm: d.precipitation_sum?.[i] ?? null,
        precipitationProbabilityPct: d.precipitation_probability_max?.[i] ?? null,
        uvIndexMax: d.uv_index_max?.[i] ?? null,
      })),
    },
  };
}
