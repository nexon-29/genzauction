import type {BidEvent, DraftHistoryRecord} from '../types/auction';
import {
  playOutcomeSound,
  stopOutcomeSound,
  type OutcomeSoundConfig,
} from './outcomeSoundEngine';

export interface BidAnnouncementState {
  isSpeaking: boolean;
  lastText: string;
  queueLength: number;
  supported: boolean;
}

type AnnouncementListener = (state: BidAnnouncementState) => void;
type SpeechKind = 'bid' | 'outcome' | 'manual';

const listeners = new Set<AnnouncementListener>();
const announcedBidIds = new Set<string>();
const announcedPickKeys = new Set<string>();
const lastAnnouncedAmountByRound = new Map<string, number>();

let activeUtterance: SpeechSynthesisUtterance | null = null;
let speakingNow = false;
let activeKind: SpeechKind | null = null;
let lastAnnouncedText = '';
let gestureUnlockBound = false;
let watchdogTimer: number | null = null;
let speakDelayTimer: number | null = null;
let pendingBidTimer: number | null = null;
let pendingBidPayload: {
  bid: BidEvent;
  roundKey: string;
  dedupeId: string;
  text: string;
} | null = null;
let speechGeneration = 0;
let roundCounter = 0;
let currentTournamentId = '';
let currentPlayerId = '';
let currentRoundKey = '';
let finalizedCurrentRound = false;

function isSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

function notifyListeners() {
  const snapshot: BidAnnouncementState = {
    isSpeaking: speakingNow,
    lastText: lastAnnouncedText,
    queueLength: 0,
    supported: isSpeechSupported(),
  };
  for (const cb of listeners) {
    cb(snapshot);
  }
}

function pickPreferredVoice(): SpeechSynthesisVoice | null {
  if (!isSpeechSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const preferred =
    voices.find(
      (v) =>
        /en[-_](IN|US|GB)/i.test(v.lang) &&
        /google|natural|samantha|daniel|rishi|aria/i.test(v.name),
    ) ||
    voices.find((v) => /^en[-_]/i.test(v.lang)) ||
    voices[0];
  return preferred || null;
}

function clearPendingBidDebounce() {
  if (pendingBidTimer !== null) {
    window.clearTimeout(pendingBidTimer);
    pendingBidTimer = null;
  }
  pendingBidPayload = null;
}

function clearSpeechTimers() {
  if (watchdogTimer !== null) {
    window.clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
  if (speakDelayTimer !== null) {
    window.clearTimeout(speakDelayTimer);
    speakDelayTimer = null;
  }
}

function releaseActiveUtterance() {
  if (activeUtterance) {
    try {
      activeUtterance.onend = null;
      activeUtterance.onerror = null;
    } catch {
      // ignore
    }
    activeUtterance = null;
  }
}

function cancelOngoingSpeech() {
  speechGeneration += 1;
  clearSpeechTimers();
  releaseActiveUtterance();

  let hadActiveTts = false;
  if (isSpeechSupported()) {
    try {
      const synth = window.speechSynthesis;
      hadActiveTts = Boolean(synth.speaking || synth.pending);
      if (hadActiveTts) {
        synth.cancel();
      }
    } catch {
      // ignore
    }
  }
  speakingNow = false;
  activeKind = null;
  return hadActiveTts;
}

function speakOnceNow(text: string, kind: SpeechKind) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return;

  ensureGestureUnlock();
  const hadActiveTts = cancelOngoingSpeech();
  const gen = speechGeneration;

  lastAnnouncedText = clean;

  if (!isSpeechSupported()) {
    notifyListeners();
    return;
  }

  speakingNow = true;
  activeKind = kind;
  notifyListeners();

  // Give Chrome / Android TTS time to flush cancel() cleanly so prior speech never repeats
  const startSpeaking = (attempt: number) => {
    speakDelayTimer = null;
    if (gen !== speechGeneration) return;

    try {
      const synth = window.speechSynthesis;
      if ((synth.speaking || synth.pending) && attempt < 4) {
        speakDelayTimer = window.setTimeout(() => startSpeaking(attempt + 1), 60);
        return;
      }

      if (synth.paused) {
        synth.resume();
      }

      const utterance = new window.SpeechSynthesisUtterance(clean);
      activeUtterance = utterance;
      const voice = pickPreferredVoice();
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || 'en-US';
      utterance.rate = 1.06;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      const finishSpeech = () => {
        if (gen !== speechGeneration) return;
        clearSpeechTimers();
        releaseActiveUtterance();
        speakingNow = false;
        activeKind = null;
        notifyListeners();
      };

      utterance.onend = finishSpeech;
      utterance.onerror = finishSpeech;

      clearSpeechTimers();
      watchdogTimer = window.setTimeout(finishSpeech, 9000);

      synth.speak(utterance);
    } catch {
      if (gen !== speechGeneration) return;
      clearSpeechTimers();
      releaseActiveUtterance();
      speakingNow = false;
      activeKind = null;
      notifyListeners();
    }
  };

  speakDelayTimer = window.setTimeout(() => startSpeaking(0), hadActiveTts ? 140 : 25);
}

function ensureGestureUnlock() {
  if (gestureUnlockBound || typeof window === 'undefined') return;
  gestureUnlockBound = true;
  const unlock = () => {
    if (!isSpeechSupported()) return;
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    } catch {
      // ignore
    }
  };
  window.addEventListener('pointerdown', unlock, {passive: true});
  window.addEventListener('keydown', unlock, {passive: true});
}

export function subscribeBidAnnouncer(listener: AnnouncementListener): () => void {
  listeners.add(listener);
  listener({
    isSpeaking: speakingNow,
    lastText: lastAnnouncedText,
    queueLength: 0,
    supported: isSpeechSupported(),
  });
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Tracks the currently active player round so bids from finished picks never bleed through
 * and re-queued unsold players start a fresh bidding round cleanly.
 */
export function notifyActiveAuctionPlayer(tournamentId: string, playerId: string): void {
  if (!tournamentId) {
    currentTournamentId = '';
    currentPlayerId = '';
    currentRoundKey = '';
    finalizedCurrentRound = true;
    clearPendingBidDebounce();
    return;
  }

  if (!playerId) {
    finalizedCurrentRound = true;
    clearPendingBidDebounce();
    if (activeKind === 'bid') {
      cancelOngoingSpeech();
      notifyListeners();
    }
    return;
  }

  if (tournamentId !== currentTournamentId || playerId !== currentPlayerId) {
    const switchingBetweenActive = Boolean(currentPlayerId && playerId !== currentPlayerId);
    roundCounter += 1;
    currentTournamentId = tournamentId;
    currentPlayerId = playerId;
    currentRoundKey = `${tournamentId}:${playerId}:${roundCounter}`;
    finalizedCurrentRound = false;
    clearPendingBidDebounce();
    if (switchingBetweenActive && activeKind === 'bid') {
      cancelOngoingSpeech();
      notifyListeners();
    }
  }
}

/**
 * Coalesces rapid bids over 450ms and announces ONLY the single latest bid once,
 * never repeating an already-read bid or lower/equal amount, and stopping after final bid.
 */
export function announceLatestBid(bid: BidEvent): void {
  if (finalizedCurrentRound) return;
  if (speakingNow && activeKind === 'outcome') return;

  const dedupeId = `${bid.tournamentId}:${bid.id}`;
  if (announcedBidIds.has(dedupeId)) return;

  const roundKey = currentRoundKey || `${bid.tournamentId}:${bid.playerId}:0`;
  const lastAmount = lastAnnouncedAmountByRound.get(roundKey) ?? -1;
  if (bid.amount <= lastAmount) return;

  if (
    pendingBidPayload &&
    pendingBidPayload.roundKey === roundKey &&
    pendingBidPayload.bid.amount > bid.amount
  ) {
    return;
  }

  const text = formatBidAnnouncement(bid);
  clearPendingBidDebounce();
  pendingBidPayload = {bid, roundKey, dedupeId, text};

  pendingBidTimer = window.setTimeout(() => {
    const payload = pendingBidPayload;
    pendingBidTimer = null;
    pendingBidPayload = null;
    if (!payload) return;
    if (finalizedCurrentRound) return;
    if (speakingNow && activeKind === 'outcome') return;
    if (announcedBidIds.has(payload.dedupeId)) return;

    const latestMax = lastAnnouncedAmountByRound.get(payload.roundKey) ?? -1;
    if (payload.bid.amount <= latestMax) return;

    announcedBidIds.add(payload.dedupeId);
    if (announcedBidIds.size > 500) {
      const first = announcedBidIds.values().next().value;
      if (first) announcedBidIds.delete(first);
    }
    lastAnnouncedAmountByRound.set(payload.roundKey, payload.bid.amount);

    speakOnceNow(payload.text, 'bid');
  }, 450);
}

let outcomeSpeakTimer: number | null = null;

function clearOutcomeSpeakTimer() {
  if (outcomeSpeakTimer !== null) {
    window.clearTimeout(outcomeSpeakTimer);
    outcomeSpeakTimer = null;
  }
}

function playOutcomeWithOptionalTts(
  outcome: 'sold' | 'unsold',
  text: string,
  soundConfig?: OutcomeSoundConfig,
) {
  clearOutcomeSpeakTimer();
  cancelOngoingSpeech();
  lastAnnouncedText = text;
  notifyListeners();

  const shouldSpeak = soundConfig ? soundConfig.speakOutcomeAnnouncement !== false : true;

  void playOutcomeSound(outcome, soundConfig || {}).then((stingerDurationMs) => {
    if (!shouldSpeak) return;
    const delayMs = stingerDurationMs > 0 ? Math.min(1350, Math.max(450, Math.round(stingerDurationMs * 0.72))) : 60;
    outcomeSpeakTimer = window.setTimeout(() => {
      outcomeSpeakTimer = null;
      speakOnceNow(text, 'outcome');
    }, delayMs);
  });
}

/**
 * Announces Sold / Unsold verdict ONCE (stopping any pending or ongoing bid speech),
 * plays custom Sold/Unsold sound stinger (if configured), and marks the round finalized so it never repeats.
 */
export function announcePickOutcome(
  record: DraftHistoryRecord,
  soundConfig?: OutcomeSoundConfig,
): void {
  clearPendingBidDebounce();
  finalizedCurrentRound = true;

  const dedupeId = `hist:${record.tournamentId}:${record.id}`;
  const dedupePick = `pick:${record.tournamentId}:${record.pickNumber}:${record.playerId}:${record.outcome}`;
  if (announcedPickKeys.has(dedupeId) || announcedPickKeys.has(dedupePick)) {
    return;
  }

  announcedPickKeys.add(dedupeId);
  announcedPickKeys.add(dedupePick);
  if (announcedPickKeys.size > 500) {
    const first = announcedPickKeys.values().next().value;
    if (first) announcedPickKeys.delete(first);
  }

  playOutcomeWithOptionalTts(
    record.outcome,
    formatPickOutcomeAnnouncement(record),
    soundConfig,
  );
}

/**
 * Admin preview playback for custom Sold / Unsold sound & optional voice readout.
 */
export function previewOutcomeAnnouncement(
  outcome: 'sold' | 'unsold',
  soundConfig: OutcomeSoundConfig,
  sampleText?: string,
): void {
  clearPendingBidDebounce();
  const fallbackText =
    outcome === 'sold'
      ? 'Sold! Sample Player to Champions Squad for 1,500 credits.'
      : 'Unsold! Sample Player goes unsold.';
  playOutcomeWithOptionalTts(outcome, sampleText || fallbackText, soundConfig);
}

/**
 * Manual "Read Latest" playback — speaks once and stops without repeating.
 */
export function enqueueAuctionAnnouncement(text: string): void {
  clearPendingBidDebounce();
  clearOutcomeSpeakTimer();
  speakOnceNow(text, 'manual');
}

/**
 * Stops any ongoing bid-only speech without interrupting a Sold/Unsold verdict.
 */
export function stopStaleBidSpeech(): void {
  clearPendingBidDebounce();
  if (activeKind === 'bid') {
    cancelOngoingSpeech();
    notifyListeners();
  }
}

export function formatBidAnnouncement(bid: BidEvent): string {
  const team = (bid.teamName || 'Team').trim();
  const amount = Number.isFinite(bid.amount) ? bid.amount : 0;
  return `${team} bids ${amount} credits.`;
}

export function formatPickOutcomeAnnouncement(record: DraftHistoryRecord): string {
  const player = (record.playerName || 'Player').trim();
  if (record.outcome === 'sold') {
    const team = (record.teamName || 'their new squad').trim();
    const price = Number.isFinite(record.finalPrice) ? record.finalPrice : 0;
    return `Sold! ${player} to ${team} for ${price} credits.`;
  }
  return `Unsold! ${player} goes unsold.`;
}

export function resetBidAnnouncerQueue(clearHistoryKeys = false): void {
  clearPendingBidDebounce();
  clearOutcomeSpeakTimer();
  stopOutcomeSound();
  cancelOngoingSpeech();
  lastAnnouncedText = '';
  if (clearHistoryKeys) {
    announcedBidIds.clear();
    announcedPickKeys.clear();
    lastAnnouncedAmountByRound.clear();
    currentTournamentId = '';
    currentPlayerId = '';
    currentRoundKey = '';
    finalizedCurrentRound = false;
  }
  notifyListeners();
}
