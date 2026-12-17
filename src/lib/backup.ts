import { normalizeNotes, useNotes, type NotesData } from '../stores/notes';
import { normalizeSettings, useSettings, type Settings } from '../stores/settings';

const FORMAT = 'glassdesk-backup';
const VERSION = 1;

export interface BackupFile {
  format: typeof FORMAT;
  version: number;
  exportedAt: string;
  settings: Settings;
  notes: NotesData;
}

export function createBackup(): string {
  const s = useSettings.getState();
  const n = useNotes.getState();
  const file: BackupFile = {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    settings: normalizeSettings(s),
    notes: normalizeNotes({ memo: n.memo, items: n.items }),
  };
  return JSON.stringify(file, null, 2);
}

export type ParsedBackup = { ok: true; settings: Settings; notes: NotesData } | { ok: false; error: string };

export function parseBackup(text: string): ParsedBackup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'JSON 형식이 아니에요. GlassDesk에서 내보낸 백업 파일을 선택해 주세요.' };
  }
  if (!data || typeof data !== 'object' || (data as { format?: unknown }).format !== FORMAT) {
    return { ok: false, error: 'GlassDesk 백업 파일이 아니에요.' };
  }
  const d = data as Partial<BackupFile>;
  if (typeof d.version !== 'number' || d.version > VERSION) {
    return { ok: false, error: '더 최신 버전의 GlassDesk에서 만든 백업이라 가져올 수 없어요.' };
  }
  return { ok: true, settings: normalizeSettings(d.settings), notes: normalizeNotes(d.notes) };
}

export function applyBackup(b: { settings: Settings; notes: NotesData }) {
  useSettings.getState().replaceAll(b.settings);
  useNotes.getState().replaceAll(b.notes);
}
