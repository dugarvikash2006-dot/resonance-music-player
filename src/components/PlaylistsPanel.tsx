import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ListMusic,
  Pencil,
  Play,
  Plus,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import type { PlaylistRecord, TrackRecord } from '../db/db';
import {
  addTrackToPlaylist,
  createPlaylist,
  deletePlaylist,
  moveTrackInPlaylist,
  removeTrackFromPlaylist,
  renamePlaylist,
} from '../utils/playlists';
import { formatDuration } from '../utils/format';

interface PlaylistsPanelProps {
  playlists: PlaylistRecord[];
  tracks: TrackRecord[];
  activePlaylistId: string | null;
  currentTrackId: string | null;
  onPlaylistsChanged: () => Promise<void>;
  onPlayPlaylist: (playlist: PlaylistRecord, shuffle: boolean, startTrackId?: string) => void;
}

export function PlaylistsPanel({
  playlists,
  tracks,
  activePlaylistId,
  currentTrackId,
  onPlaylistsChanged,
  onPlayPlaylist,
}: PlaylistsPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(playlists[0]?.id ?? null);
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [addTrackId, setAddTrackId] = useState('');

  const trackMap = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const effectiveSelectedId =
    selectedId && playlists.some((p) => p.id === selectedId)
      ? selectedId
      : (playlists[0]?.id ?? null);

  const selectedPlaylist = playlists.find((p) => p.id === effectiveSelectedId) ?? null;

  const availableToAdd = useMemo(() => {
    if (!selectedPlaylist) return [];
    const existing = new Set(selectedPlaylist.trackIds);
    return tracks.filter((t) => !existing.has(t.id));
  }, [selectedPlaylist, tracks]);

  const resolvedAddTrackId = availableToAdd.some((t) => t.id === addTrackId)
    ? addTrackId
    : (availableToAdd[0]?.id ?? '');

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const created = await createPlaylist(newName);
    setNewName('');
    setSelectedId(created.id);
    await onPlaylistsChanged();
  }

  async function handleRenameSubmit(e: FormEvent) {
    e.preventDefault();
    if (!editingId || !editingName.trim()) return;
    await renamePlaylist(editingId, editingName);
    setEditingId(null);
    setEditingName('');
    await onPlaylistsChanged();
  }

  async function handleDelete(id: string) {
    await deletePlaylist(id);
    if (selectedId === id) setSelectedId(null);
    await onPlaylistsChanged();
  }

  async function handleAddTrack() {
    if (!selectedPlaylist || !resolvedAddTrackId) return;
    await addTrackToPlaylist(selectedPlaylist.id, resolvedAddTrackId);
    setAddTrackId('');
    await onPlaylistsChanged();
  }

  return (
    <section className="grid gap-6 md:grid-cols-[240px_1fr]">
      <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4">
        <div className="flex items-center gap-2 border-b border-zinc-800/70 pb-3">
          <ListMusic className="h-4 w-4 text-zinc-400" />
          <h2 className="text-sm font-medium text-zinc-100">Playlists</h2>
        </div>

        <form onSubmit={handleCreate} className="mt-3 flex gap-1.5">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New playlist…"
            className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Create playlist"
            className="rounded-lg border border-zinc-700 bg-zinc-100 px-2.5 py-1.5 text-zinc-950 transition-colors hover:bg-white"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </form>

        <ul className="mt-3 space-y-1">
          {playlists.length === 0 ? (
            <li className="py-6 text-center text-xs text-zinc-600">No playlists yet.</li>
          ) : (
            playlists.map((playlist) => {
              const isSelected = playlist.id === effectiveSelectedId;
              const isPlayingThis = playlist.id === activePlaylistId;
              return (
                <li key={playlist.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(playlist.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-zinc-800/80 text-white'
                        : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                    }`}
                  >
                    <span className="truncate font-medium">
                      {playlist.name}
                      {isPlayingThis ? ' ·' : ''}
                    </span>
                    <span className="ml-2 shrink-0 font-mono text-[11px] text-zinc-500">
                      {playlist.trackIds.length}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>

      <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
        {!selectedPlaylist ? (
          <div className="py-16 text-center text-sm text-zinc-500">
            Create or select a playlist to manage tracks.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/70 pb-4">
              {editingId === selectedPlaylist.id ? (
                <form onSubmit={handleRenameSubmit} className="flex items-center gap-2">
                  <input
                    type="text"
                    autoFocus
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-sm text-zinc-100 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-md bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-950"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="text-xs text-zinc-500 hover:text-zinc-200"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <div>
                  <h3 className="text-base font-medium text-zinc-100">
                    {selectedPlaylist.name}
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {selectedPlaylist.trackIds.length} track
                    {selectedPlaylist.trackIds.length === 1 ? '' : 's'}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={selectedPlaylist.trackIds.length === 0}
                  onClick={() => onPlayPlaylist(selectedPlaylist, false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950 transition-colors hover:bg-white disabled:opacity-40"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Play
                </button>
                <button
                  type="button"
                  disabled={selectedPlaylist.trackIds.length === 0}
                  onClick={() => onPlayPlaylist(selectedPlaylist, true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 transition-colors hover:border-zinc-700 disabled:opacity-40"
                >
                  <Shuffle className="h-3 w-3" />
                  Shuffle
                </button>
                <button
                  type="button"
                  aria-label="Rename playlist"
                  onClick={() => {
                    setEditingId(selectedPlaylist.id);
                    setEditingName(selectedPlaylist.name);
                  }}
                  className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:border-zinc-700 hover:text-zinc-100"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Delete playlist"
                  onClick={() => void handleDelete(selectedPlaylist.id)}
                  className="rounded-lg border border-zinc-800 p-1.5 text-zinc-400 hover:border-rose-900/60 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {availableToAdd.length > 0 && (
              <div className="mt-4 flex items-center gap-2">
                <select
                  value={resolvedAddTrackId}
                  onChange={(e) => setAddTrackId(e.target.value)}
                  aria-label="Select track to add"
                  className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-xs text-zinc-200 focus:border-zinc-600 focus:outline-none"
                >
                  {availableToAdd.map((track) => (
                    <option key={track.id} value={track.id}>
                      {track.title} — {track.artist}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleAddTrack()}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
            )}

            {selectedPlaylist.trackIds.length === 0 ? (
              <p className="py-12 text-center text-xs text-zinc-500">
                No tracks in this playlist yet.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-zinc-800/60">
                {selectedPlaylist.trackIds.map((trackId, index) => {
                  const track = trackMap.get(trackId);
                  if (!track) return null;
                  const isActive = track.id === currentTrackId;
                  return (
                    <li
                      key={track.id}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => onPlayPlaylist(selectedPlaylist, false, track.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p
                          className={`truncate text-sm ${
                            isActive ? 'font-medium text-white' : 'text-zinc-200'
                          }`}
                        >
                          {track.title}
                        </p>
                        <p className="truncate text-xs text-zinc-500">
                          {track.artist} · {formatDuration(track.duration)}
                        </p>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={index === 0}
                          aria-label={`Move ${track.title} up`}
                          onClick={async () => {
                            await moveTrackInPlaylist(selectedPlaylist.id, index, index - 1);
                            await onPlaylistsChanged();
                          }}
                          className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={index === selectedPlaylist.trackIds.length - 1}
                          aria-label={`Move ${track.title} down`}
                          onClick={async () => {
                            await moveTrackInPlaylist(selectedPlaylist.id, index, index + 1);
                            await onPlaylistsChanged();
                          }}
                          className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${track.title} from playlist`}
                          onClick={async () => {
                            await removeTrackFromPlaylist(selectedPlaylist.id, track.id);
                            await onPlaylistsChanged();
                          }}
                          className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
