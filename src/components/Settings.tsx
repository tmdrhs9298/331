import { AlertTriangle, Download, LocateFixed, Power, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { applyBackup, createBackup, parseBackup } from '../lib/backup';
import { requestQuit } from '../lib/quit';
import { flushStorage } from '../lib/storage';
import { describeError, isTauri, native, onNative, EVENTS, type ShortcutStatus } from '../lib/tauri';
import { formatIsoDate } from '../lib/time';
import type { NotesData } from '../stores/notes';
import { useSettings, type Settings as SettingsData } from '../stores/settings';
import { toast } from '../stores/toast';
import { RegionPicker } from './settings/RegionPicker';
import { WatchlistEditor } from './settings/WatchlistEditor';
import { Button, Segmented, SectionLabel, SwitchRow } from './ui/primitives';

interface SettingsProps {
  pinned: boolean;
  onTogglePin: () => void;
  backdropAvailable: boolean;
}

function Shortcut({ keys, label }: { keys: string[]; label: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-2.5 py-1.5">
      <span className="text-[12.5px] text-ink-2">{label}</span>
      <span className="flex shrink-0 items-center gap-1">
        {keys.map((k) => (
          <kbd
            key={k}
            className="rounded-md border border-white/10 bg-white/6 px-1.5 py-px font-sans text-[11px] leading-[18px] text-ink-2"
          >
            {k}
          </kbd>
        ))}
      </span>
    </div>
  );
}

export function Settings({ pinned, onTogglePin, backdropAvailable }: SettingsProps) {
  const s = useSettings();
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  const [shortcut, setShortcut] = useState<ShortcutStatus | null>(null);
  const [version, setVersion] = useState('');
  const [pendingImport, setPendingImport] = useState<{ settings: SettingsData; notes: NotesData } | null>(null);
  const [busy, setBusy] = useState(false);
  const native_ = isTauri();

  useEffect(() => {
    native.getAutostart().then(setAutostartState).catch(() => setAutostartState(false));
    native.getShortcutStatus().then(setShortcut).catch(() => undefined);
    native.appVersion().then(setVersion).catch(() => undefined);
    return onNative<boolean>(EVENTS.autostartChanged, setAutostartState);
  }, []);

  const toggleAutostart = async (next: boolean) => {
    setAutostartState(next);
    try {
      setAutostartState(await native.setAutostart(next));
    } catch (err) {
      setAutostartState(!next);
      toast(describeError(err, '자동 실행 설정을 바꾸지 못했어요.'), 'error');
    }
  };

  const exportData = async () => {
    setBusy(true);
    try {
      await flushStorage();
      const path = await native.exportBackup(createBackup(), `GlassDesk-백업-${formatIsoDate(new Date())}.json`);
      if (path) toast('백업 파일을 저장했어요', 'success', 1800);
    } catch (err) {
      toast(describeError(err, '백업을 내보내지 못했어요.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const pickImport = async () => {
    setBusy(true);
    try {
      const text = await native.importBackup();
      if (text === null) return;
      const parsed = parseBackup(text);
      if (!parsed.ok) {
        toast(parsed.error, 'error');
        return;
      }
      setPendingImport({ settings: parsed.settings, notes: parsed.notes });
    } catch (err) {
      toast(describeError(err, '백업 파일을 열지 못했어요.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmImport = () => {
    if (!pendingImport) return;
    applyBackup(pendingImport);
    setPendingImport(null);
    toast('백업을 불러왔어요', 'success', 1800);
  };

  return (
    <div className="px-2 pb-3">
      <SectionLabel>모듈</SectionLabel>
      <SwitchRow
        label="시계 · 날짜"
        checked={s.modules.clock}
        onChange={(v) => s.setModule('clock', v)}
      />
      <SwitchRow
        label="주식"
        description="코스피 · 코스닥 · S&P 500 · 나스닥 + 관심 종목"
        checked={s.modules.stocks}
        onChange={(v) => s.setModule('stocks', v)}
      />
      <SwitchRow
        label="날씨"
        description="현재 날씨, 최고·최저, 강수, 미세먼지"
        checked={s.modules.weather}
        onChange={(v) => s.setModule('weather', v)}
      />
      <SwitchRow
        label="퀵 메모 · 체크리스트"
        checked={s.modules.notes}
        onChange={(v) => s.setModule('notes', v)}
      />
      <SwitchRow
        label="미니 코인 티커"
        description="BTC · ETH 원화 시세"
        checked={s.modules.ticker}
        onChange={(v) => s.setModule('ticker', v)}
      />
      <p className="px-2.5 pt-1 text-[11.5px] text-ink-3">USDT 계산기는 항상 표시돼요.</p>

      {s.modules.stocks && (
        <>
          <SectionLabel>관심 종목</SectionLabel>
          <WatchlistEditor />
        </>
      )}

      {s.modules.weather && (
        <>
          <SectionLabel>날씨 지역</SectionLabel>
          <RegionPicker />
        </>
      )}

      <SectionLabel>시세 · 복사</SectionLabel>
      <div className="flex flex-col gap-2.5 px-2.5 py-1.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-ink">거래소</span>
          <div className="w-40">
            <Segmented
              label="거래소"
              value={s.exchange}
              options={[
                { value: 'upbit', label: '업비트' },
                { value: 'bithumb', label: '빗썸' },
              ]}
              onChange={(v) => s.update({ exchange: v })}
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-ink">복사 형식</span>
          <div className="w-40">
            <Segmented
              label="복사 형식"
              value={s.copyFormat}
              options={[
                { value: 'plain', label: '40890' },
                { value: 'comma', label: '40,890' },
              ]}
              onChange={(v) => s.update({ copyFormat: v })}
            />
          </div>
        </div>
      </div>

      <SectionLabel>창</SectionLabel>
      <SwitchRow label="항상 위에 고정" checked={pinned} onChange={onTogglePin} />
      <SwitchRow
        label="Windows 시작 시 자동 실행"
        checked={autostart ?? false}
        disabled={autostart === null || !native_}
        onChange={(v) => void toggleAutostart(v)}
      />
      <SwitchRow
        label="배경 블러"
        description={backdropAvailable || !s.nativeBlur ? 'Windows 네이티브 블러 효과' : '이 PC에서는 지원되지 않아 반투명 배경으로 표시돼요'}
        checked={s.nativeBlur}
        onChange={(v) => s.update({ nativeBlur: v })}
      />
      <div className="px-2.5 pt-1.5">
        <Button onClick={() => void native.resetPosition()} className="w-full">
          <LocateFixed size={14} strokeWidth={2} />
          위치 초기화 (주 모니터 우측 상단)
        </Button>
      </div>

      <SectionLabel>단축키</SectionLabel>
      {shortcut && !shortcut.registered && shortcut.error && (
        <div className="mx-2.5 mb-1 flex gap-2 rounded-lg bg-wait/10 px-2.5 py-2 text-[11.5px] leading-snug text-wait">
          <AlertTriangle size={14} strokeWidth={2} className="mt-px shrink-0" />
          <span>{shortcut.error}</span>
        </div>
      )}
      <Shortcut keys={['Alt', 'Shift', 'U']} label="어디서든 위젯 호출" />
      <Shortcut keys={['Esc']} label="이전 창으로 돌아가기" />
      <Shortcut keys={['Tab']} label="변환 방향 바꾸기" />
      <Shortcut keys={['Enter']} label="환산 결과 복사" />
      <Shortcut keys={['Shift', '클릭']} label="프리셋 금액 더하기" />

      <SectionLabel>데이터</SectionLabel>
      {pendingImport ? (
        <div className="mx-2.5 rounded-lg bg-white/5 p-2.5">
          <p className="text-[12.5px] leading-snug text-ink">
            현재 메모와 설정을 백업 내용으로 바꿀까요? 이 작업은 되돌릴 수 없어요.
          </p>
          <div className="mt-2 flex gap-1.5">
            <Button tone="danger" className="flex-1" onClick={confirmImport}>
              바꾸기
            </Button>
            <Button className="flex-1" onClick={() => setPendingImport(null)}>
              취소
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-1.5 px-2.5">
          <Button className="flex-1" disabled={busy || !native_} onClick={() => void exportData()}>
            <Download size={14} strokeWidth={2} />
            내보내기
          </Button>
          <Button className="flex-1" disabled={busy || !native_} onClick={() => void pickImport()}>
            <Upload size={14} strokeWidth={2} />
            가져오기
          </Button>
        </div>
      )}
      <p className="px-2.5 pt-1.5 text-[11.5px] leading-snug text-ink-3">
        메모, 설정, 위치는 이 PC에만 저장되며 외부로 전송되지 않아요.
      </p>
      <p className="px-2.5 pt-1 text-[11px] leading-snug text-ink-3/80">
        시세: 업비트·빗썸·네이버 금융·Yahoo Finance · 날씨: Open-Meteo · 지역 좌표: © OpenStreetMap 기여자
      </p>

      <div className="mt-3 flex items-center justify-between border-t border-line px-2.5 pt-3">
        <span className="num text-[11.5px] text-ink-3">GlassDesk {version && `v${version}`}</span>
        <Button tone="danger" className="h-7 px-2.5 text-[12px]" onClick={() => void requestQuit()}>
          <Power size={13} strokeWidth={2.2} />
          종료
        </Button>
      </div>
    </div>
  );
}
