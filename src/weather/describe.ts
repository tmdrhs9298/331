export type WeatherIcon =
  | 'sun'
  | 'moon'
  | 'cloud-sun'
  | 'cloud-moon'
  | 'cloud'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'storm';

export type AirGrade = '좋음' | '보통' | '나쁨' | '매우 나쁨';

/** WMO weather interpretation code → Korean label + icon (Open-Meteo uses WMO codes). */
export function describeWeather(code: number, isDay: boolean): { label: string; icon: WeatherIcon } {
  if (code === 0) return { label: '맑음', icon: isDay ? 'sun' : 'moon' };
  if (code === 1 || code === 2) return { label: '구름 조금', icon: isDay ? 'cloud-sun' : 'cloud-moon' };
  if (code === 3) return { label: '흐림', icon: 'cloud' };
  if (code === 45 || code === 48) return { label: '안개', icon: 'fog' };
  if (code >= 51 && code <= 57) return { label: '이슬비', icon: 'drizzle' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { label: '비', icon: 'rain' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: '눈', icon: 'snow' };
  if (code >= 95 && code <= 99) return { label: '뇌우', icon: 'storm' };
  return { label: '—', icon: 'cloud' };
}

// 환경부 통합 예보 기준 (μg/m³): [좋음 상한, 보통 상한, 나쁨 상한]
const LIMITS = { pm10: [30, 80, 150], pm25: [15, 35, 75] } as const;

export function pmGrade(kind: 'pm10' | 'pm25', value: number): AirGrade {
  const v = Math.round(value);
  const [good, normal, bad] = LIMITS[kind];
  if (v <= good) return '좋음';
  if (v <= normal) return '보통';
  if (v <= bad) return '나쁨';
  return '매우 나쁨';
}
