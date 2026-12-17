import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowDown,
  MessageSquare,
  Mic,
  Pause,
  Play,
  Send,
  Shield,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  clearTournamentChat,
  deleteTournamentChatMessage,
  sendTournamentChatMessage,
  sendTournamentVoiceMessage,
} from '../services/auctionService';
import type {ChatMessage, ChatSenderRole, Tournament} from '../types/auction';

export interface LiveChatSharedProps {
  tournament: Tournament | null;
  messages: ChatMessage[];
  currentUserUid: string;
  senderName: string;
  senderRole: ChatSenderRole;
  senderTeamId: string;
  senderTeamTag: string;
  senderAccentColor: string;
  isAdmin: boolean;
  isVisitor: boolean;
  onChangeViewerName?: (name: string) => void;
}

interface LiveChatPanelProps extends LiveChatSharedProps {
  variant: 'embedded' | 'floating';
  onClose?: () => void;
}

interface LiveChatBoxProps extends LiveChatSharedProps {
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  unreadCount: number;
}

const QUICK_CHATS = ['GG!', 'Great Pick!', 'Clutch Bid!', "Let's Go!", 'All In!'];
const MAX_VOICE_SECONDS = 30;
const WAVE_BARS = [36, 72, 52, 90, 64, 44, 82, 58, 94, 48, 70, 60, 86, 42, 66, 54];

function getRoleBadgeMeta(role: ChatSenderRole, teamTag: string): {
  label: string;
  className: string;
} {
  if (role === 'super_admin') {
    return {
      label: 'SUPER ADMIN',
      className: 'text-[#E11D2E] bg-[#E11D2E]/15 border-[#E11D2E]/40',
    };
  }
  if (role === 'admin') {
    return {
      label: 'ADMIN',
      className: 'text-amber-300 bg-amber-500/15 border-amber-500/40',
    };
  }
  if (role === 'captain') {
    return {
      label: teamTag ? `CAPTAIN · ${teamTag}` : 'CAPTAIN',
      className: 'text-sky-300 bg-sky-500/15 border-sky-500/40',
    };
  }
  if (role === 'player') {
    return {
      label: teamTag ? `PLAYER · ${teamTag}` : 'PLAYER',
      className: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/40',
    };
  }
  if (role === 'viewer') {
    return {
      label: 'VIEWER',
      className: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/40',
    };
  }
  return {
    label: 'MEMBER',
    className: 'text-zinc-300 bg-zinc-800 border-zinc-700',
  };
}

function formatMessageTime(msg: ChatMessage): string {
  if (!msg.createdAt) return 'Just now';
  try {
    return msg.createdAt.toDate().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not encode voice message.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read voice recording.'));
    reader.readAsDataURL(blob);
  });
}

interface VoiceBubblePlayerProps {
  messageId: string;
  audioDataUrl: string;
  durationSec: number;
  isPlaying: boolean;
  progress: number;
  currentTimeSec: number;
  onTogglePlay: (messageId: string, audioDataUrl: string) => void;
  onSeek: (messageId: string, ratio: number) => void;
}

const VoiceBubblePlayer: React.FC<VoiceBubblePlayerProps> = ({
  messageId,
  audioDataUrl,
  durationSec,
  isPlaying,
  progress,
  currentTimeSec,
  onTogglePlay,
  onSeek,
}) => {
  return (
    <div className="flex items-center gap-2.5 bg-[#09090B]/85 border border-zinc-800 rounded-lg px-2.5 py-2 min-w-[205px]">
      <button
        type="button"
        onClick={() => onTogglePlay(messageId, audioDataUrl)}
        aria-label={isPlaying ? 'Pause voice message' : 'Play voice message'}
        className="w-8 h-8 rounded-lg bg-[#E11D2E] hover:bg-[#c81827] text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
      >
        {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div
          role="slider"
          tabIndex={0}
          aria-label="Voice message progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0) return;
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            onSeek(messageId, ratio);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') onSeek(messageId, Math.min(1, progress + 0.1));
            if (e.key === 'ArrowLeft') onSeek(messageId, Math.max(0, progress - 0.1));
          }}
          className="flex items-end gap-[3px] h-6 cursor-pointer select-none"
        >
          {WAVE_BARS.map((heightPct, idx) => {
            const filled = idx / WAVE_BARS.length <= progress;
            return (
              <span
                key={idx}
                className={`flex-1 rounded-xs transition-colors ${
                  filled
                    ? 'bg-[#E11D2E]'
                    : isPlaying
                      ? 'bg-zinc-600'
                      : 'bg-zinc-700'
                }`}
                style={{height: `${heightPct}%`}}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 tabular-nums">
          <span className="inline-flex items-center gap-1">
            <Volume2 className="w-2.5 h-2.5 text-[#E11D2E]" />
            Voice Note
          </span>
          <span>
            {isPlaying && currentTimeSec > 0
              ? `${formatDuration(currentTimeSec)} / ${formatDuration(durationSec)}`
              : formatDuration(durationSec)}
          </span>
        </div>
      </div>
    </div>
  );
};

export const LiveChatPanel: React.FC<LiveChatPanelProps> = ({
  variant,
  onClose,
  tournament,
  messages,
  currentUserUid,
  senderName,
  senderRole,
  senderTeamId,
  senderTeamTag,
  senderAccentColor,
  isAdmin,
  isVisitor,
  onChangeViewerName,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isNearBottom, setIsNearBottom] = useState(true);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0.2);

  // Voice playback state (single active voice note per panel)
  const [playingMsgId, setPlayingMsgId] = useState('');
  const [playProgress, setPlayProgress] = useState(0);
  const [playCurrentSec, setPlayCurrentSec] = useState(0);

  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastSendTsRef = useRef<number>(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef<number>(0);
  const cancelRecordRef = useRef<boolean>(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number | null>(null);

  const playbackAudioRef = useRef<HTMLAudioElement | null>(null);

  const participantCount = useMemo(() => {
    const unique = new Set<string>();
    for (const m of messages) unique.add(m.senderUid);
    return unique.size;
  }, [messages]);

  const cleanupRecorderResources = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (meterRafRef.current !== null) {
      window.cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      cleanupRecorderResources();
      if (playbackAudioRef.current) {
        playbackAudioRef.current.pause();
        playbackAudioRef.current = null;
      }
    };
  }, []);

  const scrollToBottom = (smooth = false) => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
    setIsNearBottom(true);
  };

  useEffect(() => {
    scrollToBottom(false);
    setConfirmClear(false);
    setErrorMsg('');
  }, [tournament?.id]);

  useEffect(() => {
    if (isNearBottom) {
      scrollToBottom(true);
    }
  }, [messages.length, isNearBottom]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsNearBottom(distanceFromBottom < 80);
  };

  const submitText = async (rawText: string) => {
    if (!tournament || sending) return;
    const trimmed = rawText.replace(/\s+/g, ' ').trim();
    if (!trimmed) return;

    const now = Date.now();
    if (now - lastSendTsRef.current < 650) return;
    lastSendTsRef.current = now;

    setErrorMsg('');
    setSending(true);
    try {
      await sendTournamentChatMessage({
        tournamentId: tournament.id,
        senderName: senderName.trim() || 'Viewer',
        senderRole,
        viewerUid: isVisitor ? currentUserUid : undefined,
        teamId: senderTeamId,
        teamTag: senderTeamTag,
        accentColor: senderAccentColor,
        text: trimmed,
      });
      setDraft('');
      setIsNearBottom(true);
      window.setTimeout(() => scrollToBottom(true), 40);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const startVoiceRecording = async () => {
    if (!tournament || sending || recording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Voice recording is not supported in this browser.');
      return;
    }

    // Stop any playing voice message before recording
    if (playbackAudioRef.current) {
      playbackAudioRef.current.pause();
      setPlayingMsgId('');
      setPlayProgress(0);
      setPlayCurrentSec(0);
    }

    setErrorMsg('');
    cancelRecordRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      mediaStreamRef.current = stream;

      const mimeType = pickSupportedAudioMime();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? {mimeType} : {}),
        audioBitsPerSecond: 20_000,
      });
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      recordStartedAtRef.current = Date.now();

      // Live mic level meter
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tickMeter = () => {
            analyser.getByteFrequencyData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) sum += data[i];
            const avg = sum / Math.max(1, data.length) / 255;
            setMicLevel(Math.max(0.15, Math.min(1, avg * 2.4)));
            meterRafRef.current = window.requestAnimationFrame(tickMeter);
          };
          meterRafRef.current = window.requestAnimationFrame(tickMeter);
        }
      } catch {
        // Optional meter only
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const elapsedSec = Math.max(
          1,
          Math.min(MAX_VOICE_SECONDS, Math.round((Date.now() - recordStartedAtRef.current) / 1000)),
        );
        const chunks = [...audioChunksRef.current];
        const wasCancelled = cancelRecordRef.current;
        const resolvedMime = recorder.mimeType || mimeType || 'audio/webm';
        cleanupRecorderResources();
        setRecording(false);
        setRecordSeconds(0);
        setMicLevel(0.2);

        if (wasCancelled || chunks.length === 0) return;

        const blob = new Blob(chunks, {type: resolvedMime});
        setSending(true);
        void blobToDataUrl(blob)
          .then((dataUrl) =>
            sendTournamentVoiceMessage({
              tournamentId: tournament.id,
              senderName: senderName.trim() || 'Viewer',
              senderRole,
              viewerUid: isVisitor ? currentUserUid : undefined,
              teamId: senderTeamId,
              teamTag: senderTeamTag,
              accentColor: senderAccentColor,
              audioDataUrl: dataUrl,
              audioDurationSec: elapsedSec,
              caption: draft.trim(),
            }),
          )
          .then(() => {
            setDraft('');
            setIsNearBottom(true);
            window.setTimeout(() => scrollToBottom(true), 40);
          })
          .catch((err) => {
            setErrorMsg(err instanceof Error ? err.message : 'Unable to send voice message.');
          })
          .finally(() => {
            setSending(false);
          });
      };

      recorder.start(250);
      setRecording(true);
      setRecordSeconds(0);

      recordTimerRef.current = window.setInterval(() => {
        const secs = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
        setRecordSeconds(secs);
        if (secs >= MAX_VOICE_SECONDS && mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 250);
    } catch (err) {
      cleanupRecorderResources();
      setRecording(false);
      setErrorMsg(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Please allow microphone access to record voice messages.'
          : 'Could not access microphone.',
      );
    }
  };

  const stopAndSendVoice = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      cancelRecordRef.current = false;
      mediaRecorderRef.current.stop();
    }
  };

  const cancelVoiceRecording = () => {
    cancelRecordRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecorderResources();
      setRecording(false);
      setRecordSeconds(0);
    }
  };

  const handleTogglePlayVoice = (msgId: string, audioUrl: string) => {
    if (playingMsgId === msgId && playbackAudioRef.current) {
      playbackAudioRef.current.pause();
      setPlayingMsgId('');
      return;
    }

    if (playbackAudioRef.current) {
      playbackAudioRef.current.pause();
      playbackAudioRef.current = null;
    }

    const audio = new Audio(audioUrl);
    playbackAudioRef.current = audio;
    setPlayingMsgId(msgId);
    setPlayProgress(0);
    setPlayCurrentSec(0);

    audio.ontimeupdate = () => {
      const dur = audio.duration && Number.isFinite(audio.duration) ? audio.duration : 1;
      setPlayCurrentSec(audio.currentTime);
      setPlayProgress(Math.max(0, Math.min(1, audio.currentTime / Math.max(0.1, dur))));
    };
    audio.onended = () => {
      setPlayingMsgId('');
      setPlayProgress(0);
      setPlayCurrentSec(0);
    };
    audio.onerror = () => {
      setPlayingMsgId('');
      setErrorMsg('Could not play this voice message.');
    };
    void audio.play().catch(() => {
      setPlayingMsgId('');
      setErrorMsg('Audio playback was blocked by the browser. Click play again.');
    });
  };

  const handleSeekVoice = (msgId: string, ratio: number) => {
    if (playingMsgId !== msgId || !playbackAudioRef.current) return;
    const dur = playbackAudioRef.current.duration;
    if (dur && Number.isFinite(dur)) {
      playbackAudioRef.current.currentTime = dur * ratio;
      setPlayProgress(ratio);
      setPlayCurrentSec(dur * ratio);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!tournament) return;
    setErrorMsg('');
    setDeletingId(msgId);
    try {
      await deleteTournamentChatMessage(tournament.id, msgId, isAdmin, tournament.name);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete message.');
    } finally {
      setDeletingId('');
    }
  };

  const handleClearChat = async () => {
    if (!tournament || messages.length === 0) return;
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setErrorMsg('');
    setClearing(true);
    try {
      await clearTournamentChat(tournament.id, messages, tournament.name);
      setConfirmClear(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to clear chat.');
    } finally {
      setClearing(false);
    }
  };

  const selfBadge = getRoleBadgeMeta(senderRole, senderTeamTag);

  return (
    <div
      className={
        variant === 'floating'
          ? 'w-[calc(100vw-2rem)] sm:w-[400px] h-[560px] max-h-[calc(100vh-5.5rem)] bg-[#121216] border border-zinc-700/90 rounded-xl shadow-2xl shadow-black/80 flex flex-col overflow-hidden touch-manipulation'
          : 'bg-[#121216] border border-zinc-800 rounded-xl flex flex-col overflow-hidden h-[500px] touch-manipulation'
      }
    >
      {/* Header */}
      <div className="px-4 py-3 bg-[#0d0d11] border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[#E11D2E]/15 border border-[#E11D2E]/40 flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4 text-[#E11D2E]" />
          </span>
          <div className="min-w-0">
            <div className="font-display text-sm font-bold tracking-wide text-white flex items-center gap-2">
              <span className="truncate">
                {variant === 'embedded' ? 'LIVE AUCTION CHAT & VOICE' : 'TOURNAMENT LIVE CHAT'}
              </span>
            </div>
            <div className="text-[11px] font-mono text-zinc-400 truncate">
              {tournament
                ? `${tournament.name} · ${messages.length} msgs${
                    participantCount > 0 ? ` · ${participantCount} active` : ''
                  }`
                : 'Select a tournament to chat'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isAdmin && tournament && messages.length > 0 && (
            <button
              type="button"
              disabled={clearing}
              onClick={() => void handleClearChat()}
              onMouseLeave={() => {
                if (confirmClear) setConfirmClear(false);
              }}
              className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors whitespace-nowrap ${
                confirmClear
                  ? 'bg-[#E11D2E] border-[#E11D2E] text-white font-semibold'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-300'
              }`}
              title="Clear all messages in this tournament chat"
            >
              {clearing ? 'Clearing...' : confirmClear ? 'Confirm?' : 'Clear'}
            </button>
          )}
          {variant === 'floating' && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close live chat"
              className="p-1.5 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-lg transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Identity Sub-bar (Signed-in User OR Editable Viewer Name) */}
      {tournament && (
        <div className="px-4 py-2 bg-[#09090B]/90 border-b border-zinc-800/80 flex items-center justify-between gap-2 text-[11px] shrink-0">
          {isVisitor && onChangeViewerName ? (
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span className="text-zinc-400 shrink-0">Chatting as</span>
              <input
                type="text"
                maxLength={40}
                value={senderName}
                onChange={(e) => onChangeViewerName(e.target.value)}
                aria-label="Viewer display name"
                placeholder="Your viewer name"
                className="w-40 sm:w-48 px-2 py-0.5 bg-[#121216] border border-zinc-700 focus:border-[#E11D2E] rounded text-[16px] sm:text-xs font-medium text-white outline-none"
              />
            </div>
          ) : (
            <span className="text-zinc-400 truncate">
              Chatting as <span className="text-zinc-100 font-semibold">{senderName}</span>
            </span>
          )}
          <span
            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold tracking-wider shrink-0 ${selfBadge.className}`}
          >
            {selfBadge.label}
          </span>
        </div>
      )}

      {/* Messages Feed */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5 bg-[#09090B]/70 relative"
      >
        {!tournament ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 space-y-2">
            <MessageSquare className="w-7 h-7 text-zinc-600" />
            <div className="text-sm font-medium text-zinc-300">No Tournament Selected</div>
            <p className="text-xs text-zinc-500">
              Select a tournament from the sidebar to join its live chat room.
            </p>
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 space-y-2">
            <MessageSquare className="w-7 h-7 text-[#E11D2E]/70" />
            <div className="text-sm font-semibold text-white">Live Chat &amp; Voice Open</div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Admins, Captains, Players, and Live Viewers can send text or voice messages right here
              during the live auction.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = Boolean(currentUserUid) && msg.senderUid === currentUserUid;
            const badge = getRoleBadgeMeta(msg.senderRole, msg.teamTag);
            const canDelete = !isVisitor && Boolean(currentUserUid) && (isAdmin || isOwn);
            const isVoice = msg.messageType === 'voice' && Boolean(msg.audioDataUrl);

            return (
              <div key={msg.id} className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                <div
                  className={`group max-w-[90%] rounded-lg px-3 py-2 border transition-colors ${
                    isOwn
                      ? 'bg-[#E11D2E]/10 border-[#E11D2E]/35 text-zinc-100'
                      : 'bg-[#121216] border-zinc-800 text-zinc-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-1.5 h-3.5 rounded-xs shrink-0"
                        style={{backgroundColor: msg.accentColor || '#E11D2E'}}
                      />
                      <span className="text-xs font-semibold text-white truncate">
                        {msg.senderName}
                      </span>
                      <span
                        className={`px-1 py-px rounded border font-mono text-[9px] font-semibold tracking-wider shrink-0 ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                        {formatMessageTime(msg)}
                      </span>
                      {canDelete && (
                        <button
                          type="button"
                          disabled={deletingId === msg.id}
                          onClick={() => void handleDeleteMessage(msg.id)}
                          aria-label="Delete message"
                          title="Delete message"
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 text-zinc-500 hover:text-red-400 transition-opacity disabled:opacity-40"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isVoice && msg.audioDataUrl && (
                    <VoiceBubblePlayer
                      messageId={msg.id}
                      audioDataUrl={msg.audioDataUrl}
                      durationSec={msg.audioDurationSec || 1}
                      isPlaying={playingMsgId === msg.id}
                      progress={playingMsgId === msg.id ? playProgress : 0}
                      currentTimeSec={playingMsgId === msg.id ? playCurrentSec : 0}
                      onTogglePlay={handleTogglePlayVoice}
                      onSeek={handleSeekVoice}
                    />
                  )}

                  {msg.text && (
                    <p
                      className={`text-xs text-zinc-200 leading-relaxed whitespace-pre-wrap break-words ${
                        isVoice ? 'mt-1.5' : ''
                      }`}
                    >
                      {msg.text}
                    </p>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Jump to latest button when scrolled up */}
      {!isNearBottom && messages.length > 0 && (
        <div className="px-3 py-1 bg-[#0d0d11] border-t border-zinc-800/80 flex justify-center shrink-0">
          <button
            type="button"
            onClick={() => scrollToBottom(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono text-zinc-200 bg-zinc-800 hover:bg-zinc-700 rounded-md transition-colors"
          >
            <ArrowDown className="w-3 h-3 text-[#E11D2E]" />
            Jump to latest
          </button>
        </div>
      )}

      {/* Error feedback */}
      {errorMsg && (
        <div className="px-3.5 py-2 bg-red-950/60 border-t border-red-900/70 text-[11px] text-red-200 flex items-center justify-between gap-2 shrink-0">
          <span className="truncate">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-red-300 hover:text-white shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Composer / Voice Recorder (Open to Everyone Including Viewers) */}
      <div className="bg-[#0d0d11] border-t border-zinc-800 p-3 space-y-2 shrink-0">
        {!tournament ? (
          <div className="text-center text-xs text-zinc-500 py-1">
            Select a tournament to send messages.
          </div>
        ) : recording ? (
          /* Active Voice Recording Bar */
          <div className="flex items-center justify-between gap-2 bg-[#E11D2E]/10 border border-[#E11D2E]/50 rounded-lg px-3 py-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E11D2E] animate-pulse shrink-0" />
              <div className="flex items-end gap-[2px] h-5 w-16 shrink-0">
                {[0.5, 0.9, 0.7, 1, 0.6, 0.85, 0.45, 0.95].map((scale, i) => (
                  <span
                    key={i}
                    className="flex-1 bg-[#E11D2E] rounded-xs transition-all duration-75"
                    style={{
                      height: `${Math.max(18, Math.min(100, Math.round(micLevel * scale * 100)))}%`,
                    }}
                  />
                ))}
              </div>
              <span className="font-mono text-xs font-semibold text-white tabular-nums">
                {formatDuration(recordSeconds)}{' '}
                <span className="text-zinc-400">/ {formatDuration(MAX_VOICE_SECONDS)}</span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={cancelVoiceRecording}
                aria-label="Cancel voice recording"
                className="p-1.5 text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-md cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={stopAndSendVoice}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#E11D2E] hover:bg-[#c81827] text-white text-xs font-semibold rounded-md transition-colors cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                Send Voice
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Quick-Send Esports Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {QUICK_CHATS.map((quick) => (
                <button
                  key={quick}
                  type="button"
                  disabled={sending}
                  onClick={() => void submitText(quick)}
                  className="px-2 py-1 text-[11px] font-mono text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-600 rounded-md whitespace-nowrap transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {quick}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitText(draft);
              }}
              className="flex items-center gap-2"
            >
              <button
                type="button"
                disabled={sending}
                onClick={() => void startVoiceRecording()}
                title="Record Voice Message (up to 30s)"
                aria-label="Record voice message"
                className="p-2 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 hover:border-[#E11D2E] text-zinc-200 hover:text-[#E11D2E] rounded-lg transition-colors shrink-0 disabled:opacity-40 cursor-pointer"
              >
                <Mic className="w-4 h-4" />
              </button>
              <div className="relative flex-1 min-w-0">
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={400}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Write a message or tap mic for voice..."
                  aria-label="Write a chat message"
                  className="w-full px-3 py-2 bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-[16px] sm:text-xs leading-snug text-white placeholder-zinc-500 outline-none"
                />
                {draft.length > 300 && (
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[10px] text-zinc-500 tabular-nums">
                    {draft.length}/400
                  </span>
                )}
              </div>
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                aria-label="Send message"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>

            {isAdmin && (
              <div className="flex items-center gap-1 text-[10px] text-zinc-500">
                <Shield className="w-3 h-3 text-[#E11D2E]" />
                <span>Admin moderation active — hover any message to delete.</span>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export const LiveChatBox: React.FC<LiveChatBoxProps> = ({
  isOpen,
  onToggle,
  onClose,
  unreadCount,
  ...sharedProps
}) => {
  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-label={unreadCount > 0 ? `Open live chat (${unreadCount} unread)` : 'Open live chat'}
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2.5 px-4 py-3 bg-[#121216] hover:bg-[#18181d] border border-zinc-700 hover:border-[#E11D2E] text-white rounded-xl shadow-2xl shadow-black/70 transition-all cursor-pointer group"
      >
        <span className="w-8 h-8 rounded-lg bg-[#E11D2E] flex items-center justify-center shrink-0">
          <MessageSquare className="w-4 h-4 text-white" />
        </span>
        <div className="text-left pr-1">
          <div className="font-display text-xs font-bold tracking-wide text-white leading-tight">
            LIVE CHAT &amp; VOICE
          </div>
          <div className="text-[11px] font-mono text-zinc-400 leading-tight">
            {sharedProps.messages.length > 0
              ? `${sharedProps.messages.length} msgs`
              : 'Everyone'}
          </div>
        </div>
        {unreadCount > 0 && (
          <span className="min-w-[22px] h-[22px] px-1.5 rounded-md bg-[#E11D2E] text-white font-mono text-[11px] font-bold flex items-center justify-center tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>
    );
  }

  return (
    <section aria-label="Live Tournament Chat" className="fixed bottom-4 right-4 z-40">
      <LiveChatPanel variant="floating" onClose={onClose} {...sharedProps} />
    </section>
  );
};
