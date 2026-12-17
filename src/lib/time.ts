const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

const pad = (n: number) => String(n).padStart(2, '0');

/** "16:29" */
export const formatClock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** "12.17 목" */
export const formatDate = (d: Date) => `${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${WEEKDAYS[d.getDay()]}`;

/** "16:29:47" */
export const formatClockSeconds = (d: Date) => `${formatClock(d)}:${pad(d.getSeconds())}`;

/** "2026-12-17" in local time, for file names. */
export const formatIsoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
