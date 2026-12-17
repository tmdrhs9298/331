import { describe, expect, it } from 'vitest';
import { describeWeather, pmGrade } from './describe';
import { searchRegions } from './regions';

describe('searchRegions', () => {
  it('finds a district by a partial name', () => {
    expect(searchRegions('분당')[0]?.label).toBe('경기 성남시 분당구');
  });

  it('matches every word regardless of spacing', () => {
    expect(searchRegions('성남 분당')[0]?.label).toBe('경기 성남시 분당구');
    expect(searchRegions('성남분당')[0]?.label).toBe('경기 성남시 분당구');
  });

  it('puts the province itself first for its own name', () => {
    expect(searchRegions('서울')[0]?.label).toBe('서울');
  });

  it('includes districts that contain the query', () => {
    expect(searchRegions('강남').some((r) => r.label === '서울 강남구')).toBe(true);
  });

  it('returns nothing for blank or unknown input', () => {
    expect(searchRegions('')).toEqual([]);
    expect(searchRegions('   ')).toEqual([]);
    expect(searchRegions('없는지역')).toEqual([]);
  });

  it('respects the limit', () => {
    expect(searchRegions('구', 5)).toHaveLength(5);
  });

  it('only ever returns coordinates inside Korea', () => {
    for (const r of searchRegions('시', 400)) {
      expect(r.lat).toBeGreaterThan(33);
      expect(r.lat).toBeLessThan(39);
      expect(r.lon).toBeGreaterThan(124);
      expect(r.lon).toBeLessThan(132);
    }
  });
});

describe('describeWeather', () => {
  it.each([
    [0, true, '맑음', 'sun'],
    [0, false, '맑음', 'moon'],
    [1, true, '구름 조금', 'cloud-sun'],
    [2, false, '구름 조금', 'cloud-moon'],
    [3, true, '흐림', 'cloud'],
    [45, true, '안개', 'fog'],
    [53, true, '이슬비', 'drizzle'],
    [61, true, '비', 'rain'],
    [81, true, '비', 'rain'],
    [71, true, '눈', 'snow'],
    [86, true, '눈', 'snow'],
    [95, true, '뇌우', 'storm'],
  ] as const)('code %i (day=%s) → %s', (code, isDay, label, icon) => {
    expect(describeWeather(code, isDay)).toEqual({ label, icon });
  });

  it('falls back for an unknown code', () => {
    expect(describeWeather(42, true)).toEqual({ label: '—', icon: 'cloud' });
  });
});

describe('pmGrade (환경부 기준)', () => {
  it.each([
    ['pm10', 30, '좋음'],
    ['pm10', 31, '보통'],
    ['pm10', 80, '보통'],
    ['pm10', 81, '나쁨'],
    ['pm10', 151, '매우 나쁨'],
    ['pm25', 15, '좋음'],
    ['pm25', 16, '보통'],
    ['pm25', 36, '나쁨'],
    ['pm25', 76, '매우 나쁨'],
    ['pm25', 15.4, '좋음'],
  ] as const)('%s %d → %s', (kind, value, grade) => {
    expect(pmGrade(kind, value)).toBe(grade);
  });
});
