import React, {useEffect, useRef, useState} from 'react';
import {
  Check,
  Music,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {previewOutcomeAnnouncement} from '../lib/bidAnnouncer';
import {
  encodeAudioFileToDataUrl,
  OUTCOME_SOUND_PRESET_OPTIONS,
  stopOutcomeSound,
} from '../lib/outcomeSoundEngine';
import {updateTournamentSettings} from '../services/auctionService';
import type {OutcomeSoundPreset, Tournament} from '../types/auction';

interface OutcomeSoundStudioModalProps {
  isOpen: boolean;
  tournament: Tournament;
  onClose: () => void;
  onPreviewCelebration: (outcome: 'sold' | 'unsold') => void;
}

export function OutcomeSoundStudioModal({
  isOpen,
  tournament,
  onClose,
  onPreviewCelebration,
}: OutcomeSoundStudioModalProps) {
  const [soldSoundUrl, setSoldSoundUrl] = useState('');
  const [soldSoundName, setSoldSoundName] = useState('');
  const [soldSoundPreset, setSoldSoundPreset] = useState<OutcomeSoundPreset>('stadium_fanfare');

  const [unsoldSoundUrl, setUnsoldSoundUrl] = useState('');
  const [unsoldSoundName, setUnsoldSoundName] = useState('');
  const [unsoldSoundPreset, setUnsoldSoundPreset] = useState<OutcomeSoundPreset>('low_buzzer');

  const [volumePct, setVolumePct] = useState(85);
  const [speakVerdict, setSpeakVerdict] = useState(true);

  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<'sold' | 'unsold' | null>(null);
  const [statusMsg, setStatusMsg] = useState<{type: 'ok' | 'err'; text: string} | null>(null);

  const soldFileRef = useRef<HTMLInputElement | null>(null);
  const unsoldFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSoldSoundUrl(tournament.soldSoundUrl || '');
    setSoldSoundName(tournament.soldSoundName || '');
    setSoldSoundPreset(tournament.soldSoundPreset || 'stadium_fanfare');

    setUnsoldSoundUrl(tournament.unsoldSoundUrl || '');
    setUnsoldSoundName(tournament.unsoldSoundName || '');
    setUnsoldSoundPreset(tournament.unsoldSoundPreset || 'low_buzzer');

    setVolumePct(
      typeof tournament.outcomeSoundVolume === 'number' &&
        Number.isFinite(tournament.outcomeSoundVolume)
        ? tournament.outcomeSoundVolume
        : 85,
    );
    setSpeakVerdict(tournament.speakOutcomeAnnouncement !== false);
    setStatusMsg(null);
  }, [isOpen, tournament]);

  if (!isOpen) return null;

  const draftSoundConfig = {
    soldSoundUrl: soldSoundUrl.trim(),
    soldSoundPreset,
    unsoldSoundUrl: unsoldSoundUrl.trim(),
    unsoldSoundPreset,
    outcomeSoundVolume: volumePct,
    speakOutcomeAnnouncement: speakVerdict,
  };

  async function handleUploadClip(slot: 'sold' | 'unsold', file: File | null) {
    if (!file) return;
    setUploadingSlot(slot);
    setStatusMsg(null);
    try {
      const encoded = await encodeAudioFileToDataUrl(file);
      if (slot === 'sold') {
        setSoldSoundUrl(encoded.dataUrl);
        setSoldSoundName(encoded.fileName);
      } else {
        setUnsoldSoundUrl(encoded.dataUrl);
        setUnsoldSoundName(encoded.fileName);
      }
      setStatusMsg({
        type: 'ok',
        text: `Loaded "${encoded.fileName}" for ${slot.toUpperCase()} announcement. Click Save Sound Settings to publish live.`,
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load audio file.',
      });
    } finally {
      setUploadingSlot(null);
    }
  }

  function handleClearCustomClip(slot: 'sold' | 'unsold') {
    stopOutcomeSound();
    if (slot === 'sold') {
      setSoldSoundUrl('');
      setSoldSoundName('');
    } else {
      setUnsoldSoundUrl('');
      setUnsoldSoundName('');
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      await updateTournamentSettings(tournament.id, {
        soldSoundUrl: soldSoundUrl.trim(),
        soldSoundName: soldSoundName.trim(),
        soldSoundPreset,
        unsoldSoundUrl: unsoldSoundUrl.trim(),
        unsoldSoundName: unsoldSoundName.trim(),
        unsoldSoundPreset,
        outcomeSoundVolume: volumePct,
        speakOutcomeAnnouncement: speakVerdict,
      });
      setStatusMsg({
        type: 'ok',
        text: 'Custom Sold & Unsold announcement sounds saved for all viewers.',
      });
    } catch (err) {
      setStatusMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save sound configuration.',
      });
    } finally {
      setSaving(false);
    }
  }

  function handleTestSound(outcome: 'sold' | 'unsold') {
    previewOutcomeAnnouncement(outcome, draftSoundConfig);
  }

  function handleTestGraphicAndSound(outcome: 'sold' | 'unsold') {
    previewOutcomeAnnouncement(outcome, draftSoundConfig);
    onClose();
    onPreviewCelebration(outcome);
  }

  const isDataUrl = (val: string) => val.startsWith('data:audio/');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Sold and Unsold Sound & Celebration Studio"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-zinc-800 bg-[#121216] shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800 bg-[#121216]/95 backdrop-blur">
          <div className="flex items-center gap-2.5 min-w-0">
            <Volume2 className="w-5 h-5 text-[#E11D2E] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-white truncate">
                Sold &amp; Unsold Sound &amp; Celebration Studio
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                Customize audio clips, stinger presets, and preview celebration graphics for{' '}
                {tournament.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopOutcomeSound();
              onClose();
            }}
            aria-label="Close sound studio"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSaveSettings(e)} className="p-5 space-y-5">
          {/* Master Volume & Voice Verdict */}
          <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label
                htmlFor="outcome-volume-slider"
                className="text-xs font-semibold text-zinc-200 flex items-center gap-2"
              >
                <Music className="w-4 h-4 text-emerald-400" />
                Announcement Stinger Volume
              </label>
              <span className="font-mono text-xs font-bold text-white tabular-nums">
                {volumePct}%
              </span>
            </div>
            <input
              id="outcome-volume-slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={volumePct}
              onChange={(e) => setVolumePct(Number(e.target.value))}
              className="w-full accent-[#E11D2E] cursor-pointer"
            />
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={speakVerdict}
                onChange={(e) => setSpeakVerdict(e.target.checked)}
                className="accent-[#E11D2E]"
              />
              Also speak voice announcement (&ldquo;Sold! Player to Team...&rdquo; / &ldquo;Unsold!&rdquo;) after sound stinger
            </label>
          </div>

          {/* Two Side-by-Side Outcome Sound Slots */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* SOLD Announcement Sound */}
            <div className="rounded-xl bg-[#09090B] border border-emerald-500/35 p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-400">
                    SOLD Sound
                  </div>
                  <p className="text-[11px] text-zinc-400">
                    Plays when a player is sold to a squad
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleTestSound('sold')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Test
                </button>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="sold-preset-select"
                  className="block text-[11px] font-medium text-zinc-400"
                >
                  Built-In Sound Effect (Fallback / Default)
                </label>
                <select
                  id="sold-preset-select"
                  value={soldSoundPreset}
                  onChange={(e) => setSoldSoundPreset(e.target.value as OutcomeSoundPreset)}
                  className="w-full px-3 py-2 rounded-lg bg-[#121216] border border-zinc-800 focus:border-emerald-500 text-xs text-white outline-none"
                >
                  {OUTCOME_SOUND_PRESET_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-zinc-400">
                  Custom Sold Sound File (MP3 / WAV / OGG / M4A, max 270 KB)
                </label>
                <input
                  ref={soldFileRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.ogg,.m4a,.webm"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    e.target.value = '';
                    void handleUploadClip('sold', file);
                  }}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingSlot === 'sold'}
                    onClick={() => soldFileRef.current?.click()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-emerald-400" />
                    {uploadingSlot === 'sold' ? 'Encoding...' : 'Upload Audio File'}
                  </button>
                  {soldSoundUrl && (
                    <button
                      type="button"
                      onClick={() => handleClearCustomClip('sold')}
                      title="Remove custom Sold audio"
                      aria-label="Remove custom Sold audio"
                      className="p-2 rounded-lg bg-zinc-900 hover:bg-red-950/60 border border-zinc-700 text-zinc-400 hover:text-red-300 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {soldSoundUrl && isDataUrl(soldSoundUrl) && (
                  <div className="text-[11px] text-emerald-300 font-mono truncate">
                    Uploaded clip: {soldSoundName || 'Custom Sold Audio'}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="sold-url-input"
                  className="block text-[11px] font-medium text-zinc-400"
                >
                  Or Paste Direct HTTPS Audio Link
                </label>
                <input
                  id="sold-url-input"
                  type="url"
                  value={isDataUrl(soldSoundUrl) ? '' : soldSoundUrl}
                  onChange={(e) => {
                    setSoldSoundUrl(e.target.value);
                    setSoldSoundName('');
                  }}
                  placeholder="https://example.com/sold-fanfare.mp3"
                  className="w-full px-3 py-2 rounded-lg bg-[#121216] border border-zinc-800 focus:border-emerald-500 text-xs text-white font-mono outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => handleTestGraphicAndSound('sold')}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/35 text-xs font-semibold text-emerald-200 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Preview Sold Graphic + Sound
              </button>
            </div>

            {/* UNSOLD Announcement Sound */}
            <div className="rounded-xl bg-[#09090B] border border-amber-500/35 p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-mono font-bold uppercase tracking-wider text-amber-400">
                    UNSOLD Sound
                  </div>
                  <p className="text-[11px] text-zinc-400">
                    Plays when a player goes unsold
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleTestSound('unsold')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Test
                </button>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="unsold-preset-select"
                  className="block text-[11px] font-medium text-zinc-400"
                >
                  Built-In Sound Effect (Fallback / Default)
                </label>
                <select
                  id="unsold-preset-select"
                  value={unsoldSoundPreset}
                  onChange={(e) => setUnsoldSoundPreset(e.target.value as OutcomeSoundPreset)}
                  className="w-full px-3 py-2 rounded-lg bg-[#121216] border border-zinc-800 focus:border-amber-500 text-xs text-white outline-none"
                >
                  {OUTCOME_SOUND_PRESET_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-zinc-400">
                  Custom Unsold Sound File (MP3 / WAV / OGG / M4A, max 270 KB)
                </label>
                <input
                  ref={unsoldFileRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.ogg,.m4a,.webm"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    e.target.value = '';
                    void handleUploadClip('unsold', file);
                  }}
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingSlot === 'unsold'}
                    onClick={() => unsoldFileRef.current?.click()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-amber-400" />
                    {uploadingSlot === 'unsold' ? 'Encoding...' : 'Upload Audio File'}
                  </button>
                  {unsoldSoundUrl && (
                    <button
                      type="button"
                      onClick={() => handleClearCustomClip('unsold')}
                      title="Remove custom Unsold audio"
                      aria-label="Remove custom Unsold audio"
                      className="p-2 rounded-lg bg-zinc-900 hover:bg-red-950/60 border border-zinc-700 text-zinc-400 hover:text-red-300 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {unsoldSoundUrl && isDataUrl(unsoldSoundUrl) && (
                  <div className="text-[11px] text-amber-300 font-mono truncate">
                    Uploaded clip: {unsoldSoundName || 'Custom Unsold Audio'}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="unsold-url-input"
                  className="block text-[11px] font-medium text-zinc-400"
                >
                  Or Paste Direct HTTPS Audio Link
                </label>
                <input
                  id="unsold-url-input"
                  type="url"
                  value={isDataUrl(unsoldSoundUrl) ? '' : unsoldSoundUrl}
                  onChange={(e) => {
                    setUnsoldSoundUrl(e.target.value);
                    setUnsoldSoundName('');
                  }}
                  placeholder="https://example.com/unsold-buzzer.mp3"
                  className="w-full px-3 py-2 rounded-lg bg-[#121216] border border-zinc-800 focus:border-amber-500 text-xs text-white font-mono outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => handleTestGraphicAndSound('unsold')}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-xs font-semibold text-amber-200 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Preview Unsold Graphic + Sound
              </button>
            </div>
          </div>

          {statusMsg && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs border ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-950/50 border-emerald-700/70 text-emerald-200'
                  : 'bg-red-950/50 border-red-800/70 text-red-200'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-zinc-800">
            <button
              type="button"
              onClick={() => {
                stopOutcomeSound();
                onClose();
              }}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 transition-colors cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={saving || Boolean(uploadingSlot)}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Sound Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
