import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ListMusic,
  Music2,
  Play,
  Plus,
  Radio,
  Repeat,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  addGlobalWebMusicTracks,
  clearAllGlobalWebMusicTracks,
  clearAllTournamentMusicTracks,
  deleteGlobalWebMusicTrack,
  deleteTournamentMusicTrack,
  setGlobalActiveWebMusicTrack,
  setGlobalWebMusicStopped,
  setGlobalWebMusicVolume,
  updateGlobalWebMusicTrackDuration,
} from '../services/auctionService';
import type {AuctionMusicTrack, Tournament, WebMusicConfig} from '../types/auction';

interface AuctionMusicPlayerProps {
  globalTracks: AuctionMusicTrack[];
  globalActiveTrackId: string;
  globalMusicConfig?: WebMusicConfig | null;
  tournament: Tournament | null;
  tournamentTracks: AuctionMusicTrack[];
  isAdmin: boolean;
  isSuperAdmin?: boolean;
}

type ParsedMusicSource =
  | {kind: 'youtube'; videoId: string; playlistId?: string}
  | {kind: 'youtube-playlist'; playlistId: string}
  | {kind: 'spotify'; embedUrl: string}
  | {kind: 'soundcloud'; embedUrl: string}
  | {kind: 'audio'; url: string};

interface YTPlayerInstance {
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  loadPlaylist: (opts: {list: string; listType: 'playlist'}) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  setVolume: (vol: number) => void;
  mute: () => void;
  unMute: () => void;
  destroy: () => void;
  getPlayerState: () => number;
}

interface YTGlobal {
  Player: new (
    el: HTMLElement | string,
    opts: {
      height?: string | number;
      width?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (ev: {target: YTPlayerInstance}) => void;
        onStateChange?: (ev: {data: number; target: YTPlayerInstance}) => void;
        onError?: () => void;
      };
    },
  ) => YTPlayerInstance;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
  };
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const DEFAULT_TRACK_DURATION_SEC = 210;
// Deterministic global UTC station anchor so 24/7 radio keeps advancing even with 0 visitors online
const GLOBAL_STATION_EPOCH_MS = 1735689600000;
const LEARNED_DURATIONS_STORAGE_KEY = 'genz_music_durations_v1';

function loadLearnedDurationsFromStorage(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LEARNED_DURATIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 5 && v <= 86400) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveLearnedDurationToStorage(trackId: string, durationSec: number): void {
  if (typeof window === 'undefined' || !trackId) return;
  try {
    const cur = loadLearnedDurationsFromStorage();
    if (cur[trackId] === durationSec) return;
    cur[trackId] = durationSec;
    window.localStorage.setItem(LEARNED_DURATIONS_STORAGE_KEY, JSON.stringify(cur));
  } catch {
    // ignore storage quota errors
  }
}

let ytApiPromise: Promise<YTGlobal> | null = null;

function loadYouTubeIframeApi(): Promise<YTGlobal> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      if (window.YT?.Player) {
        resolve(window.YT);
      }
    };
    if (!document.getElementById('yt-iframe-api-script')) {
      const script = document.createElement('script');
      script.id = 'yt-iframe-api-script';
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return ytApiPromise;
}

function parseMusicLink(rawUrl: string): ParsedMusicSource {
  const urlStr = rawUrl.trim();
  try {
    const u = new URL(urlStr);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();

    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtu.be'
    ) {
      const listId = u.searchParams.get('list') || '';
      let videoId = '';
      if (host === 'youtu.be') {
        videoId = u.pathname.replace(/^\//, '').split('/')[0] || '';
      } else if (u.pathname === '/watch') {
        videoId = u.searchParams.get('v') || '';
      } else if (u.pathname.startsWith('/shorts/')) {
        videoId = u.pathname.split('/')[2] || '';
      } else if (u.pathname.startsWith('/live/')) {
        videoId = u.pathname.split('/')[2] || '';
      } else if (u.pathname.startsWith('/embed/')) {
        videoId = u.pathname.split('/')[2] || '';
      }
      if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
        return {
          kind: 'youtube',
          videoId,
          ...(listId ? {playlistId: listId} : {}),
        };
      }
      if (listId) {
        return {kind: 'youtube-playlist', playlistId: listId};
      }
    }

    if (host === 'open.spotify.com') {
      const parts = u.pathname.split('/').filter(Boolean);
      const typeIdx = parts.findIndex((p) => ['track', 'playlist', 'album'].includes(p));
      if (typeIdx >= 0 && parts[typeIdx + 1]) {
        const type = parts[typeIdx];
        const id = parts[typeIdx + 1];
        return {
          kind: 'spotify',
          embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0`,
        };
      }
    }

    if (host === 'soundcloud.com' || host === 'm.soundcloud.com') {
      return {
        kind: 'soundcloud',
        embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(urlStr)}&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&visual=false`,
      };
    }
  } catch {
    // Fallback to direct audio
  }
  return {kind: 'audio', url: urlStr};
}

function inferTrackTitle(urlStr: string, index: number): string {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.replace(/^www\./, '');
    if (host.includes('youtube') || host === 'youtu.be') {
      return `YouTube Arena Track #${index + 1}`;
    }
    if (host.includes('spotify')) return `Spotify Playlist #${index + 1}`;
    if (host.includes('soundcloud')) return `SoundCloud Track #${index + 1}`;
    const lastSeg = decodeURIComponent(u.pathname.split('/').pop() || '').replace(
      /\.[a-z0-9]{2,5}$/i,
      '',
    );
    if (lastSeg && lastSeg.length >= 2) {
      return lastSeg.replace(/[_-]+/g, ' ').slice(0, 60);
    }
  } catch {
    // ignore
  }
  return `Auction Track #${index + 1}`;
}

function formatMusicClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getEffectiveTrackDurationSec(
  track: AuctionMusicTrack | undefined,
  learnedDurations: Record<string, number>,
): number {
  if (!track) return DEFAULT_TRACK_DURATION_SEC;
  const learned = learnedDurations[track.id];
  if (typeof learned === 'number' && Number.isFinite(learned) && learned >= 5) {
    return learned;
  }
  if (typeof track.durationSec === 'number' && Number.isFinite(track.durationSec) && track.durationSec >= 5) {
    return track.durationSec;
  }
  return DEFAULT_TRACK_DURATION_SEC;
}

/**
 * Resolves the live 24/7 continuous radio station track & exact second from UTC wall clock.
 * Keeps advancing seamlessly through the entire playlist even when zero users or Super Admins are on the site.
 */
function resolveContinuousStationPosition(
  tracks: AuctionMusicTrack[],
  anchorTrackId: string,
  cfg: Partial<WebMusicConfig> | null | undefined,
  learnedDurations: Record<string, number>,
  nowMs = Date.now(),
): {
  trackIndex: number;
  trackId: string;
  offsetSec: number;
  trackDurationSec: number;
} {
  if (tracks.length === 0) {
    return {trackIndex: 0, trackId: '', offsetSec: 0, trackDurationSec: 0};
  }

  const foundStart = anchorTrackId ? tracks.findIndex((t) => t.id === anchorTrackId) : -1;
  const startIdx = foundStart >= 0 ? foundStart : 0;

  const hasClockAnchor = Boolean(cfg?.startedAtMs && cfg.startedAtMs > 0);
  const anchorMs = hasClockAnchor ? (cfg!.startedAtMs as number) : GLOBAL_STATION_EPOCH_MS;
  const initialPos = hasClockAnchor ? Math.max(0, cfg?.positionSec ?? 0) : 0;
  const elapsedSec = Math.max(0, initialPos + (nowMs - anchorMs) / 1000);

  const durations = tracks.map((t) => getEffectiveTrackDurationSec(t, learnedDurations));
  const totalCycle = durations.reduce((sum, d) => sum + d, 0) || DEFAULT_TRACK_DURATION_SEC;

  let rem = elapsedSec % totalCycle;
  for (let step = 0; step < tracks.length; step++) {
    const idx = (startIdx + step) % tracks.length;
    const dur = durations[idx];
    if (rem < dur) {
      return {
        trackIndex: idx,
        trackId: tracks[idx].id,
        offsetSec: rem,
        trackDurationSec: dur,
      };
    }
    rem -= dur;
  }

  return {
    trackIndex: startIdx,
    trackId: tracks[startIdx].id,
    offsetSec: 0,
    trackDurationSec: durations[startIdx],
  };
}

export const AuctionMusicPlayer: React.FC<AuctionMusicPlayerProps> = ({
  globalTracks,
  globalActiveTrackId,
  globalMusicConfig,
  tournament,
  tournamentTracks,
  isSuperAdmin = false,
}) => {
  // Exclusive Super Admin control for global 24/7 radio
  const hasSuperControl = Boolean(isSuperAdmin);

  // Merge global web tracks (always active 24/7) + any legacy tournament tracks without duplicates
  const tracks = useMemo<AuctionMusicTrack[]>(() => {
    const seenIds = new Set<string>();
    const combined: AuctionMusicTrack[] = [];

    const sortedGlobal = [...globalTracks].sort((a, b) => {
      const ordDiff = (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
      if (ordDiff !== 0) return ordDiff;
      return (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0);
    });
    for (const t of sortedGlobal) {
      if (!t?.url || seenIds.has(t.id)) continue;
      seenIds.add(t.id);
      combined.push(t);
    }

    const legacy = Array.isArray(tournament?.musicTracks) ? tournament.musicTracks : [];
    for (const t of legacy) {
      if (!t?.url || seenIds.has(t.id)) continue;
      seenIds.add(t.id);
      combined.push(t);
    }

    const sortedSub = [...tournamentTracks].sort((a, b) => {
      const ordDiff = (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
      if (ordDiff !== 0) return ordDiff;
      return (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0);
    });
    for (const t of sortedSub) {
      if (!t?.url || seenIds.has(t.id)) continue;
      seenIds.add(t.id);
      combined.push(t);
    }

    return combined;
  }, [globalTracks, tournament?.musicTracks, tournamentTracks]);

  const isStoppedBySuperAdmin = Boolean(globalMusicConfig?.isStopped);
  const playbackAlwaysOn = tracks.length > 0 && !isStoppedBySuperAdmin;
  const adminSelectedTrackId =
    globalMusicConfig?.activeTrackId ||
    globalActiveTrackId ||
    tournament?.activeMusicTrackId ||
    '';

  const stationVolume =
    typeof globalMusicConfig?.stationVolume === 'number' &&
    Number.isFinite(globalMusicConfig.stationVolume)
      ? Math.max(0, Math.min(100, Math.round(globalMusicConfig.stationVolume)))
      : 65;

  const [volumeDraft, setVolumeDraft] = useState<number>(stationVolume);
  useEffect(() => {
    setVolumeDraft(stationVolume);
  }, [stationVolume]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newLinksInput, setNewLinksInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [syncedClockSec, setSyncedClockSec] = useState(0);
  const [trackDurationSec, setTrackDurationSec] = useState(0);
  const [syncFlash, setSyncFlash] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const tracksRef = useRef<AuctionMusicTrack[]>(tracks);
  const playbackOnRef = useRef<boolean>(playbackAlwaysOn);
  const lastAppliedAnchorKeyRef = useRef<string>('');
  const lastActiveTrackIdRef = useRef<string>('');
  const localRolloverRef = useRef<{
    baseKey: string;
    trackId: string;
    startedAtMs: number;
  } | null>(null);
  const musicConfigRef = useRef<WebMusicConfig | null | undefined>(globalMusicConfig);
  const adminTrackIdRef = useRef(adminSelectedTrackId);
  const isSuperAdminRef = useRef(hasSuperControl);
  const currentIndexRef = useRef(currentIndex);
  const stationVolumeRef = useRef(stationVolume);
  const learnedDurationsRef = useRef<Record<string, number>>(loadLearnedDurationsFromStorage());
  const persistedDurationsRef = useRef<Set<string>>(new Set());
  const localEndedUntilRef = useRef<number>(0);
  const seekCooldownUntilRef = useRef<number>(0);
  const hasUserGestureRef = useRef<boolean>(false);
  const needsGestureRef = useRef<boolean>(false);
  const autoSeededSyncRef = useRef(false);

  tracksRef.current = tracks;
  playbackOnRef.current = playbackAlwaysOn;
  musicConfigRef.current = globalMusicConfig;
  adminTrackIdRef.current = adminSelectedTrackId;
  isSuperAdminRef.current = hasSuperControl;
  currentIndexRef.current = currentIndex;
  stationVolumeRef.current = stationVolume;
  needsGestureRef.current = needsGesture;

  // Apply volume immediately whenever Super Admin updates station volume
  useEffect(() => {
    const vol01 = Math.max(0, Math.min(1, volumeDraft / 100));
    if (audioRef.current) {
      audioRef.current.volume = vol01;
      audioRef.current.muted = volumeDraft === 0;
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        if (volumeDraft === 0) {
          ytPlayerRef.current.mute();
        } else if (!needsGestureRef.current) {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.setVolume(volumeDraft);
        }
      } catch {
        // ignore
      }
    }
  }, [volumeDraft]);

  // Persist learned real track duration locally (for all users) and to Firestore (Super Admin only)
  const recordDetectedDuration = useCallback((track: AuctionMusicTrack | undefined, durSec: number) => {
    if (!track || !Number.isFinite(durSec) || durSec < 5 || durSec > 86400) return;
    const rounded = Math.round(durSec);
    learnedDurationsRef.current[track.id] = rounded;
    saveLearnedDurationToStorage(track.id, rounded);
    setTrackDurationSec(rounded);

    if (
      isSuperAdminRef.current &&
      (track.scope === 'global' || !track.tournamentId) &&
      !persistedDurationsRef.current.has(track.id) &&
      (!track.durationSec || Math.abs(track.durationSec - rounded) >= 3)
    ) {
      persistedDurationsRef.current.add(track.id);
      void updateGlobalWebMusicTrackDuration(track.id, rounded);
    }
  }, []);

  // Resolve exact live 24/7 track index and offset second (honoring natural local rollover when Super Admin is offline)
  const getLiveStationState = useCallback(() => {
    const cfg = musicConfigRef.current;
    const baseKey = `${adminTrackIdRef.current}::${cfg?.startedAtMs ?? 0}::${cfg?.positionSec ?? 0}`;
    const rollover = localRolloverRef.current;
    if (rollover && rollover.baseKey === baseKey) {
      return resolveContinuousStationPosition(
        tracksRef.current,
        rollover.trackId,
        {
          activeTrackId: rollover.trackId,
          startedAtMs: rollover.startedAtMs,
          positionSec: 0,
          isStopped: false,
        },
        learnedDurationsRef.current,
        Date.now(),
      );
    }
    return resolveContinuousStationPosition(
      tracksRef.current,
      adminTrackIdRef.current,
      cfg,
      learnedDurationsRef.current,
      Date.now(),
    );
  }, []);

  // Align active audio / YouTube player to the 24/7 live station clock
  const alignPlayerToSharedClock = useCallback(
    (forceThresholdSec = 2.0, allowTrackSwitch = false) => {
      if (!playbackOnRef.current || tracksRef.current.length === 0) return;

      const live = getLiveStationState();
      setSyncedClockSec(live.offsetSec);
      if (live.trackDurationSec > 1) {
        setTrackDurationSec(live.trackDurationSec);
      }

      const activeTrk = tracksRef.current[currentIndexRef.current];
      const knownDur = activeTrk
        ? learnedDurationsRef.current[activeTrk.id] ||
          (typeof activeTrk.durationSec === 'number' && activeTrk.durationSec >= 5
            ? activeTrk.durationSec
            : 0)
        : 0;

      // Never cut off an actively playing track based on the 210s fallback guess during steady-state playback
      if (
        live.trackIndex !== currentIndexRef.current &&
        Date.now() > localEndedUntilRef.current &&
        (allowTrackSwitch || knownDur >= 5)
      ) {
        lastActiveTrackIdRef.current = live.trackId;
        setCurrentIndex(live.trackIndex);
        return;
      }

      // Skip minor keyframe/buffer seeks right after a load or recent seek
      if (!allowTrackSwitch && forceThresholdSec > 1.6 && Date.now() < seekCooldownUntilRef.current) {
        return;
      }

      if (audioRef.current && audioRef.current.src) {
        const audio = audioRef.current;
        const dur = Number.isFinite(audio.duration) && audio.duration > 5 ? audio.duration : 0;
        if (dur > 5) recordDetectedDuration(activeTrk, dur);
        const target = dur > 5 ? live.offsetSec % dur : live.offsetSec;
        if (audio.readyState >= 1 && Math.abs(audio.currentTime - target) > forceThresholdSec) {
          try {
            seekCooldownUntilRef.current = Date.now() + 7000;
            audio.currentTime = target;
          } catch {
            // ignore seek prior to ready
          }
        }
      } else if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          const yt = ytPlayerRef.current;
          const dur = yt.getDuration();
          const validDur = Number.isFinite(dur) && dur > 5 ? dur : 0;
          if (validDur > 5) recordDetectedDuration(activeTrk, validDur);
          const target = validDur > 5 ? live.offsetSec % validDur : live.offsetSec;
          const cur = yt.getCurrentTime();
          if (Number.isFinite(cur) && Math.abs(cur - target) > forceThresholdSec) {
            seekCooldownUntilRef.current = Date.now() + 7000;
            yt.seekTo(target, true);
          }
        } catch {
          // ignore
        }
      }
    },
    [getLiveStationState, recordDetectedDuration],
  );

  const startedAtMs = globalMusicConfig?.startedAtMs ?? 0;
  const configPositionSec = globalMusicConfig?.positionSec ?? 0;

  // Sync active track index + anchor when playlist loads or Super Admin explicitly updates station anchor
  useEffect(() => {
    if (tracks.length === 0) {
      setCurrentIndex(0);
      setIsPlaying(false);
      setNeedsGesture(false);
      setSyncedClockSec(0);
      setTrackDurationSec(0);
      lastAppliedAnchorKeyRef.current = '';
      lastActiveTrackIdRef.current = '';
      localRolloverRef.current = null;
      return;
    }

    const baseAnchorKey = `${adminSelectedTrackId}::${startedAtMs}::${configPositionSec}`;
    if (baseAnchorKey !== lastAppliedAnchorKeyRef.current) {
      lastAppliedAnchorKeyRef.current = baseAnchorKey;
      localRolloverRef.current = null;
      localEndedUntilRef.current = 0;
      const live = resolveContinuousStationPosition(
        tracks,
        adminSelectedTrackId,
        musicConfigRef.current,
        learnedDurationsRef.current,
        Date.now(),
      );
      lastActiveTrackIdRef.current = live.trackId;
      seekCooldownUntilRef.current = Date.now() + 6000;
      setCurrentIndex(live.trackIndex);
      setSyncedClockSec(live.offsetSec);
      setTrackDurationSec(live.trackDurationSec);
      window.setTimeout(() => alignPlayerToSharedClock(1.5, true), 250);
    } else {
      // Preserve currently playing track seamlessly when extra tracks or durations update
      const trackedId = lastActiveTrackIdRef.current;
      const trackedIdx = trackedId ? tracks.findIndex((t) => t.id === trackedId) : -1;
      if (trackedIdx >= 0) {
        if (trackedIdx !== currentIndexRef.current) {
          setCurrentIndex(trackedIdx);
        }
      } else if (currentIndexRef.current >= tracks.length) {
        const fallbackTrack = tracks[0];
        lastActiveTrackIdRef.current = fallbackTrack?.id || '';
        setCurrentIndex(0);
      }
    }
  }, [tracks, adminSelectedTrackId, startedAtMs, configPositionSec, alignPlayerToSharedClock]);

  // Super Admin initializes clock anchor automatically once when tracks exist and playback is active
  useEffect(() => {
    if (
      !hasSuperControl ||
      isStoppedBySuperAdmin ||
      tracks.length === 0 ||
      autoSeededSyncRef.current ||
      startedAtMs > 0
    ) {
      return;
    }
    autoSeededSyncRef.current = true;
    const live = resolveContinuousStationPosition(
      tracks,
      adminSelectedTrackId,
      musicConfigRef.current,
      learnedDurationsRef.current,
      Date.now(),
    );
    const targetTrack = tracks[live.trackIndex] || tracks[0];
    if (targetTrack) {
      void setGlobalActiveWebMusicTrack(targetTrack.id, Math.round(live.offsetSec)).catch(() => {
        autoSeededSyncRef.current = false;
      });
    }
  }, [hasSuperControl, isStoppedBySuperAdmin, tracks, adminSelectedTrackId, startedAtMs]);

  const activeTrack = tracks[currentIndex] || null;
  const activeTrackId = activeTrack?.id || '';
  const activeTrackTitle = activeTrack?.title || '';
  const activeTrackUrl = activeTrack?.url || '';
  const parsedSource = useMemo<ParsedMusicSource | null>(
    () => (activeTrackUrl ? parseMusicLink(activeTrackUrl) : null),
    [activeTrackUrl],
  );
  const sourceIdentityKey = activeTrackId && activeTrackUrl ? `${activeTrackId}::${activeTrackUrl}` : '';

  // Seamless endless next-track transition when a song naturally ends (works whether Super Admin is online or offline)
  const advanceLocalTrack = useCallback((delta = 1) => {
    const list = tracksRef.current;
    if (list.length === 0) return;

    const endedTrack = list[currentIndexRef.current];
    if (endedTrack) {
      const measuredDur =
        audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 5
          ? audioRef.current.duration
          : ytPlayerRef.current && ytReadyRef.current
            ? (() => {
                try {
                  const d = ytPlayerRef.current!.getDuration();
                  return Number.isFinite(d) && d > 5 ? d : 0;
                } catch {
                  return 0;
                }
              })()
            : 0;
      if (measuredDur > 5) {
        recordDetectedDuration(endedTrack, measuredDur);
      }
    }

    const baseKey = `${adminTrackIdRef.current}::${musicConfigRef.current?.startedAtMs ?? 0}::${musicConfigRef.current?.positionSec ?? 0}`;
    localEndedUntilRef.current = Date.now() + 8000;
    seekCooldownUntilRef.current = Date.now() + 7000;

    if (list.length === 1) {
      const single = parseMusicLink(list[0].url);
      localRolloverRef.current = {
        baseKey,
        trackId: list[0].id,
        startedAtMs: Date.now(),
      };
      lastActiveTrackIdRef.current = list[0].id;
      setSyncedClockSec(0);
      if (isSuperAdminRef.current) {
        void setGlobalActiveWebMusicTrack(list[0].id, 0).catch(() => {});
      }
      if (single.kind === 'audio' && audioRef.current) {
        audioRef.current.currentTime = 0;
        void audioRef.current.play().catch(() => {});
      } else if (
        (single.kind === 'youtube' || single.kind === 'youtube-playlist') &&
        ytPlayerRef.current &&
        ytReadyRef.current
      ) {
        try {
          ytPlayerRef.current.seekTo(0, true);
          ytPlayerRef.current.playVideo();
        } catch {
          // ignore
        }
      }
      return;
    }

    const nextIdx = (currentIndexRef.current + delta + list.length) % list.length;
    const nextTrack = list[nextIdx];
    if (nextTrack) {
      localRolloverRef.current = {
        baseKey,
        trackId: nextTrack.id,
        startedAtMs: Date.now(),
      };
      lastActiveTrackIdRef.current = nextTrack.id;
    }
    setCurrentIndex(nextIdx);
    setSyncedClockSec(0);
    if (isSuperAdminRef.current && nextTrack) {
      void setGlobalActiveWebMusicTrack(nextTrack.id, 0).catch(() => {});
    }
  }, [recordDetectedDuration]);

  // Force-resume & unmute playback helper so background music runs non-stop
  const enforcePlaybackNow = useCallback((fromGesture = false) => {
    if (fromGesture) {
      hasUserGestureRef.current = true;
    }
    if (!playbackOnRef.current || tracksRef.current.length === 0) return;

    const currentTrackObj = tracksRef.current[currentIndexRef.current];
    const src = currentTrackObj ? parseMusicLink(currentTrackObj.url) : null;
    if (!src) return;

    const vol = stationVolumeRef.current;
    if (src.kind === 'audio' && audioRef.current) {
      audioRef.current.muted = vol === 0;
      audioRef.current.volume = Math.max(0, Math.min(1, vol / 100));
      if (audioRef.current.paused || needsGestureRef.current) {
        void audioRef.current
          .play()
          .then(() => {
            setIsPlaying(true);
            setNeedsGesture(false);
          })
          .catch(() => {
            setNeedsGesture(true);
          });
      }
    } else if (
      (src.kind === 'youtube' || src.kind === 'youtube-playlist') &&
      ytPlayerRef.current &&
      ytReadyRef.current
    ) {
      try {
        if (vol === 0) {
          ytPlayerRef.current.mute();
        } else {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.setVolume(vol);
        }
        const st = ytPlayerRef.current.getPlayerState();
        if (st !== 1 && st !== 3) {
          ytPlayerRef.current.playVideo();
        } else if (fromGesture && needsGestureRef.current) {
          setIsPlaying(true);
          setNeedsGesture(false);
        }
      } catch {
        // ignore
      }
    }
  }, []);

  // Register MediaSession handlers so hardware/OS pause keys cannot kill the non-stop broadcast
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !activeTrackTitle) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: activeTrackTitle,
        artist: 'GENERATION Z ESPORTS · 24/7 Live Radio',
        album: 'Non-Stop Background Stream',
      });
      navigator.mediaSession.setActionHandler('play', () => enforcePlaybackNow(true));
      navigator.mediaSession.setActionHandler('pause', () => {
        if (playbackOnRef.current) enforcePlaybackNow(false);
      });
      navigator.mediaSession.setActionHandler('stop', () => {
        if (playbackOnRef.current) enforcePlaybackNow(false);
      });
    } catch {
      // ignore unsupported MediaSession actions
    }
  }, [activeTrackTitle, enforcePlaybackNow]);

  // Sync HTML5 Audio playback for direct streams (only reloads when track/URL changes, never on metadata updates)
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!activeTrackUrl || !parsedSource || parsedSource.kind !== 'audio') {
      audio.pause();
      audio.removeAttribute('src');
      return;
    }

    if (audio.src !== parsedSource.url) {
      audio.src = parsedSource.url;
    }
    audio.loop = tracksRef.current.length <= 1;
    audio.muted = stationVolumeRef.current === 0;
    audio.volume = Math.max(0, Math.min(1, stationVolumeRef.current / 100));

    if (playbackOnRef.current) {
      const live = getLiveStationState();
      if (live.trackIndex === currentIndexRef.current && audio.readyState >= 1 && live.offsetSec > 1) {
        try {
          seekCooldownUntilRef.current = Date.now() + 7000;
          audio.currentTime = live.offsetSec;
        } catch {
          // ignore
        }
      }
      const p = audio.play();
      if (p) {
        p.then(() => {
          setIsPlaying(true);
          setNeedsGesture(false);
        }).catch(() => {
          setIsPlaying(false);
          setNeedsGesture(true);
        });
      }
    } else {
      audio.pause();
      setIsPlaying(false);
      setNeedsGesture(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceIdentityKey, playbackAlwaysOn, activeTrackUrl]);

  // Sync YouTube IFrame Player API for non-stop YouTube / YouTube Music playback
  useEffect(() => {
    if (
      !sourceIdentityKey ||
      !parsedSource ||
      (parsedSource.kind !== 'youtube' && parsedSource.kind !== 'youtube-playlist')
    ) {
      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          ytPlayerRef.current.pauseVideo();
        } catch {
          // ignore
        }
      }
      return;
    }

    let cancelled = false;
    const targetSource = parsedSource;

    void loadYouTubeIframeApi().then((YT) => {
      if (cancelled || !ytContainerRef.current) return;

      const startYouTubeWithGestureFallback = (player: YTPlayerInstance, startOffset: number) => {
        if (!playbackOnRef.current) return;
        const vol = stationVolumeRef.current;
        if (vol === 0) {
          player.mute();
        } else {
          player.unMute();
          player.setVolume(vol);
        }
        if (startOffset > 1) {
          try {
            seekCooldownUntilRef.current = Date.now() + 7000;
            player.seekTo(startOffset, true);
          } catch {
            // ignore
          }
        }
        player.playVideo();

        // If browser blocked unmuted autoplay before first interaction, warm-start muted & prompt gently until first tap
        window.setTimeout(() => {
          if (cancelled || !playbackOnRef.current) return;
          try {
            const st = player.getPlayerState();
            if (st !== 1 && st !== 3) {
              setNeedsGesture(true);
              if (!hasUserGestureRef.current) {
                player.mute();
                player.playVideo();
              }
            }
          } catch {
            // ignore
          }
        }, 1050);
      };

      const loadTargetOnPlayer = (player: YTPlayerInstance) => {
        try {
          const live = getLiveStationState();
          const startAt = live.trackIndex === currentIndexRef.current ? Math.floor(live.offsetSec) : 0;
          seekCooldownUntilRef.current = Date.now() + 7000;
          if (targetSource.kind === 'youtube') {
            player.loadVideoById(targetSource.videoId, startAt);
          } else {
            player.loadPlaylist({list: targetSource.playlistId, listType: 'playlist'});
          }
          startYouTubeWithGestureFallback(player, startAt);
        } catch {
          // ignore transition error
        }
      };

      if (ytPlayerRef.current && ytReadyRef.current) {
        loadTargetOnPlayer(ytPlayerRef.current);
        return;
      }

      ytReadyRef.current = false;
      const mountEl = document.createElement('div');
      ytContainerRef.current.innerHTML = '';
      ytContainerRef.current.appendChild(mountEl);

      const live = getLiveStationState();
      const initialStart = live.trackIndex === currentIndexRef.current ? Math.floor(live.offsetSec) : 0;
      const playerVars: Record<string, string | number> = {
        autoplay: 1,
        controls: 0,
        disablekb: 1,
        fs: 0,
        modestbranding: 1,
        playsinline: 1,
        rel: 0,
        start: initialStart,
      };
      if (targetSource.kind === 'youtube-playlist') {
        playerVars.listType = 'playlist';
        playerVars.list = targetSource.playlistId;
        playerVars.loop = 1;
      }

      ytPlayerRef.current = new YT.Player(mountEl, {
        height: '24',
        width: '32',
        videoId: targetSource.kind === 'youtube' ? targetSource.videoId : undefined,
        playerVars,
        events: {
          onReady: (ev) => {
            ytReadyRef.current = true;
            const dur = ev.target.getDuration();
            if (Number.isFinite(dur) && dur > 5) {
              recordDetectedDuration(tracksRef.current[currentIndexRef.current], dur);
            }
            if (playbackOnRef.current) {
              const curLive = getLiveStationState();
              const target =
                curLive.trackIndex === currentIndexRef.current
                  ? dur > 5
                    ? curLive.offsetSec % dur
                    : curLive.offsetSec
                  : 0;
              startYouTubeWithGestureFallback(ev.target, target);
            }
          },
          onStateChange: (ev) => {
            if (ev.data === 1) {
              if (!needsGestureRef.current || hasUserGestureRef.current) {
                setIsPlaying(true);
                setNeedsGesture(false);
              }
              const dur = ev.target.getDuration();
              if (Number.isFinite(dur) && dur > 5) {
                recordDetectedDuration(tracksRef.current[currentIndexRef.current], dur);
              }
            } else if (ev.data === 2) {
              if (playbackOnRef.current) {
                window.setTimeout(() => {
                  if (playbackOnRef.current && ytPlayerRef.current && ytReadyRef.current) {
                    try {
                      ytPlayerRef.current.playVideo();
                    } catch {
                      // ignore
                    }
                  }
                }, 220);
              }
            } else if (ev.data === 0) {
              advanceLocalTrack(1);
            }
          },
          onError: () => {
            if (tracksRef.current.length > 1) {
              advanceLocalTrack(1);
            } else {
              setIsPlaying(false);
            }
          },
        },
      });
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceIdentityKey]);

  // Immediately pause or resume players when Super Admin stops or restarts global music
  useEffect(() => {
    if (!playbackAlwaysOn) {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          ytPlayerRef.current.pauseVideo();
        } catch {
          // ignore
        }
      }
      setIsPlaying(false);
      setNeedsGesture(false);
      return;
    }

    if (sourceIdentityKey) {
      enforcePlaybackNow(false);
      window.setTimeout(() => alignPlayerToSharedClock(1.5, false), 220);
    }
  }, [playbackAlwaysOn, sourceIdentityKey, enforcePlaybackNow, alignPlayerToSharedClock]);

  // Cleanup YouTube player on unmount
  useEffect(() => {
    return () => {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
        ytReadyRef.current = false;
      }
    };
  }, []);

  // Auto-unlock & unmute audio on the user's first tap/click/key anywhere on the site
  useEffect(() => {
    if ((isPlaying && !needsGesture) || !sourceIdentityKey || !playbackAlwaysOn) return;
    const unlock = () => enforcePlaybackNow(true);
    window.addEventListener('pointerdown', unlock, {passive: true});
    window.addEventListener('touchstart', unlock, {passive: true});
    window.addEventListener('click', unlock, {passive: true});
    window.addEventListener('keydown', unlock, {passive: true});
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [isPlaying, needsGesture, sourceIdentityKey, playbackAlwaysOn, enforcePlaybackNow]);

  // Resume & re-sync immediately on tab focus / screen unlock
  useEffect(() => {
    if (!playbackAlwaysOn || !sourceIdentityKey) return;
    const handleResumeSync = () => {
      if (document.visibilityState === 'hidden') return;
      alignPlayerToSharedClock(2.0, true);
      enforcePlaybackNow(false);
    };
    document.addEventListener('visibilitychange', handleResumeSync);
    window.addEventListener('focus', handleResumeSync);
    return () => {
      document.removeEventListener('visibilitychange', handleResumeSync);
      window.removeEventListener('focus', handleResumeSync);
    };
  }, [playbackAlwaysOn, sourceIdentityKey, alignPlayerToSharedClock, enforcePlaybackNow]);

  // Continuous 24/7 radio watchdog + clock display (no abrupt mid-song seeks for normal buffer/keyframe jitter)
  useEffect(() => {
    if (!playbackAlwaysOn || !sourceIdentityKey) return;
    const interval = window.setInterval(() => {
      if (!playbackOnRef.current) return;
      alignPlayerToSharedClock(12.0, false);
      const currentTrackObj = tracksRef.current[currentIndexRef.current];
      const src = currentTrackObj ? parseMusicLink(currentTrackObj.url) : null;
      if (!src) return;
      const vol = stationVolumeRef.current;

      if (src.kind === 'audio' && audioRef.current) {
        audioRef.current.muted = vol === 0;
        if (audioRef.current.paused && !needsGestureRef.current) {
          void audioRef.current.play().catch(() => {});
        }
      } else if (
        (src.kind === 'youtube' || src.kind === 'youtube-playlist') &&
        ytPlayerRef.current &&
        ytReadyRef.current
      ) {
        try {
          if (vol === 0) {
            ytPlayerRef.current.mute();
          } else if (!needsGestureRef.current) {
            ytPlayerRef.current.unMute();
            ytPlayerRef.current.setVolume(vol);
          }
          const st = ytPlayerRef.current.getPlayerState();
          if (st === 2 || (!needsGestureRef.current && (st === -1 || st === 5))) {
            ytPlayerRef.current.playVideo();
          }
        } catch {
          // ignore
        }
      }
    }, 3000);
    return () => window.clearInterval(interval);
  }, [playbackAlwaysOn, sourceIdentityKey, alignPlayerToSharedClock]);

  // --- Super Admin Exclusive Controls ---

  const handleSuperSelectTrack = async (targetIdx: number) => {
    if (!hasSuperControl || tracks.length === 0) return;
    const safeIdx = ((targetIdx % tracks.length) + tracks.length) % tracks.length;
    const targetTrack = tracks[safeIdx];
    if (!targetTrack) return;

    localRolloverRef.current = null;
    localEndedUntilRef.current = 0;
    seekCooldownUntilRef.current = Date.now() + 7000;
    lastActiveTrackIdRef.current = targetTrack.id;
    setCurrentIndex(safeIdx);
    setSyncedClockSec(0);
    setErrMsg('');
    try {
      await setGlobalActiveWebMusicTrack(targetTrack.id, 0);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to switch track.');
    }
  };

  const handleSuperSyncNow = async () => {
    if (!hasSuperControl || !activeTrack) return;
    let curSec = 0;
    if (parsedSource?.kind === 'audio' && audioRef.current) {
      curSec = Number.isFinite(audioRef.current.currentTime) ? audioRef.current.currentTime : 0;
    } else if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        const ytCur = ytPlayerRef.current.getCurrentTime();
        if (Number.isFinite(ytCur)) curSec = ytCur;
      } catch {
        // ignore
      }
    }
    setErrMsg('');
    try {
      await setGlobalActiveWebMusicTrack(activeTrack.id, curSec);
      setSyncFlash(true);
      window.setTimeout(() => setSyncFlash(false), 2200);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not broadcast music time sync.');
    }
  };

  const handleSuperToggleStop = async () => {
    if (!hasSuperControl || !activeTrack) return;
    const nextStopped = !isStoppedBySuperAdmin;
    let curSec = globalMusicConfig?.positionSec ?? 0;
    if (nextStopped) {
      if (
        parsedSource?.kind === 'audio' &&
        audioRef.current &&
        Number.isFinite(audioRef.current.currentTime)
      ) {
        curSec = audioRef.current.currentTime;
      } else if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          const ytCur = ytPlayerRef.current.getCurrentTime();
          if (Number.isFinite(ytCur)) curSec = ytCur;
        } catch {
          // ignore
        }
      }
    }
    setErrMsg('');
    setSaving(true);
    try {
      await setGlobalWebMusicStopped(activeTrack.id, nextStopped, curSec);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not update music playback state.');
    } finally {
      setSaving(false);
    }
  };

  const handleSuperVolumeCommit = async (nextVal: number) => {
    if (!hasSuperControl) return;
    const safeVol = Math.max(0, Math.min(100, Math.round(nextVal)));
    setVolumeDraft(safeVol);
    try {
      await setGlobalWebMusicVolume(safeVol, activeTrack?.id || '');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Could not save station volume.');
    }
  };

  const handleAddMusicLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasSuperControl) return;

    const rawLines = newLinksInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (rawLines.length === 0) {
      setErrMsg('Paste one or more https:// music links (one per line for bulk unlimited add).');
      return;
    }

    const parsedItems: {title: string; url: string}[] = [];
    const invalidLines: string[] = [];

    rawLines.forEach((line, idx) => {
      let lineTitle = '';
      let lineUrl = line;
      if (line.includes('|')) {
        const pipeIdx = line.indexOf('|');
        const left = line.slice(0, pipeIdx).trim();
        const right = line.slice(pipeIdx + 1).trim();
        if (/^https:\/\/[^\s]+$/i.test(right)) {
          lineTitle = left;
          lineUrl = right;
        }
      }
      if (!/^https:\/\/[^\s]+$/i.test(lineUrl)) {
        invalidLines.push(line);
        return;
      }
      const computedTitle =
        lineTitle ||
        (rawLines.length === 1 && newTitle.trim()
          ? newTitle.trim()
          : inferTrackTitle(lineUrl, tracks.length + parsedItems.length + idx));
      parsedItems.push({
        title: computedTitle.slice(0, 120),
        url: lineUrl.slice(0, 500),
      });
    });

    if (parsedItems.length === 0) {
      setErrMsg(
        'Enter valid https:// links (YouTube, YouTube Music, MP3 stream, Spotify, or SoundCloud).',
      );
      return;
    }

    setErrMsg('');
    setSaving(true);
    try {
      const maxOrder = tracks.reduce(
        (acc, t, idx) => Math.max(acc, typeof t.orderIndex === 'number' ? t.orderIndex : idx),
        -1,
      );
      await addGlobalWebMusicTracks(parsedItems, maxOrder + 1, tracks.length === 0);
      setNewTitle('');
      setNewLinksInput('');
      if (invalidLines.length > 0) {
        setErrMsg(
          `Added ${parsedItems.length} track(s). Skipped ${invalidLines.length} invalid line(s) not starting with https://.`,
        );
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save music links.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveTrack = async (track: AuctionMusicTrack) => {
    if (!hasSuperControl) return;
    setErrMsg('');
    setSaving(true);
    try {
      const remaining = tracks.filter((t) => t.id !== track.id);
      const nextActive =
        adminSelectedTrackId === track.id ? remaining[0]?.id || '' : undefined;

      if (track.scope === 'global' || !track.tournamentId) {
        await deleteGlobalWebMusicTrack(track.id, nextActive, track);
        if (
          tournament &&
          Array.isArray(tournament.musicTracks) &&
          tournament.musicTracks.some((t) => t.id === track.id)
        ) {
          await deleteTournamentMusicTrack(
            tournament.id,
            track.id,
            tournament.musicTracks,
            nextActive,
            track,
            tournament.name,
          );
        }
      } else {
        await deleteTournamentMusicTrack(
          track.tournamentId,
          track.id,
          tournament?.musicTracks,
          nextActive,
          track,
          tournament?.name || '',
        );
        if (typeof nextActive === 'string') {
          await setGlobalActiveWebMusicTrack(nextActive);
        }
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to remove music link.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearAllTracks = async () => {
    if (!hasSuperControl) return;
    setErrMsg('');
    setSaving(true);
    try {
      if (globalTracks.length > 0 || globalActiveTrackId) {
        await clearAllGlobalWebMusicTracks(globalTracks);
      }
      if (
        tournament &&
        (tournamentTracks.length > 0 || (tournament.musicTracks?.length ?? 0) > 0)
      ) {
        await clearAllTournamentMusicTracks(tournament.id, tournamentTracks, tournament.name);
      }
      setConfirmClear(false);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to clear music tracks.');
    } finally {
      setSaving(false);
    }
  };

  const isExternalEmbed =
    parsedSource?.kind === 'spotify' || parsedSource?.kind === 'soundcloud';

  const audioEngine = (
    <>
      <audio
        ref={audioRef}
        onLoadedMetadata={() => {
          if (audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 5) {
            recordDetectedDuration(tracksRef.current[currentIndexRef.current], audioRef.current.duration);
          }
          alignPlayerToSharedClock(1.5, false);
        }}
        onPlay={() => {
          setIsPlaying(true);
          setNeedsGesture(false);
          alignPlayerToSharedClock(2.5, false);
        }}
        onPause={() => {
          if (playbackOnRef.current && audioRef.current && !audioRef.current.ended) {
            window.setTimeout(() => {
              if (playbackOnRef.current && audioRef.current && audioRef.current.paused) {
                void audioRef.current.play().catch(() => {});
              }
            }, 180);
          } else {
            setIsPlaying(false);
          }
        }}
        onEnded={() => advanceLocalTrack(1)}
        onError={() => {
          if (tracksRef.current.length > 1) advanceLocalTrack(1);
        }}
        className="hidden"
      />
      <div
        ref={ytContainerRef}
        aria-hidden="true"
        className="fixed bottom-0 right-0 w-8 h-6 opacity-[0.01] pointer-events-none -z-10 overflow-hidden"
      />
    </>
  );

  // Always keep audioEngine mounted inside a single consistent root element so auth changes never detach players
  return (
    <div
      className={
        hasSuperControl
          ? 'bg-[#0d0d11] border-b border-zinc-800/90 px-4 lg:px-8 py-2'
          : ''
      }
    >
      {audioEngine}

      {!hasSuperControl ? (
        <>
          {isExternalEmbed && parsedSource && !isStoppedBySuperAdmin && (
            <iframe
              title={activeTrack?.title || '24/7 Background Music'}
              src={parsedSource.embedUrl}
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              aria-hidden="true"
              className="fixed bottom-0 right-0 w-8 h-6 opacity-[0.01] pointer-events-none -z-10"
            />
          )}
          {playbackAlwaysOn && needsGesture && !isExternalEmbed && (
            <button
              type="button"
              onClick={() => {
                enforcePlaybackNow(true);
                window.setTimeout(() => alignPlayerToSharedClock(1.5, false), 200);
              }}
              className="fixed bottom-4 right-4 z-50 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#E11D2E] hover:bg-[#c81827] text-white text-xs font-semibold shadow-lg transition-colors cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Tap for 24/7 Audio
            </button>
          )}
        </>
      ) : (
        <>
      <div className="max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-3">
        {/* Left: 24/7 Broadcast Info + Super Admin Track Switcher */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`w-7 h-7 rounded-md flex items-center justify-center border ${
                isPlaying
                  ? 'bg-[#E11D2E]/15 border-[#E11D2E]/50 text-[#E11D2E]'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400'
              }`}
            >
              <Music2 className="w-3.5 h-3.5" />
            </span>

            {tracks.length > 1 && !isExternalEmbed && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSuperSelectTrack(currentIndex - 1)}
                  aria-label="Switch to previous track (Super Admin)"
                  title="Switch to previous track"
                  className="p-1 text-zinc-300 hover:text-white rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 transition-colors cursor-pointer"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSuperSelectTrack(currentIndex + 1)}
                  aria-label="Switch to next track (Super Admin)"
                  title="Switch to next track"
                  className="p-1 text-zinc-300 hover:text-white rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 transition-colors cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
            {activeTrack ? (
              <>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate max-w-[200px] sm:max-w-[320px] flex items-center gap-1.5">
                    <span className="truncate">{activeTrack.title}</span>
                    {tracks.length > 1 && (
                      <span className="font-mono text-[10px] text-zinc-500 shrink-0 tabular-nums">
                        ({currentIndex + 1}/{tracks.length})
                      </span>
                    )}
                  </div>
                </div>
                {isStoppedBySuperAdmin ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-amber-400 whitespace-nowrap">
                    <Square className="w-2.5 h-2.5 fill-amber-400" />
                    Paused by Super Admin
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-400 whitespace-nowrap tabular-nums">
                    <Repeat className="w-3 h-3" />
                    24/7 Live Radio
                    {syncedClockSec > 0 && (
                      <span className="text-zinc-300">
                        · {formatMusicClock(syncedClockSec)}
                        {trackDurationSec > 1 ? ` / ${formatMusicClock(trackDurationSec)}` : ''}
                      </span>
                    )}
                  </span>
                )}
                {!isStoppedBySuperAdmin && !isExternalEmbed && (
                  <button
                    type="button"
                    onClick={() => void handleSuperSyncNow()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded transition-colors whitespace-nowrap cursor-pointer"
                    title="Align all users to your exact music playback second"
                  >
                    <Radio className="w-3 h-3 text-[#E11D2E]" />
                    {syncFlash ? 'Synced All Users' : 'Sync All'}
                  </button>
                )}
                {!isStoppedBySuperAdmin && needsGesture && !isPlaying && !isExternalEmbed && (
                  <button
                    type="button"
                    onClick={() => {
                      enforcePlaybackNow(true);
                      window.setTimeout(() => alignPlayerToSharedClock(1.5, false), 250);
                    }}
                    className="px-2 py-0.5 text-[11px] font-mono font-semibold bg-[#E11D2E]/20 hover:bg-[#E11D2E]/35 border border-[#E11D2E]/50 text-white rounded transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Tap to Start Audio
                  </button>
                )}
              </>
            ) : (
              <span className="text-xs text-zinc-400">
                No 24/7 background music tracks added yet (Super Admin Control).
              </span>
            )}
          </div>
        </div>

        {/* Right: Super Admin Volume, Play/Stop & Playlist Manager */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {tracks.length > 0 && !isExternalEmbed && (
            <label className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono text-zinc-400 bg-zinc-900/90 border border-zinc-800 px-2 py-1 rounded-md">
              <Volume2 className="w-3.5 h-3.5 text-zinc-300" />
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                aria-label="Global music volume"
                value={volumeDraft}
                onChange={(e) => setVolumeDraft(Number(e.target.value))}
                onMouseUp={(e) => void handleSuperVolumeCommit(Number((e.target as HTMLInputElement).value))}
                onTouchEnd={(e) => void handleSuperVolumeCommit(Number((e.target as HTMLInputElement).value))}
                className="w-16 accent-[#E11D2E] cursor-pointer"
              />
              <span className="w-7 text-right tabular-nums text-zinc-300">{volumeDraft}%</span>
            </label>
          )}

          {tracks.length > 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSuperToggleStop()}
              title={
                isStoppedBySuperAdmin
                  ? 'Resume 24/7 background music globally'
                  : 'Pause 24/7 background music globally'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                isStoppedBySuperAdmin
                  ? 'bg-emerald-600/20 hover:bg-emerald-600/35 border-emerald-500/50 text-emerald-300'
                  : 'bg-[#E11D2E]/15 hover:bg-[#E11D2E]/30 border-[#E11D2E]/50 text-[#ff6b78]'
              }`}
            >
              {isStoppedBySuperAdmin ? (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Start 24/7 Music
                </>
              ) : (
                <>
                  <Square className="w-3 h-3 fill-current" />
                  Stop Music
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setManagerOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
              managerOpen
                ? 'bg-[#E11D2E] border-[#E11D2E] text-white'
                : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
            {tracks.length > 0 ? `24/7 Playlist (${tracks.length})` : 'Add Non-Stop Music'}
          </button>
        </div>
      </div>

      {/* Embedded Spotify / SoundCloud Fallback Player */}
      {isExternalEmbed && parsedSource && !isStoppedBySuperAdmin && (
        <div className="max-w-[1360px] mx-auto mt-2">
          <iframe
            title={activeTrack?.title || '24/7 Background Music'}
            src={parsedSource.embedUrl}
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            className="w-full h-20 rounded-lg border border-zinc-800 bg-[#09090B]"
          />
        </div>
      )}

      {/* Super Admin Expandable Unlimited Non-Stop Playlist Manager */}
      {managerOpen && (
        <div className="max-w-[1360px] mx-auto mt-3 pt-3 border-t border-zinc-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Super Admin 24/7 Non-Stop Music Station ({tracks.length} tracks)
              </h3>
              <p className="text-[11px] text-zinc-400">
                Plays continuously on the global wall-clock timeline 24/7—whether anyone is on the website or not. Paste unlimited YouTube, YouTube Music, MP3, Spotify, or SoundCloud links (
                <span className="font-mono text-zinc-300">Title | https://...</span>). Only Super Admin can manage, skip, adjust volume, or stop music.
              </p>
            </div>
            <div className="flex items-center gap-3">
              {tracks.length > 0 && !confirmClear && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmClear(true)}
                  className="text-[11px] text-zinc-400 hover:text-red-400 transition-colors cursor-pointer"
                >
                  Remove All
                </button>
              )}
              {confirmClear && (
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleClearAllTracks()}
                    className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white font-semibold cursor-pointer"
                  >
                    Confirm Remove All
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          <form onSubmit={(e) => void handleAddMusicLinks(e)} className="space-y-2">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-start">
              <input
                type="text"
                maxLength={120}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Track title (optional for single link)"
                className="md:col-span-4 px-3 py-2 bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-xs text-white placeholder-zinc-500 outline-none"
              />
              <textarea
                rows={2}
                required
                value={newLinksInput}
                onChange={(e) => setNewLinksInput(e.target.value)}
                placeholder="Paste one or unlimited https:// music links (one per line, e.g. https://youtu.be/... or Track Name | https://...)"
                className="md:col-span-6 px-3 py-2 bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-xs font-mono text-white placeholder-zinc-500 outline-none resize-y"
              />
              <button
                type="submit"
                disabled={saving || !newLinksInput.trim()}
                className="md:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Add Links'}
              </button>
            </div>
          </form>

          {errMsg && (
            <div className="rounded-md bg-red-950/50 border border-red-900/70 px-3 py-1.5 text-xs text-red-200">
              {errMsg}
            </div>
          )}

          {tracks.length > 0 && (
            <div className="divide-y divide-zinc-800/80 bg-[#09090B] border border-zinc-800 rounded-lg max-h-56 overflow-y-auto">
              {tracks.map((trk, idx) => {
                const isActive = idx === currentIndex;
                return (
                  <div
                    key={trk.id}
                    className={`px-3 py-2 flex items-center justify-between gap-3 text-xs ${
                      isActive ? 'bg-[#E11D2E]/10' : ''
                    }`}
                  >
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSuperSelectTrack(idx)}
                      className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                    >
                      <span className="font-mono text-[11px] text-zinc-500 w-7 shrink-0 tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <div className="font-medium text-white truncate">
                          {trk.title}
                          {isActive && (
                            <span className="ml-2 font-mono text-[10px] text-[#E11D2E]">
                              LIVE NOW
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-zinc-500 truncate">
                          {trk.url}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleRemoveTrack(trk)}
                      aria-label={`Remove ${trk.title}`}
                      className="p-1 text-zinc-500 hover:text-red-400 transition-colors shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
};
