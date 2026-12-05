import type { ListeningLogRecord, TimeBucket, TrackRecord } from '../db/db';

export function getTimeBucket(date: Date = new Date()): TimeBucket {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'late_night';
}

export interface HeatmapDay {
  dateKey: string;
  secondsPlayed: number;
  playCount: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ListeningHeatmapData {
  weeks: HeatmapDay[][];
  totalSeconds: number;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
}

export interface GraveyardCandidate {
  track: TrackRecord;
  totalPlays: number;
  earlySkipCount: number;
  avgCompletionRatio: number;
  storageBytes: number;
  lastPlayedAt: number;
}

export interface WrappedSummary {
  year: number;
  totalPlays: number;
  totalMinutes: number;
  activeDays: number;
  longestStreak: number;
  topTrack: {
    trackId: string;
    title: string;
    artist: string;
    minutes: number;
    plays: number;
    coverBlob?: Blob;
  } | null;
  topArtists: Array<{ artist: string; minutes: number; plays: number }>;
  slowedPercent: number;
  topTimeBucket: TimeBucket;
  bucketMinutes: Record<TimeBucket, number>;
  peakDay: { dateKey: string; minutes: number } | null;
  totalRewinds: number;
  completionRatePercent: number;
  personaLabel: string;
}

export function toLocalDateKey(timestamp: number): string {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${idx === 0 ? value : value.toFixed(1)} ${units[idx]}`;
}

function computeStreaks(dayKeysDesc: string[], activeSet: Set<string>): { current: number; longest: number } {
  let longest = 0;
  let run = 0;
  for (let i = dayKeysDesc.length - 1; i >= 0; i -= 1) {
    if (activeSet.has(dayKeysDesc[i])) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }

  let current = 0;
  for (let i = 0; i < dayKeysDesc.length; i += 1) {
    if (activeSet.has(dayKeysDesc[i])) {
      current += 1;
    } else if (i === 0) {
      // Allow yesterday's streak to remain active until today ends
      continue;
    } else {
      break;
    }
  }

  return { current, longest };
}

export function buildListeningHeatmap(
  logs: readonly ListeningLogRecord[],
  endDate: Date = new Date(),
  weeksCount = 53,
): ListeningHeatmapData {
  const dailyMap = new Map<string, { seconds: number; plays: number }>();
  for (const log of logs) {
    const key = toLocalDateKey(log.timestamp);
    const prev = dailyMap.get(key);
    if (prev) {
      prev.seconds += log.secondsPlayed;
      prev.plays += 1;
    } else {
      dailyMap.set(key, { seconds: log.secondsPlayed, plays: 1 });
    }
  }

  const endMidnight = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  const endDayOfWeek = endMidnight.getDay(); // 0=Sun..6=Sat
  const totalDays = (weeksCount - 1) * 7 + (endDayOfWeek + 1);
  const startMidnight = new Date(endMidnight);
  startMidnight.setDate(endMidnight.getDate() - (totalDays - 1));

  const flatDays: HeatmapDay[] = [];
  let maxDaySeconds = 0;
  let totalSeconds = 0;
  const activeSet = new Set<string>();

  for (let i = 0; i < totalDays; i += 1) {
    const d = new Date(startMidnight);
    d.setDate(startMidnight.getDate() + i);
    const key = toLocalDateKey(d.getTime());
    const entry = dailyMap.get(key);
    const seconds = entry?.seconds ?? 0;
    const plays = entry?.plays ?? 0;

    if (seconds > maxDaySeconds) maxDaySeconds = seconds;
    if (seconds > 0) {
      totalSeconds += seconds;
      activeSet.add(key);
    }

    flatDays.push({
      dateKey: key,
      secondsPlayed: seconds,
      playCount: plays,
      level: 0,
    });
  }

  for (const day of flatDays) {
    if (day.secondsPlayed <= 0 || maxDaySeconds <= 0) {
      day.level = 0;
    } else {
      const ratio = day.secondsPlayed / maxDaySeconds;
      if (ratio >= 0.75) day.level = 4;
      else if (ratio >= 0.5) day.level = 3;
      else if (ratio >= 0.25) day.level = 2;
      else day.level = 1;
    }
  }

  const weeks: HeatmapDay[][] = [];
  for (let i = 0; i < flatDays.length; i += 7) {
    weeks.push(flatDays.slice(i, i + 7));
  }

  const dayKeysDesc = flatDays.map((d) => d.dateKey).reverse();
  const { current, longest } = computeStreaks(dayKeysDesc, activeSet);

  return {
    weeks,
    totalSeconds,
    activeDays: activeSet.size,
    currentStreak: current,
    longestStreak: longest,
  };
}

export function findSkipGraveyardCandidates(
  tracks: readonly TrackRecord[],
  logs: readonly ListeningLogRecord[],
): GraveyardCandidate[] {
  const statsByTrack = new Map<
    string,
    { plays: number; earlySkips: number; completionSum: number; lastPlayedAt: number }
  >();

  for (const log of logs) {
    const prev = statsByTrack.get(log.trackId);
    if (prev) {
      prev.plays += 1;
      if (log.skippedEarly) prev.earlySkips += 1;
      prev.completionSum += log.completionRatio;
      if (log.timestamp > prev.lastPlayedAt) prev.lastPlayedAt = log.timestamp;
    } else {
      statsByTrack.set(log.trackId, {
        plays: 1,
        earlySkips: log.skippedEarly ? 1 : 0,
        completionSum: log.completionRatio,
        lastPlayedAt: log.timestamp,
      });
    }
  }

  const candidates: GraveyardCandidate[] = [];
  for (const track of tracks) {
    const stat = statsByTrack.get(track.id);
    if (!stat || stat.plays === 0) continue;

    const avgCompletionRatio = stat.completionSum / stat.plays;
    const skipRate = stat.earlySkips / stat.plays;
    const isGraveyard =
      (stat.plays >= 2 && (skipRate >= 0.5 || avgCompletionRatio < 0.35)) ||
      (stat.earlySkips >= 1 && avgCompletionRatio < 0.25);

    if (!isGraveyard) continue;

    candidates.push({
      track,
      totalPlays: stat.plays,
      earlySkipCount: stat.earlySkips,
      avgCompletionRatio,
      storageBytes: track.audioBlob.size + (track.coverBlob?.size ?? 0),
      lastPlayedAt: stat.lastPlayedAt,
    });
  }

  candidates.sort((a, b) => {
    if (b.earlySkipCount !== a.earlySkipCount) return b.earlySkipCount - a.earlySkipCount;
    if (a.avgCompletionRatio !== b.avgCompletionRatio) {
      return a.avgCompletionRatio - b.avgCompletionRatio;
    }
    return b.storageBytes - a.storageBytes;
  });

  return candidates;
}

export function buildWrappedSummary(
  logs: readonly ListeningLogRecord[],
  tracks: readonly TrackRecord[],
  year: number = new Date().getFullYear(),
): WrappedSummary {
  const yearLogs = logs.filter((log) => new Date(log.timestamp).getFullYear() === year);
  const trackMap = new Map(tracks.map((t) => [t.id, t]));

  const bucketSeconds: Record<TimeBucket, number> = {
    morning: 0,
    afternoon: 0,
    evening: 0,
    late_night: 0,
  };
  const trackStats = new Map<string, { seconds: number; plays: number; artist: string }>();
  const artistStats = new Map<string, { seconds: number; plays: number }>();
  const daySeconds = new Map<string, number>();

  let totalSeconds = 0;
  let slowedSeconds = 0;
  let totalRewinds = 0;
  let completionSum = 0;

  for (const log of yearLogs) {
    totalSeconds += log.secondsPlayed;
    if (log.audioMode === 'slowed_reverb') {
      slowedSeconds += log.secondsPlayed;
    }
    bucketSeconds[log.timeBucket] += log.secondsPlayed;
    totalRewinds += log.seekBackCount;
    completionSum += log.completionRatio;

    const dayKey = toLocalDateKey(log.timestamp);
    daySeconds.set(dayKey, (daySeconds.get(dayKey) ?? 0) + log.secondsPlayed);

    const ts = trackStats.get(log.trackId);
    if (ts) {
      ts.seconds += log.secondsPlayed;
      ts.plays += 1;
    } else {
      trackStats.set(log.trackId, {
        seconds: log.secondsPlayed,
        plays: 1,
        artist: log.artist,
      });
    }

    const as = artistStats.get(log.artist);
    if (as) {
      as.seconds += log.secondsPlayed;
      as.plays += 1;
    } else {
      artistStats.set(log.artist, { seconds: log.secondsPlayed, plays: 1 });
    }
  }

  let topTrack: WrappedSummary['topTrack'] = null;
  let topTrackSeconds = -1;
  for (const [trackId, stat] of trackStats.entries()) {
    if (stat.seconds > topTrackSeconds) {
      topTrackSeconds = stat.seconds;
      const track = trackMap.get(trackId);
      topTrack = {
        trackId,
        title: track?.title ?? 'Removed Track',
        artist: track?.artist ?? stat.artist,
        minutes: Math.round(stat.seconds / 60),
        plays: stat.plays,
        coverBlob: track?.coverBlob,
      };
    }
  }

  const topArtists = Array.from(artistStats.entries())
    .map(([artist, stat]) => ({
      artist,
      minutes: Math.round(stat.seconds / 60),
      plays: stat.plays,
    }))
    .sort((a, b) => b.minutes - a.minutes || b.plays - a.plays)
    .slice(0, 3);

  let topTimeBucket: TimeBucket = 'evening';
  let maxBucketSec = -1;
  for (const bucket of ['morning', 'afternoon', 'evening', 'late_night'] as const) {
    if (bucketSeconds[bucket] > maxBucketSec) {
      maxBucketSec = bucketSeconds[bucket];
      topTimeBucket = bucket;
    }
  }

  let peakDay: WrappedSummary['peakDay'] = null;
  let peakSec = 0;
  for (const [dateKey, sec] of daySeconds.entries()) {
    if (sec > peakSec) {
      peakSec = sec;
      peakDay = { dateKey, minutes: Math.round(sec / 60) };
    }
  }

  const sortedDayKeys = Array.from(daySeconds.keys()).sort();
  let longestStreak = 0;
  let streak = 0;
  let prevTime: number | null = null;
  for (const key of sortedDayKeys) {
    const [y, m, d] = key.split('-').map(Number);
    const utcDay = Date.UTC(y, m - 1, d);
    if (prevTime !== null && utcDay - prevTime === 86_400_000) {
      streak += 1;
    } else {
      streak = 1;
    }
    if (streak > longestStreak) longestStreak = streak;
    prevTime = utcDay;
  }

  const slowedPercent = totalSeconds > 0 ? Math.round((slowedSeconds / totalSeconds) * 100) : 0;
  const completionRatePercent =
    yearLogs.length > 0 ? Math.round((completionSum / yearLogs.length) * 100) : 0;

  let personaLabel = 'Quiet Listener';
  if (yearLogs.length > 0) {
    if (slowedPercent >= 45) personaLabel = 'Slowed + Reverb Purist';
    else if (topTimeBucket === 'late_night') personaLabel = 'After-Hours Listener';
    else if (completionRatePercent >= 80) personaLabel = 'Full-Album Listener';
    else if (totalRewinds >= 10) personaLabel = 'Moment Replayer';
    else personaLabel = 'Crate Digger';
  }

  return {
    year,
    totalPlays: yearLogs.length,
    totalMinutes: Math.round(totalSeconds / 60),
    activeDays: daySeconds.size,
    longestStreak,
    topTrack,
    topArtists,
    slowedPercent,
    topTimeBucket,
    bucketMinutes: {
      morning: Math.round(bucketSeconds.morning / 60),
      afternoon: Math.round(bucketSeconds.afternoon / 60),
      evening: Math.round(bucketSeconds.evening / 60),
      late_night: Math.round(bucketSeconds.late_night / 60),
    },
    peakDay,
    totalRewinds,
    completionRatePercent,
    personaLabel,
  };
}
