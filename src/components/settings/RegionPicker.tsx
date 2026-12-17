import { MapPin, Search } from 'lucide-react';
import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { useSettings } from '../../stores/settings';
import { toast } from '../../stores/toast';
import { searchRegions, type Region } from '../../weather/regions';
import { cx } from '../ui/primitives';

export function RegionPicker() {
  const region = useSettings((s) => s.region);
  const setRegion = useSettings((s) => s.setRegion);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const results = useMemo(() => searchRegions(query), [query]);
  const open = query.trim().length > 0;

  const choose = (r: Region) => {
    setRegion(r);
    setQuery('');
    setActive(0);
    toast(`날씨 지역: ${r.label}`, 'success', 1600);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' && results.length > 0) {
      e.preventDefault();
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp' && results.length > 0) {
      e.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = results[active];
      if (pick) choose(pick);
    } else if (e.key === 'Escape' && open) {
      // Clear the search only; do not leave the settings view.
      e.preventDefault();
      e.stopPropagation();
      setQuery('');
    }
  };

  return (
    <div className="px-2.5">
      <div className="flex items-center gap-1.5 px-0.5 pb-1.5 text-[12.5px] text-ink">
        <MapPin size={13} strokeWidth={2} className="shrink-0 text-accent" />
        <span className="truncate">{region.label}</span>
      </div>
      <div className="flex h-8 items-center gap-2 rounded-lg bg-black/20 px-2 ring-accent/45 transition-shadow duration-150 ease-out focus-within:ring-1">
        <Search size={13} strokeWidth={2} className="shrink-0 text-ink-3" aria-hidden />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          maxLength={30}
          placeholder="시·군·구 검색 (예: 분당, 해운대)"
          aria-label="날씨 지역 검색"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3/80"
        />
      </div>
      {open && (
        <ul id={listId} role="listbox" aria-label="검색 결과" className="mt-1 flex flex-col">
          {results.length === 0 ? (
            <li className="px-1.5 py-1.5 text-[11.5px] text-ink-3">찾는 지역이 없어요. 시·군·구 이름으로 검색해 보세요.</li>
          ) : (
            results.map((r, i) => (
              <li key={r.label} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(r)}
                  className={cx(
                    'flex h-8 w-full items-center rounded-lg px-1.5 text-left text-[13px] transition-colors duration-150 ease-out',
                    i === active ? 'bg-fill-hover text-ink' : 'text-ink-2',
                  )}
                >
                  {r.label}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
