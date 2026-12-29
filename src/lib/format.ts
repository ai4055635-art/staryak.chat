const pad = (value: number): string => String(value).padStart(2, '0');

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Kalendertag-Nummer eines lokalen Datums. Über UTC gerechnet, damit
 * Sommer-/Winterzeit (23 h / 25 h Tage) die Tagesdifferenz nicht verfälscht.
 * Die Anzeige bleibt lokal; gespeichert wird in UTC.
 */
function localDayNumber(date: Date): number {
  return Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000
  );
}

function daysBetween(from: Date, to: Date): number {
  return localDayNumber(to) - localDayNumber(from);
}

export function initialsFromName(name: string | null | undefined, fallback = 'SY'): string {
  const clean = (name || '').trim();
  if (!clean) return fallback;
  const parts = clean.split(/\s+/).filter(Boolean);
  const letters = parts
    .slice(0, 2)
    .map((part) => Array.from(part)[0] || '')
    .join('')
    .toUpperCase();
  return letters || fallback;
}

export function formatTime(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return '';
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDate(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return '–';
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}

export function formatDateTime(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return '–';
  return `${formatDate(date)}, ${formatTime(date)}`;
}

export function formatDayLabel(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return '';
  const diffDays = daysBetween(date, new Date());
  if (diffDays === 0) return 'Heute';
  if (diffDays === 1) return 'Gestern';
  return formatDate(date);
}

export function formatListTime(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return '';
  const diffDays = daysBetween(date, new Date());
  if (diffDays === 0) return formatTime(date);
  if (diffDays === 1) return 'Gestern';
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.`;
}

export function formatRelative(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return 'Unbekannt';
  const diffMs = Date.now() - date.getTime();
  if (!Number.isFinite(diffMs)) return 'Unbekannt';
  if (diffMs < 0) return 'Gerade eben';
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'Gerade eben';
  if (minutes < 60) return `vor ${minutes} Min.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `vor ${hours} Std.`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `vor ${days} ${days === 1 ? 'Tag' : 'Tagen'}`;
  return `am ${formatDate(date)}`;
}

export function formatCountdown(ms: number): string {
  const safe = Number.isFinite(ms) ? ms : 0;
  const totalSeconds = Math.max(0, Math.ceil(safe / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${pad(seconds)}`;
}
