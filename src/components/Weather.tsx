import { RotateCw } from 'lucide-react';
import { formatClock } from '../lib/time';
import { useSettings } from '../stores/settings';
import { describeWeather, pmGrade, type AirGrade } from '../weather/describe';
import { useWeather, weatherFor } from '../weather/store';
import { cx } from './ui/primitives';
import { SectionToggle, StaleHint } from './ui/SectionToggle';
import { WeatherIcon } from './WeatherIcon';

const GRADE_TONE: Record<AirGrade, string> = {
  좋음: 'text-accent',
  보통: 'text-ink-2',
  나쁨: 'text-wait',
  '매우 나쁨': 'text-rise',
};

const deg = (v: number) => `${Math.round(v)}°`;
/** "경기 성남시 분당구" → "분당구" */
const placeName = (label: string) => label.split(' ').pop() ?? label;

function Air({ label, kind, value }: { label: string; kind: 'pm10' | 'pm25'; value: number }) {
  const grade = pmGrade(kind, value);
  return (
    <span title={`${label} ${Math.round(value)}㎍/㎥`}>
      {label} <span className={GRADE_TONE[grade]}>{grade}</span>
    </span>
  );
}

/** Today's range, rain chance and air quality for the chosen region. */
export function Weather({ onRetry }: { onRetry: () => void }) {
  const region = useSettings((s) => s.region);
  const collapsed = useSettings((s) => s.collapsed.weather);
  const toggleCollapsed = useSettings((s) => s.toggleCollapsed);
  const data = useWeather((s) => weatherFor(s, region.label));
  const sameRegion = useWeather((s) => s.regionLabel === region.label);
  const settled = useWeather((s) => s.settled) && sameRegion;
  const failed = useWeather((s) => s.failed) && sameRegion;
  const receivedAt = useWeather((s) => s.receivedAt);
  const desc = data ? describeWeather(data.code, data.isDay) : null;

  return (
    <section aria-label="날씨" className="border-t border-line px-3 pt-1.5 pb-2.5">
      <SectionToggle
        title={`날씨 · ${placeName(region.label)}`}
        collapsed={collapsed}
        onToggle={() => toggleCollapsed('weather')}
        aside={failed && data && receivedAt ? <StaleHint at={formatClock(new Date(receivedAt))} /> : undefined}
      />
      {!collapsed && (
        <div className="px-1.5 pt-0.5">
          {data && desc ? (
            <div className="flex flex-col gap-1 text-[12px] text-ink-2">
              <div className="flex items-center gap-1.5">
                <WeatherIcon name={desc.icon} size={14} className="text-ink-2" />
                <span className="text-ink">{desc.label}</span>
                <span className="num text-ink-3">· 체감 {deg(data.apparent)}</span>
              </div>
              <div className="num flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>
                  최고 <span className="text-ink">{deg(data.todayMax)}</span> / 최저{' '}
                  <span className="text-ink">{deg(data.todayMin)}</span>
                </span>
                {data.precipProb !== null && <span>강수 {Math.round(data.precipProb)}%</span>}
                {data.pm10 !== null && <Air label="미세" kind="pm10" value={data.pm10} />}
                {data.pm25 !== null && <Air label="초미세" kind="pm25" value={data.pm25} />}
              </div>
            </div>
          ) : settled ? (
            <div className="flex items-center gap-2 text-[12px] text-ink-3">
              <span>날씨를 불러오지 못했어요.</span>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-ink-2 transition-colors duration-150 ease-out hover:bg-fill-hover hover:text-ink"
              >
                <RotateCw size={11} strokeWidth={2.2} />
                다시 시도
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5" aria-label="불러오는 중">
              <span className="skeleton h-3.5 w-28" />
              <span className="skeleton h-3.5 w-48" />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Compact current weather for the header: icon, temperature, feels-like. */
export function WeatherChip() {
  const label = useSettings((s) => s.region.label);
  const data = useWeather((s) => weatherFor(s, label));
  if (!data) return null;
  const desc = describeWeather(data.code, data.isDay);
  return (
    <div
      data-tauri-drag-region
      className="flex shrink-0 items-center gap-1 pl-2"
      title={`${desc.label} · 체감 ${deg(data.apparent)}`}
    >
      <WeatherIcon name={desc.icon} size={15} className={cx('pointer-events-none text-ink-2')} />
      <span data-tauri-drag-region className="num text-[13px] font-medium text-ink">
        {deg(data.temperature)}
      </span>
      <span data-tauri-drag-region className="num text-[11px] text-ink-3">
        체감 {deg(data.apparent)}
      </span>
    </div>
  );
}
