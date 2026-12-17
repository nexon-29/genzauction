/**
 * Shared Web Audio synthesizer & gesture-unlocked AudioContext for live calls.
 * Never pauses or ducks background AuctionMusicPlayer.
 */

let sharedAudioCtx: AudioContext | null = null;
let incomingRingTimer: number | null = null;
let outgoingRingTimer: number | null = null;

export function getSharedCallAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export async function unlockCallAudioContext(): Promise<AudioContext | null> {
  const ctx = getSharedCallAudioContext();
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      // Browser requires user interaction first
    }
  }
  return ctx;
}

function playToneBurst(
  freqs: number[],
  startOffsetSec: number,
  durationSec: number,
  volume = 0.08,
  type: OscillatorType = 'sine',
): void {
  const ctx = getSharedCallAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  const baseTime = ctx.currentTime + startOffsetSec;
  for (const freq of freqs) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, baseTime);
    gain.gain.setValueAtTime(0.0001, baseTime);
    gain.gain.exponentialRampToValueAtTime(volume, baseTime + 0.025);
    gain.gain.setValueAtTime(volume, baseTime + Math.max(0.03, durationSec - 0.03));
    gain.gain.exponentialRampToValueAtTime(0.0001, baseTime + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(baseTime);
    osc.stop(baseTime + durationSec + 0.02);
  }
}

function triggerSingleIncomingRingBurst(): void {
  void unlockCallAudioContext().then((ctx) => {
    if (!ctx || ctx.state !== 'running') return;
    // Dual-burst WhatsApp/phone style ring
    playToneBurst([784, 987.77], 0, 0.22, 0.09, 'triangle');
    playToneBurst([784, 987.77], 0.28, 0.26, 0.09, 'triangle');
    playToneBurst([880, 1174.66], 0.68, 0.22, 0.085, 'triangle');
    playToneBurst([880, 1174.66], 0.96, 0.28, 0.085, 'triangle');
  });
}

export function startIncomingRingtone(): void {
  if (incomingRingTimer !== null) return;
  triggerSingleIncomingRingBurst();
  incomingRingTimer = window.setInterval(() => {
    triggerSingleIncomingRingBurst();
  }, 2600);
}

export function stopIncomingRingtone(): void {
  if (incomingRingTimer !== null) {
    window.clearInterval(incomingRingTimer);
    incomingRingTimer = null;
  }
}

function triggerSingleOutgoingRingback(): void {
  void unlockCallAudioContext().then((ctx) => {
    if (!ctx || ctx.state !== 'running') return;
    // Soft classic telephone ringback tone (440Hz + 480Hz)
    playToneBurst([440, 480], 0, 0.85, 0.045, 'sine');
  });
}

export function startOutgoingRingback(): void {
  if (outgoingRingTimer !== null) return;
  triggerSingleOutgoingRingback();
  outgoingRingTimer = window.setInterval(() => {
    triggerSingleOutgoingRingback();
  }, 3200);
}

export function stopOutgoingRingback(): void {
  if (outgoingRingTimer !== null) {
    window.clearInterval(outgoingRingTimer);
    outgoingRingTimer = null;
  }
}

export function playCallConnectedChime(): void {
  void unlockCallAudioContext().then((ctx) => {
    if (!ctx || ctx.state !== 'running') return;
    playToneBurst([523.25], 0, 0.12, 0.08, 'sine');
    playToneBurst([659.25], 0.11, 0.14, 0.08, 'sine');
    playToneBurst([783.99], 0.22, 0.22, 0.09, 'sine');
  });
}

export function playCallEndedChime(): void {
  void unlockCallAudioContext().then((ctx) => {
    if (!ctx || ctx.state !== 'running') return;
    playToneBurst([587.33], 0, 0.12, 0.075, 'sine');
    playToneBurst([440], 0.13, 0.22, 0.075, 'sine');
  });
}

export async function playSpeakerTestTone(): Promise<boolean> {
  const ctx = await unlockCallAudioContext();
  if (!ctx || ctx.state !== 'running') return false;
  playToneBurst([523.25, 659.25], 0, 0.18, 0.09, 'triangle');
  playToneBurst([659.25, 783.99], 0.22, 0.24, 0.09, 'triangle');
  return true;
}

const nextPlayTimeByPeer = new Map<string, number>();

export function clearRemotePcmPeer(peerId: string): void {
  nextPlayTimeByPeer.delete(peerId);
}

export function clearAllRemotePcm(): void {
  nextPlayTimeByPeer.clear();
}

/**
 * Downsamples Float32 audio frames into 16kHz Int16 PCM Base64 for lightweight WebSocket voice relay.
 */
export function encodeFloat32ToPcm16Base64(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16000,
): string {
  const ratio = Math.max(1, inputSampleRate / targetSampleRate);
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const bytes = new Uint8Array(outLen * 2);
  const view = new DataView(bytes.buffer);

  for (let i = 0; i < outLen; i++) {
    const srcIdx = Math.min(input.length - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, input[srcIdx]));
    const int16 = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    view.setInt16(i * 2, Math.round(int16), true);
  }

  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Plays a relayed Int16 PCM Base64 voice frame smoothly using per-peer jitter buffer scheduling.
 */
export function playRemotePcmFrame(
  peerId: string,
  pcmB64: string,
  sampleRate: number,
  deafened: boolean,
): boolean {
  if (deafened) return false;
  const ctx = getSharedCallAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
    return false;
  }
  if (ctx.state !== 'running') return false;

  try {
    const binary = atob(pcmB64);
    const numSamples = Math.floor(binary.length / 2);
    if (numSamples <= 0) return false;

    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const view = new DataView(bytes.buffer);
    const audioBuffer = ctx.createBuffer(1, numSamples, sampleRate);
    const channelData = audioBuffer.getChannelData(0);
    for (let i = 0; i < numSamples; i++) {
      channelData[i] = view.getInt16(i * 2, true) / 32768;
    }

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    let startAt = nextPlayTimeByPeer.get(peerId) ?? now + 0.04;
    if (startAt < now - 0.05 || startAt > now + 0.6) {
      startAt = now + 0.04;
    }
    src.start(startAt);
    nextPlayTimeByPeer.set(peerId, startAt + audioBuffer.duration);
    return true;
  } catch {
    return false;
  }
}
