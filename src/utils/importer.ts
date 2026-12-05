import { parseBlob, selectCover } from 'music-metadata';
import { db, type TrackRecord } from '../db/db.ts';
import { stripFileExtension } from './format.ts';

const SUPPORTED_EXTENSIONS = new Set(['.m4a', '.mp3', '.mp4', '.aac', '.wav', '.flac', '.ogg', '.webm']);

const EXTENSION_MIME_MAP: Record<string, string> = {
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.webm': 'audio/webm',
};

export interface ImportProgress {
  processed: number;
  total: number;
  currentFile: string;
}

export interface ImportResult {
  added: number;
  skipped: number;
}

export function isSupportedAudioFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  const ext = dot >= 0 ? lower.slice(dot) : '';
  if (SUPPORTED_EXTENSIONS.has(ext)) return true;
  return file.type.startsWith('audio/');
}

function resolveMimeType(file: File): string {
  if (file.type && file.type !== 'application/octet-stream') {
    // .mp4 audio containers often report video/mp4; normalize to audio/mp4 for .m4a
    if (file.name.toLowerCase().endsWith('.m4a') && file.type === 'video/mp4') {
      return 'audio/mp4';
    }
    return file.type;
  }
  const dot = file.name.toLowerCase().lastIndexOf('.');
  const ext = dot >= 0 ? file.name.toLowerCase().slice(dot) : '';
  return EXTENSION_MIME_MAP[ext] ?? 'audio/mpeg';
}

function buildTrackId(file: File): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

export async function importAudioFiles(
  inputFiles: FileList | File[],
  onProgress?: (progress: ImportProgress) => void,
): Promise<ImportResult> {
  const audioFiles = Array.from(inputFiles).filter(isSupportedAudioFile);
  if (audioFiles.length === 0) {
    return { added: 0, skipped: 0 };
  }

  const candidateIds = audioFiles.map(buildTrackId);
  const existingTracks = await db.tracks.bulkGet(candidateIds);
  const existingIds = new Set(
    existingTracks.filter((track): track is TrackRecord => track !== undefined).map((t) => t.id),
  );

  let added = 0;
  let skipped = 0;
  const toInsert: TrackRecord[] = [];

  async function flushBatch() {
    if (toInsert.length === 0) return;
    const batch = toInsert.splice(0, toInsert.length);
    await db.tracks.bulkPut(batch);
    added += batch.length;
  }

  for (let i = 0; i < audioFiles.length; i += 1) {
    const file = audioFiles[i];
    const id = candidateIds[i];

    onProgress?.({
      processed: i,
      total: audioFiles.length,
      currentFile: file.name,
    });

    if (existingIds.has(id)) {
      skipped += 1;
      continue;
    }

    let track: TrackRecord;
    try {
      const metadata = await parseBlob(file, { duration: true });
      const cover = selectCover(metadata.common.picture);
      const coverBlob = cover
        ? new Blob([new Uint8Array(cover.data)], { type: cover.format })
        : undefined;

      track = {
        id,
        title: metadata.common.title?.trim() || stripFileExtension(file.name),
        artist: metadata.common.artist?.trim() || 'Unknown Artist',
        album: metadata.common.album?.trim() || 'Unknown Album',
        duration:
          typeof metadata.format.duration === 'number' && Number.isFinite(metadata.format.duration)
            ? metadata.format.duration
            : 0,
        mimeType: resolveMimeType(file),
        audioBlob: file,
        coverBlob,
        bpm:
          typeof metadata.common.bpm === 'number' && Number.isFinite(metadata.common.bpm)
            ? metadata.common.bpm
            : undefined,
        addedAt: Date.now() + i,
      };
    } catch {
      track = {
        id,
        title: stripFileExtension(file.name),
        artist: 'Unknown Artist',
        album: 'Unknown Album',
        duration: 0,
        mimeType: resolveMimeType(file),
        audioBlob: file,
        addedAt: Date.now() + i,
      };
    }

    toInsert.push(track);
    existingIds.add(id);

    if (toInsert.length >= 25) {
      await flushBatch();
    }
  }

  await flushBatch();

  onProgress?.({
    processed: audioFiles.length,
    total: audioFiles.length,
    currentFile: '',
  });

  return { added, skipped };
}
