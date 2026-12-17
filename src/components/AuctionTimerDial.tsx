import React from 'react';

interface AuctionTimerDialProps {
  secondsLeft: number;
  totalSeconds: number;
  isLive: boolean;
  isPaused: boolean;
  hasActivePlayer: boolean;
  hasLeadingBid: boolean;
}

const TOTAL_TICKS = 36;
const CX = 100;
const CY = 100;
const PROGRESS_RADIUS = 74;
const PROGRESS_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RADIUS;

export const AuctionTimerDial: React.FC<AuctionTimerDialProps> = ({
  secondsLeft,
  totalSeconds,
  isLive,
  isPaused,
  hasActivePlayer,
  hasLeadingBid,
}) => {
  const safeTotal = Math.max(1, totalSeconds || 20);
  const displaySeconds = hasActivePlayer && isLive ? Math.max(0, secondsLeft) : safeTotal;
  const ratio = hasActivePlayer && isLive ? Math.max(0, Math.min(1, displaySeconds / safeTotal)) : 1;

  const isCritical = hasActivePlayer && isLive && displaySeconds > 0 && displaySeconds <= 3;
  const isWarning = hasActivePlayer && isLive && displaySeconds > 3 && displaySeconds <= 6;
  const isExpired = hasActivePlayer && isLive && displaySeconds <= 0.05;

  const accentColor = !hasActivePlayer
    ? '#52525B'
    : isPaused
      ? '#F59E0B'
      : isCritical || isExpired
        ? '#E11D2E'
        : isWarning
          ? '#F59E0B'
          : '#10B981';

  const phaseLabel = !hasActivePlayer
    ? 'Standby'
    : isPaused
      ? 'Paused'
      : isExpired
        ? hasLeadingBid
          ? 'Hammer Time'
          : 'Time Up'
        : isCritical
          ? 'Final Call'
          : isWarning
            ? 'Going Once'
            : 'Live Clock';

  const strokeDashoffset = PROGRESS_CIRCUMFERENCE * (1 - ratio);

  // Tip orb angle starts at -90deg (12 o'clock) and sweeps clockwise
  const tipAngleRad = (-90 + ratio * 360) * (Math.PI / 180);
  const tipX = CX + PROGRESS_RADIUS * Math.cos(tipAngleRad);
  const tipY = CY + PROGRESS_RADIUS * Math.sin(tipAngleRad);

  const activeTickCount = Math.round(ratio * TOTAL_TICKS);

  return (
    <div
      className="relative flex flex-col items-center justify-center rounded-xl bg-[#09090B]/95 border border-zinc-800 px-4 py-4 select-none"
      aria-label={`Auction countdown timer: ${displaySeconds.toFixed(1)} seconds remaining, ${phaseLabel}`}
    >
      {/* Subtle tactical corner brackets */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2 left-2 w-2.5 h-2.5 border-t border-l border-zinc-700"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2 right-2 w-2.5 h-2.5 border-t border-r border-zinc-700"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 left-2 w-2.5 h-2.5 border-b border-l border-zinc-700"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 right-2 w-2.5 h-2.5 border-b border-r border-zinc-700"
      />

      {/* Top label */}
      <div className="w-full flex items-center justify-between text-[11px] text-zinc-400 mb-1 px-1">
        <span className="font-medium">Bid Clock</span>
        <span
          className="font-mono font-semibold"
          style={{color: accentColor}}
        >
          {phaseLabel}
        </span>
      </div>

      {/* Custom SVG Broadcast Chronograph Dial */}
      <div className="relative w-40 h-40 sm:w-44 sm:h-44 flex items-center justify-center">
        <svg
          viewBox="0 0 200 200"
          className="w-full h-full overflow-visible"
          role="img"
          aria-hidden="true"
        >
          <defs>
            <filter id="genzTimerGlow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <radialGradient id="genzDialCore" cx="50%" cy="50%" r="55%">
              <stop offset="0%" stopColor={accentColor} stopOpacity={isCritical ? '0.16' : '0.07'} />
              <stop offset="70%" stopColor="#09090B" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#09090B" stopOpacity="1" />
            </radialGradient>
          </defs>

          {/* Outer Octagonal Tactical Frame */}
          <polygon
            points="62,6 138,6 194,62 194,138 138,194 62,194 6,138 6,62"
            fill="none"
            stroke="#27272A"
            strokeWidth="1.25"
          />

          {/* Inner Core Backdrop */}
          <circle cx={CX} cy={CY} r="62" fill="url(#genzDialCore)" stroke="#27272A" strokeWidth="1" />

          {/* Urgency Halo Ring during Final Call */}
          {isCritical && (
            <circle
              cx={CX}
              cy={CY}
              r="67"
              fill="none"
              stroke="#E11D2E"
              strokeOpacity="0.45"
              strokeWidth="1.5"
              strokeDasharray="6 6"
              className="motion-safe:animate-spin"
              style={{transformOrigin: '100px 100px', animationDuration: '6s'}}
            />
          )}

          {/* 36 Precision Radial Chronograph Ticks */}
          {Array.from({length: TOTAL_TICKS}).map((_, idx) => {
            const angleDeg = -90 + (idx / TOTAL_TICKS) * 360;
            const angleRad = (angleDeg * Math.PI) / 180;
            const isMajor = idx % 9 === 0;
            const rInner = isMajor ? 83 : 86;
            const rOuter = 92;
            const x1 = CX + rInner * Math.cos(angleRad);
            const y1 = CY + rInner * Math.sin(angleRad);
            const x2 = CX + rOuter * Math.cos(angleRad);
            const y2 = CY + rOuter * Math.sin(angleRad);
            const lit = idx < activeTickCount;

            return (
              <line
                key={idx}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={lit ? accentColor : '#27272A'}
                strokeWidth={isMajor ? 2.2 : 1.3}
                strokeOpacity={lit ? (isMajor ? 1 : 0.78) : 0.7}
                strokeLinecap="round"
              />
            );
          })}

          {/* Track Background Arc */}
          <circle
            cx={CX}
            cy={CY}
            r={PROGRESS_RADIUS}
            fill="none"
            stroke="#1F1F24"
            strokeWidth="7"
          />

          {/* Sweeping Progress Arc */}
          <circle
            cx={CX}
            cy={CY}
            r={PROGRESS_RADIUS}
            fill="none"
            stroke={accentColor}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={PROGRESS_CIRCUMFERENCE}
            strokeDashoffset={strokeDashoffset}
            transform={`rotate(-90 ${CX} ${CY})`}
            filter="url(#genzTimerGlow)"
            style={{transition: 'stroke-dashoffset 180ms linear, stroke 200ms ease'}}
          />

          {/* Orbiting Laser Beacon at Active Arc Tip */}
          {hasActivePlayer && isLive && ratio > 0.01 && (
            <g filter="url(#genzTimerGlow)">
              <circle cx={tipX} cy={tipY} r="5.5" fill="#09090B" stroke={accentColor} strokeWidth="2.5" />
              <circle cx={tipX} cy={tipY} r="2.2" fill="#FFFFFF" />
            </g>
          )}
        </svg>

        {/* Centered Tabular Time Readout */}
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span
            className={`font-mono text-3xl sm:text-[34px] font-bold tabular-nums leading-none tracking-tight ${
              isCritical ? 'text-[#E11D2E]' : isWarning ? 'text-amber-400' : 'text-white'
            }`}
          >
            {displaySeconds.toFixed(1)}
            <span className="text-sm font-medium text-zinc-400 ml-0.5">s</span>
          </span>
          <span className="mt-1.5 font-mono text-[10px] text-zinc-400 tabular-nums">
            {Math.round(ratio * 100)}% · {safeTotal}s max
          </span>
        </div>
      </div>

      {/* Bottom Linear Segmented Progress Strip */}
      <div className="w-full mt-2 space-y-1 px-1">
        <div className="grid grid-cols-10 gap-1">
          {Array.from({length: 10}).map((_, i) => {
            const threshold = (i + 1) / 10;
            const filled = ratio >= threshold - 0.05 && ratio > 0;
            return (
              <div
                key={i}
                className="h-1 rounded-xs transition-colors duration-150"
                style={{
                  backgroundColor: filled ? accentColor : '#27272A',
                  opacity: filled ? 1 : 0.6,
                }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};
