import React, {useEffect, useMemo, useState} from 'react';
import {
  Award,
  CalendarDays,
  Check,
  Edit3,
  FileBadge2,
  GitBranch,
  Layers,
  RefreshCw,
  RotateCcw,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import {
  formatGoalDifference,
  getKnockoutLayoutOptions,
  getPoolDisplayName,
  getTeamGoalDifference,
  getTeamGoalsAgainst,
  getTeamGoalsFor,
  groupTeamsByPool,
  normalizePoolGroup,
  previewLeagueScheduleSummary,
  sortTeamsByStandings,
} from '../lib/fixturesGenerator';
import {formatRating, getPlayerMonogram, hasPlayerRating} from '../lib/media';
import {
  batchUpdateTeamStandings,
  recalculateStandingsFromFixtures,
  updateTeamStandings,
} from '../services/auctionService';
import type {Player, Team, Tournament, TournamentFixture} from '../types/auction';
import {CertificatesStudioPanel} from './CertificatesStudioPanel';
import {KnockoutBracketPanel} from './KnockoutBracketPanel';
import {MatchdayFixturesPanel} from './MatchdayFixturesPanel';
import {TournamentAwardsPanel} from './TournamentAwardsPanel';

interface StandingsPointsViewProps {
  tournament: Tournament | null;
  teams: Team[];
  players: Player[];
  fixtures: TournamentFixture[];
  isAdmin: boolean;
}

type ActiveTab = 'table' | 'fixtures' | 'knockout' | 'awards' | 'certificates';
type TableScopeView = 'both' | 'groups' | 'overall';

interface TeamPointsDraft {
  wins: string;
  draws: string;
  losses: string;
  goalsFor: string;
  goalsAgainst: string;
}

export const StandingsPointsView: React.FC<StandingsPointsViewProps> = ({
  tournament,
  teams,
  players,
  fixtures,
  isAdmin,
}) => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('table');
  const [tableScope, setTableScope] = useState<TableScopeView>('both');
  const [updatingId, setUpdatingId] = useState('');
  const [bulkEditMode, setBulkEditMode] = useState(false);
  const [bulkDrafts, setBulkDrafts] = useState<Record<string, TeamPointsDraft>>({});
  const [bulkSaving, setBulkSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const rankedTeams = useMemo(() => sortTeamsByStandings(teams), [teams]);
  const {assignedGroups, unassignedTeams, hasPools} = useMemo(
    () => groupTeamsByPool(teams),
    [teams],
  );
  const scheduleSummary = useMemo(() => previewLeagueScheduleSummary(teams), [teams]);

  const leagueFixtures = useMemo(
    () => fixtures.filter((f) => f.stage === 'league'),
    [fixtures],
  );
  const knockoutFixtures = useMemo(
    () => fixtures.filter((f) => f.stage === 'knockout'),
    [fixtures],
  );

  const completedLeagueMatches = useMemo(
    () => leagueFixtures.filter((f) => f.status === 'completed').length,
    [leagueFixtures],
  );

  const knockoutOptions = useMemo(() => getKnockoutLayoutOptions(teams.length), [teams.length]);
  const recommendedKnockout = knockoutOptions[0] || null;

  // Qualification cutoff highlight for single-league table
  const qualifierCutoff = useMemo(() => {
    if (teams.length < 3) return 0;
    if (knockoutFixtures.length > 0) {
      const uniqueEntrants = new Set<string>();
      knockoutFixtures.forEach((f) => {
        if (f.homeTeamId) uniqueEntrants.add(f.homeTeamId);
        if (f.awayTeamId) uniqueEntrants.add(f.awayTeamId);
      });
      if (uniqueEntrants.size >= 2 && uniqueEntrants.size < teams.length) {
        return uniqueEntrants.size;
      }
    }
    if (teams.length <= 4) return 2;
    if (teams.length <= 8) return 4;
    return 8;
  }, [teams.length, knockoutFixtures]);

  // Per-group qualification cutoff (e.g. Top 2 per group when >= 3 teams in a pool)
  const getGroupQualifierCutoff = (groupSize: number) => {
    if (groupSize < 2) return 0;
    if (groupSize <= 3) return 1;
    return 2;
  };

  const topSignings = useMemo(() => {
    return players
      .filter((p) => p.status === 'sold')
      .sort((a, b) => b.soldPrice - a.soldPrice)
      .slice(0, 6);
  }, [players]);

  useEffect(() => {
    if (!bulkEditMode) return;
    const next: Record<string, TeamPointsDraft> = {};
    for (const t of teams) {
      next[t.id] = {
        wins: String(t.wins),
        draws: String(t.draws),
        losses: String(t.losses),
        goalsFor: String(getTeamGoalsFor(t)),
        goalsAgainst: String(getTeamGoalsAgainst(t)),
      };
    }
    setBulkDrafts(next);
  }, [bulkEditMode, teams]);

  const adjustMatch = async (
    team: Team,
    field: 'wins' | 'draws' | 'losses' | 'goalsFor' | 'goalsAgainst',
    delta: number,
  ) => {
    if (!tournament) return;
    setErrorMsg('');
    setUpdatingId(team.id);
    const currentGf = getTeamGoalsFor(team);
    const currentGa = getTeamGoalsAgainst(team);
    try {
      await updateTeamStandings(tournament.id, team.id, {
        wins: field === 'wins' ? Math.max(0, team.wins + delta) : team.wins,
        draws: field === 'draws' ? Math.max(0, team.draws + delta) : team.draws,
        losses: field === 'losses' ? Math.max(0, team.losses + delta) : team.losses,
        goalsFor: field === 'goalsFor' ? Math.max(0, currentGf + delta) : currentGf,
        goalsAgainst: field === 'goalsAgainst' ? Math.max(0, currentGa + delta) : currentGa,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update standings.');
    } finally {
      setUpdatingId('');
    }
  };

  const handleBulkSave = async () => {
    if (!tournament) return;
    setErrorMsg('');
    setFeedback('');
    setBulkSaving(true);
    try {
      const payload = rankedTeams.map((team) => {
        const d = bulkDrafts[team.id];
        return {
          teamId: team.id,
          wins: Math.max(0, Math.round(Number(d?.wins ?? team.wins) || 0)),
          draws: Math.max(0, Math.round(Number(d?.draws ?? team.draws) || 0)),
          losses: Math.max(0, Math.round(Number(d?.losses ?? team.losses) || 0)),
          goalsFor: Math.max(0, Math.round(Number(d?.goalsFor ?? getTeamGoalsFor(team)) || 0)),
          goalsAgainst: Math.max(
            0,
            Math.round(Number(d?.goalsAgainst ?? getTeamGoalsAgainst(team)) || 0),
          ),
        };
      });
      await batchUpdateTeamStandings(tournament.id, payload);
      setBulkEditMode(false);
      setFeedback('Matchday Points Tables updated and GD auto-calculated across all teams.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save bulk standings update.');
    } finally {
      setBulkSaving(false);
    }
  };

  const handleResetAllStandings = async () => {
    if (!tournament || teams.length === 0) return;
    setErrorMsg('');
    setFeedback('');
    setBulkSaving(true);
    try {
      await batchUpdateTeamStandings(
        tournament.id,
        teams.map((t) => ({
          teamId: t.id,
          wins: 0,
          draws: 0,
          losses: 0,
          goalsFor: 0,
          goalsAgainst: 0,
        })),
      );
      setBulkEditMode(false);
      setFeedback('Reset all team standings, GF, GA, and GD to 0.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset standings.');
    } finally {
      setBulkSaving(false);
    }
  };

  const handleSyncFromFixtures = async () => {
    if (!tournament) return;
    setErrorMsg('');
    setFeedback('');
    setBulkSaving(true);
    try {
      await recalculateStandingsFromFixtures(tournament.id, teams, fixtures);
      setBulkEditMode(false);
      setFeedback('Group & Overall Points Tables synchronized from all completed 2-leg fixtures.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync from fixtures.');
    } finally {
      setBulkSaving(false);
    }
  };

  // Reusable Standings Table Renderer for both individual Pool Groups and Overall Leaderboard
  const renderStandingsTable = (
    rows: Team[],
    options: {
      cutoff: number;
      showGroupColumn?: boolean;
      allowQuickEdit?: boolean;
    },
  ) => {
    const {cutoff, showGroupColumn = false, allowQuickEdit = true} = options;
    if (!tournament) return null;

    return (
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-[#0d0d11]">
              <th className="py-3 px-4 font-medium w-12">Pos</th>
              <th className="py-3 px-4 font-medium">Team / Captain</th>
              {showGroupColumn && <th className="py-3 px-3 font-medium">Group</th>}
              <th className="py-3 px-3 font-medium text-right">P</th>
              <th className="py-3 px-3 font-medium text-right">W</th>
              <th className="py-3 px-3 font-medium text-right">D</th>
              <th className="py-3 px-3 font-medium text-right">L</th>
              <th className="py-3 px-3 font-medium text-right" title="Goals For">
                GF
              </th>
              <th className="py-3 px-3 font-medium text-right" title="Goals Against">
                GA
              </th>
              <th
                className="py-3 px-3 font-medium text-right"
                title="Goal Difference (Auto-Calculated: GF − GA)"
              >
                GD
              </th>
              <th className="py-3 px-4 font-medium text-right">Points</th>
              <th className="py-3 px-4 font-medium text-right">Roster</th>
              {isAdmin && allowQuickEdit && !bulkEditMode && (
                <th className="py-3 px-4 font-medium text-right">Quick Matchday Update</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70 text-sm">
            {rows.map((team, idx) => {
              const d = bulkDrafts[team.id];
              const teamGf = getTeamGoalsFor(team);
              const teamGa = getTeamGoalsAgainst(team);
              const isEditable = allowQuickEdit && bulkEditMode && isAdmin;

              const previewW = isEditable
                ? Math.max(0, Math.round(Number(d?.wins ?? team.wins) || 0))
                : team.wins;
              const previewD = isEditable
                ? Math.max(0, Math.round(Number(d?.draws ?? team.draws) || 0))
                : team.draws;
              const previewL = isEditable
                ? Math.max(0, Math.round(Number(d?.losses ?? team.losses) || 0))
                : team.losses;
              const previewGf = isEditable
                ? Math.max(0, Math.round(Number(d?.goalsFor ?? teamGf) || 0))
                : teamGf;
              const previewGa = isEditable
                ? Math.max(0, Math.round(Number(d?.goalsAgainst ?? teamGa) || 0))
                : teamGa;
              const previewGd = isEditable ? previewGf - previewGa : getTeamGoalDifference(team);
              const previewP = previewW + previewD + previewL;
              const previewPts = previewW * 3 + previewD;
              const isCutoffRow = cutoff > 0 && idx + 1 === cutoff;
              const poolCode = normalizePoolGroup(team.poolGroup);

              const fallbackDraft: TeamPointsDraft = {
                wins: String(team.wins),
                draws: String(team.draws),
                losses: String(team.losses),
                goalsFor: String(teamGf),
                goalsAgainst: String(teamGa),
              };

              return (
                <tr
                  key={team.id}
                  className={`transition-colors ${
                    idx === 0 ? 'bg-amber-500/[0.04]' : 'hover:bg-zinc-900/50'
                  } ${isCutoffRow ? 'border-b-2 border-b-emerald-700/60' : ''}`}
                >
                  <td className="py-3.5 px-4 font-mono font-bold tabular-nums text-zinc-300">
                    {String(idx + 1).padStart(2, '0')}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-2.5">
                      {team.logoUrl ? (
                        <img
                          src={team.logoUrl}
                          alt={team.name}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-md object-cover border shrink-0 bg-[#09090B]"
                          style={{borderColor: team.accentColor}}
                        />
                      ) : (
                        <span
                          className="w-2 h-7 rounded-sm shrink-0"
                          style={{backgroundColor: team.accentColor}}
                        />
                      )}
                      <div>
                        <div className="font-semibold text-white whitespace-nowrap">
                          {team.name}{' '}
                          <span className="font-mono text-xs text-zinc-500">{team.shortCode}</span>
                        </div>
                        <div className="text-xs text-zinc-400 flex items-center gap-1.5">
                          {team.captainPhotoUrl && (
                            <img
                              src={team.captainPhotoUrl}
                              alt={team.captainName}
                              referrerPolicy="no-referrer"
                              className="w-4 h-4 rounded-full object-cover border border-zinc-700 shrink-0"
                            />
                          )}
                          <span>
                            {team.captainName}
                            {cutoff > 0 && idx < cutoff && (
                              <span className="text-emerald-400"> · Qualifies</span>
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  </td>
                  {showGroupColumn && (
                    <td className="py-3.5 px-3 font-mono text-xs text-zinc-300 whitespace-nowrap">
                      {poolCode ? `Group ${poolCode}` : '—'}
                    </td>
                  )}
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-zinc-300">
                    {previewP}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-emerald-400">
                    {isEditable ? (
                      <input
                        type="number"
                        min={0}
                        max={500}
                        aria-label={`${team.name} wins`}
                        value={d?.wins ?? String(team.wins)}
                        onChange={(e) =>
                          setBulkDrafts((prev) => ({
                            ...prev,
                            [team.id]: {
                              ...(prev[team.id] || fallbackDraft),
                              wins: e.target.value,
                            },
                          }))
                        }
                        className="w-14 px-2 py-1 text-right bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-emerald-300 outline-none"
                      />
                    ) : (
                      team.wins
                    )}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-zinc-400">
                    {isEditable ? (
                      <input
                        type="number"
                        min={0}
                        max={500}
                        aria-label={`${team.name} draws`}
                        value={d?.draws ?? String(team.draws)}
                        onChange={(e) =>
                          setBulkDrafts((prev) => ({
                            ...prev,
                            [team.id]: {
                              ...(prev[team.id] || fallbackDraft),
                              draws: e.target.value,
                            },
                          }))
                        }
                        className="w-14 px-2 py-1 text-right bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-zinc-200 outline-none"
                      />
                    ) : (
                      team.draws
                    )}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-red-400">
                    {isEditable ? (
                      <input
                        type="number"
                        min={0}
                        max={500}
                        aria-label={`${team.name} losses`}
                        value={d?.losses ?? String(team.losses)}
                        onChange={(e) =>
                          setBulkDrafts((prev) => ({
                            ...prev,
                            [team.id]: {
                              ...(prev[team.id] || fallbackDraft),
                              losses: e.target.value,
                            },
                          }))
                        }
                        className="w-14 px-2 py-1 text-right bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-red-300 outline-none"
                      />
                    ) : (
                      team.losses
                    )}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-zinc-200">
                    {isEditable ? (
                      <input
                        type="number"
                        min={0}
                        max={5000}
                        aria-label={`${team.name} goals for`}
                        value={d?.goalsFor ?? String(teamGf)}
                        onChange={(e) =>
                          setBulkDrafts((prev) => ({
                            ...prev,
                            [team.id]: {
                              ...(prev[team.id] || fallbackDraft),
                              goalsFor: e.target.value,
                            },
                          }))
                        }
                        className="w-14 px-2 py-1 text-right bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-zinc-100 outline-none"
                      />
                    ) : (
                      teamGf
                    )}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono tabular-nums text-zinc-400">
                    {isEditable ? (
                      <input
                        type="number"
                        min={0}
                        max={5000}
                        aria-label={`${team.name} goals against`}
                        value={d?.goalsAgainst ?? String(teamGa)}
                        onChange={(e) =>
                          setBulkDrafts((prev) => ({
                            ...prev,
                            [team.id]: {
                              ...(prev[team.id] || fallbackDraft),
                              goalsAgainst: e.target.value,
                            },
                          }))
                        }
                        className="w-14 px-2 py-1 text-right bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-zinc-200 outline-none"
                      />
                    ) : (
                      teamGa
                    )}
                  </td>
                  <td
                    className={`py-3.5 px-3 text-right font-mono font-semibold tabular-nums ${
                      previewGd > 0
                        ? 'text-emerald-400'
                        : previewGd < 0
                          ? 'text-red-400'
                          : 'text-zinc-300'
                    }`}
                    title="Automatically calculated as GF − GA"
                  >
                    {formatGoalDifference(previewGd)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-base font-bold tabular-nums text-white">
                    {previewPts}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-zinc-400">
                    {team.rosterCount}/{tournament.rosterLimit}
                  </td>
                  {isAdmin && allowQuickEdit && !bulkEditMode && (
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={updatingId === team.id}
                          onClick={() => void adjustMatch(team, 'wins', 1)}
                          className="px-2 py-1 text-xs font-mono bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-800/60 text-emerald-300 rounded"
                        >
                          +W
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === team.id}
                          onClick={() => void adjustMatch(team, 'draws', 1)}
                          className="px-2 py-1 text-xs font-mono bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded"
                        >
                          +D
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === team.id}
                          onClick={() => void adjustMatch(team, 'losses', 1)}
                          className="px-2 py-1 text-xs font-mono bg-red-950/60 hover:bg-red-900/70 border border-red-900/60 text-red-300 rounded"
                        >
                          +L
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === team.id}
                          onClick={() => void adjustMatch(team, 'goalsFor', 1)}
                          title="Add 1 Goal For (auto-updates GD)"
                          className="px-2 py-1 text-xs font-mono bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 rounded"
                        >
                          +GF
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === team.id}
                          onClick={() => void adjustMatch(team, 'goalsAgainst', 1)}
                          title="Add 1 Goal Against (auto-updates GD)"
                          className="px-2 py-1 text-xs font-mono bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 rounded"
                        >
                          +GA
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
    );
  };

  if (!tournament) {
    return (
      <div className="rounded-xl bg-[#121216] border border-zinc-800 p-10 text-center text-sm text-zinc-400">
        Select a tournament to view the Points Table, 2-Leg Fixtures, and Knockout Bracket.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Section Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-wide text-white">
            Points Table, 2-Leg Fixtures &amp; Knockout
          </h1>
          <p className="text-xs text-zinc-400">
            {tournament.name} · {teams.length} Teams
            {hasPools ? ` · ${assignedGroups.length} Pool Groups (${assignedGroups.map((g) => g.pool).join(', ')})` : ''} · Win = 3 pts · Draw = 1 pt · Auto GD (GF − GA)
          </p>
        </div>

        <div
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#121216] border border-zinc-800 rounded-lg self-start"
          role="tablist"
          aria-label="Tournament Competition Views"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'table'}
            onClick={() => setActiveTab('table')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'table'
                ? 'bg-[#E11D2E] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            Points Table
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'fixtures'}
            onClick={() => setActiveTab('fixtures')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'fixtures'
                ? 'bg-[#E11D2E] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            {hasPools ? 'Groups & Fixtures' : '2-Leg Fixtures'}
            {leagueFixtures.length > 0 && (
              <span className="font-mono text-[11px] opacity-80">
                {completedLeagueMatches}/{leagueFixtures.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'knockout'}
            onClick={() => setActiveTab('knockout')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'knockout'
                ? 'bg-[#E11D2E] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            Knockout Bracket
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'awards'}
            onClick={() => setActiveTab('awards')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'awards'
                ? 'bg-[#E11D2E] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            Awards &amp; Growth
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'certificates'}
            onClick={() => setActiveTab('certificates')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'certificates'
                ? 'bg-[#E11D2E] text-white'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <FileBadge2 className="w-3.5 h-3.5" />
            Certificates
          </button>
        </div>
      </div>

      {/* Quick Competition Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#121216] border border-zinc-800 rounded-xl px-4 py-3.5">
          <div className="text-xs text-zinc-400">
            {hasPools ? 'Teams & Pool Groups' : 'Registered Teams'}
          </div>
          <div className="font-mono text-xl font-bold tabular-nums text-white mt-0.5">
            {teams.length}
            {hasPools && (
              <span className="text-xs font-normal text-zinc-400 ml-2">
                ({assignedGroups.length} Groups)
              </span>
            )}
          </div>
        </div>
        <div className="bg-[#121216] border border-zinc-800 rounded-xl px-4 py-3.5">
          <div className="text-xs text-zinc-400">2-Leg Schedule</div>
          <div className="font-mono text-xl font-bold tabular-nums text-white mt-0.5">
            {leagueFixtures.length > 0
              ? `${completedLeagueMatches}/${leagueFixtures.length}`
              : teams.length >= 2
                ? `${scheduleSummary.totalMatches} Planned`
                : '—'}
          </div>
        </div>
        <div className="bg-[#121216] border border-zinc-800 rounded-xl px-4 py-3.5">
          <div className="text-xs text-zinc-400">Knockout Format</div>
          <div className="text-sm font-semibold text-white mt-1 truncate">
            {recommendedKnockout ? recommendedKnockout.rounds.join(' → ') : 'Needs 2+ Teams'}
          </div>
        </div>
        <div className="bg-[#121216] border border-zinc-800 rounded-xl px-4 py-3.5">
          <div className="text-xs text-zinc-400">Overall Points Leader</div>
          <div className="text-sm font-semibold text-white mt-1 truncate">
            {rankedTeams[0]
              ? `${rankedTeams[0].name} (${rankedTeams[0].points} pts)`
              : 'No teams yet'}
          </div>
        </div>
      </div>

      {/* Tab 1: Points Table & Matchday Points Manager */}
      {activeTab === 'table' && (
        <div className="space-y-6">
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

          {/* Points Table Controls Bar */}
          <div className="bg-[#121216] border border-zinc-800 rounded-xl px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-[#E11D2E]" />
                <h2 className="font-display text-lg font-semibold text-white">
                  {hasPools ? 'Group & Overall Points Tables' : 'League Standings'}
                </h2>
              </div>

              {hasPools && (
                <div className="inline-flex items-center gap-1 p-1 bg-[#09090B] border border-zinc-800 rounded-lg">
                  {(
                    [
                      {id: 'both', label: 'Group Tables + Overall'},
                      {id: 'groups', label: `Group Tables (${assignedGroups.length})`},
                      {id: 'overall', label: 'Overall All Teams'},
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTableScope(item.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        tableScope === item.id
                          ? 'bg-[#E11D2E] text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {isAdmin && teams.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('fixtures')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5 text-[#E11D2E]" />
                  {hasPools ? 'Manage Groups & Scores' : 'Split Groups / Scores'}
                </button>

                {leagueFixtures.length > 0 && (
                  <button
                    type="button"
                    disabled={bulkSaving}
                    onClick={() => void handleSyncFromFixtures()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Sync from Fixtures
                  </button>
                )}

                {!bulkEditMode ? (
                  <button
                    type="button"
                    onClick={() => setBulkEditMode(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Manage Matchday Points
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
                      {bulkSaving ? 'Saving...' : 'Save All Points'}
                    </button>
                    <button
                      type="button"
                      disabled={bulkSaving}
                      onClick={() => void handleResetAllStandings()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-300 bg-red-950/40 hover:bg-red-950/70 border border-red-900/60 rounded-lg whitespace-nowrap disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset to 0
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
              </div>
            )}
          </div>

          {rankedTeams.length === 0 ? (
            <div className="bg-[#121216] border border-zinc-800 rounded-xl py-12 text-center text-sm text-zinc-500">
              No teams registered in this tournament yet.
            </div>
          ) : !hasPools ? (
            /* Single Unified League Points Table */
            <div className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden">
              <div className="px-6 py-3.5 border-b border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <span className="font-display text-sm font-semibold text-white">
                    All Teams Standings
                  </span>
                  {qualifierCutoff > 0 && (
                    <span>· Top {qualifierCutoff} Knockout Zone</span>
                  )}
                </div>
                <span className="font-mono text-xs text-zinc-500">{rankedTeams.length} Teams</span>
              </div>
              {renderStandingsTable(rankedTeams, {
                cutoff: qualifierCutoff,
                showGroupColumn: false,
                allowQuickEdit: true,
              })}
            </div>
          ) : (
            <div className="space-y-6">
              {/* Section 1: Separate Points Table per Group (Group A, Group B, Group C, ...) */}
              {(tableScope === 'both' || tableScope === 'groups') && (
                <div className="space-y-4">
                  {assignedGroups.map((group) => {
                    const groupCutoff = getGroupQualifierCutoff(group.teams.length);
                    return (
                      <div
                        key={group.pool}
                        className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden"
                      >
                        <div className="px-6 py-3.5 border-b border-zinc-800 bg-[#0d0d11] flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-xs font-bold text-[#E11D2E]">
                              POOL {group.pool}
                            </span>
                            <h3 className="font-display text-base font-bold text-white">
                              {getPoolDisplayName(group.pool)} Points Table
                            </h3>
                            {groupCutoff > 0 && (
                              <span className="text-xs text-zinc-500">
                                · Top {groupCutoff} Qualify
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-xs tabular-nums text-zinc-400">
                            {group.teams.length} {group.teams.length === 1 ? 'Team' : 'Teams'}
                          </span>
                        </div>
                        {renderStandingsTable(group.teams, {
                          cutoff: groupCutoff,
                          showGroupColumn: false,
                          allowQuickEdit: true,
                        })}
                      </div>
                    );
                  })}

                  {unassignedTeams.length > 0 && (
                    <div className="bg-[#121216] border border-amber-800/40 rounded-xl overflow-hidden">
                      <div className="px-6 py-3.5 border-b border-zinc-800 bg-[#0d0d11] flex items-center justify-between">
                        <h3 className="font-display text-base font-semibold text-amber-300">
                          Unassigned Teams
                        </h3>
                        <span className="font-mono text-xs tabular-nums text-zinc-400">
                          {unassignedTeams.length}{' '}
                          {unassignedTeams.length === 1 ? 'Team' : 'Teams'}
                        </span>
                      </div>
                      {renderStandingsTable(unassignedTeams, {
                        cutoff: 0,
                        showGroupColumn: false,
                        allowQuickEdit: true,
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Section 2: Combined Overall All-Teams Points Table (Who Has More Points) */}
              {(tableScope === 'both' || tableScope === 'overall') && (
                <div className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden">
                  <div className="px-6 py-3.5 border-b border-zinc-800 bg-[#0d0d11] flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Trophy className="w-4 h-4 text-amber-400" />
                        <h3 className="font-display text-base font-bold text-white">
                          All Teams Overall Points Table
                        </h3>
                      </div>
                      <p className="text-xs text-zinc-400">
                        Combined leaderboard comparing every team across all groups strictly by highest points, GD, and goals.
                      </p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-zinc-400">
                      {rankedTeams.length} Teams Ranked #1–#{rankedTeams.length}
                    </span>
                  </div>
                  {renderStandingsTable(rankedTeams, {
                    cutoff: 0,
                    showGroupColumn: true,
                    allowQuickEdit: tableScope === 'overall',
                  })}
                </div>
              )}
            </div>
          )}

          {/* Top Auction Signings Leaderboard */}
          <div className="bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#E11D2E]" />
              <h2 className="font-display text-lg font-semibold text-white">
                Highest Auction Signings Leaderboard
              </h2>
            </div>

            {topSignings.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500">
                No players sold yet. Sold signings appear here in real time as the gavel drops.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {topSignings.map((p, idx) => {
                  const headerBits = [
                    `#${idx + 1}`,
                    p.ign?.trim() || '',
                    hasPlayerRating(p.rating) ? `Rating ${formatRating(p.rating)}` : '',
                  ].filter(Boolean);
                  const teamRoleBits = [p.soldToTeamName, p.role?.trim() || ''].filter(Boolean);

                  return (
                    <div
                      key={p.id}
                      className="bg-[#09090B] border border-zinc-800 rounded-lg p-4 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {p.photoUrl ? (
                          <img
                            src={p.photoUrl}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-lg object-cover border border-zinc-700 shrink-0 bg-zinc-900"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-lg border border-zinc-800 bg-zinc-900 flex items-center justify-center font-mono text-xs font-bold text-[#E11D2E] shrink-0">
                            {getPlayerMonogram(p.name, p.ign, 2)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-mono text-zinc-500 truncate">
                            {headerBits.join(' · ')}
                          </div>
                          <div className="text-sm font-semibold text-white truncate">{p.name}</div>
                          {teamRoleBits.length > 0 && (
                            <div className="text-xs text-zinc-400 truncate">
                              {teamRoleBits.join(' · ')}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="text-base font-bold text-[#E11D2E]">
                          {p.soldPrice.toLocaleString()}
                        </div>
                        {p.basePrice > 0 && (
                          <div className="text-[11px] text-zinc-500">Base {p.basePrice}</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: 2-Leg League Fixtures & Group Splitting */}
      {activeTab === 'fixtures' && (
        <MatchdayFixturesPanel
          tournament={tournament}
          teams={teams}
          players={players}
          leagueFixtures={leagueFixtures}
          allFixtures={fixtures}
          isAdmin={isAdmin}
        />
      )}

      {/* Tab 3: Dynamic Knockout Bracket Layout */}
      {activeTab === 'knockout' && (
        <KnockoutBracketPanel
          tournament={tournament}
          teams={teams}
          players={players}
          knockoutFixtures={knockoutFixtures}
          allFixtures={fixtures}
          isAdmin={isAdmin}
        />
      )}

      {/* Tab 4: Tournament Awards & Player Growth Points Table */}
      {activeTab === 'awards' && (
        <TournamentAwardsPanel
          tournament={tournament}
          teams={teams}
          players={players}
          fixtures={fixtures}
          isAdmin={isAdmin}
        />
      )}

      {/* Tab 5: Official Champions, Runner-Up & Award Winner Certificates */}
      {activeTab === 'certificates' && (
        <CertificatesStudioPanel
          tournament={tournament}
          teams={teams}
          players={players}
          knockoutFixtures={knockoutFixtures}
          isAdmin={isAdmin}
        />
      )}
    </div>
  );
};
