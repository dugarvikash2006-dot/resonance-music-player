import { db, type AudioMode, type TimeBucket, type TrackRecord } from '../db/db';
import {
  clamp,
  clampCrossfadeSeconds,
  clampEqGain,
  computeSleepFadeGain,
  dbToLinearGain,
  DEFAULT_EQ_GAINS,
  EQ_BANDS,
  equalPowerGains,
  findEqPreset,
  PEAKING_Q_FACTOR,
  type EqGains,
} from './dspMath';
import { loadEqState, saveEqState } from './eqStorage';
import { getTimeBucket, type ListeningLogInput } from '../utils/telemetry';

export interface PlayerSnapshot {
  currentTrack: TrackRecord | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  audioMode: AudioMode;
  crossfadeSeconds: number;
  eqPreset: string;
  eqPreampDb: number;
  eqGains: EqGains;
  eqBypassed: boolean;
  reverbWet: number;
  sleepRemainingSeconds: number | null;
}

export interface AudioEngineCallbacks {
  onStateChange?: (snapshot: PlayerSnapshot) => void;
  onRequestNextTrack?: () => TrackRecord | null;
  onRequestPrevTrack?: () => TrackRecord | null;
  onTrackEnded?: (track: TrackRecord) => void;
  onTrackDurationResolved?: (trackId: string, duration: number) => void;
  onSessionComplete?: (log: ListeningLogInput) => void;
}

interface ActivePlaySession {
  track: TrackRecord;
  startedAt: number;
  accumulatedSeconds: number;
  activeSinceMs: number | null;
  seekForwardCount: number;
  seekBackCount: number;
  audioMode: AudioMode;
  timeBucket: TimeBucket;
}

interface Deck {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  gain: GainNode | null;
  objectUrl: string | null;
  track: TrackRecord | null;
}

type PreservesPitchElement = HTMLAudioElement & {
  preservesPitch: boolean;
  mozPreservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
};

const SLOWED_PLAYBACK_RATE = 0.85;
const SLOWED_MIN_WET = 0.45;
const SLOWED_DRY_GAIN = 0.72;
const SLEEP_FADE_SECONDS = 10;
const GAPLESS_PRELOAD_SECONDS = 1.5;

function setElementPitchPreservation(audio: HTMLAudioElement, preserve: boolean): void {
  const el = audio as PreservesPitchElement;
  el.preservesPitch = preserve;
  if ('mozPreservesPitch' in el) {
    el.mozPreservesPitch = preserve;
  }
  if ('webkitPreservesPitch' in el) {
    el.webkitPreservesPitch = preserve;
  }
}

function buildImpulseResponse(ctx: AudioContext, durationSeconds = 2.4, decay = 2.8): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSeconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const channelData = buffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      const envelope = (1 - i / length) ** decay;
      channelData[i] = (Math.random() * 2 - 1) * envelope;
    }
  }
  return buffer;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private preampGain: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private decks: [Deck, Deck];
  private activeDeckIndex: 0 | 1 = 0;
  private preloadedTrackId: string | null = null;

  private isCrossfading = false;
  private crossfadeRafId: number | null = null;
  private tickIntervalId: number | null = null;

  private callbacks: AudioEngineCallbacks = {};
  private mediaSessionCoverUrl: string | null = null;

  private volume = 0.85;
  private audioMode: AudioMode = 'normal';
  private crossfadeSeconds = 3;
  private eqPreset = 'flat';
  private eqPreampDb = 0;
  private eqGains: EqGains = [...DEFAULT_EQ_GAINS] as EqGains;
  private eqBypassed = false;
  private reverbWet = 0;
  private sleepEndAt: number | null = null;
  private activeSession: ActivePlaySession | null = null;

  constructor(callbacks: AudioEngineCallbacks = {}) {
    this.callbacks = callbacks;
    const savedEq = loadEqState();
    this.eqPreset = savedEq.presetId;
    this.eqPreampDb = savedEq.preampDb;
    this.eqGains = [...savedEq.gains] as EqGains;
    this.eqBypassed = savedEq.bypassed;
    this.decks = [this.createDeck(0), this.createDeck(1)];
    this.registerMediaSessionHandlers();
  }

  public getAnalyserNode(): AnalyserNode | null {
    return this.analyser;
  }

  public updateCurrentTrackMetadata(updated: TrackRecord): void {
    const active = this.getActiveDeck();
    if (active.track?.id !== updated.id) return;
    active.track = updated;
    if (this.activeSession?.track.id === updated.id) {
      this.activeSession.track = updated;
    }
    this.syncMediaSessionMetadata(updated);
    this.emitState();
  }

  public getSnapshot(): PlayerSnapshot {
    const active = this.getActiveDeck();
    const audio = active.audio;
    const rawDuration = audio.duration;
    const duration =
      Number.isFinite(rawDuration) && rawDuration > 0
        ? rawDuration
        : (active.track?.duration ?? 0);

    return {
      currentTrack: active.track,
      isPlaying: !audio.paused && !audio.ended && active.track !== null,
      currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
      duration,
      volume: this.volume,
      audioMode: this.audioMode,
      crossfadeSeconds: this.crossfadeSeconds,
      eqPreset: this.eqPreset,
      eqPreampDb: this.eqPreampDb,
      eqGains: [...this.eqGains] as EqGains,
      eqBypassed: this.eqBypassed,
      reverbWet: this.reverbWet,
      sleepRemainingSeconds: this.getSleepRemainingSeconds(),
    };
  }

  public async playTrack(track: TrackRecord): Promise<void> {
    this.ensureAudioGraph();
    await this.resumeContext();

    this.finalizeSession('skipped');
    this.cancelCrossfade();
    const standbyIndex: 0 | 1 = this.activeDeckIndex === 0 ? 1 : 0;
    this.clearDeck(this.decks[standbyIndex]);
    this.preloadedTrackId = null;

    const active = this.getActiveDeck();
    this.loadTrackIntoDeck(active, track);
    this.setDeckGainImmediate(active, 1);

    await active.audio.play();
    this.startSession(track);
    this.startMonitorLoop();
    this.syncMediaSessionMetadata(track);
    this.syncMediaSessionPlaybackState();
    this.emitState();
  }

  public async togglePlayPause(): Promise<void> {
    const active = this.getActiveDeck();
    if (!active.track) return;

    this.ensureAudioGraph();
    await this.resumeContext();

    if (active.audio.paused) {
      await active.audio.play();
      this.resumeSessionTimer();
      this.startMonitorLoop();
    } else {
      active.audio.pause();
      this.pauseSessionTimer();
    }

    this.syncMediaSessionPlaybackState();
    this.emitState();
  }

  public async play(): Promise<void> {
    const active = this.getActiveDeck();
    if (!active.track) return;
    this.ensureAudioGraph();
    await this.resumeContext();
    await active.audio.play();
    this.resumeSessionTimer();
    this.startMonitorLoop();
    this.syncMediaSessionPlaybackState();
    this.emitState();
  }

  public pause(): void {
    if (this.isCrossfading) {
      this.cancelCrossfade();
      this.clearDeck(this.getStandbyDeck());
      this.setDeckGainImmediate(this.getActiveDeck(), 1);
    }
    const active = this.getActiveDeck();
    active.audio.pause();
    this.pauseSessionTimer();
    this.syncMediaSessionPlaybackState();
    this.emitState();
  }

  public stop(): void {
    this.finalizeSession('stopped');
    this.cancelCrossfade();
    this.preloadedTrackId = null;
    this.clearDeck(this.decks[0]);
    this.clearDeck(this.decks[1]);
    this.revokeMediaSessionCover();
    this.syncMediaSessionPlaybackState();
    this.emitState();
  }

  public seek(seconds: number): void {
    const active = this.getActiveDeck();
    if (!active.track) return;
    const prevTime = Number.isFinite(active.audio.currentTime) ? active.audio.currentTime : 0;
    const maxDuration =
      Number.isFinite(active.audio.duration) && active.audio.duration > 0
        ? active.audio.duration
        : active.track.duration;
    const clamped = clamp(seconds, 0, Math.max(0, maxDuration));
    active.audio.currentTime = clamped;

    if (this.activeSession) {
      if (clamped > prevTime + 1.5) {
        this.activeSession.seekForwardCount += 1;
      } else if (clamped < prevTime - 1.5) {
        this.activeSession.seekBackCount += 1;
      }
    }

    // Cancel stale preloaded standby track if user scrubbed back out of transition window
    if (!this.isCrossfading && this.preloadedTrackId !== null) {
      this.clearDeck(this.getStandbyDeck());
      this.preloadedTrackId = null;
    }

    this.syncMediaSessionPosition();
    this.emitState();
  }

  public setVolume(value: number): void {
    this.volume = clamp(value, 0, 1);
    this.applyMasterGain();
    this.emitState();
  }

  public setAudioMode(mode: AudioMode): void {
    this.audioMode = mode;
    if (this.activeSession) {
      this.activeSession.audioMode = mode;
    }
    for (const deck of this.decks) {
      this.applyPlaybackModeToElement(deck.audio);
    }
    this.applyReverbGains();
    this.syncMediaSessionPosition();
    this.emitState();
  }

  public setCrossfadeSeconds(seconds: number): void {
    this.crossfadeSeconds = clampCrossfadeSeconds(seconds);
    this.emitState();
  }

  public setEqPreamp(db: number): void {
    this.eqPreampDb = clampEqGain(db);
    this.eqPreset = 'custom';
    this.applyEqToGraph();
    this.persistEqState();
    this.emitState();
  }

  public setEqBand(bandIndex: number, gainDb: number): void {
    if (bandIndex < 0 || bandIndex >= EQ_BANDS.length) return;
    this.eqGains[bandIndex] = clampEqGain(gainDb);
    this.eqPreset = 'custom';
    this.applyEqToGraph();
    this.persistEqState();
    this.emitState();
  }

  public selectEqPreset(presetId: string): void {
    const preset = findEqPreset(presetId);
    if (!preset) return;
    this.eqPreset = preset.id;
    this.eqPreampDb = clampEqGain(preset.preampDb);
    this.eqGains = [...preset.gains] as EqGains;
    this.applyEqToGraph();
    this.persistEqState();
    this.emitState();
  }

  public setEqBypass(bypassed: boolean): void {
    this.eqBypassed = bypassed;
    this.applyEqToGraph();
    this.persistEqState();
    this.emitState();
  }

  public resetEq(): void {
    this.eqPreset = 'flat';
    this.eqPreampDb = 0;
    this.eqGains = [...DEFAULT_EQ_GAINS] as EqGains;
    this.eqBypassed = false;
    this.applyEqToGraph();
    this.persistEqState();
    this.emitState();
  }

  public setReverbWet(value: number): void {
    this.reverbWet = clamp(value, 0, 1);
    this.applyReverbGains();
    this.emitState();
  }

  public setSleepTimer(minutes: number | null): void {
    if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) {
      this.sleepEndAt = null;
      this.applyMasterGain();
      this.emitState();
      return;
    }

    this.sleepEndAt = Date.now() + minutes * 60_000;
    this.startMonitorLoop();
    this.emitState();
  }

  public dispose(): void {
    this.finalizeSession('stopped');
    this.cancelCrossfade();
    if (this.tickIntervalId !== null) {
      window.clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }

    this.clearDeck(this.decks[0]);
    this.clearDeck(this.decks[1]);
    this.revokeMediaSessionCover();

    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  private startSession(track: TrackRecord): void {
    this.activeSession = {
      track,
      startedAt: Date.now(),
      accumulatedSeconds: 0,
      activeSinceMs: performance.now(),
      seekForwardCount: 0,
      seekBackCount: 0,
      audioMode: this.audioMode,
      timeBucket: getTimeBucket(),
    };
  }

  private pauseSessionTimer(): void {
    if (!this.activeSession || this.activeSession.activeSinceMs === null) return;
    this.activeSession.accumulatedSeconds +=
      (performance.now() - this.activeSession.activeSinceMs) / 1000;
    this.activeSession.activeSinceMs = null;
  }

  private resumeSessionTimer(): void {
    if (!this.activeSession || this.activeSession.activeSinceMs !== null) return;
    this.activeSession.activeSinceMs = performance.now();
  }

  private finalizeSession(reason: 'ended' | 'skipped' | 'stopped'): void {
    if (!this.activeSession) return;
    this.pauseSessionTimer();

    const session = this.activeSession;
    this.activeSession = null;

    const secondsPlayed = Math.max(0, session.accumulatedSeconds);
    if (reason === 'stopped' && secondsPlayed < 1) return;

    const duration =
      session.track.duration > 0 ? session.track.duration : Math.max(secondsPlayed, 1);
    const rate = session.audioMode === 'slowed_reverb' ? SLOWED_PLAYBACK_RATE : 1;
    const completionRatio = clamp((secondsPlayed * rate) / duration, 0, 1);
    const skippedEarly =
      reason === 'skipped' && secondsPlayed < 15 && completionRatio < 0.5;

    this.callbacks.onSessionComplete?.({
      trackId: session.track.id,
      artist: session.track.artist,
      timestamp: session.startedAt,
      secondsPlayed,
      completionRatio,
      skippedEarly,
      seekForwardCount: session.seekForwardCount,
      seekBackCount: session.seekBackCount,
      audioMode: session.audioMode,
      timeBucket: session.timeBucket,
    });
  }

  private createDeck(deckIndex: 0 | 1): Deck {
    const audio = new Audio();
    audio.preload = 'auto';

    audio.addEventListener('loadedmetadata', () => {
      const deck = this.decks[deckIndex];
      if (!deck.track) return;
      if (deck.track.duration === 0 && Number.isFinite(audio.duration) && audio.duration > 0) {
        const resolvedDuration = audio.duration;
        deck.track = { ...deck.track, duration: resolvedDuration };
        if (this.activeSession?.track.id === deck.track.id) {
          this.activeSession.track = deck.track;
        }
        void db.tracks.update(deck.track.id, { duration: resolvedDuration });
        this.callbacks.onTrackDurationResolved?.(deck.track.id, resolvedDuration);
      }
      if (deckIndex === this.activeDeckIndex) {
        this.syncMediaSessionPosition();
        this.emitState();
      }
    });

    audio.addEventListener('ended', () => {
      if (deckIndex !== this.activeDeckIndex) return;
      const finishedTrack = this.decks[deckIndex].track;
      this.finalizeSession('ended');
      if (finishedTrack) {
        this.callbacks.onTrackEnded?.(finishedTrack);
      }
      if (!this.isCrossfading) {
        void this.handleGaplessAdvance();
      }
    });

    return {
      audio,
      source: null,
      gain: null,
      objectUrl: null,
      track: null,
    };
  }

  private ensureAudioGraph(): void {
    if (this.ctx) return;

    const ctx = new AudioContext();
    this.ctx = ctx;

    // Build master Preamp GainNode + 10-band ISO EQ chain
    const preampGain = ctx.createGain();
    preampGain.gain.value = this.eqBypassed ? 1 : dbToLinearGain(this.eqPreampDb);
    this.preampGain = preampGain;

    this.eqFilters = EQ_BANDS.map((band, index) => {
      const filter = ctx.createBiquadFilter();
      filter.type = band.type;
      filter.frequency.value = band.frequency;
      if (band.type === 'peaking') {
        filter.Q.value = PEAKING_Q_FACTOR;
      }
      filter.gain.value = this.eqBypassed ? 0 : this.eqGains[index];
      return filter;
    });

    preampGain.connect(this.eqFilters[0]);
    for (let i = 0; i < this.eqFilters.length - 1; i += 1) {
      this.eqFilters[i].connect(this.eqFilters[i + 1]);
    }

    // Build dry/wet Convolver Reverb stage
    const dryGain = ctx.createGain();
    const wetGain = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = buildImpulseResponse(ctx);

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.volume;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.8;

    const lastEq = this.eqFilters[this.eqFilters.length - 1];
    lastEq.connect(dryGain);
    lastEq.connect(convolver);
    convolver.connect(wetGain);

    dryGain.connect(masterGain);
    wetGain.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    this.dryGain = dryGain;
    this.wetGain = wetGain;
    this.masterGain = masterGain;
    this.analyser = analyser;

    // Connect both decks into Preamp -> 10-Band EQ -> Reverb -> Master -> Analyser
    for (let i = 0; i < 2; i += 1) {
      const deck = this.decks[i];
      const source = ctx.createMediaElementSource(deck.audio);
      const deckGain = ctx.createGain();
      deckGain.gain.value = i === this.activeDeckIndex ? 1 : 0;
      source.connect(deckGain);
      deckGain.connect(preampGain);
      deck.source = source;
      deck.gain = deckGain;
    }

    this.applyReverbGains();
    this.applyMasterGain();
  }

  private applyEqToGraph(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const targetPreamp = this.eqBypassed ? 1 : dbToLinearGain(this.eqPreampDb);
    this.preampGain?.gain.setTargetAtTime(targetPreamp, now, 0.02);

    for (let i = 0; i < this.eqFilters.length; i += 1) {
      const targetDb = this.eqBypassed ? 0 : this.eqGains[i];
      this.eqFilters[i].gain.setTargetAtTime(targetDb, now, 0.02);
    }
  }

  private persistEqState(): void {
    saveEqState({
      presetId: this.eqPreset,
      preampDb: this.eqPreampDb,
      gains: [...this.eqGains] as EqGains,
      bypassed: this.eqBypassed,
    });
  }

  private async resumeContext(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  private getActiveDeck(): Deck {
    return this.decks[this.activeDeckIndex];
  }

  private getStandbyDeck(): Deck {
    return this.decks[this.activeDeckIndex === 0 ? 1 : 0];
  }

  private loadTrackIntoDeck(deck: Deck, track: TrackRecord): void {
    this.clearDeck(deck);
    const url = URL.createObjectURL(track.audioBlob);
    deck.objectUrl = url;
    deck.track = track;
    deck.audio.src = url;
    this.applyPlaybackModeToElement(deck.audio);
    deck.audio.load();
  }

  private clearDeck(deck: Deck): void {
    deck.audio.pause();
    deck.audio.removeAttribute('src');
    deck.audio.load();
    if (deck.objectUrl) {
      URL.revokeObjectURL(deck.objectUrl);
      deck.objectUrl = null;
    }
    deck.track = null;
  }

  private setDeckGainImmediate(deck: Deck, gain: number): void {
    if (deck.gain && this.ctx) {
      deck.gain.gain.setValueAtTime(gain, this.ctx.currentTime);
    }
  }

  private applyPlaybackModeToElement(audio: HTMLAudioElement): void {
    if (this.audioMode === 'slowed_reverb') {
      setElementPitchPreservation(audio, false);
      audio.playbackRate = SLOWED_PLAYBACK_RATE;
    } else {
      setElementPitchPreservation(audio, true);
      audio.playbackRate = 1.0;
    }
  }

  private applyReverbGains(): void {
    if (!this.ctx || !this.dryGain || !this.wetGain) return;
    const now = this.ctx.currentTime;
    const wet =
      this.audioMode === 'slowed_reverb'
        ? Math.max(this.reverbWet, SLOWED_MIN_WET)
        : this.reverbWet;
    const dry = this.audioMode === 'slowed_reverb' ? SLOWED_DRY_GAIN : 1.0;
    this.dryGain.gain.setTargetAtTime(dry, now, 0.03);
    this.wetGain.gain.setTargetAtTime(wet, now, 0.03);
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const remaining = this.getSleepRemainingSeconds();
    const target =
      remaining === null
        ? this.volume
        : computeSleepFadeGain(remaining, SLEEP_FADE_SECONDS, this.volume);
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
  }

  private getSleepRemainingSeconds(): number | null {
    if (this.sleepEndAt === null) return null;
    return Math.max(0, (this.sleepEndAt - Date.now()) / 1000);
  }

  private startMonitorLoop(): void {
    if (this.tickIntervalId !== null) return;
    this.tickIntervalId = window.setInterval(() => {
      this.handleTick();
    }, 150);
  }

  private handleTick(): void {
    if (this.sleepEndAt !== null) {
      const remaining = (this.sleepEndAt - Date.now()) / 1000;
      if (remaining <= 0) {
        this.sleepEndAt = null;
        this.pause();
        this.applyMasterGain();
        this.emitState();
        return;
      }
      if (remaining <= SLEEP_FADE_SECONDS) {
        this.applyMasterGain();
      }
    }

    const active = this.getActiveDeck();
    const audio = active.audio;
    const isPlaying = !audio.paused && !audio.ended && active.track !== null;

    if (isPlaying && Number.isFinite(audio.duration) && audio.duration > 0) {
      const rate = audio.playbackRate > 0 ? audio.playbackRate : 1;
      const wallRemaining = (audio.duration - audio.currentTime) / rate;

      if (!this.isCrossfading) {
        if (this.crossfadeSeconds > 0 && wallRemaining <= this.crossfadeSeconds) {
          void this.beginCrossfade(Math.max(0.25, wallRemaining));
        } else if (
          this.crossfadeSeconds === 0 &&
          wallRemaining <= GAPLESS_PRELOAD_SECONDS &&
          this.preloadedTrackId === null
        ) {
          this.preloadStandbyForGapless();
        }
      }
    }

    if (isPlaying || this.sleepEndAt !== null) {
      this.emitState();
    } else if (!this.isCrossfading && this.tickIntervalId !== null) {
      window.clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }
  }

  private preloadStandbyForGapless(): void {
    const nextTrack = this.callbacks.onRequestNextTrack?.() ?? null;
    if (!nextTrack) return;
    const standby = this.getStandbyDeck();
    this.loadTrackIntoDeck(standby, nextTrack);
    this.setDeckGainImmediate(standby, 1);
    this.preloadedTrackId = nextTrack.id;
  }

  private async handleGaplessAdvance(): Promise<void> {
    const standbyIndex: 0 | 1 = this.activeDeckIndex === 0 ? 1 : 0;
    const standby = this.decks[standbyIndex];
    const outgoing = this.getActiveDeck();

    let nextTrack = standby.track;
    if (!nextTrack) {
      nextTrack = this.callbacks.onRequestNextTrack?.() ?? null;
      if (!nextTrack) {
        this.syncMediaSessionPlaybackState();
        this.emitState();
        return;
      }
      this.loadTrackIntoDeck(standby, nextTrack);
    }

    this.setDeckGainImmediate(standby, 1);
    this.activeDeckIndex = standbyIndex;
    this.preloadedTrackId = null;

    try {
      await standby.audio.play();
      this.startSession(nextTrack);
    } catch {
      this.emitState();
      return;
    }

    this.clearDeck(outgoing);
    this.syncMediaSessionMetadata(nextTrack);
    this.syncMediaSessionPlaybackState();
    this.emitState();
  }

  private async beginCrossfade(fadeDurationSeconds: number): Promise<void> {
    const nextTrack = this.callbacks.onRequestNextTrack?.() ?? null;
    if (!nextTrack) return;

    this.isCrossfading = true;
    const outgoingIndex = this.activeDeckIndex;
    const incomingIndex: 0 | 1 = outgoingIndex === 0 ? 1 : 0;
    const outgoing = this.decks[outgoingIndex];
    const incoming = this.decks[incomingIndex];

    this.loadTrackIntoDeck(incoming, nextTrack);
    this.setDeckGainImmediate(incoming, 0);

    try {
      await incoming.audio.play();
    } catch {
      this.isCrossfading = false;
      this.clearDeck(incoming);
      return;
    }

    // Make incoming deck the active deck immediately so UI/seek reflect the new track
    this.finalizeSession('ended');
    this.activeDeckIndex = incomingIndex;
    this.preloadedTrackId = null;
    this.startSession(nextTrack);
    this.syncMediaSessionMetadata(nextTrack);
    this.syncMediaSessionPlaybackState();
    this.emitState();

    const startTime = performance.now();
    const durationMs = fadeDurationSeconds * 1000;

    const step = (now: number) => {
      if (!this.isCrossfading) return;
      const progress = clamp((now - startTime) / durationMs, 0, 1);
      const gains = equalPowerGains(progress);

      this.setDeckGainImmediate(outgoing, gains.outgoing);
      this.setDeckGainImmediate(incoming, gains.incoming);

      if (progress < 1) {
        this.crossfadeRafId = window.requestAnimationFrame(step);
      } else {
        this.isCrossfading = false;
        this.crossfadeRafId = null;
        if (outgoing.track) {
          this.callbacks.onTrackEnded?.(outgoing.track);
        }
        this.clearDeck(outgoing);
        this.setDeckGainImmediate(incoming, 1);
        this.emitState();
      }
    };

    this.crossfadeRafId = window.requestAnimationFrame(step);
  }

  private cancelCrossfade(): void {
    if (this.crossfadeRafId !== null) {
      window.cancelAnimationFrame(this.crossfadeRafId);
      this.crossfadeRafId = null;
    }
    this.isCrossfading = false;
  }

  private registerMediaSessionHandlers(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    const ms = navigator.mediaSession;
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported MediaSessionAction values in older browsers
      }
    };

    safeSet('play', () => {
      void this.play();
    });
    safeSet('pause', () => {
      this.pause();
    });
    safeSet('previoustrack', () => {
      const prev = this.callbacks.onRequestPrevTrack?.() ?? null;
      if (prev) void this.playTrack(prev);
    });
    safeSet('nexttrack', () => {
      const next = this.callbacks.onRequestNextTrack?.() ?? null;
      if (next) void this.playTrack(next);
    });
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        this.seek(details.seekTime);
      }
    });
    safeSet('seekbackward', (details) => {
      const offset = details.seekOffset ?? 10;
      this.seek(this.getActiveDeck().audio.currentTime - offset);
    });
    safeSet('seekforward', (details) => {
      const offset = details.seekOffset ?? 10;
      this.seek(this.getActiveDeck().audio.currentTime + offset);
    });
  }

  private syncMediaSessionMetadata(track: TrackRecord): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    this.revokeMediaSessionCover();
    const artwork: MediaImage[] = [];
    if (track.coverBlob) {
      this.mediaSessionCoverUrl = URL.createObjectURL(track.coverBlob);
      artwork.push({
        src: this.mediaSessionCoverUrl,
        type: track.coverBlob.type || 'image/jpeg',
      });
    }

    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork,
    });
    this.syncMediaSessionPosition();
  }

  private syncMediaSessionPlaybackState(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const active = this.getActiveDeck();
    if (!active.track) {
      navigator.mediaSession.playbackState = 'none';
      return;
    }
    navigator.mediaSession.playbackState = active.audio.paused ? 'paused' : 'playing';
    this.syncMediaSessionPosition();
  }

  private syncMediaSessionPosition(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const active = this.getActiveDeck();
    if (!active.track) return;

    const duration =
      Number.isFinite(active.audio.duration) && active.audio.duration > 0
        ? active.audio.duration
        : active.track.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;

    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: active.audio.playbackRate || 1,
        position: clamp(active.audio.currentTime, 0, duration),
      });
    } catch {
      // Ignore transient invalid state while audio metadata is loading
    }
  }

  private revokeMediaSessionCover(): void {
    if (this.mediaSessionCoverUrl) {
      URL.revokeObjectURL(this.mediaSessionCoverUrl);
      this.mediaSessionCoverUrl = null;
    }
  }

  private emitState(): void {
    this.callbacks.onStateChange?.(this.getSnapshot());
  }
}
