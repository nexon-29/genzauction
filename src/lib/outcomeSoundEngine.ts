import type {OutcomeSoundPreset, Tournament} from '../types/auction';

export interface OutcomeSoundConfig {
  soldSoundUrl?: string;
  soldSoundPreset?: OutcomeSoundPreset;
  unsoldSoundUrl?: string;
  unsoldSoundPreset?: OutcomeSoundPreset;
  outcomeSoundVolume?: number;
  speakOutcomeAnnouncement?: boolean;
}

export const OUTCOME_SOUND_PRESET_OPTIONS: ReadonlyArray<{
  id: OutcomeSoundPreset;
  label: string;
  recommendedFor: 'sold' | 'unsold' | 'both';
}> = [
  {id: 'stadium_fanfare', label: 'Stadium Fanfare (Celebration Chord)', recommendedFor: 'sold'},
  {id: 'gavel_slam', label: 'Auction Gavel Slam + Chime', recommendedFor: 'sold'},
  {id: 'victory_horn', label: 'Esports Victory Horn', recommendedFor: 'sold'},
  {id: 'low_buzzer', label: 'Arena Pass Buzzer', recommendedFor: 'unsold'},
  {id: 'descending_chime', label: 'Descending Unsold Chime', recommendedFor: 'unsold'},
  {id: 'none', label: 'Silent Stinger (Voice / Visual Only)', recommendedFor: 'both'},
];

const MAX_UPLOADED_AUDIO_BYTES = 270 * 1024;
const MAX_UPLOADED_DATA_URL_LENGTH = 380000;

let sharedAudioCtx: AudioContext | null = null;
let activeAudioEl: HTMLAudioElement | null = null;
let gestureBindDone = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {
      // ignore autoplay block before gesture
    });
  }
  return sharedAudioCtx;
}

export function bindOutcomeAudioGestureUnlock(): void {
  if (gestureBindDone || typeof window === 'undefined') return;
  gestureBindDone = true;
  const unlock = () => {
    const ctx = sharedAudioCtx;
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // ignore
      });
    }
  };
  window.addEventListener('pointerdown', unlock, {passive: true});
  window.addEventListener('keydown', unlock, {passive: true});
}

export function stopOutcomeSound(): void {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
      activeAudioEl.src = '';
    } catch {
      // ignore
    }
    activeAudioEl = null;
  }
}

export function extractOutcomeSoundConfig(tournament?: Tournament | null): OutcomeSoundConfig {
  return {
    soldSoundUrl: tournament?.soldSoundUrl || '',
    soldSoundPreset: tournament?.soldSoundPreset || 'stadium_fanfare',
    unsoldSoundUrl: tournament?.unsoldSoundUrl || '',
    unsoldSoundPreset: tournament?.unsoldSoundPreset || 'low_buzzer',
    outcomeSoundVolume:
      typeof tournament?.outcomeSoundVolume === 'number' &&
      Number.isFinite(tournament.outcomeSoundVolume)
        ? Math.max(0, Math.min(100, tournament.outcomeSoundVolume))
        : 85,
    speakOutcomeAnnouncement: tournament?.speakOutcomeAnnouncement !== false,
  };
}

export function playSynthesizedOutcomePreset(
  preset: OutcomeSoundPreset,
  volumePct = 85,
): number {
  if (preset === 'none' || volumePct <= 0) return 0;
  const ctx = getAudioContext();
  if (!ctx) return 0;

  const gainScale = Math.max(0.05, Math.min(1, volumePct / 100)) * 0.34;
  const now = ctx.currentTime + 0.02;

  const triggerTone = (
    freq: number,
    startOffset: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
    slideToFreq?: number,
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + startOffset);
    if (slideToFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(30, slideToFreq),
        now + startOffset + duration,
      );
    }
    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(peakGain * gainScale, now + startOffset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.03);
  };

  if (preset === 'stadium_fanfare') {
    // Crisp triumphant major arpeggio + warm sub hit
    triggerTone(130.81, 0, 0.45, 'triangle', 0.9);
    triggerTone(523.25, 0, 0.22, 'triangle', 0.75);
    triggerTone(659.25, 0.11, 0.22, 'triangle', 0.75);
    triggerTone(783.99, 0.22, 0.28, 'triangle', 0.8);
    triggerTone(1046.5, 0.34, 0.65, 'sawtooth', 0.52);
    triggerTone(523.25, 0.34, 0.65, 'triangle', 0.65);
    return 950;
  }

  if (preset === 'gavel_slam') {
    // Two crisp wooden gavel knocks + bright sold bell ring
    triggerTone(190, 0, 0.11, 'sine', 1.15, 72);
    triggerTone(175, 0.16, 0.13, 'sine', 1.25, 65);
    triggerTone(880, 0.3, 0.42, 'triangle', 0.72);
    triggerTone(1318.5, 0.32, 0.55, 'sine', 0.58);
    return 850;
  }

  if (preset === 'victory_horn') {
    // Bold stadium brass swell
    triggerTone(392.0, 0, 0.2, 'sawtooth', 0.55);
    triggerTone(523.25, 0.17, 0.2, 'sawtooth', 0.6);
    triggerTone(659.25, 0.34, 0.58, 'sawtooth', 0.68);
    triggerTone(261.63, 0.34, 0.58, 'triangle', 0.65);
    return 920;
  }

  if (preset === 'descending_chime') {
    // Gentle 3-step downward bell pass
    triggerTone(659.25, 0, 0.25, 'sine', 0.65);
    triggerTone(523.25, 0.18, 0.28, 'sine', 0.62);
    triggerTone(392.0, 0.36, 0.48, 'triangle', 0.68);
    return 820;
  }

  // low_buzzer (default unsold stinger)
  triggerTone(165, 0, 0.24, 'sawtooth', 0.58, 128);
  triggerTone(138, 0.22, 0.42, 'sawtooth', 0.62, 92);
  return 680;
}

/**
 * Plays the configured custom SOLD / UNSOLD audio file/URL (falling back to the selected
 * built-in synthesized stinger if custom playback fails). Returns estimated stinger ms
 * so optional TTS readout can follow cleanly without overlapping.
 */
export async function playOutcomeSound(
  outcome: 'sold' | 'unsold',
  config: OutcomeSoundConfig,
): Promise<number> {
  bindOutcomeAudioGestureUnlock();
  stopOutcomeSound();

  const volumePct =
    typeof config.outcomeSoundVolume === 'number' && Number.isFinite(config.outcomeSoundVolume)
      ? Math.max(0, Math.min(100, config.outcomeSoundVolume))
      : 85;
  if (volumePct <= 0) return 0;

  const customUrl = (outcome === 'sold' ? config.soldSoundUrl : config.unsoldSoundUrl)?.trim() || '';
  const preset: OutcomeSoundPreset =
    (outcome === 'sold' ? config.soldSoundPreset : config.unsoldSoundPreset) ||
    (outcome === 'sold' ? 'stadium_fanfare' : 'low_buzzer');

  if (customUrl) {
    try {
      const audio = new Audio(customUrl);
      audio.volume = Math.max(0, Math.min(1, volumePct / 100));
      activeAudioEl = audio;
      await audio.play();
      const durMs =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.min(2400, Math.round(audio.duration * 1000))
          : 1200;
      return durMs;
    } catch {
      stopOutcomeSound();
      return playSynthesizedOutcomePreset(preset, volumePct);
    }
  }

  return playSynthesizedOutcomePreset(preset, volumePct);
}

/**
 * Validates and encodes a local audio clip (MP3, WAV, OGG, M4A, WebM) into a base64
 * data URL sized cleanly within Firestore's document field cap.
 */
export async function encodeAudioFileToDataUrl(
  file: File,
): Promise<{dataUrl: string; fileName: string}> {
  const isAudioType =
    file.type.startsWith('audio/') ||
    /\.(mp3|wav|ogg|m4a|aac|webm)$/i.test(file.name);
  if (!isAudioType) {
    throw new Error('Please choose an audio file (MP3, WAV, OGG, M4A, or WebM).');
  }
  if (file.size > MAX_UPLOADED_AUDIO_BYTES) {
    throw new Error(
      `Audio clip is ${Math.round(file.size / 1024)} KB. Please upload a clip under 270 KB (about 5–12 seconds) or paste an HTTPS audio link.`,
    );
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read audio file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read audio file.'));
    reader.readAsDataURL(file);
  });

  if (dataUrl.length > MAX_UPLOADED_DATA_URL_LENGTH) {
    throw new Error(
      'Encoded audio clip exceeds Firestore sync limit. Trim the clip shorter or paste an HTTPS audio URL.',
    );
  }

  return {
    dataUrl,
    fileName: file.name.trim().slice(0, 120) || 'Custom Sound',
  };
}
