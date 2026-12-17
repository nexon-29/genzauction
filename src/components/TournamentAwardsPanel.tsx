import React, {useEffect, useMemo, useState} from 'react';
import {Check, Edit3, RotateCcw, Search, Trophy} from 'lucide-react';
import {
  calculatePerformanceMetrics,
  computeTournamentAwards,
  type CaptainPerformanceRow,
  type FinalistCaptainStatus,
  type PlayerPerformanceRow,
} from '../lib/awardsCalculator';
import {formatGoalDifference} from '../lib/fixturesGenerator';
import {getPlayerMonogram} from '../lib/media';
import {
  batchUpdatePlayerMatchStats,
  updatePlayerMatchStats,
} from '../services/auctionService';
import type {Player, Team, Tournament, TournamentFixture} from '../types/auction';

interface TournamentAwardsPanelProps {
  tournament: Tournament;
  teams: Team[];
  players: Player[];
  fixtures?: TournamentFixture[];
  isAdmin: boolean;
}

type AwardBoardTab = 'overall' | 'pott' | 'best_captain' | 'dark_horse' | 'golden_boot';

interface StatsDraft {
  matchWins: string;
  matchDraws: string;
  matchLosses: string;
  goals: string;
  assists: string;
  mvpAwards: string;
  matchScoreTotal: string;
}

const PlayerOfTournamentTrophySvg: React.FC = () => (
  <svg
    viewBox="0 0 64 64"
    className="w-12 h-12 shrink-0"
    fill="none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="pottGold" x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FDE68A" />
        <stop offset="50%" stopColor="#F59E0B" />
        <stop offset="100%" stopColor="#B45309" />
      </linearGradient>
    </defs>
    <rect x="4" y="4" width="56" height="56" rx="12" fill="#18181B" stroke="#F59E0B" strokeOpacity="0.35" />
    <path
      d="M21 16H43V26C43 32.6274 38.0751 38 32 38C25.9249 38 21 32.6274 21 26V16Z"
      fill="url(#pottGold)"
    />
    <path
      d="M21 19H15C15 24.5 17.5 28.5 21.5 29.5M43 19H49C49 24.5 46.5 28.5 42.5 29.5"
      stroke="#FBBF24"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
    <path d="M32 38V45" stroke="#F59E0B" strokeWidth="3.5" strokeLinecap="round" />
    <path d="M23 49H41L39 45H25L23 49Z" fill="url(#pottGold)" />
    <path
      d="M32 21L33.7 24.5L37.5 25L34.7 27.6L35.4 31.4L32 29.6L28.6 31.4L29.3 27.6L26.5 25L30.3 24.5L32 21Z"
      fill="#18181B"
    />
  </svg>
);

const DarkHorseEmblemSvg: React.FC = () => (
  <svg
    viewBox="0 0 64 64"
    className="w-12 h-12 shrink-0"
    fill="none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="darkHorseGrad" x1="12" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#6EE7B7" />
        <stop offset="55%" stopColor="#10B981" />
        <stop offset="100%" stopColor="#047857" />
      </linearGradient>
    </defs>
    <rect x="4" y="4" width="56" height="56" rx="12" fill="#18181B" stroke="#10B981" strokeOpacity="0.35" />
    <path
      d="M32 12L47 18V31C47 41.5 40.5 48.8 32 52C23.5 48.8 17 41.5 17 31V18L32 12Z"
      fill="#09090B"
      stroke="url(#darkHorseGrad)"
      strokeWidth="2.5"
    />
    <path
      d="M34 19L24 33H32L29.5 45L40 30H32L34 19Z"
      fill="url(#darkHorseGrad)"
    />
  </svg>
);

const GoldenBootTrophySvg: React.FC = () => (
  <svg
    viewBox="0 0 64 64"
    className="w-12 h-12 shrink-0"
    fill="none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="bootGold" x1="14" y1="18" x2="52" y2="48" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FEF08A" />
        <stop offset="50%" stopColor="#EAB308" />
        <stop offset="100%" stopColor="#E11D2E" />
      </linearGradient>
    </defs>
    <rect x="4" y="4" width="56" height="56" rx="12" fill="#18181B" stroke="#E11D2E" strokeOpacity="0.4" />
    <path
      d="M17 20H28L30 29C33.5 31.5 40 32.5 47 34C49 34.4 50 36 50 38V41H16V22C16 20.9 16.4 20 17 20Z"
      fill="url(#bootGold)"
    />
    <path
      d="M18 44V47M25 44V47M33 44V47M41 44V47M47 44V47"
      stroke="#FDE047"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
    <path d="M15 41H51" stroke="#FEF08A" strokeWidth="2" strokeLinecap="round" />
    <path d="M29 25L33 26.5M30.5 28.5L35 29.8" stroke="#18181B" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

const BestCaptainEmblemSvg: React.FC = () => (
  <svg
    viewBox="0 0 64 64"
    className="w-12 h-12 shrink-0"
    fill="none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="captainSkyGrad" x1="12" y1="10" x2="52" y2="54" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#BAE6FD" />
        <stop offset="50%" stopColor="#38BDF8" />
        <stop offset="100%" stopColor="#0284C7" />
      </linearGradient>
    </defs>
    <rect x="4" y="4" width="56" height="56" rx="12" fill="#18181B" stroke="#38BDF8" strokeOpacity="0.4" />
    <path
      d="M32 11L47 17.5V31.5C47 42 40.5 49 32 52.5C23.5 49 17 42 17 31.5V17.5L32 11Z"
      fill="#09090B"
      stroke="url(#captainSkyGrad)"
      strokeWidth="2.5"
    />
    <path
      d="M32 19.5L34.7 25L40.8 25.9L36.4 30.1L37.4 36.2L32 33.3L26.6 36.2L27.6 30.1L23.2 25.9L29.3 25L32 19.5Z"
      fill="url(#captainSkyGrad)"
    />
    <path d="M23 41H41" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
  </svg>
);

function getFinalistStatusLabel(status: FinalistCaptainStatus): string {
  if (status === 'champion') return 'Grand Final Champion';
  if (status === 'runner_up') return 'Grand Final Runner-Up';
  if (status === 'grand_finalist') return 'Grand Finalist';
  if (status === 'top2_contender') return 'Top 2 Finalist Contender';
  return 'League Contender';
}

const WdlGraphicBar: React.FC<{wins: number; draws: number; losses: number}> = ({
  wins,
  draws,
  losses,
}) => {
  const total = wins + draws + losses;
  if (total === 0) {
    return (
      <div className="space-y-1 min-w-[96px]">
        <div className="h-2 w-full rounded-full bg-zinc-800/90 overflow-hidden" />
        <div className="font-mono text-[11px] tabular-nums text-zinc-500">0W · 0D · 0L</div>
      </div>
    );
  }
  const wPct = (wins / total) * 100;
  const dPct = (draws / total) * 100;
  const lPct = (losses / total) * 100;

  return (
    <div className="space-y-1 min-w-[104px]">
      <div
        className="h-2 w-full rounded-full bg-zinc-900 overflow-hidden flex"
        aria-label={`${wins} wins, ${draws} draws, ${losses} losses`}
      >
        {wPct > 0 && <div className="h-full bg-emerald-500" style={{width: `${wPct}%`}} />}
        {dPct > 0 && <div className="h-full bg-amber-400" style={{width: `${dPct}%`}} />}
        {lPct > 0 && <div className="h-full bg-[#E11D2E]" style={{width: `${lPct}%`}} />}
      </div>
      <div className="font-mono text-[11px] tabular-nums text-zinc-400">
        <span className="text-emerald-400">{wins}W</span>
        <span className="text-zinc-600"> · </span>
        <span className="text-amber-300">{draws}D</span>
        <span className="text-zinc-600"> · </span>
        <span className="text-red-400">{losses}L</span>
      </div>
    </div>
  );
};

export const TournamentAwardsPanel: React.FC<TournamentAwardsPanelProps> = ({
  tournament,
  teams,
  players,
  fixtures = [],
  isAdmin,
}) => {
  const [boardTab, setBoardTab] = useState<AwardBoardTab>('overall');
  const [captainScope, setCaptainScope] = useState<'finalists' | 'all'>('finalists');
  const [searchQuery, setSearchQuery] = useState('');
  const [bulkEditMode, setBulkEditMode] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, StatsDraft>>({});
  const [busyId, setBusyId] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const awards = useMemo(
    () => computeTournamentAwards(players, teams, fixtures),
    [players, teams, fixtures],
  );

  useEffect(() => {
    if (!bulkEditMode) return;
    const next: Record<string, StatsDraft> = {};
    for (const p of players) {
      next[p.id] = {
        matchWins: String(p.matchWins ?? 0),
        matchDraws: String(p.matchDraws ?? 0),
        matchLosses: String(p.matchLosses ?? 0),
        goals: String(p.goals ?? 0),
        assists: String(p.assists ?? 0),
        mvpAwards: String(p.mvpAwards ?? 0),
        matchScoreTotal: String(p.matchScoreTotal ?? 0),
      };
    }
    setDrafts(next);
  }, [bulkEditMode, players]);

  const activeRows = useMemo(() => {
    const base =
      boardTab === 'pott'
        ? awards.playerOfTournamentRace
        : boardTab === 'dark_horse'
          ? awards.darkHorseRace
          : boardTab === 'golden_boot'
            ? awards.goldenBootRace
            : awards.allPerformanceRows;

    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (r) =>
        r.player.name.toLowerCase().includes(q) ||
        r.player.ign.toLowerCase().includes(q) ||
        (r.team?.name.toLowerCase().includes(q) ?? false),
    );
  }, [awards, boardTab, searchQuery]);

  const activeCaptainRows = useMemo<CaptainPerformanceRow[]>(() => {
    const base =
      captainScope === 'finalists' ? awards.bestCaptainRace : awards.allCaptainRows;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (c) =>
        c.captainName.toLowerCase().includes(q) ||
        c.team.name.toLowerCase().includes(q) ||
        c.team.shortCode.toLowerCase().includes(q),
    );
  }, [awards, captainScope, searchQuery]);

  const getPrimaryMetric = (row: PlayerPerformanceRow): number => {
    if (boardTab === 'golden_boot') return row.goals;
    if (boardTab === 'dark_horse') return row.darkHorseScore;
    return row.performancePoints;
  };

  const chartRows = useMemo(() => activeRows.slice(0, 6), [activeRows]);
  const maxChartMetric = useMemo(() => {
    const maxVal = chartRows.reduce((m, r) => Math.max(m, getPrimaryMetric(r)), 0);
    return maxVal > 0 ? maxVal : 1;
  }, [chartRows, boardTab]);

  const maxRowMetric = useMemo(() => {
    const maxVal = activeRows.reduce((m, r) => Math.max(m, getPrimaryMetric(r)), 0);
    return maxVal > 0 ? maxVal : 1;
  }, [activeRows, boardTab]);

  const maxCaptainScore = useMemo(() => {
    const maxVal = activeCaptainRows.reduce((m, r) => Math.max(m, r.captainPerformanceScore), 0);
    return maxVal > 0 ? maxVal : 1;
  }, [activeCaptainRows]);

  const adjustSingleStat = async (
    row: PlayerPerformanceRow,
    field: 'matchWins' | 'matchDraws' | 'matchLosses' | 'goals' | 'assists' | 'mvpAwards',
    delta: number,
  ) => {
    setErrorMsg('');
    setBusyId(row.player.id);
    try {
      await updatePlayerMatchStats(tournament.id, {
        playerId: row.player.id,
        matchWins: field === 'matchWins' ? Math.max(0, row.wins + delta) : row.wins,
        matchDraws: field === 'matchDraws' ? Math.max(0, row.draws + delta) : row.draws,
        matchLosses: field === 'matchLosses' ? Math.max(0, row.losses + delta) : row.losses,
        goals: field === 'goals' ? Math.max(0, row.goals + delta) : row.goals,
        assists: field === 'assists' ? Math.max(0, row.assists + delta) : row.assists,
        mvpAwards: field === 'mvpAwards' ? Math.max(0, row.mvpAwards + delta) : row.mvpAwards,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update player performance.');
    } finally {
      setBusyId('');
    }
  };

  const handleBulkSave = async () => {
    setErrorMsg('');
    setFeedback('');
    setBulkSaving(true);
    try {
      const updates = players.map((p) => {
        const d = drafts[p.id];
        return {
          playerId: p.id,
          matchWins: Math.max(0, Math.round(Number(d?.matchWins ?? p.matchWins ?? 0) || 0)),
          matchDraws: Math.max(0, Math.round(Number(d?.matchDraws ?? p.matchDraws ?? 0) || 0)),
          matchLosses: Math.max(0, Math.round(Number(d?.matchLosses ?? p.matchLosses ?? 0) || 0)),
          goals: Math.max(0, Math.round(Number(d?.goals ?? p.goals ?? 0) || 0)),
          assists: Math.max(0, Math.round(Number(d?.assists ?? p.assists ?? 0) || 0)),
          mvpAwards: Math.max(0, Math.round(Number(d?.mvpAwards ?? p.mvpAwards ?? 0) || 0)),
          matchScoreTotal: Math.max(
            0,
            Math.round(Number(d?.matchScoreTotal ?? p.matchScoreTotal ?? 0) || 0),
          ),
        };
      });
      await batchUpdatePlayerMatchStats(tournament.id, updates);
      setBulkEditMode(false);
      setFeedback('Updated matchday Wins, Draws, Losses, Goals, Match Scores, and Award Points for all players.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save player stats.');
    } finally {
      setBulkSaving(false);
    }
  };

  const handleResetAllStats = async () => {
    if (players.length === 0) return;
    setErrorMsg('');
    setFeedback('');
    setBulkSaving(true);
    try {
      await batchUpdatePlayerMatchStats(
        tournament.id,
        players.map((p) => ({
          playerId: p.id,
          matchWins: 0,
          matchDraws: 0,
          matchLosses: 0,
          goals: 0,
          assists: 0,
          mvpAwards: 0,
          startsCount: 0,
          subsCount: 0,
          matchScoreTotal: 0,
        })),
      );
      setBulkEditMode(false);
      setFeedback('Reset all player tournament performance stats to 0.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset player stats.');
    } finally {
      setBulkSaving(false);
    }
  };

  const updateDraftField = (playerId: string, field: keyof StatsDraft, value: string) => {
    setDrafts((prev) => ({
      ...prev,
      [playerId]: {
        matchWins: prev[playerId]?.matchWins ?? '0',
        matchDraws: prev[playerId]?.matchDraws ?? '0',
        matchLosses: prev[playerId]?.matchLosses ?? '0',
        goals: prev[playerId]?.goals ?? '0',
        assists: prev[playerId]?.assists ?? '0',
        mvpAwards: prev[playerId]?.mvpAwards ?? '0',
        matchScoreTotal: prev[playerId]?.matchScoreTotal ?? '0',
        [field]: value,
      },
    }));
  };

  const pott = awards.leaders.playerOfTournament;
  const darkHorse = awards.leaders.darkHorse;
  const goldenBoot = awards.leaders.goldenBoot;
  const bestCaptain = awards.leaders.bestCaptain;

  const pottRunnerUp = awards.playerOfTournamentRace[1] || null;
  const darkHorseRunnerUp = awards.darkHorseRace[1] || null;
  const goldenBootRunnerUp = awards.goldenBootRace[1] || null;
  const bestCaptainRunnerUp = awards.bestCaptainRace[1] || null;

  const boardMeta =
    boardTab === 'pott'
      ? {
          title: 'Player of the Tournament Points Table',
          subtitle: `Restricted strictly to players from the Top 4 Teams (${awards.top4Teams.map((t, i) => `#${i + 1} ${t.shortCode}`).join(' · ') || 'No teams yet'})`,
          metricLabel: 'Perf Pts',
          barColor: 'bg-amber-400',
        }
      : boardTab === 'best_captain'
        ? {
            title: 'Best Captain · Finalist Performance & Growth Rate',
            subtitle:
              awards.finalistSource === 'grand_final'
                ? `Official Grand Finalists (${awards.finalistTeams.map((t) => `${t.captainName || t.shortCode} · ${t.shortCode}`).join(' vs ')})`
                : `Top 2 Finalist Contenders (${awards.finalistTeams.map((t, i) => `#${i + 1} ${t.captainName || t.shortCode} · ${t.shortCode}`).join(' vs ') || 'No teams yet'})`,
            metricLabel: 'Captain Pts',
            barColor: 'bg-sky-400',
          }
        : boardTab === 'dark_horse'
          ? {
              title: 'Dark Horse Award Points Table',
              subtitle:
                awards.lowMoneyThreshold > 0
                  ? `Eligible: Players sold at low auction price (≤ ${awards.lowMoneyThreshold.toLocaleString()} credits · median/bottom half) ranked by Value Impact Score`
                  : 'Sold players at low auction prices will appear here once auctioned',
              metricLabel: 'Value Score',
              barColor: 'bg-emerald-400',
            }
          : boardTab === 'golden_boot'
            ? {
                title: 'Golden Boot Points Table',
                subtitle: 'Top goal scorers across the entire tournament ranked by Goals & Goals/Match',
                metricLabel: 'Goals',
                barColor: 'bg-[#E11D2E]',
              }
            : {
                title: 'Overall Player Growth & Performance Points Table',
                subtitle:
                  'Counts every match Win (+10 pts / +3 growth), Draw (+4 pts / +1 growth), Loss (-3 pts / -1 growth), Goal (+5), Assist (+3), and MVP (+8)',
                metricLabel: 'Perf Pts',
                barColor: 'bg-[#E11D2E]',
              };

  return (
    <div className="space-y-6">
      {/* 4-Column Official Tournament Awards Showcase */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {/* Card 1: Player of the Tournament */}
        <div
          onClick={() => setBoardTab('pott')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setBoardTab('pott');
          }}
          className={`bg-[#121216] border rounded-xl p-5 space-y-4 text-left transition-colors cursor-pointer ${
            boardTab === 'pott'
              ? 'border-amber-500/70'
              : 'border-zinc-800 hover:border-zinc-700'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-[11px] font-mono text-amber-400 font-semibold">
                TOP 4 TEAMS ONLY
              </div>
              <h2 className="font-display text-lg font-bold text-white leading-tight">
                Player of the Tournament
              </h2>
              <p className="text-xs text-zinc-400">
                Best overall performer from the Top 4 league teams
              </p>
            </div>
            <PlayerOfTournamentTrophySvg />
          </div>

          {pott ? (
            <div className="space-y-3 pt-2 border-t border-zinc-800/80">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {pott.player.photoUrl ? (
                    <img
                      src={pott.player.photoUrl}
                      alt={pott.player.name}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-lg object-cover border border-amber-500/40 shrink-0 bg-zinc-900"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-lg border border-amber-500/40 bg-zinc-900 flex items-center justify-center font-mono text-xs font-bold text-amber-300 shrink-0">
                      {getPlayerMonogram(pott.player.name, pott.player.ign, 2)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{pott.player.name}</div>
                    <div className="text-xs text-zinc-400 truncate">
                      {pott.team ? `#${pott.teamRank} ${pott.team.name}` : 'Top 4 Squad'}
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="text-xl font-bold text-amber-400">{pott.performancePoints}</div>
                  <div className="text-[11px] text-zinc-500">Perf Pts</div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-400">
                  <span>
                    {pott.wins}W-{pott.draws}D-{pott.losses}L · {pott.goals}G · {pott.assists}A
                  </span>
                  <span>
                    {pottRunnerUp && pottRunnerUp.performancePoints > 0
                      ? `+${pott.performancePoints - pottRunnerUp.performancePoints} ahead of #2`
                      : 'Current #1'}
                  </span>
                </div>
                <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-all"
                    style={{width: '100%'}}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="pt-3 border-t border-zinc-800/80 text-xs text-zinc-500">
              Record match Wins, Draws, Losses &amp; Goals for Top 4 team players to reveal the
              leader.
            </div>
          )}
        </div>

        {/* Card 2: Dark Horse Award */}
        <div
          onClick={() => setBoardTab('dark_horse')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setBoardTab('dark_horse');
          }}
          className={`bg-[#121216] border rounded-xl p-5 space-y-4 text-left transition-colors cursor-pointer ${
            boardTab === 'dark_horse'
              ? 'border-emerald-500/70'
              : 'border-zinc-800 hover:border-zinc-700'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-[11px] font-mono text-emerald-400 font-semibold">
                {awards.lowMoneyThreshold > 0
                  ? `LOW BUY ≤ ${awards.lowMoneyThreshold.toLocaleString()} CR`
                  : 'LOW-PRICE BREAKOUT'}
              </div>
              <h2 className="font-display text-lg font-bold text-white leading-tight">
                Dark Horse Award
              </h2>
              <p className="text-xs text-zinc-400">
                Low auction price signing delivering standout impact
              </p>
            </div>
            <DarkHorseEmblemSvg />
          </div>

          {darkHorse ? (
            <div className="space-y-3 pt-2 border-t border-zinc-800/80">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {darkHorse.player.photoUrl ? (
                    <img
                      src={darkHorse.player.photoUrl}
                      alt={darkHorse.player.name}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-lg object-cover border border-emerald-500/40 shrink-0 bg-zinc-900"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-lg border border-emerald-500/40 bg-zinc-900 flex items-center justify-center font-mono text-xs font-bold text-emerald-300 shrink-0">
                      {getPlayerMonogram(darkHorse.player.name, darkHorse.player.ign, 2)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">
                      {darkHorse.player.name}
                    </div>
                    <div className="text-xs text-zinc-400 truncate">
                      Bought for{' '}
                      <span className="font-mono text-emerald-300">
                        {darkHorse.player.soldPrice.toLocaleString()}
                      </span>{' '}
                      · {darkHorse.team?.shortCode || 'Sold'}
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="text-xl font-bold text-emerald-400">
                    {darkHorse.darkHorseScore.toFixed(1)}
                  </div>
                  <div className="text-[11px] text-zinc-500">Value Index</div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-400">
                  <span>
                    {darkHorse.performancePoints} Perf Pts · {darkHorse.wins}W-{darkHorse.draws}D-
                    {darkHorse.losses}L
                  </span>
                  <span>
                    {darkHorseRunnerUp && darkHorseRunnerUp.darkHorseScore > 0
                      ? `+${(darkHorse.darkHorseScore - darkHorseRunnerUp.darkHorseScore).toFixed(1)} lead`
                      : 'Best Value'}
                  </span>
                </div>
                <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all"
                    style={{width: '100%'}}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="pt-3 border-t border-zinc-800/80 text-xs text-zinc-500">
              Low-cost sold players with match performance stats will compete here automatically.
            </div>
          )}
        </div>

        {/* Card 3: Golden Boot Award */}
        <div
          onClick={() => setBoardTab('golden_boot')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setBoardTab('golden_boot');
          }}
          className={`bg-[#121216] border rounded-xl p-5 space-y-4 text-left transition-colors cursor-pointer ${
            boardTab === 'golden_boot'
              ? 'border-[#E11D2E]/80'
              : 'border-zinc-800 hover:border-zinc-700'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-[11px] font-mono text-[#E11D2E] font-semibold">
                TOP GOAL SCORER
              </div>
              <h2 className="font-display text-lg font-bold text-white leading-tight">
                Golden Boot Award
              </h2>
              <p className="text-xs text-zinc-400">
                Highest tournament goal tally across all matches
              </p>
            </div>
            <GoldenBootTrophySvg />
          </div>

          {goldenBoot ? (
            <div className="space-y-3 pt-2 border-t border-zinc-800/80">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {goldenBoot.player.photoUrl ? (
                    <img
                      src={goldenBoot.player.photoUrl}
                      alt={goldenBoot.player.name}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-lg object-cover border border-[#E11D2E]/50 shrink-0 bg-zinc-900"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-lg border border-[#E11D2E]/50 bg-zinc-900 flex items-center justify-center font-mono text-xs font-bold text-[#E11D2E] shrink-0">
                      {getPlayerMonogram(goldenBoot.player.name, goldenBoot.player.ign, 2)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">
                      {goldenBoot.player.name}
                    </div>
                    <div className="text-xs text-zinc-400 truncate">
                      {goldenBoot.team ? goldenBoot.team.name : 'Tournament Player'}
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="text-xl font-bold text-[#E11D2E]">{goldenBoot.goals}</div>
                  <div className="text-[11px] text-zinc-500">Goals</div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-400">
                  <span>
                    {goldenBoot.goalsPerMatch.toFixed(2)} G/Match · {goldenBoot.assists} Ast
                  </span>
                  <span>
                    {goldenBootRunnerUp && goldenBootRunnerUp.goals > 0
                      ? goldenBoot.goals > goldenBootRunnerUp.goals
                        ? `+${goldenBoot.goals - goldenBootRunnerUp.goals} goals clear`
                        : 'Tied at top'
                      : 'Top Scorer'}
                  </span>
                </div>
                <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#E11D2E] transition-all"
                    style={{width: '100%'}}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="pt-3 border-t border-zinc-800/80 text-xs text-zinc-500">
              Add player goal counts per match to light up the Golden Boot leaderboard.
            </div>
          )}
        </div>

        {/* Card 4: Best Captain Award (Finalist Teams Only) */}
        <div
          onClick={() => setBoardTab('best_captain')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setBoardTab('best_captain');
          }}
          className={`bg-[#121216] border rounded-xl p-5 space-y-4 text-left transition-colors cursor-pointer ${
            boardTab === 'best_captain'
              ? 'border-sky-400/80'
              : 'border-zinc-800 hover:border-zinc-700'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-[11px] font-mono text-sky-400 font-semibold">
                FINALIST CAPTAINS ONLY
              </div>
              <h2 className="font-display text-lg font-bold text-white leading-tight">
                Best Captain Award
              </h2>
              <p className="text-xs text-zinc-400">
                Leadership, match growth rate &amp; squad ROI among finalists
              </p>
            </div>
            <BestCaptainEmblemSvg />
          </div>

          {bestCaptain ? (
            <div className="space-y-3 pt-2 border-t border-zinc-800/80">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {bestCaptain.team.captainPhotoUrl ? (
                    <img
                      src={bestCaptain.team.captainPhotoUrl}
                      alt={bestCaptain.captainName}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-lg object-cover border-2 bg-zinc-900 shrink-0"
                      style={{borderColor: bestCaptain.team.accentColor || '#38BDF8'}}
                    />
                  ) : bestCaptain.team.logoUrl ? (
                    <img
                      src={bestCaptain.team.logoUrl}
                      alt={bestCaptain.team.name}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-lg object-cover border-2 bg-zinc-900 shrink-0"
                      style={{borderColor: bestCaptain.team.accentColor || '#38BDF8'}}
                    />
                  ) : (
                    <div
                      className="w-11 h-11 rounded-lg border border-sky-400/40 bg-zinc-900 flex items-center justify-center font-mono text-xs font-bold text-sky-300 shrink-0"
                      style={{borderColor: bestCaptain.team.accentColor || undefined}}
                    >
                      {bestCaptain.team.shortCode.slice(0, 3).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white break-words leading-snug">
                      {bestCaptain.captainName}
                    </div>
                    <div className="text-xs text-zinc-400 flex items-center gap-1.5 truncate">
                      {bestCaptain.team.logoUrl && bestCaptain.team.captainPhotoUrl && (
                        <img
                          src={bestCaptain.team.logoUrl}
                          alt={bestCaptain.team.name}
                          referrerPolicy="no-referrer"
                          className="w-3.5 h-3.5 rounded-xs object-cover shrink-0"
                        />
                      )}
                      <span className="truncate">
                        {bestCaptain.team.name} · {getFinalistStatusLabel(bestCaptain.finalistStatus)}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div className="text-xl font-bold text-sky-400">
                    {bestCaptain.captainPerformanceScore}
                  </div>
                  <div className="text-[11px] text-zinc-500">Captain Pts</div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-400">
                  <span>
                    {bestCaptain.growthRatePct}% Growth · {bestCaptain.wins}W-{bestCaptain.draws}D-
                    {bestCaptain.losses}L
                  </span>
                  <span>
                    {bestCaptainRunnerUp && bestCaptainRunnerUp.captainPerformanceScore > 0
                      ? `+${bestCaptain.captainPerformanceScore - bestCaptainRunnerUp.captainPerformanceScore} vs Finalist #2`
                      : 'Top Finalist'}
                  </span>
                </div>
                <div className="h-2 w-full bg-zinc-900 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-sky-400 transition-all"
                    style={{width: '100%'}}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="pt-3 border-t border-zinc-800/80 text-xs text-zinc-500">
              Record team standings, knockout finals, or squad stats to score finalist captains.
            </div>
          )}
        </div>
      </div>

      {/* Race Switcher + Search + Admin Bulk Edit Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#121216] border border-zinc-800 rounded-lg self-start"
          role="tablist"
          aria-label="Award Race Tables"
        >
          {(
            [
              {id: 'overall', label: 'Overall Growth Table'},
              {id: 'pott', label: 'Player of Tournament (Top 4)'},
              {id: 'best_captain', label: 'Best Captain (Finalists)'},
              {id: 'dark_horse', label: 'Dark Horse Race'},
              {id: 'golden_boot', label: 'Golden Boot Race'},
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={boardTab === tab.id}
              onClick={() => setBoardTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                boardTab === tab.id
                  ? 'bg-[#E11D2E] text-white font-semibold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder={
                boardTab === 'best_captain' ? 'Search captain or team...' : 'Search player or team...'
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-[#121216] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-white placeholder:text-zinc-500 outline-none w-52"
            />
          </div>

          {boardTab === 'best_captain' && (
            <div className="inline-flex items-center gap-1 p-1 bg-[#121216] border border-zinc-800 rounded-lg">
              <button
                type="button"
                onClick={() => setCaptainScope('finalists')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  captainScope === 'finalists'
                    ? 'bg-sky-500 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Finalists ({awards.bestCaptainRace.length})
              </button>
              <button
                type="button"
                onClick={() => setCaptainScope('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                  captainScope === 'all'
                    ? 'bg-sky-500 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                All Captains ({awards.allCaptainRows.length})
              </button>
            </div>
          )}

          {isAdmin && players.length > 0 && boardTab !== 'best_captain' && (
            <>
              {!bulkEditMode ? (
                <button
                  type="button"
                  onClick={() => setBulkEditMode(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Update Player Match Stats
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={bulkSaving}
                    onClick={() => void handleBulkSave()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {bulkSaving ? 'Saving...' : 'Save All Stats'}
                  </button>
                  <button
                    type="button"
                    disabled={bulkSaving}
                    onClick={() => void handleResetAllStats()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-300 bg-red-950/40 hover:bg-red-950/70 border border-red-900/60 rounded-lg whitespace-nowrap disabled:opacity-50"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset All
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkEditMode(false)}
                    className="px-3 py-1.5 text-xs text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800 rounded-lg whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg bg-emerald-950/40 border border-emerald-900/70 px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            className="text-emerald-300 hover:text-white text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg bg-red-950/50 border border-red-900/70 px-4 py-2.5 text-xs text-red-200 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-red-300 hover:text-white text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Conditional View: Best Captain Finalists Inspector vs Player Performance Leaderboard */}
      {boardTab === 'best_captain' ? (
        <div className="space-y-6">
          {/* Finalist Captains Deep Performance & Growth Rate Comparison */}
          <div className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-semibold text-white">
                  Finalist Captains · Complete Performance &amp; Growth Check
                </h3>
                <p className="text-xs text-zinc-400">
                  {awards.finalistSource === 'grand_final'
                    ? 'Verified directly from the Knockout Grand Final matchup'
                    : 'Tracking current Top 2 standings finalists until Grand Final bracket is locked'}
                </p>
              </div>
              <div className="text-xs font-mono text-sky-400 tabular-nums">
                {awards.bestCaptainRace.length} Finalist{' '}
                {awards.bestCaptainRace.length === 1 ? 'Captain' : 'Captains'}
              </div>
            </div>

            {awards.bestCaptainRace.length === 0 ? (
              <div className="py-10 px-6 text-center text-sm text-zinc-500">
                Register at least 2 teams in this tournament to compare Finalist Captains.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-zinc-800">
                {awards.bestCaptainRace.map((cap, idx) => {
                  const isLeading = idx === 0 && cap.captainPerformanceScore > 0;
                  return (
                    <div key={cap.team.id} className="p-6 space-y-5">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          {cap.team.captainPhotoUrl ? (
                            <img
                              src={cap.team.captainPhotoUrl}
                              alt={cap.captainName}
                              referrerPolicy="no-referrer"
                              className="w-12 h-12 rounded-xl object-cover border-2 bg-[#09090B] shrink-0"
                              style={{borderColor: cap.team.accentColor || '#38BDF8'}}
                            />
                          ) : cap.team.logoUrl ? (
                            <img
                              src={cap.team.logoUrl}
                              alt={cap.team.name}
                              referrerPolicy="no-referrer"
                              className="w-12 h-12 rounded-xl object-cover border-2 bg-[#09090B] shrink-0"
                              style={{borderColor: cap.team.accentColor || '#38BDF8'}}
                            />
                          ) : (
                            <div
                              className="w-12 h-12 rounded-xl border-2 bg-[#09090B] flex items-center justify-center font-mono text-sm font-bold text-white shrink-0"
                              style={{borderColor: cap.team.accentColor || '#38BDF8'}}
                            >
                              {cap.team.shortCode.slice(0, 3).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-mono text-sky-400 truncate">
                              #{idx + 1} Finalist Rank · {getFinalistStatusLabel(cap.finalistStatus)}
                              {isLeading ? ' · Current Best Captain' : ''}
                            </div>
                            <h4 className="font-display text-xl font-bold text-white break-words leading-tight">
                              {cap.captainName}
                            </h4>
                            <div className="text-xs text-zinc-400 flex items-center gap-1.5 truncate">
                              {cap.team.logoUrl && cap.team.captainPhotoUrl && (
                                <img
                                  src={cap.team.logoUrl}
                                  alt={cap.team.name}
                                  referrerPolicy="no-referrer"
                                  className="w-4 h-4 rounded-xs object-cover shrink-0"
                                />
                              )}
                              <span className="truncate">
                                {cap.team.name} · League Pos #{cap.teamRank}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="text-2xl font-bold text-sky-400">
                            {cap.captainPerformanceScore}
                          </div>
                          <div className="text-[11px] text-zinc-500">Captain Score</div>
                        </div>
                      </div>

                      {/* Core Team Performance & Growth Metrics (clean hairline grid, no nested cards) */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-4 gap-x-3 pt-4 border-t border-zinc-800/80">
                        <div>
                          <div className="text-[11px] text-zinc-500">Growth Rate</div>
                          <div className="font-mono text-base font-bold tabular-nums text-emerald-400">
                            {cap.growthRatePct}%
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                            Net {cap.netMomentumPct > 0 ? `+${cap.netMomentumPct}%` : `${cap.netMomentumPct}%`}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-zinc-500">Match Growth</div>
                          <div
                            className={`font-mono text-base font-bold tabular-nums ${
                              cap.matchGrowthPoints > 0
                                ? 'text-emerald-400'
                                : cap.matchGrowthPoints < 0
                                  ? 'text-red-400'
                                  : 'text-zinc-300'
                            }`}
                          >
                            {cap.matchGrowthPoints > 0
                              ? `+${cap.matchGrowthPoints}`
                              : cap.matchGrowthPoints}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                            {cap.pointsPerMatch} pts/match
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-zinc-500">Win Rate</div>
                          <div className="font-mono text-base font-bold tabular-nums text-white">
                            {cap.winRate}%
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                            {cap.wins}W · {cap.draws}D · {cap.losses}L
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-zinc-500">Points &amp; GD</div>
                          <div className="font-mono text-base font-bold tabular-nums text-white">
                            {cap.points} pts
                          </div>
                          <div
                            className={`text-[11px] font-mono tabular-nums ${
                              cap.goalDiff > 0
                                ? 'text-emerald-400'
                                : cap.goalDiff < 0
                                  ? 'text-red-400'
                                  : 'text-zinc-400'
                            }`}
                          >
                            GF {cap.goalsFor} / GA {cap.goalsAgainst} (GD{' '}
                            {formatGoalDifference(cap.goalDiff)})
                          </div>
                        </div>
                      </div>

                      <WdlGraphicBar wins={cap.wins} draws={cap.draws} losses={cap.losses} />

                      {/* Draft Strategy, Squad Growth & Knockout Output */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 gap-x-3 pt-4 border-t border-zinc-800/80 text-xs">
                        <div>
                          <div className="text-[11px] text-zinc-500">Squad Drafted</div>
                          <div className="font-mono font-semibold tabular-nums text-white">
                            {cap.squadSize} Players
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                            {cap.knockoutWins} KO Wins
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-zinc-500">Squad Output</div>
                          <div className="font-mono font-semibold tabular-nums text-white">
                            {cap.squadGoals}G · {cap.squadAssists}A · {cap.squadMvps} MVP
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                            {cap.squadPerformancePoints} Total Perf
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-zinc-500">Squad Avg Growth</div>
                          <div className="font-mono font-semibold tabular-nums text-sky-300">
                            {cap.avgSquadPerfPoints} avg pts
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                            {cap.avgSquadWinRate}% avg win rate
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-zinc-500">Budget Efficiency</div>
                          <div className="font-mono font-semibold tabular-nums text-amber-300">
                            {cap.budgetUsedPct}% spent
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-zinc-400">
                            {cap.pointsPer1kSpent} pts / 1k cr
                          </div>
                        </div>
                      </div>

                      {cap.squadRows.length > 0 && (
                        <div className="pt-3 border-t border-zinc-800/80 text-xs text-zinc-400">
                          Top Squad Performers:{' '}
                          <span className="text-zinc-200">
                            {cap.squadRows
                              .slice(0, 4)
                              .map(
                                (r) =>
                                  `${r.player.name} (${r.performancePoints} pts · ${r.goals}G)`,
                              )
                              .join(' · ')}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Full Captains Performance & Growth Rate Table */}
          <div className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-sky-400" />
                <h3 className="font-display text-lg font-semibold text-white">
                  {captainScope === 'finalists'
                    ? 'Finalist Captains Performance & Growth Standings'
                    : 'All Team Captains Performance & Growth Comparison'}
                </h3>
              </div>
              <div className="text-xs text-zinc-400 font-mono tabular-nums">
                {activeCaptainRows.length} {activeCaptainRows.length === 1 ? 'Captain' : 'Captains'}
              </div>
            </div>

            {activeCaptainRows.length === 0 ? (
              <div className="py-12 px-6 text-center text-sm text-zinc-500">
                No captains match your search filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-[#0d0d11]">
                      <th className="py-3 px-4 font-medium w-12">Pos</th>
                      <th className="py-3 px-4 font-medium">Captain / Team</th>
                      <th className="py-3 px-3 font-medium">W / D / L Record</th>
                      <th className="py-3 px-3 font-medium text-right">Pts (PPM)</th>
                      <th className="py-3 px-3 font-medium text-right">GD</th>
                      <th className="py-3 px-3 font-medium text-right">Squad Output</th>
                      <th className="py-3 px-3 font-medium text-right">Growth Rate</th>
                      <th className="py-3 px-3 font-medium text-right">Growth</th>
                      <th className="py-3 px-4 font-medium text-right">Captain Pts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 text-sm">
                    {activeCaptainRows.map((cap, idx) => {
                      const barPct =
                        cap.captainPerformanceScore > 0
                          ? Math.min(
                              100,
                              Math.max(
                                6,
                                Math.round((cap.captainPerformanceScore / maxCaptainScore) * 100),
                              ),
                            )
                          : 0;
                      return (
                        <tr
                          key={cap.team.id}
                          className={`transition-colors ${
                            idx === 0 && cap.captainPerformanceScore > 0
                              ? 'bg-sky-500/[0.05]'
                              : 'hover:bg-zinc-900/50'
                          }`}
                        >
                          <td className="py-3 px-4 font-mono font-bold tabular-nums text-zinc-300">
                            {String(idx + 1).padStart(2, '0')}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {cap.team.captainPhotoUrl ? (
                                <img
                                  src={cap.team.captainPhotoUrl}
                                  alt={cap.captainName}
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-full object-cover border shrink-0 bg-[#09090B]"
                                  style={{borderColor: cap.team.accentColor || '#38BDF8'}}
                                />
                              ) : cap.team.logoUrl ? (
                                <img
                                  src={cap.team.logoUrl}
                                  alt={cap.team.name}
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-md object-cover border shrink-0 bg-[#09090B]"
                                  style={{borderColor: cap.team.accentColor || '#38BDF8'}}
                                />
                              ) : (
                                <span
                                  className="w-2 h-7 rounded-sm shrink-0"
                                  style={{backgroundColor: cap.team.accentColor || '#38BDF8'}}
                                />
                              )}
                              <div className="min-w-0">
                                <div className="font-semibold text-white break-words leading-snug">
                                  {cap.captainName}
                                </div>
                                <div className="text-xs text-zinc-400 flex items-center gap-1.5 truncate">
                                  {cap.team.logoUrl && cap.team.captainPhotoUrl && (
                                    <img
                                      src={cap.team.logoUrl}
                                      alt={cap.team.name}
                                      referrerPolicy="no-referrer"
                                      className="w-3.5 h-3.5 rounded-xs object-cover shrink-0"
                                    />
                                  )}
                                  <span className="truncate">
                                    {cap.team.name} ({cap.team.shortCode}) · #{cap.teamRank}
                                    {cap.isFinalist && (
                                      <span className="text-sky-400">
                                        {' '}
                                        · {getFinalistStatusLabel(cap.finalistStatus)}
                                      </span>
                                    )}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <WdlGraphicBar wins={cap.wins} draws={cap.draws} losses={cap.losses} />
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-zinc-200">
                            <span className="font-bold text-white">{cap.points}</span>{' '}
                            <span className="text-zinc-500">({cap.pointsPerMatch})</span>
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-mono text-xs font-semibold tabular-nums ${
                              cap.goalDiff > 0
                                ? 'text-emerald-400'
                                : cap.goalDiff < 0
                                  ? 'text-red-400'
                                  : 'text-zinc-400'
                            }`}
                          >
                            {formatGoalDifference(cap.goalDiff)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-zinc-300">
                            {cap.squadGoals}G · {cap.squadAssists}A · {cap.squadMvps}M
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-xs font-bold tabular-nums text-emerald-400">
                            {cap.growthRatePct}%
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-mono text-xs font-bold tabular-nums ${
                              cap.matchGrowthPoints > 0
                                ? 'text-emerald-400'
                                : cap.matchGrowthPoints < 0
                                  ? 'text-red-400'
                                  : 'text-zinc-500'
                            }`}
                          >
                            {cap.matchGrowthPoints > 0
                              ? `+${cap.matchGrowthPoints}`
                              : cap.matchGrowthPoints}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex flex-col items-end gap-1 min-w-[78px]">
                              <span className="font-mono text-sm font-bold tabular-nums text-white">
                                {cap.captainPerformanceScore}
                              </span>
                              <div className="w-16 h-1.5 bg-zinc-900 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-sky-400"
                                  style={{width: `${barPct}%`}}
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="px-6 py-3 bg-[#09090B] border-t border-zinc-800/80 text-[11px] text-zinc-500 font-mono">
              Best Captain Formula: (Team W × 12) + (D × 4) - (L × 3) + GD Factor + Squad Avg
              Growth + MVP Leadership + Knockout Finalist Bonus · Growth Rate = Points / Max
              Possible Points
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Graphical Top-6 Leaderboard Bar Chart */}
          {chartRows.length > 0 && (
            <div className="bg-[#121216] border border-zinc-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    Top Contenders Graphic · {boardMeta.title}
                  </h3>
                  <p className="text-xs text-zinc-400">{boardMeta.subtitle}</p>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-mono text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
                    Win
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-amber-400 inline-block" />
                    Draw
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#E11D2E] inline-block" />
                    Loss
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                {chartRows.map((row, idx) => {
                  const metric = getPrimaryMetric(row);
                  const pct = metric > 0 ? Math.max(6, Math.round((metric / maxChartMetric) * 100)) : 0;
                  return (
                    <div
                      key={row.player.id}
                      className="grid grid-cols-1 sm:grid-cols-[220px_1fr_110px] items-center gap-2 sm:gap-4"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-xs font-bold tabular-nums text-zinc-500 w-5">
                          #{idx + 1}
                        </span>
                        <span
                          className="w-1.5 h-5 rounded-sm shrink-0"
                          style={{backgroundColor: row.team?.accentColor || '#52525b'}}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            {row.player.name}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate">
                            {row.team ? `${row.team.shortCode} (#${row.teamRank})` : 'Unassigned'}
                            {boardTab === 'dark_horse' && row.player.soldPrice > 0
                              ? ` · ${row.player.soldPrice.toLocaleString()} cr`
                              : ''}
                          </div>
                        </div>
                      </div>

                      <div className="h-6 bg-[#09090B] border border-zinc-800/90 rounded-md overflow-hidden flex items-center px-1">
                        {pct > 0 ? (
                          <div
                            className={`h-4 rounded-sm ${boardMeta.barColor} transition-all duration-300`}
                            style={{width: `${pct}%`}}
                          />
                        ) : (
                          <span className="text-[11px] text-zinc-600 px-2 font-mono">
                            Awaiting match stats
                          </span>
                        )}
                      </div>

                      <div className="text-right font-mono tabular-nums text-xs">
                        <span className="font-bold text-white">
                          {boardTab === 'dark_horse' ? metric.toFixed(1) : metric}
                        </span>{' '}
                        <span className="text-zinc-500">{boardMeta.metricLabel}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Full Graphical Awards & Player Growth Points Table */}
          <div className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#E11D2E]" />
                <h3 className="font-display text-lg font-semibold text-white">{boardMeta.title}</h3>
              </div>
              <div className="text-xs text-zinc-400 font-mono tabular-nums">
                {activeRows.length} {activeRows.length === 1 ? 'Player' : 'Players'}
              </div>
            </div>

            {activeRows.length === 0 ? (
              <div className="py-12 px-6 text-center text-sm text-zinc-500">
                {boardTab === 'pott'
                  ? 'No players are currently assigned to the Top 4 Teams. Draft players to Top 4 teams to populate the Player of the Tournament table.'
                  : boardTab === 'dark_horse'
                    ? 'No low-price sold players available yet. Once players are sold in the auction, the bottom-half price signings compete here.'
                    : 'No players match your filter.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-[#0d0d11]">
                      <th className="py-3 px-4 font-medium w-12">Pos</th>
                      <th className="py-3 px-4 font-medium">Player / Team</th>
                      <th className="py-3 px-3 font-medium text-right">Sold</th>
                      <th className="py-3 px-3 font-medium">W / D / L Record</th>
                      <th className="py-3 px-2.5 font-medium text-right">Goals</th>
                      <th className="py-3 px-2.5 font-medium text-right">Ast</th>
                      <th className="py-3 px-2.5 font-medium text-right">Score</th>
                      <th className="py-3 px-2.5 font-medium text-right">MVP</th>
                      <th className="py-3 px-3 font-medium text-right">Growth</th>
                      <th className="py-3 px-4 font-medium text-right">{boardMeta.metricLabel}</th>
                      {isAdmin && !bulkEditMode && (
                        <th className="py-3 px-4 font-medium text-right">Match Update</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 text-sm">
                    {activeRows.map((row, idx) => {
                      const d = drafts[row.player.id];
                      const liveCalc =
                        bulkEditMode && d
                          ? calculatePerformanceMetrics({
                              wins: Number(d.matchWins) || 0,
                              draws: Number(d.matchDraws) || 0,
                              losses: Number(d.matchLosses) || 0,
                              goals: Number(d.goals) || 0,
                              assists: Number(d.assists) || 0,
                              mvpAwards: Number(d.mvpAwards) || 0,
                              startsCount: row.startsCount,
                              subsCount: row.subsCount,
                              matchScoreTotal: Number(d.matchScoreTotal) || 0,
                            })
                          : null;

                      const growthVal = liveCalc ? liveCalc.matchGrowthPoints : row.matchGrowthPoints;
                      const metricVal =
                        bulkEditMode && liveCalc
                          ? boardTab === 'golden_boot'
                            ? liveCalc.goals
                            : liveCalc.performancePoints
                          : getPrimaryMetric(row);
                      const barPct =
                        metricVal > 0 ? Math.min(100, Math.max(6, Math.round((metricVal / maxRowMetric) * 100))) : 0;

                      return (
                        <tr
                          key={row.player.id}
                          className={`transition-colors ${
                            idx === 0 && metricVal > 0
                              ? 'bg-amber-500/[0.04]'
                              : 'hover:bg-zinc-900/50'
                          }`}
                        >
                          <td className="py-3 px-4 font-mono font-bold tabular-nums text-zinc-300">
                            {String(idx + 1).padStart(2, '0')}
                          </td>

                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {row.player.photoUrl ? (
                                <img
                                  src={row.player.photoUrl}
                                  alt={row.player.name}
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-md object-cover border border-zinc-700 shrink-0 bg-zinc-900"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-md border border-zinc-800 bg-zinc-900 flex items-center justify-center font-mono text-[11px] font-bold text-[#E11D2E] shrink-0">
                                  {getPlayerMonogram(row.player.name, row.player.ign, 2)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="font-semibold text-white truncate">
                                  {row.player.name}
                                  {row.player.ign?.trim() && (
                                    <span className="font-mono text-xs text-zinc-500 ml-1.5">
                                      {row.player.ign}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-zinc-400 truncate">
                                  {row.team
                                    ? `${row.team.name} (#${row.teamRank})`
                                    : 'Unassigned'}
                                  {row.isTop4Team && (
                                    <span className="text-amber-400"> · Top 4</span>
                                  )}
                                  {row.isLowMoneyPurchase && (
                                    <span className="text-emerald-400"> · Value Buy</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-zinc-300">
                            {row.player.soldPrice > 0 ? row.player.soldPrice.toLocaleString() : '—'}
                          </td>

                          <td className="py-3 px-3">
                            {bulkEditMode && isAdmin ? (
                              <div className="flex items-center gap-1 font-mono text-xs">
                                <input
                                  type="number"
                                  min={0}
                                  max={1000}
                                  aria-label={`${row.player.name} wins`}
                                  value={d?.matchWins ?? String(row.wins)}
                                  onChange={(e) =>
                                    updateDraftField(row.player.id, 'matchWins', e.target.value)
                                  }
                                  className="w-11 px-1.5 py-1 text-center bg-[#09090B] border border-emerald-900/80 rounded text-emerald-300 outline-none"
                                  title="Wins"
                                />
                                <input
                                  type="number"
                                  min={0}
                                  max={1000}
                                  aria-label={`${row.player.name} draws`}
                                  value={d?.matchDraws ?? String(row.draws)}
                                  onChange={(e) =>
                                    updateDraftField(row.player.id, 'matchDraws', e.target.value)
                                  }
                                  className="w-11 px-1.5 py-1 text-center bg-[#09090B] border border-amber-900/70 rounded text-amber-300 outline-none"
                                  title="Draws"
                                />
                                <input
                                  type="number"
                                  min={0}
                                  max={1000}
                                  aria-label={`${row.player.name} losses`}
                                  value={d?.matchLosses ?? String(row.losses)}
                                  onChange={(e) =>
                                    updateDraftField(row.player.id, 'matchLosses', e.target.value)
                                  }
                                  className="w-11 px-1.5 py-1 text-center bg-[#09090B] border border-red-900/80 rounded text-red-300 outline-none"
                                  title="Losses"
                                />
                              </div>
                            ) : (
                              <WdlGraphicBar
                                wins={row.wins}
                                draws={row.draws}
                                losses={row.losses}
                              />
                            )}
                            {(row.startsCount > 0 || row.subsCount > 0) && (
                              <div className="font-mono text-[10px] text-zinc-500 mt-0.5 tabular-nums">
                                {row.startsCount} ST · {row.subsCount} SUB
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-2.5 text-right font-mono tabular-nums text-white font-semibold">
                            {bulkEditMode && isAdmin ? (
                              <input
                                type="number"
                                min={0}
                                max={2000}
                                aria-label={`${row.player.name} goals`}
                                value={d?.goals ?? String(row.goals)}
                                onChange={(e) =>
                                  updateDraftField(row.player.id, 'goals', e.target.value)
                                }
                                className="w-12 px-1.5 py-1 text-right bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-white outline-none"
                              />
                            ) : (
                              row.goals
                            )}
                          </td>

                          <td className="py-3 px-2.5 text-right font-mono tabular-nums text-zinc-300">
                            {bulkEditMode && isAdmin ? (
                              <input
                                type="number"
                                min={0}
                                max={2000}
                                aria-label={`${row.player.name} assists`}
                                value={d?.assists ?? String(row.assists)}
                                onChange={(e) =>
                                  updateDraftField(row.player.id, 'assists', e.target.value)
                                }
                                className="w-12 px-1.5 py-1 text-right bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-zinc-200 outline-none"
                              />
                            ) : (
                              row.assists
                            )}
                          </td>

                          <td className="py-3 px-2.5 text-right font-mono tabular-nums text-sky-300">
                            {bulkEditMode && isAdmin ? (
                              <input
                                type="number"
                                min={0}
                                max={1000000}
                                aria-label={`${row.player.name} match score total`}
                                value={d?.matchScoreTotal ?? String(row.matchScoreTotal)}
                                onChange={(e) =>
                                  updateDraftField(row.player.id, 'matchScoreTotal', e.target.value)
                                }
                                className="w-16 px-1.5 py-1 text-right bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-sky-300 outline-none"
                              />
                            ) : (
                              <div>
                                <div>{row.matchScoreTotal > 0 ? row.matchScoreTotal : '—'}</div>
                                {row.avgMatchScore > 0 && (
                                  <div className="text-[10px] text-zinc-500">
                                    {row.avgMatchScore.toFixed(1)}/m
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-2.5 text-right font-mono tabular-nums text-amber-300">
                            {bulkEditMode && isAdmin ? (
                              <input
                                type="number"
                                min={0}
                                max={500}
                                aria-label={`${row.player.name} MVP awards`}
                                value={d?.mvpAwards ?? String(row.mvpAwards)}
                                onChange={(e) =>
                                  updateDraftField(row.player.id, 'mvpAwards', e.target.value)
                                }
                                className="w-12 px-1.5 py-1 text-right bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-amber-300 outline-none"
                              />
                            ) : (
                              row.mvpAwards
                            )}
                          </td>

                          <td
                            className={`py-3 px-3 text-right font-mono text-xs font-bold tabular-nums ${
                              growthVal > 0
                                ? 'text-emerald-400'
                                : growthVal < 0
                                  ? 'text-red-400'
                                  : 'text-zinc-500'
                            }`}
                          >
                            {growthVal > 0 ? `+${growthVal}` : growthVal}
                          </td>

                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex flex-col items-end gap-1 min-w-[78px]">
                              <span className="font-mono text-sm font-bold tabular-nums text-white">
                                {boardTab === 'dark_horse' && !bulkEditMode
                                  ? metricVal.toFixed(1)
                                  : metricVal}
                              </span>
                              <div className="w-16 h-1.5 bg-zinc-900 rounded-full overflow-hidden">
                                <div
                                  className={`h-full ${boardMeta.barColor}`}
                                  style={{width: `${barPct}%`}}
                                />
                              </div>
                            </div>
                          </td>

                          {isAdmin && !bulkEditMode && (
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busyId === row.player.id}
                                  onClick={() => void adjustSingleStat(row, 'matchWins', 1)}
                                  className="px-2 py-1 text-xs font-mono bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-800/60 text-emerald-300 rounded"
                                  title="Add Match Win"
                                >
                                  +W
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === row.player.id}
                                  onClick={() => void adjustSingleStat(row, 'matchDraws', 1)}
                                  className="px-2 py-1 text-xs font-mono bg-amber-950/50 hover:bg-amber-900/60 border border-amber-800/60 text-amber-300 rounded"
                                  title="Add Match Draw"
                                >
                                  +D
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === row.player.id}
                                  onClick={() => void adjustSingleStat(row, 'matchLosses', 1)}
                                  className="px-2 py-1 text-xs font-mono bg-red-950/60 hover:bg-red-900/70 border border-red-900/60 text-red-300 rounded"
                                  title="Add Match Loss"
                                >
                                  +L
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === row.player.id}
                                  onClick={() => void adjustSingleStat(row, 'goals', 1)}
                                  className="px-2 py-1 text-xs font-mono bg-zinc-800 hover:bg-zinc-700 text-white rounded"
                                  title="Add Goal (Golden Boot)"
                                >
                                  +G
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="px-6 py-3 bg-[#09090B] border-t border-zinc-800/80 text-[11px] text-zinc-500 font-mono">
              Scoring Formula: Per-Match Growth = (Win × +3) + (Draw × +1) + (Loss × -1) +
              round(MatchScore / 25) · Overall Performance = (W × 10) + (D × 4) - (L × 3) +
              (Goals × 5) + (Assists × 3) + (MVP × 8) + round(MatchScore / 10)
            </div>
          </div>
        </>
      )}
    </div>
  );
};
