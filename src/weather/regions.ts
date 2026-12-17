import data from './region-data.json';

export interface Region {
  label: string;
  lat: number;
  lon: number;
}

export const DEFAULT_REGION: Region = { label: '서울', lat: 37.5665, lon: 126.978 };

/** Built by scripts/build-regions.py (coordinates © OpenStreetMap contributors). */
export const REGIONS: readonly Region[] = data as Region[];

const strip = (s: string) => s.replace(/\s+/g, '');
/** "성남시" → "성남", so "성남분당" finds "경기 성남시 분당구". One-letter names stay as they are. */
const stem = (segment: string) => (segment.length > 2 && /[시군구]$/.test(segment) ? segment.slice(0, -1) : segment);

interface Indexed {
  region: Region;
  full: string;
  stemmed: string;
  segments: string[];
}

const INDEX: Indexed[] = REGIONS.map((region) => {
  const segments = region.label.split(' ').map(stem);
  return { region, full: strip(region.label), stemmed: segments.join(''), segments };
});

/** Offline search over Korean 시·도 / 시·군·구 names; spacing and the 시/군/구 suffix are optional. */
export function searchRegions(query: string, limit = 8): Region[] {
  const tokens = query.trim().split(/\s+/).filter(Boolean).map(strip);
  if (tokens.length === 0) return [];
  const joined = tokens.join('');
  const last = stem(tokens[tokens.length - 1] ?? '');

  const scored: { item: Indexed; score: number; order: number }[] = [];
  INDEX.forEach((item, order) => {
    const hit =
      item.full.includes(joined) ||
      item.stemmed.includes(joined) ||
      tokens.every((t) => item.full.includes(t) || item.stemmed.includes(stem(t)));
    if (!hit) return;
    const tail = item.segments[item.segments.length - 1] ?? '';
    const score = tail === last ? 0 : tail.startsWith(last) ? 1 : item.segments.some((s) => s.startsWith(last)) ? 2 : 3;
    scored.push({ item, score, order });
  });
  scored.sort((a, b) => a.score - b.score || a.item.region.label.length - b.item.region.label.length || a.order - b.order);
  return scored.slice(0, limit).map((s) => s.item.region);
}
