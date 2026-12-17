import React, {useEffect, useMemo, useState} from 'react';
import {Check, GitBranch, RefreshCw, RotateCcw, Trash2, Trophy, Users} from 'lucide-react';
import {
  buildPoolSeededKnockoutEntrants,
  getKnockoutLayoutOptions,
  groupTeamsByPool,
  normalizePoolGroup,
  sortTeamsByStandings,
} from '../lib/fixturesGenerator';
import {
  clearStageFixtures,
  generateAndSaveKnockoutBracket,
  saveKnockoutMatchResult,
} from '../services/auctionService';
import type {Player, Team, Tournament, TournamentFixture} from '../types/auction';
import {FixtureMatchSheetModal} from './FixtureMatchSheetModal';

interface KnockoutBracketPanelProps {
  tournament: Tournament;
  teams: Team[];
  players: Player[];
  knockoutFixtures: TournamentFixture[];
  allFixtures: TournamentFixture[];
  isAdmin: boolean;
}

interface KnockoutDraft {
  homeScore: string;
  awayScore: string;
  tiebreakerWinnerId: string;
  notes: string;
}

export const KnockoutBracketPanel: React.FC<KnockoutBracketPanelProps> = ({
  tournament,
  teams,
  players,
  knockoutFixtures,
  allFixtures,
  isAdmin,
}) => {
  const layoutOptions = useMemo(() => getKnockoutLayoutOptions(teams.length), [teams.length]);
  const [selectedQualifiers, setSelectedQualifiers] = useState<number>(
    layoutOptions[0]?.qualifiers ?? 4,
  );
  const {assignedGroups, hasPools} = useMemo(() => groupTeamsByPool(teams), [teams]);
  const [seedingMode, setSeedingMode] = useState<'pool_qualifiers' | 'standings' | 'order'>(
    hasPools ? 'pool_qualifiers' : 'standings',
  );
  const [editingFixtureId, setEditingFixtureId] = useState<string>('');
  const [sheetFixture, setSheetFixture] = useState<TournamentFixture | null>(null);
  const [drafts, setDrafts] = useState<Record<string, KnockoutDraft>>({});
  const [busyKey, setBusyKey] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [confirmRebuild, setConfirmRebuild] = useState(false);

  const playingFormat = tournament.playingLineupCount ?? Math.min(11, tournament.rosterLimit || 6);
  const subFormat =
    tournament.subLimitCount ?? Math.max(0, (tournament.rosterLimit || 6) - playingFormat);

  useEffect(() => {
    if (!hasPools && seedingMode === 'pool_qualifiers') {
      setSeedingMode('standings');
    }
  }, [hasPools, seedingMode]);

  useEffect(() => {
    if (layoutOptions.length === 0) return;
    if (!layoutOptions.some((opt) => opt.qualifiers === selectedQualifiers)) {
      setSelectedQualifiers(layoutOptions[0].qualifiers);
    }
  }, [layoutOptions, selectedQualifiers]);

  const teamMap = useMemo(() => {
    const map = new Map<string, Team>();
    for (const t of teams) map.set(t.id, t);
    return map;
  }, [teams]);

  const rankedTeams = useMemo(() => sortTeamsByStandings(teams), [teams]);

  const selectedOption =
    layoutOptions.find((opt) => opt.qualifiers === selectedQualifiers) || layoutOptions[0];

  const poolSeededTeams = useMemo(() => {
    if (!hasPools || assignedGroups.length === 0) return rankedTeams;
    const desired = selectedOption ? selectedOption.qualifiers : teams.length;
    const perGroup = Math.max(1, Math.ceil(desired / assignedGroups.length));
    const crossPaired = buildPoolSeededKnockoutEntrants(teams, perGroup);
    if (crossPaired.length >= desired) return crossPaired.slice(0, desired);
    // Fill any extra slots by overall points if groups have uneven counts
    const seen = new Set(crossPaired.map((t) => t.id));
    for (const t of rankedTeams) {
      if (!seen.has(t.id)) {
        crossPaired.push(t);
        seen.add(t.id);
      }
      if (crossPaired.length >= desired) break;
    }
    return crossPaired;
  }, [hasPools, assignedGroups, rankedTeams, selectedOption, teams]);

  const rounds = useMemo(() => {
    const byRound = new Map<number, TournamentFixture[]>();
    for (const fx of knockoutFixtures) {
      const arr = byRound.get(fx.matchday) || [];
      arr.push(fx);
      byRound.set(fx.matchday, arr);
    }
    return Array.from(byRound.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([roundNum, matches]) => ({
        roundNum,
        roundName: matches[0]?.roundName || `Round ${roundNum}`,
        matches: [...matches].sort((a, b) => a.bracketSlot - b.bracketSlot),
      }));
  }, [knockoutFixtures]);

  const finalMatch = useMemo(() => {
    if (rounds.length === 0) return null;
    const lastRound = rounds[rounds.length - 1];
    return lastRound.matches[0] || null;
  }, [rounds]);

  const championTeam = useMemo(() => {
    if (!finalMatch || finalMatch.status !== 'completed' || !finalMatch.winnerTeamId) return null;
    return {
      id: finalMatch.winnerTeamId,
      name:
        finalMatch.winnerTeamId === finalMatch.homeTeamId
          ? finalMatch.homeTeamName
          : finalMatch.awayTeamName,
      code:
        finalMatch.winnerTeamId === finalMatch.homeTeamId
          ? finalMatch.homeTeamCode
          : finalMatch.awayTeamCode,
      team: teamMap.get(finalMatch.winnerTeamId) || null,
    };
  }, [finalMatch, teamMap]);

  const openEditor = (fx: TournamentFixture) => {
    setEditingFixtureId(fx.id);
    setDrafts((prev) => ({
      ...prev,
      [fx.id]: {
        homeScore: fx.homeScore !== null ? String(fx.homeScore) : '',
        awayScore: fx.awayScore !== null ? String(fx.awayScore) : '',
        tiebreakerWinnerId: fx.winnerTeamId || '',
        notes: fx.notes || '',
      },
    }));
  };

  const updateDraft = (fixtureId: string, patch: Partial<KnockoutDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [fixtureId]: {
        homeScore: prev[fixtureId]?.homeScore ?? '',
        awayScore: prev[fixtureId]?.awayScore ?? '',
        tiebreakerWinnerId: prev[fixtureId]?.tiebreakerWinnerId ?? '',
        notes: prev[fixtureId]?.notes ?? '',
        ...patch,
      },
    }));
  };

  const handleGenerateBracket = async () => {
    setErrorMessage('');
    setStatusMessage('');
    setBusyKey('generate');
    try {
      const seeded =
        seedingMode === 'pool_qualifiers'
          ? poolSeededTeams
          : seedingMode === 'standings'
            ? rankedTeams
            : teams;
      const opt = layoutOptions.find((o) => o.qualifiers === selectedQualifiers) || layoutOptions[0];
      const count = await generateAndSaveKnockoutBracket(
        tournament.id,
        seeded,
        opt ? opt.qualifiers : seeded.length,
        knockoutFixtures,
      );
      setConfirmRebuild(false);
      setEditingFixtureId('');
      setStatusMessage(
        `Generated ${opt?.label || 'Knockout'} bracket (${count} matches: ${opt?.rounds.join(' → ') || ''}).`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to build knockout bracket.');
    } finally {
      setBusyKey('');
    }
  };

  const handleClearBracket = async () => {
    setErrorMessage('');
    setStatusMessage('');
    setBusyKey('clear');
    try {
      await clearStageFixtures(tournament.id, knockoutFixtures, tournament.name);
      setEditingFixtureId('');
      setStatusMessage('Cleared knockout bracket (saved to Recycle Bin for 10 days).');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to clear bracket.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSaveKnockoutMatch = async (fx: TournamentFixture) => {
    const d = drafts[fx.id];
    if (!d) return;
    const hRaw = d.homeScore.trim();
    const aRaw = d.awayScore.trim();

    if ((hRaw === '') !== (aRaw === '')) {
      setErrorMessage('Enter both Home and Away scores, or clear both to reset.');
      return;
    }

    const homeScore = hRaw === '' ? null : Math.max(0, Math.min(999, Math.round(Number(hRaw))));
    const awayScore = aRaw === '' ? null : Math.max(0, Math.min(999, Math.round(Number(aRaw))));

    if (
      homeScore !== null &&
      awayScore !== null &&
      homeScore === awayScore &&
      !d.tiebreakerWinnerId
    ) {
      setErrorMessage(
        'Scores are tied — select the Tiebreaker / Penalty Winner to advance a team to the next round.',
      );
      return;
    }

    setErrorMessage('');
    setStatusMessage('');
    setBusyKey(fx.id);
    try {
      await saveKnockoutMatchResult(
        tournament.id,
        fx,
        {
          homeScore,
          awayScore,
          tiebreakerWinnerId: d.tiebreakerWinnerId,
          notes: d.notes,
        },
        {allFixtures, players},
      );
      setEditingFixtureId('');
      setStatusMessage(
        homeScore !== null && awayScore !== null
          ? `Saved ${fx.roundName} result and advanced winner automatically.`
          : `Reset ${fx.roundName} match and cleared next-round slot.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save knockout result.');
    } finally {
      setBusyKey('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Knockout Layout Controls */}
      <div className="bg-[#121216] border border-zinc-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-[#E11D2E]" />
              <h2 className="font-display text-lg font-semibold text-white">
                Knockout Bracket Layout
              </h2>
            </div>
            <div className="text-xs text-zinc-400">
              {teams.length < 2
                ? 'Add at least 2 teams to configure the knockout stage.'
                : selectedOption
                  ? `${teams.length} Teams in tournament · ${selectedOption.description} · Format: ${playingFormat} Playing + ${subFormat} Subs`
                  : `${teams.length} Teams ready for knockout seeding · Format: ${playingFormat} Playing + ${subFormat} Subs`}
            </div>
          </div>

          {isAdmin && teams.length >= 2 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Knockout bracket format"
                value={selectedQualifiers}
                onChange={(e) => setSelectedQualifiers(Number(e.target.value))}
                className="px-3 py-2 text-xs bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-white outline-none"
              >
                {layoutOptions.map((opt) => (
                  <option key={opt.qualifiers} value={opt.qualifiers}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Seeding method"
                value={seedingMode}
                onChange={(e) =>
                  setSeedingMode(e.target.value as 'pool_qualifiers' | 'standings' | 'order')
                }
                className="px-3 py-2 text-xs bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-white outline-none"
              >
                {hasPools && (
                  <option value="pool_qualifiers">
                    Seed by Pool Groups (Cross-Paired A1 vs B2)
                  </option>
                )}
                <option value="standings">Seed by Overall Points Table</option>
                <option value="order">Seed by Team Roster Order</option>
              </select>

              {knockoutFixtures.length > 0 && !confirmRebuild ? (
                <button
                  type="button"
                  disabled={busyKey !== ''}
                  onClick={() => setConfirmRebuild(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Rebuild Bracket
                </button>
              ) : confirmRebuild ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyKey !== ''}
                    onClick={() => void handleGenerateBracket()}
                    className="px-3.5 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg whitespace-nowrap disabled:opacity-50"
                  >
                    Confirm Rebuild
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRebuild(false)}
                    className="px-3 py-2 text-xs text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800 rounded-lg whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busyKey !== ''}
                  onClick={() => void handleGenerateBracket()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  {busyKey === 'generate' ? 'Building...' : 'Generate Knockout Bracket'}
                </button>
              )}

              {knockoutFixtures.length > 0 && (
                <button
                  type="button"
                  disabled={busyKey !== ''}
                  onClick={() => void handleClearBracket()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-300 bg-red-950/40 hover:bg-red-950/70 border border-red-900/60 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              )}
            </div>
          )}
        </div>

        {/* Qualifying Seeds Preview when no bracket generated yet */}
        {knockoutFixtures.length === 0 && teams.length >= 2 && selectedOption && (
          <div className="pt-3 border-t border-zinc-800/80 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-zinc-400">
            <span className="text-zinc-500 font-medium">Seeded Entrants:</span>
            {(seedingMode === 'pool_qualifiers'
              ? poolSeededTeams
              : seedingMode === 'standings'
                ? rankedTeams
                : teams
            )
              .slice(0, selectedOption.qualifiers)
              .map((team, idx) => {
                const pool = normalizePoolGroup(team.poolGroup);
                return (
                  <span key={team.id} className="font-mono text-zinc-300">
                    #{idx + 1} {team.shortCode}
                    {pool ? ` (Grp ${pool})` : ''}
                  </span>
                );
              })}
          </div>
        )}
      </div>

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

      {/* Champion Banner */}
      {championTeam && (
        <div className="bg-[#121216] border border-amber-500/40 rounded-xl p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Trophy className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <div className="text-xs text-amber-300 font-medium">
                Tournament Champion · {tournament.name}
              </div>
              <div className="font-display text-2xl font-bold text-white">
                {championTeam.name}{' '}
                <span className="font-mono text-sm text-zinc-400">{championTeam.code}</span>
              </div>
            </div>
          </div>
          {championTeam.team && (
            <div className="text-right text-xs text-zinc-400 hidden sm:block">
              <div className="text-zinc-300 font-medium">Captain: {championTeam.team.captainName}</div>
              <div className="font-mono tabular-nums text-zinc-500">
                League Record: {championTeam.team.wins}W-{championTeam.team.draws}D-
                {championTeam.team.losses}L ({championTeam.team.points} pts)
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bracket Tree Viewport */}
      {rounds.length === 0 ? (
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-zinc-200">
            Knockout Bracket Not Generated Yet
          </p>
          <p className="text-xs text-zinc-400 max-w-lg mx-auto leading-relaxed">
            {teams.length < 2
              ? 'Register at least 2 teams to unlock automatic knockout bracket sizing.'
              : isAdmin
                ? `Choose your knockout format above (${layoutOptions.map((o) => o.label).join(' / ')}) and click "Generate Knockout Bracket". Top seeds automatically receive Round 1 Byes when team count is not a power of 2, and entering any match score advances the winner automatically.`
                : 'Waiting for the Tournament Admin to publish the knockout bracket.'}
          </p>
        </div>
      ) : (
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-5 overflow-x-auto">
          <div className="flex items-stretch gap-8 min-w-max py-2">
            {rounds.map((round, roundIdx) => {
              const isLastRound = roundIdx === rounds.length - 1;
              return (
                <div key={round.roundNum} className="flex flex-col w-72 shrink-0">
                  {/* Round Column Header */}
                  <div className="pb-3 mb-4 border-b border-zinc-800 flex items-center justify-between">
                    <h3 className="font-display text-sm font-bold text-white tracking-wide">
                      {round.roundName}
                    </h3>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                      {round.matches.length} {round.matches.length === 1 ? 'Match' : 'Matches'}
                    </span>
                  </div>

                  {/* Vertically Distributed Bracket Matches */}
                  <div className="flex-1 flex flex-col justify-around gap-5">
                    {round.matches.map((fx) => {
                      const homeTeam = teamMap.get(fx.homeTeamId);
                      const awayTeam = teamMap.get(fx.awayTeamId);
                      const isByeMatch =
                        fx.homeTeamCode === 'BYE' || fx.awayTeamCode === 'BYE';
                      const canScore = Boolean(fx.homeTeamId && fx.awayTeamId);
                      const isEditing = editingFixtureId === fx.id;
                      const draft = drafts[fx.id];
                      const homeWon =
                        fx.status === 'completed' &&
                        Boolean(fx.winnerTeamId) &&
                        fx.winnerTeamId === fx.homeTeamId;
                      const awayWon =
                        fx.status === 'completed' &&
                        Boolean(fx.winnerTeamId) &&
                        fx.winnerTeamId === fx.awayTeamId;
                      const draftTied =
                        draft &&
                        draft.homeScore.trim() !== '' &&
                        draft.awayScore.trim() !== '' &&
                        Number(draft.homeScore) === Number(draft.awayScore);

                      return (
                        <div key={fx.id} className="relative flex items-center">
                          <div
                            className={`w-full rounded-lg border bg-[#09090B] transition-colors ${
                              isLastRound && championTeam
                                ? 'border-amber-500/50'
                                : fx.status === 'completed'
                                  ? 'border-zinc-700'
                                  : 'border-zinc-800'
                            }`}
                          >
                            {/* Match Header Strip */}
                            <div className="px-3 py-1.5 border-b border-zinc-800/80 flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                              <span className="font-mono truncate">
                                {round.roundName === 'Grand Final'
                                  ? 'FINAL'
                                  : `M${fx.bracketSlot}`}
                                {fx.notes ? ` · ${fx.notes}` : ''}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                {(isAdmin || (fx.playerStats?.length ?? 0) > 0) && canScore && (
                                  <button
                                    type="button"
                                    onClick={() => setSheetFixture(fx)}
                                    className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 font-medium"
                                    title="Open Match Sheet (Lineup, Subs & Player Match Scores)"
                                  >
                                    <Users className="w-3 h-3" />
                                    {(fx.playerStats?.length ?? 0) > 0
                                      ? `Lineup (${fx.playerStats?.length})`
                                      : 'Lineup'}
                                  </button>
                                )}
                                {isAdmin && canScore && !isEditing && (
                                  <button
                                    type="button"
                                    onClick={() => openEditor(fx)}
                                    className="text-zinc-300 hover:text-white font-medium"
                                  >
                                    {fx.status === 'completed' ? 'Edit' : 'Enter Score'}
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Home Slot */}
                            <div
                              className={`px-3 py-2.5 flex items-center justify-between gap-2 border-b border-zinc-800/60 ${
                                homeWon ? 'bg-emerald-950/20' : ''
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-1.5 h-5 rounded-sm shrink-0"
                                  style={{
                                    backgroundColor: homeTeam?.accentColor || '#3f3f46',
                                  }}
                                />
                                <div className="min-w-0">
                                  <div
                                    className={`text-xs break-words ${
                                      homeWon
                                        ? 'font-bold text-emerald-300'
                                        : fx.homeTeamId
                                          ? 'font-medium text-zinc-100'
                                          : 'text-zinc-500 italic'
                                    }`}
                                  >
                                    {fx.homeTeamName}
                                  </div>
                                  {homeTeam?.captainName && (
                                    <div className="text-[10px] text-zinc-400 break-words">
                                      Capt: {homeTeam.captainName}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 font-mono text-xs tabular-nums">
                                {homeWon && (
                                  <span className="text-[10px] text-emerald-400">
                                    {isLastRound ? 'WIN' : 'ADV'}
                                  </span>
                                )}
                                <span
                                  className={`min-w-[1.5rem] text-right font-bold ${
                                    homeWon ? 'text-emerald-300' : 'text-zinc-300'
                                  }`}
                                >
                                  {isByeMatch
                                    ? fx.homeTeamId
                                      ? 'BYE'
                                      : '-'
                                    : fx.homeScore !== null
                                      ? fx.homeScore
                                      : '-'}
                                </span>
                              </div>
                            </div>

                            {/* Away Slot */}
                            <div
                              className={`px-3 py-2.5 flex items-center justify-between gap-2 ${
                                awayWon ? 'bg-emerald-950/20' : ''
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="w-1.5 h-5 rounded-sm shrink-0"
                                  style={{
                                    backgroundColor: awayTeam?.accentColor || '#3f3f46',
                                  }}
                                />
                                <div className="min-w-0">
                                  <div
                                    className={`text-xs break-words ${
                                      awayWon
                                        ? 'font-bold text-emerald-300'
                                        : fx.awayTeamId
                                          ? 'font-medium text-zinc-100'
                                          : 'text-zinc-500 italic'
                                    }`}
                                  >
                                    {fx.awayTeamName}
                                  </div>
                                  {awayTeam?.captainName && (
                                    <div className="text-[10px] text-zinc-400 break-words">
                                      Capt: {awayTeam.captainName}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 font-mono text-xs tabular-nums">
                                {awayWon && (
                                  <span className="text-[10px] text-emerald-400">
                                    {isLastRound ? 'WIN' : 'ADV'}
                                  </span>
                                )}
                                <span
                                  className={`min-w-[1.5rem] text-right font-bold ${
                                    awayWon ? 'text-emerald-300' : 'text-zinc-300'
                                  }`}
                                >
                                  {isByeMatch
                                    ? fx.awayTeamId
                                      ? 'BYE'
                                      : '-'
                                    : fx.awayScore !== null
                                      ? fx.awayScore
                                      : '-'}
                                </span>
                              </div>
                            </div>

                            {/* Admin Inline Score Editor */}
                            {isAdmin && isEditing && draft && (
                              <div className="p-3 border-t border-zinc-800 bg-[#121216] space-y-2.5">
                                <div className="grid grid-cols-2 gap-2">
                                  <div>
                                    <label className="block text-[10px] text-zinc-400 mb-1 truncate">
                                      {fx.homeTeamCode} Score
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={999}
                                      inputMode="numeric"
                                      value={draft.homeScore}
                                      onChange={(e) =>
                                        updateDraft(fx.id, {homeScore: e.target.value})
                                      }
                                      className="w-full px-2.5 py-1.5 font-mono text-xs tabular-nums bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-white outline-none"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] text-zinc-400 mb-1 truncate">
                                      {fx.awayTeamCode} Score
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={999}
                                      inputMode="numeric"
                                      value={draft.awayScore}
                                      onChange={(e) =>
                                        updateDraft(fx.id, {awayScore: e.target.value})
                                      }
                                      className="w-full px-2.5 py-1.5 font-mono text-xs tabular-nums bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-white outline-none"
                                    />
                                  </div>
                                </div>

                                {draftTied && (
                                  <div>
                                    <label className="block text-[10px] text-amber-300 mb-1">
                                      Tied Score — Select Penalty / Tiebreaker Winner
                                    </label>
                                    <select
                                      value={draft.tiebreakerWinnerId}
                                      onChange={(e) =>
                                        updateDraft(fx.id, {
                                          tiebreakerWinnerId: e.target.value,
                                        })
                                      }
                                      className="w-full px-2.5 py-1.5 text-xs bg-[#09090B] border border-amber-700/70 rounded text-white outline-none"
                                    >
                                      <option value="">Choose advancing team...</option>
                                      <option value={fx.homeTeamId}>{fx.homeTeamName}</option>
                                      <option value={fx.awayTeamId}>{fx.awayTeamName}</option>
                                    </select>
                                  </div>
                                )}

                                <input
                                  type="text"
                                  maxLength={120}
                                  placeholder="Note (e.g. Pens 5-4, Extra Time)"
                                  value={draft.notes}
                                  onChange={(e) => updateDraft(fx.id, {notes: e.target.value})}
                                  className="w-full px-2.5 py-1.5 text-xs bg-[#09090B] border border-zinc-800 rounded text-zinc-200 placeholder:text-zinc-600 outline-none"
                                />

                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={busyKey !== ''}
                                      onClick={() => void handleSaveKnockoutMatch(fx)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded transition-colors disabled:opacity-50"
                                    >
                                      <Check className="w-3 h-3" />
                                      {busyKey === fx.id ? 'Saving...' : 'Save & Advance'}
                                    </button>
                                    {fx.status === 'completed' && (
                                      <button
                                        type="button"
                                        disabled={busyKey !== ''}
                                        onClick={() => {
                                          updateDraft(fx.id, {
                                            homeScore: '',
                                            awayScore: '',
                                            tiebreakerWinnerId: '',
                                          });
                                          void saveKnockoutMatchResult(
                                            tournament.id,
                                            fx,
                                            {
                                              homeScore: null,
                                              awayScore: null,
                                              tiebreakerWinnerId: '',
                                              notes: draft.notes,
                                            },
                                            {allFixtures, players},
                                          ).then(() => setEditingFixtureId(''));
                                        }}
                                        title="Reset match"
                                        aria-label="Reset knockout match"
                                        className="p-1.5 text-zinc-400 hover:text-red-300 bg-zinc-900 border border-zinc-800 rounded"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setEditingFixtureId('')}
                                    className="text-xs text-zinc-400 hover:text-white"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          {/* Subtle horizontal connector tick toward next round */}
                          {!isLastRound && (
                            <div
                              className="w-8 h-px bg-zinc-700/80 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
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
          initialTiebreakerWinnerId={drafts[sheetFixture.id]?.tiebreakerWinnerId}
          initialNotes={drafts[sheetFixture.id]?.notes}
          busy={busyKey === `sheet_${sheetFixture.id}`}
          onClose={() => setSheetFixture(null)}
          onSave={async (payload) => {
            setErrorMessage('');
            setStatusMessage('');
            setBusyKey(`sheet_${sheetFixture.id}`);
            try {
              await saveKnockoutMatchResult(
                tournament.id,
                sheetFixture,
                {
                  homeScore: payload.homeScore,
                  awayScore: payload.awayScore,
                  tiebreakerWinnerId: payload.tiebreakerWinnerId,
                  notes: payload.notes,
                  playerStats: payload.playerStats,
                },
                {allFixtures, players},
              );
              setEditingFixtureId('');
              setStatusMessage(
                `Saved ${sheetFixture.roundName} match sheet, lineups, subs & awards stats.`,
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
