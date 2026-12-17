import React, {useEffect, useState} from 'react';
import {RotateCcw, Shield, Sparkles, X} from 'lucide-react';
import {
  formatRating,
  getPlayerMonogram,
  hasPlayerDivision,
  hasPlayerRating,
} from '../lib/media';
import type {DraftHistoryRecord, Player, Team} from '../types/auction';

const ATHLETE_ONE_IMG = '/src/assets/images/athlete_spotlight_one_1797325991028.jpg';
const ATHLETE_TWO_IMG = '/src/assets/images/athlete_spotlight_two_1797325991721.jpg';
const TROPHY_IMG = '/src/assets/images/trophy_crest_emblem_1797325992230.jpg';

function getPlayerPortrait(key: Player['avatarKey']): string | null {
  if (key === 'one') return ATHLETE_ONE_IMG;
  if (key === 'two') return ATHLETE_TWO_IMG;
  if (key === 'crest') return TROPHY_IMG;
  return null;
}

export interface PickCelebrationPayload {
  key: string;
  record: DraftHistoryRecord;
  player: Player | null;
  team: Team | null;
  isPreview?: boolean;
}

interface PickOutcomeCelebrationOverlayProps {
  celebration: PickCelebrationPayload | null;
  tournamentName?: string;
  onDismiss: () => void;
}

const AUTO_DISMISS_MS = 5400;

interface ConfettiSpec {
  id: number;
  leftPct: number;
  widthPx: number;
  heightPx: number;
  delayMs: number;
  durMs: number;
  driftPx: number;
  spinDeg: number;
  useTeamColor: boolean;
}

const CONFETTI_SPECS: ConfettiSpec[] = Array.from({length: 20}, (_, idx) => ({
  id: idx,
  leftPct: (idx * 5.1 + 3) % 96,
  widthPx: idx % 3 === 0 ? 11 : 7,
  heightPx: idx % 2 === 0 ? 16 : 9,
  delayMs: (idx % 6) * 110,
  durMs: 2600 + (idx % 5) * 320,
  driftPx: ((idx % 2 === 0 ? 1 : -1) * (18 + (idx % 4) * 14)),
  spinDeg: (idx % 2 === 0 ? 1 : -1) * (240 + (idx % 4) * 90),
  useTeamColor: idx % 3 !== 2,
}));

export function PickOutcomeCelebrationOverlay({
  celebration,
  tournamentName,
  onDismiss,
}: PickOutcomeCelebrationOverlayProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [teamLogoFailed, setTeamLogoFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
    setTeamLogoFailed(false);
  }, [celebration?.key]);

  useEffect(() => {
    if (!celebration) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, AUTO_DISMISS_MS);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [celebration, onDismiss]);

  if (!celebration) return null;

  const {record, player, team, isPreview} = celebration;
  const isSold = record.outcome === 'sold';
  const teamAccent = team?.accentColor || '#10B981';
  const primaryColor = isSold ? teamAccent : '#F59E0B';
  const playerPhoto = player ? player.photoUrl || getPlayerPortrait(player.avatarKey) : null;
  const basePrice = player?.basePrice ?? record.basePrice ?? 0;
  const finalPrice = record.finalPrice ?? 0;
  const multiplierPct =
    isSold && basePrice > 0 && finalPrice > basePrice
      ? Math.round(((finalPrice - basePrice) / basePrice) * 100)
      : 0;
  const hasDiv = player ? hasPlayerDivision(player.division) : false;
  const hasRtg = player ? hasPlayerRating(player.rating) : false;

  return (
    <div
      key={celebration.key}
      role="dialog"
      aria-modal="true"
      aria-label={isSold ? `Sold celebration for ${record.playerName}` : `Unsold verdict for ${record.playerName}`}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-md overflow-hidden"
      onClick={onDismiss}
    >
      {/* Dynamic Radial Broadcast Spotlight */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: isSold
            ? `radial-gradient(circle at 50% 44%, ${teamAccent}33 0%, rgba(16,185,129,0.14) 28%, rgba(9,9,11,0.92) 72%)`
            : 'radial-gradient(circle at 50% 44%, rgba(245,158,11,0.22) 0%, rgba(24,24,27,0.85) 38%, rgba(9,9,11,0.95) 74%)',
        }}
        aria-hidden="true"
      />

      {/* Geometric SVG Celebration Rays (SOLD) or Architectural Grid Framing (UNSOLD) */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none opacity-35"
        viewBox="0 0 1200 700"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="genzCelebrationBeam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={primaryColor} stopOpacity="0.55" />
            <stop offset="100%" stopColor={primaryColor} stopOpacity="0" />
          </linearGradient>
        </defs>
        {isSold ? (
          <g>
            <polygon points="600,340 120,0 320,0" fill="url(#genzCelebrationBeam)" />
            <polygon points="600,340 500,0 700,0" fill="url(#genzCelebrationBeam)" />
            <polygon points="600,340 880,0 1080,0" fill="url(#genzCelebrationBeam)" />
            <polygon points="600,340 0,210 0,380" fill="url(#genzCelebrationBeam)" opacity="0.45" />
            <polygon points="600,340 1200,210 1200,380" fill="url(#genzCelebrationBeam)" opacity="0.45" />
            <circle cx="600" cy="350" r="245" fill="none" stroke={primaryColor} strokeWidth="1.5" strokeDasharray="8 10" opacity="0.45" />
            <circle cx="600" cy="350" r="325" fill="none" stroke="#FFFFFF" strokeWidth="1" strokeDasharray="4 14" opacity="0.18" />
          </g>
        ) : (
          <g>
            <line x1="80" y1="90" x2="1120" y2="90" stroke="#F59E0B" strokeWidth="1" opacity="0.25" />
            <line x1="80" y1="610" x2="1120" y2="610" stroke="#F59E0B" strokeWidth="1" opacity="0.25" />
            <polygon points="600,350 220,0 300,0" fill="url(#genzCelebrationBeam)" opacity="0.35" />
            <polygon points="600,350 900,0 980,0" fill="url(#genzCelebrationBeam)" opacity="0.35" />
          </g>
        )}
      </svg>

      {/* GPU-Composited Celebration Confetti Shower for SOLD */}
      {isSold && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
          {CONFETTI_SPECS.map((piece) => (
            <span
              key={piece.id}
              className="genz-confetti-piece absolute top-0 rounded-[2px]"
              style={
                {
                  left: `${piece.leftPct}%`,
                  width: `${piece.widthPx}px`,
                  height: `${piece.heightPx}px`,
                  backgroundColor: piece.useTeamColor
                    ? piece.id % 2 === 0
                      ? teamAccent
                      : '#10B981'
                    : '#FBBF24',
                  '--confetti-delay': `${piece.delayMs}ms`,
                  '--confetti-dur': `${piece.durMs}ms`,
                  '--confetti-drift': `${piece.driftPx}px`,
                  '--confetti-spin': `${piece.spinDeg}deg`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* Main Broadcast Stage Graphic Card */}
      <div
        className="genz-celebrate-card relative w-full max-w-3xl rounded-2xl border bg-[#0d0d12]/95 overflow-hidden shadow-2xl"
        style={{
          borderColor: isSold ? `${teamAccent}88` : 'rgba(245, 158, 11, 0.5)',
          ['--celebrate-duration' as string]: `${AUTO_DISMISS_MS}ms`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Accent Framing Bar */}
        <div
          className="h-1.5 w-full"
          style={{
            background: isSold
              ? `linear-gradient(90deg, ${teamAccent}, #10B981, #FBBF24)`
              : 'linear-gradient(90deg, #F59E0B, #71717A, #F59E0B)',
          }}
        />

        {/* Top Broadcast Header Strip */}
        <div className="px-5 sm:px-7 py-3.5 border-b border-zinc-800/90 flex items-center justify-between gap-4 bg-[#121216]/90">
          <div className="flex items-center gap-2.5 min-w-0">
            {isSold ? (
              <Sparkles className="w-4 h-4 shrink-0" style={{color: teamAccent}} />
            ) : (
              <RotateCcw className="w-4 h-4 shrink-0 text-amber-400" />
            )}
            <span className="font-display text-xs sm:text-sm font-semibold tracking-wider uppercase text-zinc-200 truncate">
              {tournamentName || 'GENERATION Z ESPORTS AUCTION'}
            </span>
            {isPreview && (
              <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400 shrink-0">
                Preview
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className="font-mono text-xs text-zinc-400 tabular-nums">
              PICK #{record.pickNumber}
            </span>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close celebration overlay"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Core Visual Stage Body */}
        <div className="p-5 sm:p-7 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          {/* Player Portrait Artwork Column */}
          <div className="md:col-span-5 flex justify-center">
            <div
              className="relative aspect-[3/4] w-full max-w-[230px] rounded-xl overflow-hidden border-2 bg-[#16161b]"
              style={{borderColor: isSold ? `${teamAccent}99` : 'rgba(245, 158, 11, 0.55)'}}
            >
              {playerPhoto && !imgFailed ? (
                <img
                  src={playerPhoto}
                  alt={record.playerName}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className={`w-full h-full object-cover ${isSold ? '' : 'grayscale-[35%]'}`}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-zinc-900 to-[#09090B] p-4">
                  <span
                    className="font-display text-6xl font-bold"
                    style={{color: primaryColor}}
                  >
                    {getPlayerMonogram(record.playerName, player?.ign || '', 3)}
                  </span>
                  {hasRtg && player && (
                    <span className="mt-2 font-mono text-xs text-zinc-400 tabular-nums">
                      Rating {formatRating(player.rating)}
                    </span>
                  )}
                </div>
              )}

              {/* Corner Broadcast Brackets */}
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none"
                viewBox="0 0 200 266"
                aria-hidden="true"
              >
                <polyline points="10,28 10,10 28,10" fill="none" stroke={primaryColor} strokeWidth="2.5" />
                <polyline points="172,10 190,10 190,28" fill="none" stroke={primaryColor} strokeWidth="2.5" />
                <polyline points="10,238 10,256 28,256" fill="none" stroke={primaryColor} strokeWidth="2.5" />
                <polyline points="172,256 190,256 190,238" fill="none" stroke={primaryColor} strokeWidth="2.5" />
              </svg>

              {/* Portrait Bottom Metadata */}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent p-3.5">
                <div className="flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    {player?.ign && (
                      <div
                        className="font-mono text-xs font-semibold truncate"
                        style={{color: primaryColor}}
                      >
                        {player.ign}
                      </div>
                    )}
                    <div className="text-xs text-zinc-200 font-medium truncate">
                      {player?.role || 'Player'}
                      {hasDiv && player ? ` · Div ${player.division}` : ''}
                    </div>
                  </div>
                  {hasRtg && player && (
                    <div className="text-right shrink-0">
                      <div className="text-[9px] font-mono uppercase tracking-wider text-zinc-400">
                        RTG
                      </div>
                      <div className="font-mono text-lg font-bold text-white tabular-nums leading-none">
                        {formatRating(player.rating)}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Outcome Stamp + Destination Squad / Price Graphic Column */}
          <div className="md:col-span-7 space-y-5 min-w-0">
            {/* Custom Vector Stamp Graphic + Headline */}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div
                  className="font-mono text-xs font-semibold uppercase tracking-widest"
                  style={{color: isSold ? '#34D399' : '#FBBF24'}}
                >
                  {isSold ? 'Hammer Dropped · Official Acquisition' : 'Hammer Passed · Unsold Lot'}
                </div>
                <h2 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight break-words">
                  {record.playerName}
                </h2>
              </div>

              {/* Custom SVG Gavel Verdict Stamp */}
              <div className="genz-stamp-slam shrink-0">
                {isSold ? (
                  <svg
                    width="136"
                    height="56"
                    viewBox="0 0 136 56"
                    role="img"
                    aria-label="SOLD stamp"
                  >
                    <rect
                      x="3"
                      y="3"
                      width="130"
                      height="50"
                      rx="8"
                      fill="rgba(16,185,129,0.16)"
                      stroke="#10B981"
                      strokeWidth="2.5"
                    />
                    <rect
                      x="8"
                      y="8"
                      width="120"
                      height="40"
                      rx="5"
                      fill="none"
                      stroke="#34D399"
                      strokeWidth="1"
                      strokeDasharray="4 3"
                      opacity="0.7"
                    />
                    <text
                      x="68"
                      y="37"
                      textAnchor="middle"
                      fill="#ECFDF5"
                      fontFamily="Oswald, sans-serif"
                      fontWeight="700"
                      fontSize="26"
                      letterSpacing="5"
                    >
                      SOLD
                    </text>
                  </svg>
                ) : (
                  <svg
                    width="148"
                    height="56"
                    viewBox="0 0 148 56"
                    role="img"
                    aria-label="UNSOLD stamp"
                  >
                    <rect
                      x="3"
                      y="3"
                      width="142"
                      height="50"
                      rx="8"
                      fill="rgba(245,158,11,0.14)"
                      stroke="#F59E0B"
                      strokeWidth="2.5"
                    />
                    <rect
                      x="8"
                      y="8"
                      width="132"
                      height="40"
                      rx="5"
                      fill="none"
                      stroke="#FBBF24"
                      strokeWidth="1"
                      strokeDasharray="4 3"
                      opacity="0.65"
                    />
                    <text
                      x="74"
                      y="37"
                      textAnchor="middle"
                      fill="#FEF3C7"
                      fontFamily="Oswald, sans-serif"
                      fontWeight="700"
                      fontSize="24"
                      letterSpacing="4"
                    >
                      UNSOLD
                    </text>
                  </svg>
                )}
              </div>
            </div>

            {/* SOLD Destination Squad & Price Readout OR UNSOLD Queue Card */}
            {isSold ? (
              <div className="space-y-4">
                {/* Winning Squad Card */}
                <div className="rounded-xl bg-[#121218] border border-zinc-800 p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {team?.logoUrl && !teamLogoFailed ? (
                      <img
                        src={team.logoUrl}
                        alt={record.teamName || team.name}
                        referrerPolicy="no-referrer"
                        onError={() => setTeamLogoFailed(true)}
                        className="w-14 h-14 rounded-xl object-cover border-2 shrink-0 bg-[#09090B]"
                        style={{borderColor: teamAccent}}
                      />
                    ) : (
                      <div
                        className="w-14 h-14 rounded-xl border-2 flex items-center justify-center shrink-0 bg-[#09090B] font-display text-lg font-bold text-white"
                        style={{borderColor: teamAccent}}
                      >
                        {team?.shortCode || (record.teamName || 'TM').slice(0, 3).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                        Acquired By Squad
                      </div>
                      <div className="font-display text-xl sm:text-2xl font-bold text-white truncate">
                        {record.teamName || team?.name || 'Winning Team'}
                      </div>
                      {team && (
                        <div className="text-xs text-zinc-400 truncate">
                          Captain: <span className="text-zinc-200 font-medium">{team.captainName}</span>
                          <span className="mx-1.5 text-zinc-600" aria-hidden="true">·</span>
                          <span className="font-mono">{team.shortCode}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Winning Price Display */}
                <div className="rounded-xl bg-[#121218] border border-zinc-800 p-4 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Final Winning Bid
                    </div>
                    <div
                      className="font-mono text-3xl sm:text-4xl font-bold tabular-nums tracking-tight"
                      style={{color: '#34D399'}}
                    >
                      {finalPrice.toLocaleString()}{' '}
                      <span className="text-base font-medium text-zinc-400">vc</span>
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs space-y-0.5 tabular-nums">
                    {basePrice > 0 && (
                      <div className="text-zinc-400">
                        Base {basePrice.toLocaleString()} vc
                      </div>
                    )}
                    {multiplierPct > 0 && (
                      <div className="text-emerald-400 font-semibold">
                        +{multiplierPct}% over base
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl bg-[#121218] border border-amber-500/30 p-4 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/40 flex items-center justify-center shrink-0">
                    <Shield className="w-6 h-6 text-amber-400" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="text-sm font-semibold text-amber-200">
                      No Qualifying Bid Received
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      {record.playerName} moves to the Unsold pool and can be brought back by Super
                      Admins for a fresh re-bid round at any time.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-[#121218] border border-zinc-800 p-4 flex items-center justify-between gap-3 font-mono text-xs tabular-nums">
                  <span className="text-zinc-400">Opening Base Valuation</span>
                  <span className="text-lg font-bold text-amber-300">
                    {basePrice > 0 ? `${basePrice.toLocaleString()} vc` : 'Open Base'}
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-zinc-500">
                Click anywhere or press Esc to continue
              </span>
              <button
                type="button"
                onClick={onDismiss}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-white transition-colors cursor-pointer"
              >
                Continue Stage
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Auto-Dismiss Progress Bar */}
        <div className="h-1 w-full bg-zinc-900 overflow-hidden">
          <div
            className="genz-progress-bar h-full w-full"
            style={{backgroundColor: primaryColor}}
          />
        </div>
      </div>
    </div>
  );
}
