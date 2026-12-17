import React, {useEffect, useMemo, useState} from 'react';
import {Check, Star, Users, X} from 'lucide-react';
import {getPlayerMonogram} from '../lib/media';
import type {
  FixturePlayerEntry,
  Player,
  Team,
  Tournament,
  TournamentFixture,
} from '../types/auction';

interface FixtureMatchSheetModalProps {
  fixture: TournamentFixture;
  tournament: Tournament;
  teams: Team[];
  players: Player[];
  isAdmin: boolean;
  initialHomeScore?: string;
  initialAwayScore?: string;
  initialHomePoints?: string;
  initialAwayPoints?: string;
  initialTiebreakerWinnerId?: string;
  initialNotes?: string;
  busy?: boolean;
  onClose: () => void;
  onSave: (payload: {
    homeScore: number | null;
    awayScore: number | null;
    homeTeamPoints?: number | null;
    awayTeamPoints?: number | null;
    tiebreakerWinnerId?: string;
    notes: string;
    playerStats: FixturePlayerEntry[];
  }) => Promise<void>;
}

interface PlayerRowState {
  included: boolean;
  role: 'starter' | 'sub';
  replacedPlayerId: string;
  goals: string;
  assists: string;
  matchScore: string;
  mvp: boolean;
}

function defaultPlayerRowState(entry?: FixturePlayerEntry): PlayerRowState {
  if (!entry) {
    return {
      included: false,
      role: 'starter',
      replacedPlayerId: '',
      goals: '0',
      assists: '0',
      matchScore: '0',
      mvp: false,
    };
  }
  return {
    included: true,
    role: entry.role,
    replacedPlayerId: entry.replacedPlayerId || '',
    goals: String(entry.goals ?? 0),
    assists: String(entry.assists ?? 0),
    matchScore: String(entry.matchScore ?? 0),
    mvp: Boolean(entry.mvp),
  };
}

export const FixtureMatchSheetModal: React.FC<FixtureMatchSheetModalProps> = ({
  fixture,
  tournament,
  teams,
  players,
  isAdmin,
  initialHomeScore,
  initialAwayScore,
  initialHomePoints,
  initialAwayPoints,
  initialTiebreakerWinnerId,
  initialNotes,
  busy = false,
  onClose,
  onSave,
}) => {
  const isLeague = fixture.stage === 'league';
  const playingLimit = tournament.playingLineupCount ?? Math.min(11, tournament.rosterLimit || 6);
  const subLimit =
    tournament.subLimitCount ?? Math.max(0, (tournament.rosterLimit || 6) - playingLimit);

  const [homeScoreStr, setHomeScoreStr] = useState(
    initialHomeScore ?? (fixture.homeScore !== null ? String(fixture.homeScore) : ''),
  );
  const [awayScoreStr, setAwayScoreStr] = useState(
    initialAwayScore ?? (fixture.awayScore !== null ? String(fixture.awayScore) : ''),
  );
  const [homePtsStr, setHomePtsStr] = useState(
    initialHomePoints ??
      (typeof fixture.homeTeamPoints === 'number' ? String(fixture.homeTeamPoints) : ''),
  );
  const [awayPtsStr, setAwayPtsStr] = useState(
    initialAwayPoints ??
      (typeof fixture.awayTeamPoints === 'number' ? String(fixture.awayTeamPoints) : ''),
  );
  const [pointsManuallyEdited, setPointsManuallyEdited] = useState(
    typeof fixture.homeTeamPoints === 'number' || typeof fixture.awayTeamPoints === 'number',
  );
  const [tiebreakerWinnerId, setTiebreakerWinnerId] = useState(
    initialTiebreakerWinnerId ?? fixture.winnerTeamId ?? '',
  );
  const [notes, setNotes] = useState(initialNotes ?? fixture.notes ?? '');
  const [localError, setLocalError] = useState('');

  // Extra manually attached players (e.g. if a team has no auction players yet or borrows)
  const [extraTeamPlayerIds, setExtraTeamPlayerIds] = useState<{
    home: string[];
    away: string[];
  }>({home: [], away: []});
  const [addPlayerTarget, setAddPlayerTarget] = useState<{home: string; away: string}>({
    home: '',
    away: '',
  });

  const [rowStates, setRowStates] = useState<Record<string, PlayerRowState>>({});

  useEffect(() => {
    const map: Record<string, PlayerRowState> = {};
    for (const p of players) {
      map[p.id] = defaultPlayerRowState();
    }
    const extraHome: string[] = [];
    const extraAway: string[] = [];
    for (const entry of fixture.playerStats || []) {
      map[entry.playerId] = defaultPlayerRowState(entry);
      const plr = players.find((p) => p.id === entry.playerId);
      if (plr) {
        if (entry.teamId === fixture.homeTeamId && plr.soldToTeamId !== fixture.homeTeamId) {
          extraHome.push(entry.playerId);
        } else if (entry.teamId === fixture.awayTeamId && plr.soldToTeamId !== fixture.awayTeamId) {
          extraAway.push(entry.playerId);
        }
      }
    }
    setRowStates(map);
    setExtraTeamPlayerIds({home: extraHome, away: extraAway});
  }, [fixture, players]);

  const homeTeam = useMemo(
    () => teams.find((t) => t.id === fixture.homeTeamId) || null,
    [teams, fixture.homeTeamId],
  );
  const awayTeam = useMemo(
    () => teams.find((t) => t.id === fixture.awayTeamId) || null,
    [teams, fixture.awayTeamId],
  );

  const playerById = useMemo(() => {
    const map = new Map<string, Player>();
    for (const p of players) map.set(p.id, p);
    return map;
  }, [players]);

  const homeSquad = useMemo(() => {
    const assigned = players.filter(
      (p) => p.status === 'sold' && p.soldToTeamId === fixture.homeTeamId,
    );
    const seen = new Set(assigned.map((p) => p.id));
    const extras = extraTeamPlayerIds.home
      .filter((id) => !seen.has(id))
      .map((id) => playerById.get(id))
      .filter((p): p is Player => Boolean(p));
    return [...assigned, ...extras];
  }, [players, fixture.homeTeamId, extraTeamPlayerIds.home, playerById]);

  const awaySquad = useMemo(() => {
    const assigned = players.filter(
      (p) => p.status === 'sold' && p.soldToTeamId === fixture.awayTeamId,
    );
    const seen = new Set(assigned.map((p) => p.id));
    const extras = extraTeamPlayerIds.away
      .filter((id) => !seen.has(id))
      .map((id) => playerById.get(id))
      .filter((p): p is Player => Boolean(p));
    return [...assigned, ...extras];
  }, [players, fixture.awayTeamId, extraTeamPlayerIds.away, playerById]);

  const unattachedToSide = (side: 'home' | 'away') => {
    const usedIds = new Set([...homeSquad.map((p) => p.id), ...awaySquad.map((p) => p.id)]);
    return players.filter((p) => !usedIds.has(p.id));
  };

  // Auto-calculate default League Team Points (W=3, D=1, L=0) whenever score changes unless admin overrode manually
  const handleScoreChange = (side: 'home' | 'away', nextValue: string) => {
    const nextHome = side === 'home' ? nextValue : homeScoreStr;
    const nextAway = side === 'away' ? nextValue : awayScoreStr;
    if (side === 'home') setHomeScoreStr(nextValue);
    else setAwayScoreStr(nextValue);

    if (isLeague && !pointsManuallyEdited) {
      const hTrim = nextHome.trim();
      const aTrim = nextAway.trim();
      if (hTrim !== '' && aTrim !== '' && Number.isFinite(Number(hTrim)) && Number.isFinite(Number(aTrim))) {
        const h = Math.round(Number(hTrim));
        const a = Math.round(Number(aTrim));
        setHomePtsStr(h > a ? '3' : h === a ? '1' : '0');
        setAwayPtsStr(a > h ? '3' : a === h ? '1' : '0');
      } else {
        setHomePtsStr('');
        setAwayPtsStr('');
      }
    }
  };

  const getTeamCounts = (squad: Player[]) => {
    let starters = 0;
    let subs = 0;
    let totalGoals = 0;
    let totalMatchScore = 0;
    for (const p of squad) {
      const st = rowStates[p.id];
      if (!st?.included) continue;
      if (st.role === 'starter') starters += 1;
      else subs += 1;
      totalGoals += Math.max(0, Math.round(Number(st.goals) || 0));
      totalMatchScore += Math.max(0, Math.round(Number(st.matchScore) || 0));
    }
    return {starters, subs, totalGoals, totalMatchScore};
  };

  const homeCounts = getTeamCounts(homeSquad);
  const awayCounts = getTeamCounts(awaySquad);

  const updateRow = (playerId: string, patch: Partial<PlayerRowState>) => {
    setRowStates((prev) => ({
      ...prev,
      [playerId]: {
        ...(prev[playerId] || defaultPlayerRowState()),
        ...patch,
      },
    }));
  };

  const autoFillPlayingLineup = (squad: Player[]) => {
    setRowStates((prev) => {
      const next = {...prev};
      squad.forEach((p, idx) => {
        const cur = next[p.id] || defaultPlayerRowState();
        if (idx < playingLimit) {
          next[p.id] = {...cur, included: true, role: 'starter', replacedPlayerId: ''};
        } else if (idx < playingLimit + subLimit) {
          next[p.id] = {...cur, included: true, role: 'sub'};
        } else {
          next[p.id] = {...cur, included: false};
        }
      });
      return next;
    });
  };

  const clearTeamLineup = (squad: Player[]) => {
    setRowStates((prev) => {
      const next = {...prev};
      for (const p of squad) {
        next[p.id] = defaultPlayerRowState();
      }
      return next;
    });
  };

  const isTied =
    homeScoreStr.trim() !== '' &&
    awayScoreStr.trim() !== '' &&
    Number(homeScoreStr) === Number(awayScoreStr);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');

    const hTrim = homeScoreStr.trim();
    const aTrim = awayScoreStr.trim();
    if ((hTrim === '') !== (aTrim === '')) {
      setLocalError('Enter both Home and Away team scores, or leave both blank.');
      return;
    }

    const homeScore =
      hTrim === '' ? null : Math.max(0, Math.min(999, Math.round(Number(hTrim))));
    const awayScore =
      aTrim === '' ? null : Math.max(0, Math.min(999, Math.round(Number(aTrim))));

    if (!isLeague && homeScore !== null && awayScore !== null && homeScore === awayScore && !tiebreakerWinnerId) {
      setLocalError('Scores are tied — select the Tiebreaker Winner to advance in knockout.');
      return;
    }

    let homeTeamPoints: number | null | undefined = undefined;
    let awayTeamPoints: number | null | undefined = undefined;
    if (isLeague) {
      if (homeScore === null || awayScore === null) {
        homeTeamPoints = null;
        awayTeamPoints = null;
      } else {
        const hpTrim = homePtsStr.trim();
        const apTrim = awayPtsStr.trim();
        homeTeamPoints =
          hpTrim !== '' && Number.isFinite(Number(hpTrim))
            ? Math.max(0, Math.min(100, Math.round(Number(hpTrim))))
            : homeScore > awayScore
              ? 3
              : homeScore === awayScore
                ? 1
                : 0;
        awayTeamPoints =
          apTrim !== '' && Number.isFinite(Number(apTrim))
            ? Math.max(0, Math.min(100, Math.round(Number(apTrim))))
            : awayScore > homeScore
              ? 3
              : awayScore === homeScore
                ? 1
                : 0;
      }
    }

    const playerStats: FixturePlayerEntry[] = [];
    const appendSquad = (squad: Player[], teamId: string) => {
      for (const p of squad) {
        const st = rowStates[p.id];
        if (!st?.included) continue;
        playerStats.push({
          playerId: p.id,
          teamId,
          role: st.role,
          ...(st.role === 'sub' && st.replacedPlayerId
            ? {replacedPlayerId: st.replacedPlayerId}
            : {}),
          goals: Math.max(0, Math.min(500, Math.round(Number(st.goals) || 0))),
          assists: Math.max(0, Math.min(500, Math.round(Number(st.assists) || 0))),
          matchScore: Math.max(0, Math.min(10000, Math.round(Number(st.matchScore) || 0))),
          mvp: Boolean(st.mvp),
        });
      }
    };
    appendSquad(homeSquad, fixture.homeTeamId);
    appendSquad(awaySquad, fixture.awayTeamId);

    if (playerStats.length > 0 && (homeScore === null || awayScore === null)) {
      setLocalError(
        'Enter Home & Away team match scores above so this match is marked Full Time and counts toward standings, player growth, and awards.',
      );
      return;
    }

    try {
      await onSave({
        homeScore,
        awayScore,
        ...(isLeague ? {homeTeamPoints, awayTeamPoints} : {tiebreakerWinnerId}),
        notes,
        playerStats,
      });
      onClose();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not save match sheet.');
    }
  };

  const renderTeamColumn = (side: 'home' | 'away') => {
    const team = side === 'home' ? homeTeam : awayTeam;
    const teamName = side === 'home' ? fixture.homeTeamName : fixture.awayTeamName;
    const teamCode = side === 'home' ? fixture.homeTeamCode : fixture.awayTeamCode;
    const squad = side === 'home' ? homeSquad : awaySquad;
    const counts = side === 'home' ? homeCounts : awayCounts;
    const startersInSide = squad.filter((p) => {
      const st = rowStates[p.id];
      return st?.included && st.role === 'starter';
    });
    const overPlaying = counts.starters > playingLimit;
    const overSubs = counts.subs > subLimit;
    const availableExtras = unattachedToSide(side);
    const accent = team?.accentColor || (side === 'home' ? '#E11D2E' : '#3B82F6');

    return (
      <div className="bg-[#09090B] border border-zinc-800 rounded-xl overflow-hidden flex flex-col">
        {/* Team Column Header */}
        <div className="px-4 py-3 bg-[#121216] border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-6 rounded-sm shrink-0" style={{backgroundColor: accent}} />
            <div className="min-w-0">
              <div className="text-sm font-bold text-white truncate">
                {teamName}{' '}
                <span className="font-mono text-xs text-zinc-400">({teamCode})</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums mt-0.5">
                <span className={overPlaying ? 'text-amber-300 font-semibold' : 'text-emerald-400'}>
                  Playing: {counts.starters}/{playingLimit}
                </span>
                <span className="text-zinc-600">·</span>
                <span className={overSubs ? 'text-amber-300 font-semibold' : 'text-sky-300'}>
                  Subs Used: {counts.subs}/{subLimit}
                </span>
                <span className="text-zinc-600">·</span>
                <span className="text-zinc-400">
                  {counts.totalGoals}G · {counts.totalMatchScore} Score
                </span>
              </div>
            </div>
          </div>

          {isAdmin && squad.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => autoFillPlayingLineup(squad)}
                className="px-2 py-1 text-[11px] font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded transition-colors"
                title={`Auto-select first ${playingLimit} as Playing and next ${subLimit} as Subs`}
              >
                Auto {playingLimit}+{subLimit}
              </button>
              <button
                type="button"
                onClick={() => clearTeamLineup(squad)}
                className="px-2 py-1 text-[11px] text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800 rounded transition-colors"
              >
                Clear
              </button>
            </div>
          )}
        </div>

        {/* Squad Player Rows */}
        {squad.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-500">
            No players drafted to {teamName} yet.
            {isAdmin && availableExtras.length > 0 && ' Add a player below if needed.'}
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/70 max-h-[420px] overflow-y-auto">
            {squad.map((p) => {
              const st = rowStates[p.id] || defaultPlayerRowState();
              const active = st.included;
              const subTargetName = st.replacedPlayerId
                ? playerById.get(st.replacedPlayerId)?.name
                : '';

              return (
                <div
                  key={p.id}
                  className={`p-3 space-y-2 transition-colors ${
                    active ? 'bg-zinc-900/40' : 'opacity-65 hover:opacity-100'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {p.photoUrl ? (
                        <img
                          src={p.photoUrl}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 rounded object-cover border border-zinc-700 shrink-0"
                        />
                      ) : (
                        <div className="w-7 h-7 rounded border border-zinc-800 bg-zinc-900 flex items-center justify-center font-mono text-[10px] font-bold text-[#E11D2E] shrink-0">
                          {getPlayerMonogram(p.name, p.ign, 2)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{p.name}</div>
                        <div className="text-[10px] font-mono text-zinc-500 truncate">
                          {p.role || 'Player'}
                          {p.ign ? ` · ${p.ign}` : ''}
                        </div>
                      </div>
                    </div>

                    {/* Status Toggle: Bench / Playing / Sub */}
                    {isAdmin ? (
                      <div className="inline-flex items-center rounded-md border border-zinc-800 bg-[#121216] p-0.5 text-[11px] font-medium">
                        <button
                          type="button"
                          onClick={() => updateRow(p.id, {included: false, mvp: false})}
                          className={`px-2 py-1 rounded transition-colors ${
                            !active
                              ? 'bg-zinc-700 text-white'
                              : 'text-zinc-500 hover:text-zinc-300'
                          }`}
                        >
                          Bench
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateRow(p.id, {included: true, role: 'starter', replacedPlayerId: ''})
                          }
                          className={`px-2 py-1 rounded transition-colors ${
                            active && st.role === 'starter'
                              ? 'bg-emerald-600 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Playing
                        </button>
                        <button
                          type="button"
                          onClick={() => updateRow(p.id, {included: true, role: 'sub'})}
                          className={`px-2 py-1 rounded transition-colors ${
                            active && st.role === 'sub'
                              ? 'bg-sky-600 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Sub
                        </button>
                      </div>
                    ) : (
                      <div className="text-[11px] font-mono">
                        {!active ? (
                          <span className="text-zinc-500">Bench</span>
                        ) : st.role === 'starter' ? (
                          <span className="text-emerald-400 font-semibold">Playing</span>
                        ) : (
                          <span className="text-sky-300 font-semibold">
                            Sub{subTargetName ? ` (for ${subTargetName})` : ''}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Active Player Match Stats & Sub Target Controls */}
                  {active && (
                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2 pl-9">
                      {st.role === 'sub' && (
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span className="text-zinc-400">Subbed for:</span>
                          {isAdmin ? (
                            <select
                              value={st.replacedPlayerId}
                              onChange={(e) =>
                                updateRow(p.id, {replacedPlayerId: e.target.value})
                              }
                              className="px-2 py-1 text-[11px] bg-[#121216] border border-zinc-700 rounded text-zinc-100 outline-none max-w-[150px]"
                            >
                              <option value="">Select starter...</option>
                              {(startersInSide.length > 0 ? startersInSide : squad.filter((t) => t.id !== p.id)).map(
                                (starter) => (
                                  <option key={starter.id} value={starter.id}>
                                    {starter.name}
                                  </option>
                                ),
                              )}
                            </select>
                          ) : (
                            <span className="text-zinc-200">{subTargetName || '—'}</span>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 ml-auto font-mono text-[11px] tabular-nums">
                        <label className="inline-flex items-center gap-1 text-zinc-400">
                          G
                          {isAdmin ? (
                            <input
                              type="number"
                              min={0}
                              max={500}
                              value={st.goals}
                              onChange={(e) => updateRow(p.id, {goals: e.target.value})}
                              className="w-12 px-1.5 py-1 text-center bg-[#121216] border border-zinc-700 focus:border-[#E11D2E] rounded text-white outline-none"
                            />
                          ) : (
                            <span className="text-white font-bold">{st.goals}</span>
                          )}
                        </label>

                        <label className="inline-flex items-center gap-1 text-zinc-400">
                          A
                          {isAdmin ? (
                            <input
                              type="number"
                              min={0}
                              max={500}
                              value={st.assists}
                              onChange={(e) => updateRow(p.id, {assists: e.target.value})}
                              className="w-12 px-1.5 py-1 text-center bg-[#121216] border border-zinc-700 focus:border-[#E11D2E] rounded text-zinc-200 outline-none"
                            />
                          ) : (
                            <span className="text-zinc-200 font-bold">{st.assists}</span>
                          )}
                        </label>

                        <label
                          className="inline-flex items-center gap-1 text-sky-300"
                          title="Individual match score / performance points scored by this player"
                        >
                          Score
                          {isAdmin ? (
                            <input
                              type="number"
                              min={0}
                              max={10000}
                              value={st.matchScore}
                              onChange={(e) => updateRow(p.id, {matchScore: e.target.value})}
                              className="w-14 px-1.5 py-1 text-center bg-[#121216] border border-sky-900/70 focus:border-sky-400 rounded text-sky-200 outline-none"
                            />
                          ) : (
                            <span className="text-sky-300 font-bold">{st.matchScore}</span>
                          )}
                        </label>

                        {isAdmin ? (
                          <button
                            type="button"
                            onClick={() => updateRow(p.id, {mvp: !st.mvp})}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] transition-colors ${
                              st.mvp
                                ? 'bg-amber-500/20 border-amber-500 text-amber-300 font-semibold'
                                : 'bg-[#121216] border-zinc-800 text-zinc-500 hover:text-zinc-200'
                            }`}
                          >
                            <Star className="w-3 h-3" />
                            MVP
                          </button>
                        ) : (
                          st.mvp && (
                            <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                              <Star className="w-3 h-3" /> MVP
                            </span>
                          )
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Attach Unlisted / Guest Player Fallback (Admin Only) */}
        {isAdmin && availableExtras.length > 0 && (
          <div className="px-4 py-2.5 bg-[#121216] border-t border-zinc-800 flex items-center gap-2">
            <select
              value={addPlayerTarget[side]}
              onChange={(e) =>
                setAddPlayerTarget((prev) => ({...prev, [side]: e.target.value}))
              }
              className="flex-1 px-2.5 py-1.5 text-xs bg-[#09090B] border border-zinc-800 rounded text-zinc-200 outline-none"
            >
              <option value="">Include extra tournament player in {teamCode} sheet...</option>
              {availableExtras.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.soldToTeamName ? ` (${p.soldToTeamName})` : ' (Pool)'}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!addPlayerTarget[side]}
              onClick={() => {
                const pid = addPlayerTarget[side];
                if (!pid) return;
                setExtraTeamPlayerIds((prev) => ({
                  ...prev,
                  [side]: [...prev[side], pid],
                }));
                updateRow(pid, {included: true, role: 'starter'});
                setAddPlayerTarget((prev) => ({...prev, [side]: ''}));
              }}
              className="px-2.5 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-white rounded"
            >
              Add
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Match sheet for ${fixture.homeTeamName} vs ${fixture.awayTeamName}`}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-5xl bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden shadow-2xl my-auto"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 bg-[#0d0d11] border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#E11D2E]" />
              <h3 className="font-display text-base sm:text-lg font-bold text-white">
                Match Sheet · {fixture.homeTeamName} vs {fixture.awayTeamName}
              </h3>
            </div>
            <div className="text-xs text-zinc-400 font-mono tabular-nums">
              {isLeague
                ? `${fixture.poolGroup ? `Group ${fixture.poolGroup} · ` : ''}Matchday ${fixture.matchday}`
                : fixture.roundName || `Knockout R${fixture.matchday}`}{' '}
              · Tournament Format: <span className="text-zinc-200">{playingLimit} Playing</span> +{' '}
              <span className="text-sky-300">{subLimit} Subs</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close match sheet"
            className="p-1.5 text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Score, Team Points & Match Note Strip */}
        <div className="px-5 py-3.5 bg-[#09090B] border-b border-zinc-800 flex flex-wrap items-end gap-4">
          <div className="flex items-center gap-2">
            <div>
              <label className="block text-[10px] font-mono text-zinc-400 mb-1">
                {fixture.homeTeamCode} Score
              </label>
              {isAdmin ? (
                <input
                  type="number"
                  min={0}
                  max={999}
                  placeholder="-"
                  value={homeScoreStr}
                  onChange={(e) => handleScoreChange('home', e.target.value)}
                  className="w-16 px-2.5 py-1.5 text-center font-mono text-sm font-bold tabular-nums bg-[#121216] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-white outline-none"
                />
              ) : (
                <div className="w-14 py-1.5 text-center font-mono text-sm font-bold text-white bg-[#121216] border border-zinc-800 rounded-lg">
                  {homeScoreStr || '-'}
                </div>
              )}
            </div>
            <span className="font-mono text-zinc-500 pt-4">:</span>
            <div>
              <label className="block text-[10px] font-mono text-zinc-400 mb-1">
                {fixture.awayTeamCode} Score
              </label>
              {isAdmin ? (
                <input
                  type="number"
                  min={0}
                  max={999}
                  placeholder="-"
                  value={awayScoreStr}
                  onChange={(e) => handleScoreChange('away', e.target.value)}
                  className="w-16 px-2.5 py-1.5 text-center font-mono text-sm font-bold tabular-nums bg-[#121216] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-white outline-none"
                />
              ) : (
                <div className="w-14 py-1.5 text-center font-mono text-sm font-bold text-white bg-[#121216] border border-zinc-800 rounded-lg">
                  {awayScoreStr || '-'}
                </div>
              )}
            </div>
          </div>

          {isLeague ? (
            <div className="flex items-center gap-2">
              <div>
                <label className="block text-[10px] font-mono text-emerald-400 mb-1">
                  {fixture.homeTeamCode} Team Pts
                </label>
                {isAdmin ? (
                  <input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="0"
                    value={homePtsStr}
                    onChange={(e) => {
                      setPointsManuallyEdited(true);
                      setHomePtsStr(e.target.value);
                    }}
                    className="w-16 px-2.5 py-1.5 text-center font-mono text-sm font-bold tabular-nums bg-[#121216] border border-emerald-900/70 focus:border-emerald-400 rounded-lg text-emerald-300 outline-none"
                  />
                ) : (
                  <div className="w-14 py-1.5 text-center font-mono text-sm font-bold text-emerald-300 bg-[#121216] border border-zinc-800 rounded-lg">
                    {homePtsStr || '—'}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-[10px] font-mono text-emerald-400 mb-1">
                  {fixture.awayTeamCode} Team Pts
                </label>
                {isAdmin ? (
                  <input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="0"
                    value={awayPtsStr}
                    onChange={(e) => {
                      setPointsManuallyEdited(true);
                      setAwayPtsStr(e.target.value);
                    }}
                    className="w-16 px-2.5 py-1.5 text-center font-mono text-sm font-bold tabular-nums bg-[#121216] border border-emerald-900/70 focus:border-emerald-400 rounded-lg text-emerald-300 outline-none"
                  />
                ) : (
                  <div className="w-14 py-1.5 text-center font-mono text-sm font-bold text-emerald-300 bg-[#121216] border border-zinc-800 rounded-lg">
                    {awayPtsStr || '—'}
                  </div>
                )}
              </div>
            </div>
          ) : (
            isTied && (
              <div>
                <label className="block text-[10px] font-mono text-amber-300 mb-1">
                  Tiebreaker Winner
                </label>
                {isAdmin ? (
                  <select
                    value={tiebreakerWinnerId}
                    onChange={(e) => setTiebreakerWinnerId(e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-[#121216] border border-amber-700/70 rounded-lg text-white outline-none"
                  >
                    <option value="">Choose advancing team...</option>
                    <option value={fixture.homeTeamId}>{fixture.homeTeamName}</option>
                    <option value={fixture.awayTeamId}>{fixture.awayTeamName}</option>
                  </select>
                ) : (
                  <div className="text-xs text-amber-300 font-medium">
                    {tiebreakerWinnerId === fixture.homeTeamId
                      ? fixture.homeTeamName
                      : tiebreakerWinnerId === fixture.awayTeamId
                        ? fixture.awayTeamName
                        : 'Pending'}
                  </div>
                )}
              </div>
            )
          )}

          <div className="flex-1 min-w-[180px]">
            <label className="block text-[10px] font-mono text-zinc-400 mb-1">Match Note</label>
            {isAdmin ? (
              <input
                type="text"
                maxLength={160}
                placeholder="Notes, venue, or tiebreaker details"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-[#121216] border border-zinc-800 focus:border-zinc-600 rounded-lg text-zinc-200 placeholder:text-zinc-600 outline-none"
              />
            ) : (
              <div className="text-xs text-zinc-300 py-1.5">{notes || '—'}</div>
            )}
          </div>
        </div>

        {/* Team Squads & Player Stats Grid */}
        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {renderTeamColumn('home')}
          {renderTeamColumn('away')}
        </div>

        {localError && (
          <div className="mx-5 mb-4 rounded-lg bg-red-950/60 border border-red-900/70 px-4 py-2 text-xs text-red-200">
            {localError}
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-[#0d0d11] border-t border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-zinc-500">
            Saving syncs Team Points Table, Playing/Sub appearances, Individual Match Scores, Growth, and Awards automatically.
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-zinc-300 hover:text-white bg-zinc-900 border border-zinc-800 rounded-lg"
            >
              {isAdmin ? 'Cancel' : 'Close'}
            </button>
            {isAdmin && (
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                {busy ? 'Saving & Syncing...' : 'Save Match, Lineup & Sync Awards'}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
