// Where a city is, so that match scores can use distance. City level only: nobody's real position is ever asked for.
// data/cities.tsv: country, region, name, latitude, longitude; largest city first. From GeoNames (CC BY 4.0).
import { readFileSync } from 'node:fs';

export const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const region = (s) => plain(s).replace(/ (state|region|province|county)$/, '');

// Districts people write as their city, which the list leaves out or puts elsewhere.
const DISTRICTS = [
  ['Lagos', 'Lekki', 6.45, 3.55], ['Lagos', 'Ajah', 6.47, 3.57], ['Lagos', 'Yaba', 6.51, 3.38], ['Lagos', 'Victoria Island', 6.43, 3.42], ['Lagos', 'Ikoyi', 6.45, 3.43],
  ['FCT', 'Wuse', 9.07, 7.47], ['FCT', 'Garki', 9.03, 7.49], ['FCT', 'Maitama', 9.09, 7.5], ['FCT', 'Gwarinpa', 9.11, 7.41], ['FCT', 'Asokoro', 9.04, 7.52],
].map(([area, name, lat, lon]) => ({ country: 'NG', region: area, name, lat, lon }));
const CITIES = [...DISTRICTS, ...readFileSync(new URL('../data/cities.tsv', import.meta.url), 'utf8').trimEnd().split('\n').map((line) => {
  const [country, area, name, lat, lon] = line.split('\t');
  return { country, region: area, name, lat: Number(lat), lon: Number(lon) };
})];

const byName = new Map();
const add = (key, city) => { if (byName.has(key)) byName.get(key).push(city); else byName.set(key, [city]); };
for (const city of CITIES) {
  city.key = plain(city.name);
  // "New York City" is also found as "New York", and "Washington, D.C." as "Washington".
  for (const key of new Set([city.key, city.key.replace(/ city$/, ''), plain(city.name.split(',')[0])])) add(key, city);
}

const countryNames = new Intl.DisplayNames('en', { type: 'region' });
const COUNTRIES = new Map([...new Set(CITIES.map((c) => c.country))].flatMap((code) => [[plain(countryNames.of(code)), code], [code.toLowerCase(), code]]));
for (const [name, code] of [['uk', 'GB'], ['usa', 'US'], ['uae', 'AE'], ['ivory coast', 'CI'], ['turkey', 'TR'], ['drc', 'CD']]) COUNTRIES.set(name, code);

const within = (part) => (c) => c.country === COUNTRIES.get(plain(part)) || region(c.region) === region(part);
// "Ikeja, Lagos" is the Ikeja in Lagos. "Some estate, Lagos" is taken as Lagos.
function search(parts) {
  for (const [i, name] of parts.entries()) {
    if (i && COUNTRIES.has(plain(name))) return null;
    const found = byName.get(plain(name))?.find((c) => parts.slice(i + 1).every((part) => within(part)(c)));
    if (found) return found;
  }
  return null;
}

const known = new Map();
// The city someone typed, or null if it isn't one we know. A bare name means the largest city called that.
export function locate(text) {
  const key = text.trim().toLowerCase();
  if (!known.has(key)) {
    if (known.size > 5000) known.clear();
    const words = key.split(/\s+/);
    // Without a comma, "lagos nigeria" is tried as "lagos, nigeria".
    const splits = key.includes(',') ? [] : words.slice(1).map((_, i) => [words.slice(0, -1 - i).join(' '), words.slice(-1 - i).join(' ')]);
    const wanted = key.split(',').filter((part) => plain(part));
    known.set(key, search(wanted) ?? splits.map(([name, area]) => byName.get(plain(name))?.find(within(area))).find(Boolean) ?? null);
  }
  return known.get(key);
}

const rad = (deg) => (deg * Math.PI) / 180;
export function kilometres(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

// Steps, not an exact distance. A place we don't know can only match the same words.
const STEPS = [[30, 100], [60, 80], [120, 60], [250, 40], [500, 20]];
export function closeness(a, b) {
  if (plain(a) === plain(b)) return 100;
  const [from, to] = [locate(a), locate(b)];
  if (!from || !to) return 0;
  const far = kilometres(from, to);
  return STEPS.find(([km]) => far <= km)?.[1] ?? 0;
}

function label(c) {
  const twin = byName.get(c.key).some((o) => o !== c && o.country === c.country);
  return [c.name.split(',')[0], ...(twin && c.region ? [c.region] : []), countryNames.of(c.country)].join(', ');
}
export function suggest(text, most = 8) {
  const start = plain(text);
  const found = new Set();
  if (start.length < 2) return [];
  for (const c of CITIES) {
    if (!c.key.startsWith(start)) continue;
    const name = label(c);
    // Only offered if it is read back as the same city, and fits the profile's city field.
    if (name.length <= 60 && locate(name) === c) found.add(name);
    if (found.size === most) break;
  }
  return [...found];
}
