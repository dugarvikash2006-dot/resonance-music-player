export interface LrcLine {
  timeSeconds: number;
  text: string;
}

const TIMESTAMP_TAG_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG_RE = /^\[offset:([+-]?\d+)\]$/i;

export function parseLrc(syncedLyrics: string): LrcLine[] {
  if (!syncedLyrics.trim()) return [];

  let offsetSeconds = 0;
  const parsed: LrcLine[] = [];

  for (const rawLine of syncedLyrics.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = OFFSET_TAG_RE.exec(trimmed);
    if (offsetMatch) {
      const ms = Number(offsetMatch[1]);
      if (Number.isFinite(ms)) {
        offsetSeconds = ms / 1000;
      }
      continue;
    }

    TIMESTAMP_TAG_RE.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = TIMESTAMP_TAG_RE.exec(trimmed)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? '';
      const frac = fracRaw ? Number(fracRaw) / 10 ** fracRaw.length : 0;
      timestamps.push(mins * 60 + secs + frac);
    }

    if (timestamps.length === 0) continue;

    const text = trimmed.replace(TIMESTAMP_TAG_RE, '').trim();
    for (const ts of timestamps) {
      parsed.push({
        timeSeconds: Math.max(0, ts - offsetSeconds),
        text,
      });
    }
  }

  parsed.sort((a, b) => a.timeSeconds - b.timeSeconds);
  return parsed;
}

export function findActiveLrcIndex(lines: readonly LrcLine[], currentTime: number): number {
  if (lines.length === 0 || currentTime < lines[0].timeSeconds) return -1;

  let low = 0;
  let high = lines.length - 1;
  let result = 0;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].timeSeconds <= currentTime) {
      result = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return result;
}
