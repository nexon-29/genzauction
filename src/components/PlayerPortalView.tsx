import React, {useMemo, useState} from 'react';
import {
  Activity,
  Award,
  Gavel,
  Mail,
  MessageCircle,
  Shield,
  TrendingUp,
  Trophy,
  User as UserIcon,
  Users,
} from 'lucide-react';
import {computeTournamentAwards} from '../lib/awardsCalculator';
import {
  formatGoalDifference,
  getTeamGoalDifference,
  getTeamGoalsAgainst,
  getTeamGoalsFor,
  sortTeamsByStandings,
} from '../lib/fixturesGenerator';
import {
  buildWhatsAppUrl,
  formatRating,
  getPlayerMonogram,
  hasPlayerDivision,
  hasPlayerRating,
} from '../lib/media';
import type {
  AppSection,
  Player,
  PlayerProfile,
  Team,
  Tournament,
} from '../types/auction';

interface PlayerPortalViewProps {
  userEmail: string;
  tournament: Tournament | null;
  players: Player[];
  teams: Team[];
  playerProfiles: PlayerProfile[];
  isAdmin: boolean;
  onSwitchSection: (section: AppSection) => void;
}

export const PlayerPortalView: React.FC<PlayerPortalViewProps> = ({
  userEmail,
  tournament,
  players,
  teams,
  playerProfiles,
  isAdmin,
  onSwitchSection,
}) => {
  const normalizedEmail = userEmail.trim().toLowerCase();

  const ownProfile = useMemo(
    () => playerProfiles.find((pp) => pp.playerEmail.toLowerCase() === normalizedEmail) || null,
    [playerProfiles, normalizedEmail],
  );

  const [adminPreviewPlayerId, setAdminPreviewPlayerId] = useState<string>('');

  const activeProfile = useMemo(() => {
    if (ownProfile && !adminPreviewPlayerId) return ownProfile;
    if (isAdmin && adminPreviewPlayerId) {
      return playerProfiles.find((pp) => pp.playerId === adminPreviewPlayerId) || ownProfile;
    }
    if (isAdmin && !ownProfile && playerProfiles.length > 0) {
      return playerProfiles[0];
    }
    return ownProfile;
  }, [ownProfile, isAdmin, adminPreviewPlayerId, playerProfiles]);

  const activePlayer = useMemo(() => {
    if (!activeProfile) return null;
    return players.find((p) => p.id === activeProfile.playerId) || null;
  }, [players, activeProfile]);

  const rankedTeams = useMemo(() => sortTeamsByStandings(teams), [teams]);

  const ratingRank = useMemo(() => {
    if (!activePlayer || !hasPlayerRating(activePlayer.rating)) return 0;
    const sorted = [...players].sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
    return sorted.findIndex((p) => p.id === activePlayer.id) + 1;
  }, [players, activePlayer]);

  const awardsSummary = useMemo(
    () => computeTournamentAwards(players, teams),
    [players, teams],
  );

  if (!tournament) {
    return (
      <div className="rounded-xl bg-[#121216] border border-zinc-800 p-10 text-center space-y-3">
        <UserIcon className="w-9 h-9 text-[#E11D2E] mx-auto" />
        <h2 className="font-display text-2xl font-semibold text-white">
          No Active Tournament Selected
        </h2>
        <p className="text-sm text-zinc-400 max-w-md mx-auto">
          Select a tournament from the sidebar to inspect your player card, points table standing,
          and overall growth metrics.
        </p>
      </div>
    );
  }

  if (!activeProfile || !activePlayer) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-wide text-white">
              Player Data &amp; Overall Growth
            </h1>
            <p className="text-xs text-zinc-400">
              Personal stats, auction valuation, and season progression for {tournament.name}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onSwitchSection('standings')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors whitespace-nowrap"
            >
              <Award className="w-3.5 h-3.5 text-[#E11D2E]" />
              Open Points Table
            </button>
            <button
              type="button"
              onClick={() => onSwitchSection('auction')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap"
            >
              <Gavel className="w-3.5 h-3.5" />
              Watch Live Auction
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-[#121216] border border-zinc-800 p-8 max-w-2xl space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center">
              <Mail className="w-5 h-5 text-[#E11D2E]" />
            </div>
            <div>
              <h2 className="font-display text-xl font-semibold text-white">
                No Player Profile Linked Yet
              </h2>
              <p className="text-xs font-mono text-zinc-400">{userEmail}</p>
            </div>
          </div>

          <p className="text-sm text-zinc-300 leading-relaxed">
            Your Gmail address is not linked to a player profile in{' '}
            <span className="text-white font-medium">{tournament.name}</span> yet. Ask the Super
            Admin or tournament Admin to add your Gmail address under{' '}
            <span className="text-white font-medium">Super Admin → Players</span> so your player
            card, rating progression, and overall growth dashboard appear here automatically.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => onSwitchSection('admin')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors"
              >
                <Shield className="w-3.5 h-3.5" />
                Link Player Emails in Super Admin
              </button>
            )}
            <button
              type="button"
              onClick={() => onSwitchSection('standings')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-lg transition-colors"
            >
              <Award className="w-3.5 h-3.5" />
              View Points Table
            </button>
          </div>
        </div>
      </div>
    );
  }

  const assignedTeam = activePlayer.soldToTeamId
    ? teams.find((t) => t.id === activePlayer.soldToTeamId) || null
    : null;
  const assignedTeamRank = assignedTeam
    ? rankedTeams.findIndex((t) => t.id === assignedTeam.id) + 1
    : 0;
  const teammates = assignedTeam
    ? players.filter(
        (p) => p.status === 'sold' && p.soldToTeamId === assignedTeam.id && p.id !== activePlayer.id,
      )
    : [];

  const currentRatingNum = hasPlayerRating(activePlayer.rating) ? activePlayer.rating : 0;
  const ratingDelta = hasPlayerRating(activePlayer.rating)
    ? activePlayer.rating - activeProfile.baseRating
    : 0;
  const ratingPct = Math.min(100, Math.round((currentRatingNum / 9999) * 100));
  const valuationGain =
    activePlayer.status === 'sold' && activePlayer.soldPrice > 0
      ? activePlayer.soldPrice - activePlayer.basePrice
      : 0;
  const valuationPct =
    activePlayer.status === 'sold' && activePlayer.basePrice > 0
      ? Math.round((valuationGain / activePlayer.basePrice) * 100)
      : 0;

  const myPerfRow =
    awardsSummary.allPerformanceRows.find((r) => r.player.id === activePlayer.id) || null;
  const myPottRank = myPerfRow?.isTop4Team
    ? awardsSummary.playerOfTournamentRace.findIndex((r) => r.player.id === activePlayer.id) + 1
    : 0;
  const myDarkHorseRank = myPerfRow?.isLowMoneyPurchase
    ? awardsSummary.darkHorseRace.findIndex((r) => r.player.id === activePlayer.id) + 1
    : 0;
  const myGoldenBootRank =
    awardsSummary.goldenBootRace.findIndex((r) => r.player.id === activePlayer.id) + 1;

  const liveMatches =
    myPerfRow && myPerfRow.matchesPlayed > 0
      ? myPerfRow.matchesPlayed
      : activeProfile.matchesPlayed;
  const liveWins =
    myPerfRow && myPerfRow.matchesPlayed > 0 ? myPerfRow.wins : activeProfile.wins;
  const liveDraws = myPerfRow ? myPerfRow.draws : 0;
  const liveLosses = myPerfRow ? myPerfRow.losses : Math.max(0, liveMatches - liveWins);
  const liveWinRate =
    liveMatches > 0 ? Math.round((liveWins / liveMatches) * 100) : activeProfile.winRate;
  const liveGoals = myPerfRow ? myPerfRow.goals : 0;
  const liveAssists = myPerfRow ? myPerfRow.assists : 0;
  const liveMvps =
    myPerfRow && myPerfRow.mvpAwards > 0 ? myPerfRow.mvpAwards : activeProfile.mvpAwards;
  const liveGrowthPts = myPerfRow ? myPerfRow.matchGrowthPoints : 0;
  const livePerfPts = myPerfRow ? myPerfRow.performancePoints : 0;
  const liveStarts = myPerfRow ? myPerfRow.startsCount : activePlayer.startsCount ?? 0;
  const liveSubs = myPerfRow ? myPerfRow.subsCount : activePlayer.subsCount ?? 0;
  const liveMatchScore = myPerfRow
    ? myPerfRow.matchScoreTotal
    : activePlayer.matchScoreTotal ?? 0;

  const portalMetaParts = [
    activePlayer.ign?.trim() || '',
    hasPlayerDivision(activePlayer.division) ? `Division ${activePlayer.division}` : '',
    activePlayer.tier ? `${activePlayer.tier} Tier` : '',
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-wide text-white">
            Player Data &amp; Overall Growth
          </h1>
          <p className="text-xs text-zinc-400">
            Verified player profile for{' '}
            <span className="font-mono text-zinc-200">{activeProfile.playerEmail}</span> ·{' '}
            {tournament.name}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isAdmin && playerProfiles.length > 0 && (
            <select
              aria-label="Preview linked player profile"
              value={activeProfile.playerId}
              onChange={(e) => setAdminPreviewPlayerId(e.target.value)}
              className="px-3 py-2 bg-[#121216] border border-zinc-800 rounded-lg text-xs text-zinc-200 outline-none"
            >
              {playerProfiles.map((pp) => {
                const plr = players.find((p) => p.id === pp.playerId);
                return (
                  <option key={pp.id} value={pp.playerId}>
                    Preview:{' '}
                    {plr ? `${plr.name}${plr.ign ? ` (${plr.ign})` : ''}` : pp.playerEmail}
                  </option>
                );
              })}
            </select>
          )}
          <button
            type="button"
            onClick={() => onSwitchSection('standings')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <Award className="w-3.5 h-3.5 text-[#E11D2E]" />
            Full Points Table
          </button>
          <button
            type="button"
            onClick={() => onSwitchSection('auction')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <Gavel className="w-3.5 h-3.5" />
            Live Auction
          </button>
        </div>
      </div>

      {/* Top Split: Player Card Hero + Overall Growth Telemetry */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 5 Columns: Official Player Card */}
        <div className="lg:col-span-5 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-5">
          <div className="flex items-start gap-4">
            {activePlayer.photoUrl ? (
              <img
                src={activePlayer.photoUrl}
                alt={activePlayer.name}
                referrerPolicy="no-referrer"
                className="w-24 h-28 rounded-lg object-cover border border-zinc-700 shrink-0 bg-zinc-900"
              />
            ) : (
              <div className="w-24 h-28 rounded-lg border border-zinc-800 bg-zinc-900 flex flex-col items-center justify-center shrink-0">
                <span className="font-display text-2xl font-bold text-[#E11D2E]">
                  {getPlayerMonogram(activePlayer.name, activePlayer.ign, 3)}
                </span>
                {hasPlayerRating(activePlayer.rating) && (
                  <span className="text-[11px] font-mono text-zinc-400">
                    {formatRating(activePlayer.rating)}
                  </span>
                )}
              </div>
            )}

            <div className="min-w-0 flex-1 space-y-1">
              {portalMetaParts.length > 0 && (
                <div className="text-xs font-mono text-[#E11D2E] font-semibold">
                  {portalMetaParts.join(' · ')}
                </div>
              )}
              <h2 className="font-display text-2xl font-bold text-white leading-tight truncate">
                {activePlayer.name}
              </h2>
              {activePlayer.role?.trim() && (
                <div className="text-xs text-zinc-400">{activePlayer.role}</div>
              )}
              {activeProfile.whatsappNumber && (
                <div className="pt-0.5">
                  {buildWhatsAppUrl(activeProfile.whatsappNumber) ? (
                    <a
                      href={buildWhatsAppUrl(activeProfile.whatsappNumber)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-400 hover:underline"
                    >
                      <MessageCircle className="w-3 h-3" />
                      {activeProfile.whatsappNumber}
                    </a>
                  ) : (
                    <span className="text-[11px] font-mono text-emerald-400">
                      {activeProfile.whatsappNumber}
                    </span>
                  )}
                </div>
              )}
              <div className="pt-1 text-xs">
                {activePlayer.status === 'sold' ? (
                  <span className="text-emerald-400 font-medium">
                    Drafted · {activePlayer.soldToTeamName}
                  </span>
                ) : activePlayer.status === 'live' ? (
                  <span className="text-[#E11D2E] font-semibold">Live On Auction Block</span>
                ) : activePlayer.status === 'unsold' ? (
                  <span className="text-amber-400 font-medium">Unsold · Eligible for Re-Bid</span>
                ) : (
                  <span className="text-zinc-300">Available in Auction Pool</span>
                )}
              </div>
            </div>
          </div>

          {activePlayer.statsSummary && (
            <div className="text-xs text-zinc-300 bg-[#09090B] border border-zinc-800/80 rounded-lg px-3.5 py-2.5 leading-relaxed">
              {activePlayer.statsSummary}
            </div>
          )}

          {/* Valuation & Pool Rank Metrics */}
          <div className="grid grid-cols-3 gap-3 pt-2 border-t border-zinc-800/80 font-mono tabular-nums">
            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg p-3">
              <div className="text-[11px] text-zinc-500">Base Price</div>
              <div className="text-base font-bold text-white">
                {activePlayer.basePrice > 0 ? activePlayer.basePrice.toLocaleString() : '—'}
              </div>
            </div>
            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg p-3">
              <div className="text-[11px] text-zinc-500">Auction Value</div>
              <div className="text-base font-bold text-emerald-400">
                {activePlayer.soldPrice > 0 ? activePlayer.soldPrice.toLocaleString() : 'Pending'}
              </div>
              {activePlayer.status === 'sold' && (
                <div className="text-[10px] text-zinc-400">
                  {valuationGain >= 0 ? `+${valuationPct}%` : `${valuationPct}%`} vs base
                </div>
              )}
            </div>
            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg p-3">
              <div className="text-[11px] text-zinc-500">Pool Rank</div>
              <div className="text-base font-bold text-white">
                #{ratingRank || '—'}
                <span className="text-xs font-normal text-zinc-500">/{players.length}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right 7 Columns: Overall Growth Dashboard */}
        <div className="lg:col-span-7 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3.5">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#E11D2E]" />
              <h2 className="font-display text-lg font-semibold text-white">
                Overall Growth &amp; Season Progression
              </h2>
            </div>
            <span
              className={`font-mono text-xs font-bold tabular-nums ${
                ratingDelta > 0
                  ? 'text-emerald-400'
                  : ratingDelta < 0
                    ? 'text-red-400'
                    : 'text-zinc-400'
              }`}
            >
              {ratingDelta > 0
                ? `+${ratingDelta} Rating Growth`
                : ratingDelta < 0
                  ? `${ratingDelta} Rating Change`
                  : 'Baseline Rating'}
            </span>
          </div>

          {/* 4-Digit Rating Progression Bar */}
          <div className="bg-[#09090B] border border-zinc-800/90 rounded-lg p-4 space-y-3">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-xs text-zinc-400">Current Official Rating</div>
                <div className="font-mono text-3xl font-bold text-white tabular-nums">
                  {hasPlayerRating(activePlayer.rating) ? formatRating(activePlayer.rating) : '—'}
                </div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-xs text-zinc-500">Starting Rating</div>
                <div className="text-base font-semibold text-zinc-300">
                  {formatRating(activeProfile.baseRating)}
                </div>
              </div>
            </div>
            <div className="w-full h-2.5 bg-zinc-900 rounded-full overflow-hidden border border-zinc-800">
              <div
                className="h-full bg-[#E11D2E] transition-all duration-300"
                style={{width: `${Math.max(4, ratingPct)}%`}}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500">
              <span>0000</span>
              <span>Scale Progress: {ratingPct}%</span>
              <span>9999</span>
            </div>
          </div>

          {/* Per-Match Win / Draw / Loss & Award Performance KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg p-3.5">
              <div className="text-[11px] text-zinc-400">Matches (W-D-L)</div>
              <div className="text-lg font-bold text-white mt-0.5">
                {liveMatches}{' '}
                <span className="text-xs font-normal text-zinc-400">
                  ({liveWins}-{liveDraws}-{liveLosses})
                </span>
              </div>
              <div className="text-[10px] text-zinc-500 mt-0.5">
                {liveStarts} Starts · {liveSubs} Subs
              </div>
            </div>
            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg p-3.5">
              <div className="text-[11px] text-zinc-400">Goals / Assists</div>
              <div className="text-xl font-bold text-[#E11D2E] mt-0.5">
                {liveGoals}
                <span className="text-xs font-normal text-zinc-400"> / {liveAssists}A</span>
              </div>
              <div className="text-[10px] text-zinc-500 mt-0.5">
                Match Score: <span className="text-sky-300">{liveMatchScore}</span>
              </div>
            </div>
            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg p-3.5">
              <div className="text-[11px] text-zinc-400">Perf / Growth</div>
              <div className="text-xl font-bold text-emerald-400 mt-0.5">
                {livePerfPts}
                <span className="text-xs font-normal text-zinc-400 ml-1">
                  ({liveGrowthPts >= 0 ? `+${liveGrowthPts}` : liveGrowthPts})
                </span>
              </div>
            </div>
            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg p-3.5">
              <div className="text-[11px] text-zinc-400">MVP / Win Rate</div>
              <div className="text-xl font-bold text-amber-400 mt-0.5">
                {liveMvps}
                <span className="text-xs font-normal text-zinc-400 ml-1">· {liveWinRate}%</span>
              </div>
            </div>
          </div>

          {/* Award Race Standing Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-zinc-400">Player of Tournament</span>
              <span className={myPottRank > 0 ? 'font-bold text-amber-400' : 'text-zinc-500'}>
                {myPottRank > 0 ? `#${myPottRank}` : 'Top 4 Req.'}
              </span>
            </div>
            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-zinc-400">Dark Horse Race</span>
              <span className={myDarkHorseRank > 0 ? 'font-bold text-emerald-400' : 'text-zinc-500'}>
                {myDarkHorseRank > 0 ? `#${myDarkHorseRank}` : '—'}
              </span>
            </div>
            <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-zinc-400">Golden Boot</span>
              <span className={liveGoals > 0 ? 'font-bold text-[#E11D2E]' : 'text-zinc-500'}>
                {liveGoals > 0 ? `#${myGoldenBootRank} (${liveGoals}G)` : '0 Goals'}
              </span>
            </div>
          </div>

          {/* Win / Draw / Loss Graphical Distribution Bar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-400 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                Match Growth Distribution (Win / Draw / Loss)
              </span>
              <span className="font-mono text-zinc-200 tabular-nums">{liveWinRate}% Win Rate</span>
            </div>
            <div className="w-full h-2.5 bg-zinc-900 rounded-full overflow-hidden border border-zinc-800 flex">
              {liveMatches > 0 ? (
                <>
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{width: `${(liveWins / liveMatches) * 100}%`}}
                  />
                  <div
                    className="h-full bg-amber-400 transition-all duration-300"
                    style={{width: `${(liveDraws / liveMatches) * 100}%`}}
                  />
                  <div
                    className="h-full bg-[#E11D2E] transition-all duration-300"
                    style={{width: `${(liveLosses / liveMatches) * 100}%`}}
                  />
                </>
              ) : (
                <div className="h-full bg-zinc-800" style={{width: '0%'}} />
              )}
            </div>
          </div>

          <div className="bg-[#09090B] border border-zinc-800/80 rounded-lg p-4 space-y-1">
            <div className="text-xs font-semibold text-zinc-300">
              Admin &amp; Coach Growth Notes
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {activeProfile.coachFeedback ||
                'No growth feedback recorded yet. Admins can update match stats, rating growth, and performance notes from Super Admin → Players.'}
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Split: Assigned Team Roster + Live Points Table Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-zinc-800 pb-3">
            <Users className="w-4 h-4 text-[#E11D2E]" />
            <h2 className="font-display text-lg font-semibold text-white">My Squad Standing</h2>
          </div>

          {assignedTeam ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {assignedTeam.logoUrl ? (
                    <img
                      src={assignedTeam.logoUrl}
                      alt={assignedTeam.name}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-lg object-cover border-2 shrink-0 bg-[#09090B]"
                      style={{borderColor: assignedTeam.accentColor}}
                    />
                  ) : (
                    <span
                      className="w-2.5 h-9 rounded-sm shrink-0"
                      style={{backgroundColor: assignedTeam.accentColor}}
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-base font-semibold text-white break-words">
                      {assignedTeam.name}{' '}
                      <span className="font-mono text-xs text-zinc-400">
                        ({assignedTeam.shortCode})
                      </span>
                    </div>
                    <div className="text-xs text-zinc-400 flex items-center gap-1.5 mt-0.5">
                      {assignedTeam.captainPhotoUrl && (
                        <img
                          src={assignedTeam.captainPhotoUrl}
                          alt={assignedTeam.captainName}
                          referrerPolicy="no-referrer"
                          className="w-4 h-4 rounded-full object-cover border border-zinc-600 shrink-0"
                        />
                      )}
                      <span className="break-words">
                        Captain:{' '}
                        <span className="text-zinc-200 font-medium">
                          {assignedTeam.captainName}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="text-xs text-zinc-400">Table Rank</div>
                  <div className="text-xl font-bold text-[#E11D2E]">#{assignedTeamRank}</div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 text-center bg-[#09090B] border border-zinc-800/80 rounded-lg p-3 font-mono tabular-nums">
                <div>
                  <div className="text-[11px] text-zinc-500">PTS</div>
                  <div className="text-sm font-bold text-white">{assignedTeam.points}</div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">W-D-L</div>
                  <div className="text-sm font-semibold text-zinc-200">
                    {assignedTeam.wins}-{assignedTeam.draws}-{assignedTeam.losses}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">GD</div>
                  <div
                    className={`text-sm font-semibold ${
                      getTeamGoalDifference(assignedTeam) > 0
                        ? 'text-emerald-400'
                        : getTeamGoalDifference(assignedTeam) < 0
                          ? 'text-red-400'
                          : 'text-zinc-200'
                    }`}
                  >
                    {formatGoalDifference(getTeamGoalDifference(assignedTeam))}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">ROSTER</div>
                  <div className="text-sm font-semibold text-zinc-200">
                    {assignedTeam.rosterCount}/{tournament.rosterLimit}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-zinc-400">
                  Teammates ({teammates.length})
                </div>
                {teammates.length === 0 ? (
                  <div className="text-xs text-zinc-500">No teammates drafted yet.</div>
                ) : (
                  <div className="divide-y divide-zinc-800/70 text-xs">
                    {teammates.map((mate) => (
                      <div key={mate.id} className="py-2 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-white">{mate.name}</span>
                          {mate.ign?.trim() && (
                            <span className="font-mono text-zinc-400 ml-1">({mate.ign})</span>
                          )}
                        </div>
                        {hasPlayerRating(mate.rating) && (
                          <span className="font-mono text-zinc-300 tabular-nums">
                            Rating {formatRating(mate.rating)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-zinc-500">
              You have not been drafted by a team yet. Once sold during the live auction, your
              franchise ranking and squad roster will sync here automatically.
            </div>
          )}
        </div>

        {/* Live Points Table Snapshot */}
        <div className="lg:col-span-7 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-[#E11D2E]" />
              <h2 className="font-display text-lg font-semibold text-white">
                Live Points Table Snapshot
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onSwitchSection('standings')}
              className="text-xs text-[#E11D2E] hover:underline font-medium"
            >
              View Full Table
            </button>
          </div>

          {rankedTeams.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-500">
              No teams registered in this tournament yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400">
                    <th className="py-2 pr-3 font-medium">Pos</th>
                    <th className="py-2 px-3 font-medium">Team</th>
                    <th className="py-2 px-2 font-medium text-right">P</th>
                    <th className="py-2 px-2 font-medium text-right">W</th>
                    <th className="py-2 px-2 font-medium text-right">D</th>
                    <th className="py-2 px-2 font-medium text-right">L</th>
                    <th className="py-2 px-2 font-medium text-right">GF</th>
                    <th className="py-2 px-2 font-medium text-right">GA</th>
                    <th className="py-2 px-2 font-medium text-right">GD</th>
                    <th className="py-2 pl-3 font-medium text-right">Pts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {rankedTeams.slice(0, 8).map((team, idx) => {
                    const isMyTeam = assignedTeam?.id === team.id;
                    const gd = getTeamGoalDifference(team);
                    return (
                      <tr
                        key={team.id}
                        className={isMyTeam ? 'bg-[#E11D2E]/10' : 'hover:bg-zinc-900/50'}
                      >
                        <td className="py-2.5 pr-3 font-mono font-bold text-zinc-300">
                          {String(idx + 1).padStart(2, '0')}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-1.5 h-5 rounded-sm shrink-0"
                              style={{backgroundColor: team.accentColor}}
                            />
                            <span className="font-semibold text-white whitespace-nowrap">
                              {team.name}
                            </span>
                            {isMyTeam && (
                              <span className="text-[10px] font-mono text-[#E11D2E] font-semibold">
                                YOUR TEAM
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-zinc-300">
                          {team.matchesPlayed}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-400">
                          {team.wins}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-zinc-400">
                          {team.draws}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-red-400">
                          {team.losses}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-zinc-200">
                          {getTeamGoalsFor(team)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-zinc-400">
                          {getTeamGoalsAgainst(team)}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right font-mono font-semibold tabular-nums ${
                            gd > 0
                              ? 'text-emerald-400'
                              : gd < 0
                                ? 'text-red-400'
                                : 'text-zinc-300'
                          }`}
                        >
                          {formatGoalDifference(gd)}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono font-bold tabular-nums text-white">
                          {team.points}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
