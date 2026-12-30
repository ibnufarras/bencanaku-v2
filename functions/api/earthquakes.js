import { DEFAULT_LOCATION, cachedJson, fetchUpstream, toWib } from '../_lib/response.js';

const URL_BMKG = 'https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json';
// VERIFY on live test: source wording and the "M5.0+" scope.
const SOURCE = {
  name: 'BMKG (Indonesian Agency for Meteorology, Climatology and Geophysics)',
  url: 'https://data.bmkg.go.id',
};
const SCOPE = 'Indonesia, M5.0+';

export function onRequestGet(context) {
  return cachedJson(context, { key: 'earthquakes-v1', ttlSeconds: 60, source: SOURCE, load });
}

async function load() {
  const json = await fetchUpstream(URL_BMKG, { 'User-Agent': 'Mozilla/5.0 (Bencanaku data fetcher)' });
  const list = json?.Infogempa?.gempa;
  if (!Array.isArray(list)) throw new Error('UPSTREAM_INVALID');

  const quakes = list
    .map(toQuake)
    .filter((q) => q.time && q.magnitude !== null)
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  // the upstream always lists recent quakes, so an empty list means broken data, not "no quakes"
  if (!quakes.length) throw new Error('UPSTREAM_INVALID');

  return { sourceUpdatedAt: quakes[0].time, data: { scope: SCOPE, quakes } };
}

function toQuake(g) {
  const { lat, lon } = parseQuakeCoords(g ?? {});
  return {
    time: toWib(new Date(g?.DateTime ?? NaN)),
    magnitude: toNumber(g?.Magnitude),
    depthKm: toNumber(g?.Kedalaman),
    lat,
    lon,
    regionOriginal: g?.Wilayah ?? null,
    tsunami: tsunamiStatus(g?.Potensi),
    tsunamiTextOriginal: g?.Potensi ?? null,
    distanceKm: lat === null ? null : distanceKm(DEFAULT_LOCATION, { lat, lon }),
  };
}

function toNumber(value) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

// "6.22 LS" -> -6.22, "106.90 BT" -> 106.9
function parseDirectionalCoord(text) {
  const n = toNumber(text);
  if (n === null) return null;
  return /\b(LS|BB|S|W)\b/i.test(text) ? -Math.abs(n) : n;
}

function parseQuakeCoords(g) {
  let [lat, lon] = String(g.Coordinates ?? '').split(',').map(toNumber);
  lat ??= parseDirectionalCoord(g.Lintang);
  lon ??= parseDirectionalCoord(g.Bujur);
  const valid = lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  return valid ? { lat, lon } : { lat: null, lon: null };
}

// Only an exact "no potential" sentence maps to "none"; anything unclear stays "unknown".
function tsunamiStatus(text) {
  const t = String(text ?? '').trim().toLowerCase();
  if (/^tidak berpotensi tsunami\.?$/.test(t)) return 'none';
  if (t.includes('tsunami') && !t.includes('tidak')) return 'potential';
  return 'unknown';
}

function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.sqrt(h)));
}
