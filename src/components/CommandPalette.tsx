import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Command, Disc3, ListMusic, Play, Search, Sliders, Sparkles } from 'lucide-react';
import type { PlaylistRecord, TrackRecord } from '../db/db';

export interface PaletteCommand {
  id: string;
  label: string;
  subtitle?: string;
  group: 'Action' | 'Playlist' | 'Track';
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  tracks: TrackRecord[];
  playlists: PlaylistRecord[];
  actions: Omit<PaletteCommand, 'group'>[];
  onPlayTrack: (track: TrackRecord) => void;
  onPlayPlaylist: (playlist: PlaylistRecord) => void;
}

export function CommandPalette({
  open,
  onClose,
  tracks,
  playlists,
  actions,
  onPlayTrack,
  onPlayPlaylist,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const items = useMemo<PaletteCommand[]>(() => {
    const q = query.trim().toLowerCase();

    const actionItems: PaletteCommand[] = actions.map((a) => ({
      ...a,
      group: 'Action',
    }));

    const playlistItems: PaletteCommand[] = playlists.map((p) => ({
      id: `playlist-${p.id}`,
      label: p.name,
      subtitle: `${p.trackIds.length} tracks`,
      group: 'Playlist',
      run: () => onPlayPlaylist(p),
    }));

    const trackItems: PaletteCommand[] = tracks.map((t) => ({
      id: `track-${t.id}`,
      label: t.title,
      subtitle: `${t.artist} · ${t.album}`,
      group: 'Track',
      run: () => onPlayTrack(t),
    }));

    const all = [...actionItems, ...playlistItems, ...trackItems];
    if (!q) return all.slice(0, 14);

    return all
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.subtitle?.toLowerCase().includes(q) ?? false) ||
          item.group.toLowerCase().includes(q),
      )
      .slice(0, 16);
  }, [query, actions, playlists, tracks, onPlayTrack, onPlayPlaylist]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  function executeItem(item: PaletteCommand | undefined) {
    if (!item) return;
    item.run();
    onClose();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((idx) => (items.length === 0 ? 0 : (idx + 1) % items.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((idx) =>
        items.length === 0 ? 0 : (idx - 1 + items.length) % items.length,
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      executeItem(items[selectedIndex]);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onKeyDown={handleKeyDown}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-24 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-zinc-800/80 px-4 py-3">
          <Search className="h-4 w-4 text-zinc-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tracks, playlists, or commands…"
            className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
          />
          <kbd className="inline-flex items-center gap-0.5 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
            <Command className="h-2.5 w-2.5" />K
          </kbd>
        </div>

        <ul className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 ? (
            <li className="py-8 text-center text-xs text-zinc-500">No matches found.</li>
          ) : (
            items.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => executeItem(item)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                      isSelected ? 'bg-zinc-800/80 text-white' : 'text-zinc-300'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {item.group === 'Track' && <Play className="h-3.5 w-3.5 shrink-0 text-zinc-500" />}
                      {item.group === 'Playlist' && <ListMusic className="h-3.5 w-3.5 shrink-0 text-zinc-500" />}
                      {item.group === 'Action' && (
                        item.id.includes('slowed')
                          ? <Sparkles className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                          : item.id.includes('tab-dsp')
                            ? <Sliders className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                            : <Disc3 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium">{item.label}</p>
                        {item.subtitle && (
                          <p className="truncate text-[11px] text-zinc-500">{item.subtitle}</p>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-zinc-600">
                      {item.group}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
