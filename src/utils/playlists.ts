import { db, type PlaylistRecord } from '../db/db';

export async function createPlaylist(
  name: string,
  initialTrackIds: string[] = [],
): Promise<PlaylistRecord> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Playlist name cannot be empty.');
  }

  const now = Date.now();
  const playlist: PlaylistRecord = {
    id: crypto.randomUUID(),
    name: trimmed,
    trackIds: Array.from(new Set(initialTrackIds)),
    createdAt: now,
    updatedAt: now,
  };

  await db.playlists.put(playlist);
  return playlist;
}

export async function renamePlaylist(id: string, nextName: string): Promise<void> {
  const trimmed = nextName.trim();
  if (!trimmed) {
    throw new Error('Playlist name cannot be empty.');
  }
  await db.playlists.update(id, {
    name: trimmed,
    updatedAt: Date.now(),
  });
}

export async function deletePlaylist(id: string): Promise<void> {
  await db.playlists.delete(id);
}

export async function addTrackToPlaylist(playlistId: string, trackId: string): Promise<void> {
  await db.transaction('rw', db.playlists, async () => {
    const playlist = await db.playlists.get(playlistId);
    if (!playlist || playlist.trackIds.includes(trackId)) return;
    await db.playlists.update(playlistId, {
      trackIds: [...playlist.trackIds, trackId],
      updatedAt: Date.now(),
    });
  });
}

export async function removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<void> {
  await db.transaction('rw', db.playlists, async () => {
    const playlist = await db.playlists.get(playlistId);
    if (!playlist) return;
    const filtered = playlist.trackIds.filter((id) => id !== trackId);
    if (filtered.length === playlist.trackIds.length) return;
    await db.playlists.update(playlistId, {
      trackIds: filtered,
      updatedAt: Date.now(),
    });
  });
}

export async function moveTrackInPlaylist(
  playlistId: string,
  fromIndex: number,
  toIndex: number,
): Promise<void> {
  await db.transaction('rw', db.playlists, async () => {
    const playlist = await db.playlists.get(playlistId);
    if (!playlist) return;
    const { trackIds } = playlist;
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= trackIds.length ||
      toIndex >= trackIds.length ||
      fromIndex === toIndex
    ) {
      return;
    }

    const reordered = [...trackIds];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);

    await db.playlists.update(playlistId, {
      trackIds: reordered,
      updatedAt: Date.now(),
    });
  });
}

export async function removeTracksFromAllPlaylists(trackIds: readonly string[]): Promise<void> {
  if (trackIds.length === 0) return;
  const removeSet = new Set(trackIds);
  await db.transaction('rw', db.playlists, async () => {
    const allPlaylists = await db.playlists.toArray();
    const now = Date.now();
    await Promise.all(
      allPlaylists
        .filter((p) => p.trackIds.some((id) => removeSet.has(id)))
        .map((playlist) =>
          db.playlists.update(playlist.id, {
            trackIds: playlist.trackIds.filter((id) => !removeSet.has(id)),
            updatedAt: now,
          }),
        ),
    );
  });
}
