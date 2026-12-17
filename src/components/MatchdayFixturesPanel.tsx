import React, {useEffect, useMemo, useState} from 'react';
import {
  CalendarDays,
  Check,
  Layers,
  RefreshCw,
  RotateCcw,
  Save,
  Shuffle,
  Trash2,
  Users,
} from 'lucide-react';
import {
  assignTeamsToPoolGroups,
  comparePoolLabels,
  getFixtureTeamPoints,
  getPoolDisplayName,
  getPoolLabelByIndex,
  groupTeamsByPool,
  normalizePoolGroup,
  previewLeagueScheduleSummary,
} from '../lib/fixturesGenerator';
import {
  batchUpdateTeamPools,
  clearStageFixtures,
  deleteSingleFixture,
  generateAndSaveLeagueFixtures,
  recalculateStandingsFromFixtures,
  saveLeagueMatchdayResults,
  updateTournamentSettings,
} from '../services/auctionService';
import type {Player, Team, Tournament, TournamentFixture} from '../types/auction';
import {FixtureMatchSheetModal} from './FixtureMatchSheetModal';

interface MatchdayFixturesPanelProps {
  tournament: Tournament;
  teams: Team[];
  players: Player[];
  leagueFixtures: TournamentFixture[];
  allFixtures: TournamentFixture[];
  isAdmin: boolean;
}

interface ScoreDraft {
  homeScore: string;
  awayScore: string;
  homeTeamPoints: string;
  awayTeamPoints: string;
  pointsCustom: boolean;
  notes: string;
}

export const MatchdayFixturesPanel: React.FC<MatchdayFixturesPanelProps> = ({
  tournament,
  teams,
  players,
  leagueFixtures,
  allFixtures,
  isAdmin,
}) => {
  const [poolFilter, setPoolFilter] = useState<string>('all');
  const [legFilter, setLegFilter] = useState<'all' | 1 | 2>('all');
  const [selectedMatchday, setSelectedMatchday] = useState<number | 'all'>(1);
  const [drafts, setDrafts] = useState<Record<string, ScoreDraft>>({});
  const [busyKey, setBusyKey] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [sheetFixture, setSheetFixture] = useState<TournamentFixture | null>(null);

  // Tournament match format state (Playing Lineup & Subs Allowed)
  const defaultPlay = tournament.playingLineupCount ?? Math.min(11, tournament.rosterLimit || 6);
  const defaultSubs =
    tournament.subLimitCount ?? Math.max(0, (tournament.rosterLimit || 6) - defaultPlay);
  const [playingFormatDraft, setPlayingFormatDraft] = useState<number>(defaultPlay);
  const [subFormatDraft, setSubFormatDraft] = useState<number>(defaultSubs);

  useEffect(() => {
    const p = tournament.playingLineupCount ?? Math.min(11, tournament.rosterLimit || 6);
    const s = tournament.subLimitCount ?? Math.max(0, (tournament.rosterLimit || 6) - p);
    setPlayingFormatDraft(p);
    setSubFormatDraft(s);
  }, [tournament.id, tournament.playingLineupCount, tournament.subLimitCount, tournament.rosterLimit]);

  // Pool split controls
  const [splitMode, setSplitMode] = useState<'byGroupCount' | 'byGroupSize'>('byGroupCount');
  const [groupCountInput, setGroupCountInput] = useState<number>(2);
  const [groupSizeInput, setGroupSizeInput] = useState<number>(4);
  const [drawStrategy, setDrawStrategy] = useState<'random' | 'snake' | 'sequential'>('random');

  const teamMap = useMemo(() => {
    const map = new Map<string, Team>();
    for (const t of teams) map.set(t.id, t);
    return map;
  }, [teams]);

  const {assignedGroups, unassignedTeams, hasPools} = useMemo(
    () => groupTeamsByPool(teams),
    [teams],
  );

  const scheduleSummary = useMemo(() => previewLeagueScheduleSummary(teams), [teams]);

  // Dynamic pool options for manual per-team reassignment: all active pools + next available label
  const manualPoolOptions = useMemo(() => {
    const labels = assignedGroups.map((g) => g.pool);
    const ensureCount = Math.max(2, labels.length + 1);
    const set = new Set<string>(labels);
    for (let i = 0; i < ensureCount; i++) {
      set.add(getPoolLabelByIndex(i));
    }
    return Array.from(set).sort(comparePoolLabels);
  }, [assignedGroups]);

  const fixturePools = useMemo(() => {
    const set = new Set<string>();
    for (const fx of leagueFixtures) {
      const p = normalizePoolGroup(fx.poolGroup);
      if (p) set.add(p);
    }
    return Array.from(set).sort(comparePoolLabels);
  }, [leagueFixtures]);

  useEffect(() => {
    if (poolFilter !== 'all' && !fixturePools.includes(poolFilter)) {
      setPoolFilter('all');
    }
  }, [fixturePools, poolFilter]);

  const fixturesMatchingPool = useMemo(() => {
    if (poolFilter === 'all') return leagueFixtures;
    return leagueFixtures.filter((fx) => normalizePoolGroup(fx.poolGroup) === poolFilter);
  }, [leagueFixtures, poolFilter]);

  const matchdays = useMemo(() => {
    const nums = Array.from(new Set(fixturesMatchingPool.map((f) => f.matchday))).sort(
      (a, b) => a - b,
    );
    return nums;
  }, [fixturesMatchingPool]);

  const filteredMatchdays = useMemo(() => {
    if (legFilter === 'all') return matchdays;
    const allowed = new Set(
      fixturesMatchingPool.filter((f) => f.leg === legFilter).map((f) => f.matchday),
    );
    return matchdays.filter((md) => allowed.has(md));
  }, [matchdays, legFilter, fixturesMatchingPool]);

  // Keep selectedMatchday valid when filters or fixtures change
  useEffect(() => {
    if (filteredMatchdays.length === 0) {
      setSelectedMatchday('all');
      return;
    }
    if (selectedMatchday !== 'all' && !filteredMatchdays.includes(selectedMatchday)) {
      const firstIncomplete = filteredMatchdays.find((md) =>
        fixturesMatchingPool.some((f) => f.matchday === md && f.status !== 'completed'),
      );
      setSelectedMatchday(firstIncomplete ?? filteredMatchdays[0]);
    }
  }, [filteredMatchdays, selectedMatchday, fixturesMatchingPool]);

  // Sync draft inputs from live Firestore fixture records
  useEffect(() => {
    setDrafts((prev) => {
      const next: Record<string, ScoreDraft> = {};
      for (const fx of leagueFixtures) {
        const existing = prev[fx.id];
        const pts = getFixtureTeamPoints(fx);
        const hasStoredPts =
          typeof fx.homeTeamPoints === 'number' || typeof fx.awayTeamPoints === 'number';
        next[fx.id] = {
          homeScore:
            fx.homeScore !== null ? String(fx.homeScore) : existing?.homeScore ?? '',
          awayScore:
            fx.awayScore !== null ? String(fx.awayScore) : existing?.awayScore ?? '',
          homeTeamPoints:
            fx.status === 'completed'
              ? String(pts.homePoints)
              : existing?.homeTeamPoints ?? '',
          awayTeamPoints:
            fx.status === 'completed'
              ? String(pts.awayPoints)
              : existing?.awayTeamPoints ?? '',
          pointsCustom: hasStoredPts || Boolean(existing?.pointsCustom),
          notes: fx.notes || existing?.notes || '',
        };
      }
      return next;
    });
  }, [leagueFixtures]);

  const visibleFixtures = useMemo(() => {
    return fixturesMatchingPool.filter((fx) => {
      if (legFilter !== 'all' && fx.leg !== legFilter) return false;
      if (selectedMatchday !== 'all' && fx.matchday !== selectedMatchday) return false;
      return true;
    });
  }, [fixturesMatchingPool, legFilter, selectedMatchday]);

  // Group visible fixtures cleanly by (matchday + poolGroup) so each pool matchday saves independently
  const groupedVisible = useMemo(() => {
    const map = new Map<
      string,
      {key: string; matchday: number; poolGroup: string; fixtures: TournamentFixture[]}
    >();
    for (const fx of visibleFixtures) {
      const pool = normalizePoolGroup(fx.poolGroup);
      const key = `${fx.matchday}::${pool}`;
      const existing = map.get(key);
      if (existing) {
        existing.fixtures.push(fx);
      } else {
        map.set(key, {
          key,
          matchday: fx.matchday,
          poolGroup: pool,
          fixtures: [fx],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.matchday !== b.matchday) return a.matchday - b.matchday;
      return comparePoolLabels(a.poolGroup, b.poolGroup);
    });
  }, [visibleFixtures]);

  const completedCount = useMemo(
    () => leagueFixtures.filter((f) => f.status === 'completed').length,
    [leagueFixtures],
  );

  // Live preview of what the current Pool Split controls would create
  const splitTargetValue = splitMode === 'byGroupCount' ? groupCountInput : groupSizeInput;
  const splitPreviewStats = useMemo(() => {
    if (teams.length < 2) return null;
    const raw = Math.max(2, Math.round(splitTargetValue || 2));
    if (splitMode === 'byGroupCount') {
      const count = Math.max(1, Math.min(teams.length, raw));
      const minSize = Math.floor(teams.length / count);
      const maxSize = Math.ceil(teams.length / count);
      const labels = Array.from({length: count}, (_, i) => getPoolLabelByIndex(i));
      return {
        groupCount: count,
        labelsPreview:
          labels.length <= 6
            ? labels.map((l) => `Group ${l}`).join(', ')
            : `Group A … Group ${labels[labels.length - 1]} (${labels.length} Groups)`,
        sizeText: minSize === maxSize ? `${minSize} teams each` : `${minSize}–${maxSize} teams each`,
      };
    }
    const targetSize = Math.max(2, Math.min(teams.length, raw));
    const count = Math.max(1, Math.ceil(teams.length / targetSize));
    const labels = Array.from({length: count}, (_, i) => getPoolLabelByIndex(i));
    return {
      groupCount: count,
      labelsPreview:
        labels.length <= 6
          ? labels.map((l) => `Group ${l}`).join(', ')
          : `Group A … Group ${labels[labels.length - 1]} (${labels.length} Groups)`,
      sizeText: `up to ${targetSize} teams per group`,
    };
  }, [teams.length, splitMode, splitTargetValue]);

  const handleApplyPoolSplit = async (alsoGenerateFixtures: boolean) => {
    if (teams.length < 2) return;
    setErrorMessage('');
    setStatusMessage('');
    setBusyKey(alsoGenerateFixtures ? 'split_and_gen' : 'split_only');
    try {
      const assignments = assignTeamsToPoolGroups(teams, {
        mode: splitMode,
        value: splitTargetValue,
        strategy: drawStrategy,
      });
      await batchUpdateTeamPools(tournament.id, assignments);

      const poolById = new Map(assignments.map((a) => [a.teamId, a.poolGroup]));
      const updatedTeams = teams.map((t) => ({
        ...t,
        poolGroup: poolById.get(t.id) ?? '',
      }));
      const distinctPools = Array.from(new Set(assignments.map((a) => a.poolGroup))).sort(
        comparePoolLabels,
      );

      if (alsoGenerateFixtures) {
        const count = await generateAndSaveLeagueFixtures(
          tournament.id,
          updatedTeams,
          leagueFixtures,
        );
        setConfirmRegenerate(false);
        setPoolFilter('all');
        setLegFilter('all');
        setSelectedMatchday(1);
        setStatusMessage(
          `Created ${distinctPools.length} Pool Group${distinctPools.length === 1 ? '' : 's'} (${distinctPools.map((p) => `Group ${p}`).join(', ')}) and generated ${count} two-leg group fixtures.`,
        );
      } else {
        setStatusMessage(
          `Assigned ${teams.length} teams across ${distinctPools.length} Pool Group${distinctPools.length === 1 ? '' : 's'}: ${distinctPools.map((p) => `Group ${p}`).join(', ')}.`,
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to assign team groups.');
    } finally {
      setBusyKey('');
    }
  };

  const handleMoveSingleTeamPool = async (teamId: string, nextPool: string) => {
    setErrorMessage('');
    setStatusMessage('');
    setBusyKey(`move_${teamId}`);
    try {
      await batchUpdateTeamPools(tournament.id, [{teamId, poolGroup: nextPool}]);
      const t = teamMap.get(teamId);
      setStatusMessage(
        nextPool
          ? `Moved ${t?.name || 'team'} to Group ${nextPool}.`
          : `Removed ${t?.name || 'team'} from pool groups.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to move team.');
    } finally {
      setBusyKey('');
    }
  };

  const handleClearPools = async () => {
    if (teams.length === 0) return;
    setErrorMessage('');
    setStatusMessage('');
    setBusyKey('clear_pools');
    try {
      await batchUpdateTeamPools(
        tournament.id,
        teams.map((t) => ({teamId: t.id, poolGroup: ''})),
      );
      setPoolFilter('all');
      setStatusMessage('Cleared all Pool Groups. All teams are back in single-league mode.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to clear pools.');
    } finally {
      setBusyKey('');
    }
  };

  const handleGenerate = async () => {
    setErrorMessage('');
    setStatusMessage('');
    setBusyKey('generate');
    try {
      const count = await generateAndSaveLeagueFixtures(tournament.id, teams, leagueFixtures);
      setConfirmRegenerate(false);
      setPoolFilter('all');
      setLegFilter('all');
      setSelectedMatchday(1);
      setStatusMessage(
        scheduleSummary.isPooled
          ? `Generated ${count} two-leg fixtures across ${scheduleSummary.poolCount} Pool Groups (${assignedGroups.map((g) => `Group ${g.pool}`).join(', ')}).`
          : `Generated ${count} two-leg fixtures across ${scheduleSummary.maxMatchdays} matchdays (Leg 1 Home + Leg 2 Reverse).`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to generate fixtures.');
    } finally {
      setBusyKey('');
    }
  };

  const handleClearAll = async () => {
    setErrorMessage('');
    setStatusMessage('');
    setBusyKey('clear');
    try {
      await clearStageFixtures(tournament.id, leagueFixtures, tournament.name);
      setStatusMessage('Cleared all 2-leg league fixtures (saved to Recycle Bin for 10 days).');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to clear fixtures.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSyncStandings = async () => {
    setErrorMessage('');
    setStatusMessage('');
    setBusyKey('sync');
    try {
      await recalculateStandingsFromFixtures(tournament.id, teams, allFixtures);
      setStatusMessage('Points Table recalculated from all completed 2-leg fixtures.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to sync standings.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSaveMatchFormat = async () => {
    setErrorMessage('');
    setStatusMessage('');
    setBusyKey('format');
    try {
      const play = Math.max(1, Math.min(50, Math.round(Number(playingFormatDraft) || 1)));
      const subs = Math.max(0, Math.min(30, Math.round(Number(subFormatDraft) || 0)));
      await updateTournamentSettings(tournament.id, {
        playingLineupCount: play,
        subLimitCount: subs,
      });
      setStatusMessage(
        `Saved match format: ${play} Playing Starters + ${subs} Substitute${subs === 1 ? '' : 's'} allowed per match.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not update tournament format.');
    } finally {
      setBusyKey('');
    }
  };

  const updateDraft = (fixtureId: string, patch: Partial<ScoreDraft>) => {
    setDrafts((prev) => {
      const cur: ScoreDraft = prev[fixtureId] || {
        homeScore: '',
        awayScore: '',
        homeTeamPoints: '',
        awayTeamPoints: '',
        pointsCustom: false,
        notes: '',
      };
      const next: ScoreDraft = {...cur, ...patch};

      // Auto-sync default 3/1/0 team points when score edits unless manually customized
      const changingScore = patch.homeScore !== undefined || patch.awayScore !== undefined;
      if (changingScore && !next.pointsCustom && patch.homeTeamPoints === undefined && patch.awayTeamPoints === undefined) {
        const hTrim = next.homeScore.trim();
        const aTrim = next.awayScore.trim();
        if (
          hTrim !== '' &&
          aTrim !== '' &&
          Number.isFinite(Number(hTrim)) &&
          Number.isFinite(Number(aTrim))
        ) {
          const h = Math.round(Number(hTrim));
          const a = Math.round(Number(aTrim));
          next.homeTeamPoints = h > a ? '3' : h === a ? '1' : '0';
          next.awayTeamPoints = a > h ? '3' : a === h ? '1' : '0';
        } else {
          next.homeTeamPoints = '';
          next.awayTeamPoints = '';
        }
      }

      return {
        ...prev,
        [fixtureId]: next,
      };
    });
  };

  const parseScoreInput = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.min(999, Math.round(parsed));
  };

  const parsePointsInput = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.min(100, Math.round(parsed));
  };

  const handleSaveSingleFixture = async (fx: TournamentFixture) => {
    const d = drafts[fx.id];
    if (!d) return;
    const homeScore = parseScoreInput(d.homeScore);
    const awayScore = parseScoreInput(d.awayScore);
    if ((homeScore === null) !== (awayScore === null)) {
      setErrorMessage(
        `Enter both scores for ${fx.homeTeamCode} vs ${fx.awayTeamCode}, or leave both blank.`,
      );
      return;
    }

    const homeTeamPoints =
      homeScore !== null && awayScore !== null ? parsePointsInput(d.homeTeamPoints) : null;
    const awayTeamPoints =
      homeScore !== null && awayScore !== null ? parsePointsInput(d.awayTeamPoints) : null;

    setErrorMessage('');
    setStatusMessage('');
    setBusyKey(fx.id);
    try {
      await saveLeagueMatchdayResults(
        tournament.id,
        [
          {
            fixtureId: fx.id,
            homeScore,
            awayScore,
            homeTeamPoints,
            awayTeamPoints,
            notes: d.notes,
          },
        ],
        teams,
        allFixtures,
        true,
        {players},
      );
      setStatusMessage(
        homeScore !== null && awayScore !== null
          ? `Saved ${fx.homeTeamCode} ${homeScore}-${awayScore} ${fx.awayTeamCode} and updated Group & Overall Points Tables.`
          : `Reset ${fx.homeTeamCode} vs ${fx.awayTeamCode} to Scheduled and updated Points Tables.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not save match score.');
    } finally {
      setBusyKey('');
    }
  };

  const handleResetSingleFixture = async (fx: TournamentFixture) => {
    setErrorMessage('');
    setStatusMessage('');
    setBusyKey(fx.id);
    try {
      updateDraft(fx.id, {
        homeScore: '',
        awayScore: '',
        homeTeamPoints: '',
        awayTeamPoints: '',
        pointsCustom: false,
      });
      await saveLeagueMatchdayResults(
        tournament.id,
        [
          {
            fixtureId: fx.id,
            homeScore: null,
            awayScore: null,
            homeTeamPoints: null,
            awayTeamPoints: null,
            notes: drafts[fx.id]?.notes ?? fx.notes,
          },
        ],
        teams,
        allFixtures,
        true,
        {players},
      );
      setStatusMessage(
        `Cleared score for ${fx.homeTeamCode} vs ${fx.awayTeamCode} and synced Points Tables.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not reset fixture.');
    } finally {
      setBusyKey('');
    }
  };

  const handleDeleteSingleFixture = async (fx: TournamentFixture) => {
    setErrorMessage('');
    setStatusMessage('');
    setBusyKey(`del_${fx.id}`);
    try {
      await deleteSingleFixture(tournament.id, fx.id);
      setStatusMessage(`Removed fixture ${fx.homeTeamCode} vs ${fx.awayTeamCode}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not remove fixture.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSaveMatchdayBatch = async (
    groupKey: string,
    md: number,
    poolLabel: string,
    mdFixtures: TournamentFixture[],
  ) => {
    setErrorMessage('');
    setStatusMessage('');
    const updates = [];
    for (const fx of mdFixtures) {
      const d = drafts[fx.id];
      if (!d) continue;
      const homeScore = parseScoreInput(d.homeScore);
      const awayScore = parseScoreInput(d.awayScore);
      if ((homeScore === null) !== (awayScore === null)) {
        setErrorMessage(
          `Incomplete score on Matchday ${md}: enter both Home and Away scores for ${fx.homeTeamCode} vs ${fx.awayTeamCode}.`,
        );
        return;
      }
      const homeTeamPoints =
        homeScore !== null && awayScore !== null ? parsePointsInput(d.homeTeamPoints) : null;
      const awayTeamPoints =
        homeScore !== null && awayScore !== null ? parsePointsInput(d.awayTeamPoints) : null;
      updates.push({
        fixtureId: fx.id,
        homeScore,
        awayScore,
        homeTeamPoints,
        awayTeamPoints,
        notes: d.notes,
      });
    }

    if (updates.length === 0) return;
    setBusyKey(`md_${groupKey}`);
    try {
      await saveLeagueMatchdayResults(tournament.id, updates, teams, allFixtures, true, {players});
      setStatusMessage(
        `${poolLabel ? `Group ${poolLabel} · ` : ''}Matchday ${md} results saved and Group & Overall Points Tables updated.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save matchday results.');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Admin Control & Schedule Summary Bar */}
      <div className="bg-[#121216] border border-zinc-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#E11D2E]" />
            <h2 className="font-display text-lg font-semibold text-white">
              {scheduleSummary.isPooled
                ? `Pool Group Fixtures (${assignedGroups.map((g) => `Group ${g.pool}`).join(' · ')})`
                : '2-Leg League Fixtures (Home & Away)'}
            </h2>
          </div>
          <div className="text-xs text-zinc-400 font-mono tabular-nums">
            {teams.length} Teams ·{' '}
            {leagueFixtures.length > 0
              ? `${completedCount}/${leagueFixtures.length} Matches Completed · ${
                  scheduleSummary.isPooled
                    ? `${fixturePools.length || assignedGroups.length} Pool Groups`
                    : `${matchdays.length} Matchdays`
                }`
              : teams.length >= 2
                ? scheduleSummary.isPooled
                  ? `Ready to schedule ${scheduleSummary.totalMatches} pool matches across ${scheduleSummary.poolCount} groups`
                  : `Ready to schedule ${scheduleSummary.totalMatches} matches across ${scheduleSummary.maxMatchdays} matchdays`
                : 'Add at least 2 teams to generate a 2-leg schedule'}
          </div>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            {leagueFixtures.length > 0 && (
              <button
                type="button"
                disabled={busyKey !== ''}
                onClick={() => void handleSyncStandings()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyKey === 'sync' ? 'animate-spin' : ''}`} />
                Sync Points Tables
              </button>
            )}

            {leagueFixtures.length > 0 && !confirmRegenerate ? (
              <button
                type="button"
                disabled={busyKey !== '' || teams.length < 2}
                onClick={() => setConfirmRegenerate(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {scheduleSummary.isPooled ? 'Regenerate Pool Schedule' : 'Regenerate 2-Leg Schedule'}
              </button>
            ) : confirmRegenerate ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busyKey !== ''}
                  onClick={() => void handleGenerate()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  Confirm Rebuild
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRegenerate(false)}
                  className="px-3 py-2 text-xs text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800 rounded-lg whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busyKey !== '' || teams.length < 2}
                onClick={() => void handleGenerate()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <CalendarDays className="w-3.5 h-3.5" />
                {busyKey === 'generate'
                  ? 'Generating...'
                  : scheduleSummary.isPooled
                    ? 'Generate Pool Fixtures'
                    : 'Generate 2-Leg Fixtures'}
              </button>
            )}

            {leagueFixtures.length > 0 && (
              <button
                type="button"
                disabled={busyKey !== ''}
                onClick={() => void handleClearAll()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-300 bg-red-950/40 hover:bg-red-950/70 border border-red-900/60 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      {/* Tournament Match Format Bar (Playing Lineup & Subs Allowed) */}
      <div className="bg-[#121216] border border-zinc-800 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <Users className="w-4 h-4 text-[#E11D2E] shrink-0" />
          <span className="font-semibold text-white">Tournament Match Format:</span>
          <span className="font-mono text-emerald-400">
            {defaultPlay} Playing Starters
          </span>
          <span className="text-zinc-600">+</span>
          <span className="font-mono text-sky-300">
            {defaultSubs} Substitute{defaultSubs === 1 ? '' : 's'} Allowed
          </span>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 text-zinc-400">
              Playing
              <input
                type="number"
                min={1}
                max={50}
                value={playingFormatDraft}
                onChange={(e) => setPlayingFormatDraft(Number(e.target.value))}
                className="w-14 px-2 py-1 text-center font-mono bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-white outline-none"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-zinc-400">
              Subs
              <input
                type="number"
                min={0}
                max={30}
                value={subFormatDraft}
                onChange={(e) => setSubFormatDraft(Number(e.target.value))}
                className="w-14 px-2 py-1 text-center font-mono bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-white outline-none"
              />
            </label>
            <button
              type="button"
              disabled={busyKey !== ''}
              onClick={() => void handleSaveMatchFormat()}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              {busyKey === 'format' ? 'Saving...' : 'Save Format'}
            </button>
          </div>
        )}
      </div>

      {/* Pool / Group Splitter & Assignment Studio */}
      {(isAdmin || hasPools) && teams.length >= 2 && (
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#E11D2E]" />
                <h3 className="font-display text-base font-semibold text-white">
                  Pool Groups Setup (Group A, B, C, …)
                </h3>
              </div>
              <p className="text-xs text-zinc-400">
                Divide teams into 2 or more pools (4, 6, 8, 10+ teams per group across Group A, B, C, …) to create separate group points tables and group-stage fixtures.
              </p>
            </div>

            {isAdmin && hasPools && (
              <button
                type="button"
                disabled={busyKey !== ''}
                onClick={() => void handleClearPools()}
                className="self-start lg:self-auto px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                Clear All Groups
              </button>
            )}
          </div>

          {isAdmin && (
            <div className="bg-[#09090B] border border-zinc-800/90 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Split Mode Switcher */}
                <div className="inline-flex items-center gap-1 p-1 bg-[#121216] border border-zinc-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setSplitMode('byGroupCount')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      splitMode === 'byGroupCount'
                        ? 'bg-[#E11D2E] text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Split into N Groups (A, B, C…)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitMode('byGroupSize')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      splitMode === 'byGroupSize'
                        ? 'bg-[#E11D2E] text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Teams Per Group (4, 6, 8, 10…)
                  </button>
                </div>

                {/* Preset Buttons + Custom Count */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {splitMode === 'byGroupCount' ? (
                    <>
                      {[2, 3, 4, 6].map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => setGroupCountInput(cnt)}
                          className={`px-2.5 py-1.5 text-xs font-mono rounded-md border transition-colors whitespace-nowrap ${
                            groupCountInput === cnt
                              ? 'bg-zinc-100 text-zinc-950 border-zinc-100 font-semibold'
                              : 'bg-[#121216] text-zinc-300 border-zinc-800 hover:border-zinc-700'
                          }`}
                        >
                          {cnt} Groups
                        </button>
                      ))}
                      <label className="inline-flex items-center gap-1.5 ml-1 text-xs text-zinc-400">
                        Custom:
                        <input
                          type="number"
                          min={2}
                          max={Math.max(2, teams.length)}
                          value={groupCountInput}
                          onChange={(e) =>
                            setGroupCountInput(
                              Math.max(2, Math.min(teams.length, Number(e.target.value) || 2)),
                            )
                          }
                          className="w-16 px-2 py-1 text-xs font-mono tabular-nums bg-[#121216] border border-zinc-700 focus:border-[#E11D2E] rounded text-white outline-none"
                        />
                      </label>
                    </>
                  ) : (
                    <>
                      {[4, 6, 8, 10].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setGroupSizeInput(sz)}
                          className={`px-2.5 py-1.5 text-xs font-mono rounded-md border transition-colors whitespace-nowrap ${
                            groupSizeInput === sz
                              ? 'bg-zinc-100 text-zinc-950 border-zinc-100 font-semibold'
                              : 'bg-[#121216] text-zinc-300 border-zinc-800 hover:border-zinc-700'
                          }`}
                        >
                          {sz} / Group
                        </button>
                      ))}
                      <label className="inline-flex items-center gap-1.5 ml-1 text-xs text-zinc-400">
                        Custom:
                        <input
                          type="number"
                          min={2}
                          max={Math.max(2, teams.length)}
                          value={groupSizeInput}
                          onChange={(e) =>
                            setGroupSizeInput(
                              Math.max(2, Math.min(teams.length, Number(e.target.value) || 2)),
                            )
                          }
                          className="w-16 px-2 py-1 text-xs font-mono tabular-nums bg-[#121216] border border-zinc-700 focus:border-[#E11D2E] rounded text-white outline-none"
                        />
                      </label>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-zinc-800/70">
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    aria-label="Group draw strategy"
                    value={drawStrategy}
                    onChange={(e) =>
                      setDrawStrategy(e.target.value as 'random' | 'snake' | 'sequential')
                    }
                    className="px-3 py-1.5 text-xs bg-[#121216] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-zinc-200 outline-none"
                  >
                    <option value="random">Random Pool Draw</option>
                    <option value="snake">Balanced Snake Seed (Points / Rank)</option>
                    <option value="sequential">Sequential Team Order</option>
                  </select>

                  {splitPreviewStats && (
                    <span className="text-xs text-zinc-400 font-mono">
                      Preview: <span className="text-zinc-200">{splitPreviewStats.labelsPreview}</span> ·{' '}
                      {splitPreviewStats.sizeText}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyKey !== ''}
                    onClick={() => void handleApplyPoolSplit(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    {busyKey === 'split_only' ? 'Assigning...' : 'Assign Groups'}
                  </button>
                  <button
                    type="button"
                    disabled={busyKey !== ''}
                    onClick={() => void handleApplyPoolSplit(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <CalendarDays className="w-3.5 h-3.5" />
                    {busyKey === 'split_and_gen'
                      ? 'Building Groups & Fixtures...'
                      : 'Split Groups & Generate Fixtures'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Live Group Cards with Per-Team Manual Assignment */}
          {hasPools && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {assignedGroups.map((grp) => (
                <div
                  key={grp.pool}
                  className="bg-[#09090B] border border-zinc-800 rounded-lg p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2">
                    <span className="font-display text-sm font-bold text-white">
                      {getPoolDisplayName(grp.pool)}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                      {grp.teams.length} {grp.teams.length === 1 ? 'Team' : 'Teams'} ·{' '}
                      {grp.teams.length >= 2
                        ? `${grp.teams.length * (grp.teams.length - 1)} Matches`
                        : 'Needs 2+ teams'}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {grp.teams.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 text-xs py-1 px-2 rounded bg-[#121216] border border-zinc-800/60"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-1.5 h-4 rounded-sm shrink-0"
                            style={{backgroundColor: t.accentColor}}
                          />
                          <span className="text-zinc-100 font-medium truncate">{t.name}</span>
                          <span className="font-mono text-[10px] text-zinc-500 shrink-0">
                            {t.shortCode}
                          </span>
                        </div>
                        {isAdmin && (
                          <select
                            aria-label={`Pool for ${t.name}`}
                            disabled={busyKey !== ''}
                            value={grp.pool}
                            onChange={(e) => void handleMoveSingleTeamPool(t.id, e.target.value)}
                            className="px-2 py-0.5 text-[11px] font-mono bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-zinc-200 outline-none shrink-0"
                          >
                            {manualPoolOptions.map((opt) => (
                              <option key={opt} value={opt}>
                                Grp {opt}
                              </option>
                            ))}
                            <option value="">Unassigned</option>
                          </select>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {unassignedTeams.length > 0 && (
                <div className="bg-[#09090B] border border-amber-800/40 rounded-lg p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2">
                    <span className="font-display text-sm font-bold text-amber-300">
                      Unassigned Teams
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                      {unassignedTeams.length}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {unassignedTeams.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 text-xs py-1 px-2 rounded bg-[#121216] border border-zinc-800/60"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-1.5 h-4 rounded-sm shrink-0"
                            style={{backgroundColor: t.accentColor}}
                          />
                          <span className="text-zinc-200 truncate">{t.name}</span>
                        </div>
                        {isAdmin && (
                          <select
                            aria-label={`Assign pool for ${t.name}`}
                            disabled={busyKey !== ''}
                            value=""
                            onChange={(e) => void handleMoveSingleTeamPool(t.id, e.target.value)}
                            className="px-2 py-0.5 text-[11px] font-mono bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-zinc-200 outline-none shrink-0"
                          >
                            <option value="">Unassigned</option>
                            {manualPoolOptions.map((opt) => (
                              <option key={opt} value={opt}>
                                Grp {opt}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {scheduleSummary.singleTeamPools.length > 0 && (
            <div className="text-xs text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded-lg px-3.5 py-2">
              {scheduleSummary.singleTeamPools.map((p) => `Group ${p}`).join(', ')} currently has only 1 team — assign at least 2 teams per group to generate matches for it.
            </div>
          )}
        </div>
      )}

      {statusMessage && (
        <div className="rounded-lg bg-emerald-950/40 border border-emerald-900/70 px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage('')}
            className="text-emerald-300 hover:text-white text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-lg bg-red-950/50 border border-red-900/70 px-4 py-2.5 text-xs text-red-200 flex items-center justify-between gap-3">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage('')}
            className="text-red-300 hover:text-white text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {leagueFixtures.length === 0 ? (
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-zinc-200">
            No 2-Leg Matchday Fixtures Generated Yet
          </p>
          <p className="text-xs text-zinc-400 max-w-lg mx-auto leading-relaxed">
            {teams.length < 2
              ? 'Register at least 2 teams in Super Admin to split teams into Pool Groups (A, B, C...) and generate 2-leg round-robin fixtures.'
              : isAdmin
                ? hasPools
                  ? `Your teams are organized into ${assignedGroups.length} Pool Groups (${assignedGroups.map((g) => `Group ${g.pool}`).join(', ')}). Click "Generate Pool Fixtures" above to create ${scheduleSummary.totalMatches} Home & Away group-stage matches.`
                  : `Use the Pool Groups Setup panel above to split teams into Group A, B, C... (or click "Generate 2-Leg Fixtures" for a single combined league schedule of ${scheduleSummary.totalMatches} matches).`
                : 'Waiting for the Tournament Admin to publish the matchday fixture schedule.'}
          </p>
        </div>
      ) : (
        <>
          {/* Pool Filter + Leg Filter & Matchday Selector Toolbar */}
          <div className="space-y-3">
            {fixturePools.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPoolFilter('all')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                    poolFilter === 'all'
                      ? 'bg-[#E11D2E] text-white border-[#E11D2E]'
                      : 'bg-[#121216] text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
                  }`}
                >
                  All Groups ({leagueFixtures.length})
                </button>
                {fixturePools.map((pool) => {
                  const pCount = leagueFixtures.filter(
                    (f) => normalizePoolGroup(f.poolGroup) === pool,
                  ).length;
                  const pDone = leagueFixtures.filter(
                    (f) => normalizePoolGroup(f.poolGroup) === pool && f.status === 'completed',
                  ).length;
                  const active = poolFilter === pool;
                  return (
                    <button
                      key={pool}
                      type="button"
                      onClick={() => setPoolFilter(pool)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#E11D2E] text-white border-[#E11D2E] font-semibold'
                          : 'bg-[#121216] text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
                      }`}
                    >
                      Group {pool}{' '}
                      <span className={`font-mono text-[11px] ${active ? 'text-white/80' : 'text-zinc-500'}`}>
                        {pDone}/{pCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-[#121216] border border-zinc-800 rounded-lg self-start">
                {(
                  [
                    {id: 'all', label: 'All Legs'},
                    {id: 1, label: 'Leg 1 · Home'},
                    {id: 2, label: 'Leg 2 · Reverse'},
                  ] as const
                ).map((tab) => (
                  <button
                    key={String(tab.id)}
                    type="button"
                    onClick={() => setLegFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      legFilter === tab.id
                        ? 'bg-[#E11D2E] text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedMatchday('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    selectedMatchday === 'all'
                      ? 'bg-zinc-100 text-zinc-950 border-zinc-100'
                      : 'bg-[#121216] text-zinc-400 border-zinc-800 hover:text-white'
                  }`}
                >
                  All Matchdays
                </button>
                {filteredMatchdays.map((md) => {
                  const mdGames = fixturesMatchingPool.filter((f) => f.matchday === md);
                  const mdDone = mdGames.filter((f) => f.status === 'completed').length;
                  const active = selectedMatchday === md;
                  return (
                    <button
                      key={md}
                      type="button"
                      onClick={() => setSelectedMatchday(md)}
                      className={`px-3 py-1.5 text-xs font-mono tabular-nums rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-zinc-100 text-zinc-950 border-zinc-100 font-semibold'
                          : 'bg-[#121216] text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
                      }`}
                    >
                      MD {md}{' '}
                      <span className={active ? 'text-zinc-600' : 'text-zinc-500'}>
                        {mdDone}/{mdGames.length}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Matchday Cards */}
          <div className="space-y-5">
            {groupedVisible.map((bucket) => {
              const {key: groupKey, matchday: md, poolGroup: poolLabel, fixtures: mdFixtures} = bucket;
              const legNum = mdFixtures[0]?.leg ?? 1;
              const playingIds = new Set<string>();
              mdFixtures.forEach((f) => {
                playingIds.add(f.homeTeamId);
                playingIds.add(f.awayTeamId);
              });

              // Compute Bye teams strictly within the same Pool Group (or all teams in single league)
              const poolRoster = poolLabel
                ? teams.filter((t) => normalizePoolGroup(t.poolGroup) === poolLabel)
                : teams;
              const byeTeams = poolRoster.filter((t) => !playingIds.has(t.id));
              const mdDone = mdFixtures.filter((f) => f.status === 'completed').length;

              return (
                <div
                  key={groupKey}
                  className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden"
                >
                  <div className="px-5 py-3.5 bg-[#0d0d11] border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5 text-sm">
                      {poolLabel && (
                        <>
                          <span className="font-mono text-xs font-bold text-[#E11D2E] tracking-wide">
                            GROUP {poolLabel}
                          </span>
                          <span className="text-zinc-600" aria-hidden="true">
                            ·
                          </span>
                        </>
                      )}
                      <span className="font-display font-bold text-white">Matchday {md}</span>
                      <span className="text-zinc-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs text-zinc-400">
                        {legNum === 1 ? 'Leg 1 (First Round)' : 'Leg 2 (Return Fixtures)'}
                      </span>
                      <span className="text-zinc-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-xs tabular-nums text-zinc-400">
                        {mdDone}/{mdFixtures.length} played
                      </span>
                    </div>

                    {isAdmin && (
                      <button
                        type="button"
                        disabled={busyKey !== ''}
                        onClick={() =>
                          void handleSaveMatchdayBatch(groupKey, md, poolLabel, mdFixtures)
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {busyKey === `md_${groupKey}`
                          ? 'Saving Matchday...'
                          : `Save ${poolLabel ? `Group ${poolLabel} ` : ''}MD ${md} & Update Tables`}
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-zinc-800/70">
                    {mdFixtures.map((fx) => {
                      const homeTeam = teamMap.get(fx.homeTeamId);
                      const awayTeam = teamMap.get(fx.awayTeamId);
                      const pts = getFixtureTeamPoints(fx);
                      const draft: ScoreDraft = drafts[fx.id] || {
                        homeScore: fx.homeScore !== null ? String(fx.homeScore) : '',
                        awayScore: fx.awayScore !== null ? String(fx.awayScore) : '',
                        homeTeamPoints:
                          fx.status === 'completed' ? String(pts.homePoints) : '',
                        awayTeamPoints:
                          fx.status === 'completed' ? String(pts.awayPoints) : '',
                        pointsCustom:
                          typeof fx.homeTeamPoints === 'number' ||
                          typeof fx.awayTeamPoints === 'number',
                        notes: fx.notes || '',
                      };
                      const homeWon = fx.status === 'completed' && fx.winnerTeamId === fx.homeTeamId;
                      const awayWon = fx.status === 'completed' && fx.winnerTeamId === fx.awayTeamId;
                      const isDraw =
                        fx.status === 'completed' &&
                        fx.homeScore !== null &&
                        fx.awayScore !== null &&
                        fx.homeScore === fx.awayScore;

                      const pStats = fx.playerStats || [];
                      const startersRecorded = pStats.filter((e) => e.role === 'starter').length;
                      const subsRecorded = pStats.filter((e) => e.role === 'sub').length;
                      const mvpNames = pStats
                        .filter((e) => e.mvp)
                        .map((e) => players.find((p) => p.id === e.playerId)?.name)
                        .filter(Boolean);

                      return (
                        <div
                          key={fx.id}
                          className="px-5 py-4 space-y-2.5 hover:bg-zinc-900/30 transition-colors"
                        >
                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            {/* Match Pairing & Scoreboard */}
                            <div className="flex-1 grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-3">
                              {/* Home Team */}
                              <div className="flex items-center sm:justify-end gap-2.5 min-w-0">
                                <div className="sm:text-right min-w-0">
                                  <div
                                    className={`text-sm font-semibold break-words ${
                                      homeWon ? 'text-emerald-300' : 'text-white'
                                    }`}
                                  >
                                    {fx.homeTeamName}
                                  </div>
                                  <div className="text-[11px] font-mono text-zinc-500 break-words">
                                    HOME · {fx.homeTeamCode}
                                    {homeTeam?.captainName ? ` · Capt: ${homeTeam.captainName}` : ''}
                                    {fx.status === 'completed' && (
                                      <span className="text-emerald-400 font-semibold">
                                        {' '}
                                        · +{pts.homePoints} pts
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <span
                                  className="w-2 h-7 rounded-sm shrink-0"
                                  style={{backgroundColor: homeTeam?.accentColor || '#E11D2E'}}
                                />
                              </div>

                              {/* Center Score & Team Points Editor */}
                              <div className="flex flex-col items-center justify-center gap-1 shrink-0">
                                <div className="flex items-center justify-center gap-2">
                                  {isAdmin ? (
                                    <>
                                      <input
                                        type="number"
                                        min={0}
                                        max={999}
                                        inputMode="numeric"
                                        aria-label={`${fx.homeTeamName} score`}
                                        placeholder="-"
                                        value={draft.homeScore}
                                        onChange={(e) =>
                                          updateDraft(fx.id, {homeScore: e.target.value})
                                        }
                                        className="w-14 px-2 py-1.5 text-center font-mono text-sm font-bold tabular-nums bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-white outline-none"
                                      />
                                      <span className="font-mono text-xs text-zinc-500">:</span>
                                      <input
                                        type="number"
                                        min={0}
                                        max={999}
                                        inputMode="numeric"
                                        aria-label={`${fx.awayTeamName} score`}
                                        placeholder="-"
                                        value={draft.awayScore}
                                        onChange={(e) =>
                                          updateDraft(fx.id, {awayScore: e.target.value})
                                        }
                                        className="w-14 px-2 py-1.5 text-center font-mono text-sm font-bold tabular-nums bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-white outline-none"
                                      />
                                    </>
                                  ) : (
                                    <div className="min-w-[84px] text-center font-mono text-base font-bold tabular-nums text-white bg-[#09090B] border border-zinc-800 rounded-lg px-3 py-1.5">
                                      {fx.status === 'completed' &&
                                      fx.homeScore !== null &&
                                      fx.awayScore !== null
                                        ? `${fx.homeScore} - ${fx.awayScore}`
                                        : 'vs'}
                                    </div>
                                  )}
                                </div>

                                {isAdmin && (
                                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-emerald-400">
                                    <span>Pts</span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      aria-label={`${fx.homeTeamName} team points`}
                                      placeholder="0"
                                      value={draft.homeTeamPoints}
                                      onChange={(e) =>
                                        updateDraft(fx.id, {
                                          homeTeamPoints: e.target.value,
                                          pointsCustom: true,
                                        })
                                      }
                                      className="w-10 px-1 py-0.5 text-center bg-[#09090B] border border-emerald-900/60 focus:border-emerald-400 rounded text-emerald-300 outline-none"
                                    />
                                    <span className="text-zinc-600">:</span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100}
                                      aria-label={`${fx.awayTeamName} team points`}
                                      placeholder="0"
                                      value={draft.awayTeamPoints}
                                      onChange={(e) =>
                                        updateDraft(fx.id, {
                                          awayTeamPoints: e.target.value,
                                          pointsCustom: true,
                                        })
                                      }
                                      className="w-10 px-1 py-0.5 text-center bg-[#09090B] border border-emerald-900/60 focus:border-emerald-400 rounded text-emerald-300 outline-none"
                                    />
                                  </div>
                                )}
                              </div>

                              {/* Away Team */}
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className="w-2 h-7 rounded-sm shrink-0"
                                  style={{backgroundColor: awayTeam?.accentColor || '#3B82F6'}}
                                />
                                <div className="min-w-0">
                                  <div
                                    className={`text-sm font-semibold break-words ${
                                      awayWon ? 'text-emerald-300' : 'text-white'
                                    }`}
                                  >
                                    {fx.awayTeamName}
                                  </div>
                                  <div className="text-[11px] font-mono text-zinc-500 break-words">
                                    AWAY · {fx.awayTeamCode}
                                    {awayTeam?.captainName ? ` · Capt: ${awayTeam.captainName}` : ''}
                                    {fx.status === 'completed' && (
                                      <span className="text-emerald-400 font-semibold">
                                        {' '}
                                        · +{pts.awayPoints} pts
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* Status / Admin Notes & Match Sheet / Save */}
                            <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2 shrink-0">
                              {(isAdmin || pStats.length > 0) && (
                                <button
                                  type="button"
                                  onClick={() => setSheetFixture(fx)}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                                    pStats.length > 0
                                      ? 'bg-sky-950/40 hover:bg-sky-900/50 border-sky-800/70 text-sky-200'
                                      : 'bg-[#09090B] hover:bg-zinc-800 border-zinc-700 text-zinc-200'
                                  }`}
                                >
                                  <Users className="w-3.5 h-3.5 text-sky-400" />
                                  {isAdmin
                                    ? pStats.length > 0
                                      ? `Lineup & Stats (${startersRecorded}+${subsRecorded})`
                                      : 'Lineup & Stats'
                                    : `Match Sheet (${pStats.length})`}
                                </button>
                              )}

                              {isAdmin ? (
                                <>
                                  <input
                                    type="text"
                                    maxLength={120}
                                    placeholder="Schedule / match note"
                                    value={draft.notes}
                                    onChange={(e) => updateDraft(fx.id, {notes: e.target.value})}
                                    className="w-36 px-2.5 py-1.5 text-xs bg-[#09090B] border border-zinc-800 focus:border-zinc-600 rounded-lg text-zinc-200 placeholder:text-zinc-600 outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={busyKey !== ''}
                                    onClick={() => void handleSaveSingleFixture(fx)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                                  >
                                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                                    {busyKey === fx.id ? 'Saving...' : 'Save'}
                                  </button>
                                  {fx.status === 'completed' && (
                                    <button
                                      type="button"
                                      disabled={busyKey !== ''}
                                      onClick={() => void handleResetSingleFixture(fx)}
                                      title="Clear result"
                                      aria-label="Clear match result"
                                      className="p-1.5 text-zinc-400 hover:text-amber-300 bg-zinc-900 border border-zinc-800 rounded-lg transition-colors disabled:opacity-50"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={busyKey !== ''}
                                    onClick={() => void handleDeleteSingleFixture(fx)}
                                    title={`Delete fixture ${fx.homeTeamCode} vs ${fx.awayTeamCode}`}
                                    aria-label={`Delete fixture ${fx.homeTeamCode} vs ${fx.awayTeamCode}`}
                                    className="p-1.5 text-zinc-500 hover:text-red-400 bg-zinc-900 border border-zinc-800 rounded-lg transition-colors disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              ) : (
                                <div className="text-right text-xs">
                                  <div
                                    className={
                                      fx.status === 'completed'
                                        ? isDraw
                                          ? 'text-amber-300 font-medium'
                                          : 'text-emerald-400 font-medium'
                                        : 'text-zinc-500'
                                    }
                                  >
                                    {fx.status === 'completed'
                                      ? isDraw
                                        ? 'Full Time · Draw'
                                        : 'Full Time'
                                      : 'Scheduled'}
                                  </div>
                                  {fx.notes && (
                                    <div className="text-[11px] text-zinc-500">{fx.notes}</div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          {pStats.length > 0 && (
                            <div className="text-[11px] font-mono text-zinc-400 flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 border-t border-zinc-800/50">
                              <span>
                                Lineup: <span className="text-emerald-400">{startersRecorded} Playing</span> ·{' '}
                                <span className="text-sky-300">{subsRecorded} Subs</span>
                              </span>
                              <span>
                                Player Score Total:{' '}
                                <span className="text-zinc-200">
                                  {pStats.reduce((s, e) => s + (e.matchScore ?? 0), 0)}
                                </span>
                              </span>
                              {mvpNames.length > 0 && (
                                <span className="text-amber-300">MVP: {mvpNames.join(', ')}</span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {byeTeams.length > 0 && (
                    <div className="px-5 py-2.5 bg-[#09090B] border-t border-zinc-800/70 text-xs text-zinc-400">
                      {poolLabel ? `Group ${poolLabel} ` : ''}Matchday {md} Rest / Bye:{' '}
                      <span className="text-zinc-200 font-medium">
                        {byeTeams.map((t) => `${t.name} (${t.shortCode})`).join(', ')}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {sheetFixture && (
        <FixtureMatchSheetModal
          fixture={sheetFixture}
          tournament={tournament}
          teams={teams}
          players={players}
          isAdmin={isAdmin}
          initialHomeScore={drafts[sheetFixture.id]?.homeScore}
          initialAwayScore={drafts[sheetFixture.id]?.awayScore}
          initialHomePoints={drafts[sheetFixture.id]?.homeTeamPoints}
          initialAwayPoints={drafts[sheetFixture.id]?.awayTeamPoints}
          initialNotes={drafts[sheetFixture.id]?.notes}
          busy={busyKey === `sheet_${sheetFixture.id}`}
          onClose={() => setSheetFixture(null)}
          onSave={async (payload) => {
            setErrorMessage('');
            setStatusMessage('');
            setBusyKey(`sheet_${sheetFixture.id}`);
            try {
              await saveLeagueMatchdayResults(
                tournament.id,
                [
                  {
                    fixtureId: sheetFixture.id,
                    homeScore: payload.homeScore,
                    awayScore: payload.awayScore,
                    homeTeamPoints: payload.homeTeamPoints,
                    awayTeamPoints: payload.awayTeamPoints,
                    notes: payload.notes,
                    playerStats: payload.playerStats,
                  },
                ],
                teams,
                allFixtures,
                true,
                {players, syncPlayerStats: true},
              );
              updateDraft(sheetFixture.id, {
                homeScore: payload.homeScore !== null ? String(payload.homeScore) : '',
                awayScore: payload.awayScore !== null ? String(payload.awayScore) : '',
                homeTeamPoints:
                  typeof payload.homeTeamPoints === 'number'
                    ? String(payload.homeTeamPoints)
                    : '',
                awayTeamPoints:
                  typeof payload.awayTeamPoints === 'number'
                    ? String(payload.awayTeamPoints)
                    : '',
                pointsCustom: true,
                notes: payload.notes,
              });
              setStatusMessage(
                `Saved match sheet, team points, lineups & player growth stats for ${sheetFixture.homeTeamCode} vs ${sheetFixture.awayTeamCode}.`,
              );
            } finally {
              setBusyKey('');
            }
          }}
        />
      )}
    </div>
  );
};
