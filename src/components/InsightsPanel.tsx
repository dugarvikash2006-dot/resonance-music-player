import type { ListeningLogRecord, TrackRecord } from '../db/db';
import { ListeningHeatmap } from './ListeningHeatmap';
import { SkipGraveyard } from './SkipGraveyard';
import { WrappedCards } from './WrappedCards';

interface InsightsPanelProps {
  tracks: TrackRecord[];
  logs: ListeningLogRecord[];
  accentRgb: string;
  onDeleteTracks: (trackIds: string[]) => Promise<void>;
}

export function InsightsPanel({
  tracks,
  logs,
  accentRgb,
  onDeleteTracks,
}: InsightsPanelProps) {
  return (
    <div className="space-y-6">
      <WrappedCards logs={logs} tracks={tracks} accentRgb={accentRgb} />
      <ListeningHeatmap logs={logs} accentRgb={accentRgb} />
      <SkipGraveyard tracks={tracks} logs={logs} onDeleteTracks={onDeleteTracks} />
    </div>
  );
}
