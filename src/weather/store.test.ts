import { beforeEach, expect, it } from 'vitest';
import type { Weather } from '../lib/tauri';
import { useWeather, weatherFor } from './store';

const w: Weather = {
  temperature: 3, apparent: 0, code: 0, isDay: true, todayMax: 6, todayMin: -2, precipProb: 10, pm10: 40, pm25: 20,
};

beforeEach(() => useWeather.setState(useWeather.getInitialState(), true));

it('shows weather only for the region it was fetched for', () => {
  useWeather.setState({ data: w, regionLabel: '서울' });
  expect(weatherFor(useWeather.getState(), '서울')).toEqual(w);
  // Region just changed to 분당, reset has not run yet: never show Seoul's weather as 분당's.
  expect(weatherFor(useWeather.getState(), '경기 성남시 분당구')).toBeNull();
});
