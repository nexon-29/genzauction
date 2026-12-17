import type {Team, TournamentFixture} from '../types/auction';

export interface GeneratedFixtureDraft {
  id: string;
  tournamentId: string;
  stage: 'league' | 'knockout';
  poolGroup: string;
  leg: 1 | 2;
  matchday: number;
  roundName: string;
  bracketSlot: number;
  homeTeamId: string;
  homeTeamName: string;
  homeTeamCode: string;
  awayTeamId: string;
  awayTeamName: string;
  awayTeamCode: string;
  homeScore: number | null;
  awayScore: number | null;
  status: 'scheduled' | 'completed';
  winnerTeamId: string;
  nextFixtureId: string;
  nextFixtureSlot: '' | 'home' | 'away';
  notes: string;
}

export interface KnockoutLayoutOption {
  qualifiers: number;
  bracketSize: number;
  label: string;
  description: string;
  byes: number;
  rounds: string[];
}

export function getTeamGoalsFor(team: Team): number {
  if (typeof team.goalsFor === 'number' && Number.isFinite(team.goalsFor)) {
    return Math.max(0, Math.round(team.goalsFor));
  }
  return Math.max(0, Math.round(team.netRating));
}

export function getTeamGoalsAgainst(team: Team): number {
  if (typeof team.goalsAgainst === 'number' && Number.isFinite(team.goalsAgainst)) {
    return Math.max(0, Math.round(team.goalsAgainst));
  }
  return Math.max(0, Math.round(-team.netRating));
}

export function getTeamGoalDifference(team: Team): number {
  if (
    typeof team.goalsFor === 'number' &&
    Number.isFinite(team.goalsFor) &&
    typeof team.goalsAgainst === 'number' &&
    Number.isFinite(team.goalsAgainst)
  ) {
    return Math.round(team.goalsFor) - Math.round(team.goalsAgainst);
  }
  return team.netRating;
}

export function formatGoalDifference(gd: number): string {
  const formatted = Number.isInteger(gd) ? String(gd) : gd.toFixed(1);
  if (gd > 0) return `+${formatted}`;
  return formatted;
}

export function sortTeamsByStandings(teams: Team[]): Team[] {
  return [...teams].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const gdDiff = getTeamGoalDifference(b) - getTeamGoalDifference(a);
    if (gdDiff !== 0) return gdDiff;
    const gfDiff = getTeamGoalsFor(b) - getTeamGoalsFor(a);
    if (gfDiff !== 0) return gfDiff;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (b.budgetSpent !== a.budgetSpent) return b.budgetSpent - a.budgetSpent;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Generates bijective Excel-style uppercase pool labels:
 * 0 -> 'A', 1 -> 'B', ..., 25 -> 'Z', 26 -> 'AA', 27 -> 'AB', ...
 */
export function getPoolLabelByIndex(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let label = '';
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

export function normalizePoolGroup(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16);
}

export function getPoolDisplayName(pool: string): string {
  const clean = normalizePoolGroup(pool);
  return clean ? `Group ${clean}` : 'Unassigned';
}

export function comparePoolLabels(a: string, b: string): number {
  const cleanA = normalizePoolGroup(a);
  const cleanB = normalizePoolGroup(b);
  if (!cleanA && !cleanB) return 0;
  if (!cleanA) return 1;
  if (!cleanB) return -1;
  if (cleanA.length !== cleanB.length) return cleanA.length - cleanB.length;
  return cleanA.localeCompare(cleanB);
}

export interface PoolTeamGroup {
  pool: string;
  teams: Team[];
}

export interface GroupedTeamsByPoolResult {
  assignedGroups: PoolTeamGroup[];
  unassignedTeams: Team[];
  hasPools: boolean;
}

export function groupTeamsByPool(teams: Team[]): GroupedTeamsByPoolResult {
  const byPool = new Map<string, Team[]>();
  const unassigned: Team[] = [];

  for (const team of teams) {
    const pool = normalizePoolGroup(team.poolGroup);
    if (!pool) {
      unassigned.push(team);
    } else {
      const list = byPool.get(pool) || [];
      list.push(team);
      byPool.set(pool, list);
    }
  }

  const assignedGroups: PoolTeamGroup[] = Array.from(byPool.entries())
    .sort((a, b) => comparePoolLabels(a[0], b[0]))
    .map(([pool, list]) => ({
      pool,
      teams: sortTeamsByStandings(list),
    }));

  return {
    assignedGroups,
    unassignedTeams: sortTeamsByStandings(unassigned),
    hasPools: assignedGroups.length > 0,
  };
}

export interface PoolSplitOptions {
  mode: 'byGroupCount' | 'byGroupSize';
  value: number;
  strategy?: 'random' | 'snake' | 'sequential';
}

export interface PoolAssignment {
  teamId: string;
  poolGroup: string;
}

/**
 * Splits teams into Pool Groups ('A', 'B', 'C', ..., 'Z', 'AA', ...) either by
 * fixed number of groups (e.g. 2 Groups = A & B) or target team count per pool
 * (e.g. 4, 6, 8, 10 teams per group -> automatically scales A, B, C, ...).
 */
export function assignTeamsToPoolGroups(
  teams: Team[],
  options: PoolSplitOptions,
): PoolAssignment[] {
  if (teams.length === 0) return [];
  const strategy = options.strategy ?? 'random';

  let ordered = sortTeamsByStandings(teams);
  if (strategy === 'random') {
    ordered = [...teams];
    for (let i = ordered.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = ordered[i];
      ordered[i] = ordered[j];
      ordered[j] = tmp;
    }
  }

  const rawValue = Math.max(2, Math.round(options.value || 2));

  if (options.mode === 'byGroupCount') {
    const groupCount = Math.max(1, Math.min(ordered.length, rawValue));
    const buckets: Team[][] = Array.from({length: groupCount}, () => []);

    if (strategy === 'snake') {
      ordered.forEach((team, idx) => {
        const row = Math.floor(idx / groupCount);
        const col = idx % groupCount;
        const poolIdx = row % 2 === 0 ? col : groupCount - 1 - col;
        buckets[poolIdx].push(team);
      });
    } else if (strategy === 'sequential') {
      const base = Math.floor(ordered.length / groupCount);
      const extra = ordered.length % groupCount;
      let cursor = 0;
      for (let g = 0; g < groupCount; g++) {
        const size = base + (g < extra ? 1 : 0);
        buckets[g] = ordered.slice(cursor, cursor + size);
        cursor += size;
      }
    } else {
      ordered.forEach((team, idx) => {
        buckets[idx % groupCount].push(team);
      });
    }

    const assignments: PoolAssignment[] = [];
    buckets.forEach((bucket, gIdx) => {
      const label = getPoolLabelByIndex(gIdx);
      for (const t of bucket) {
        assignments.push({teamId: t.id, poolGroup: label});
      }
    });
    return assignments;
  }

  // mode === 'byGroupSize': create as many pools (A, B, C, ...) as needed for targetSize each
  const targetSize = Math.max(2, Math.min(ordered.length, rawValue));
  const groupCount = Math.max(1, Math.ceil(ordered.length / targetSize));
  const buckets: Team[][] = Array.from({length: groupCount}, () => []);

  if (strategy === 'snake') {
    ordered.forEach((team, idx) => {
      const row = Math.floor(idx / groupCount);
      const col = idx % groupCount;
      const poolIdx = row % 2 === 0 ? col : groupCount - 1 - col;
      buckets[poolIdx].push(team);
    });
  } else {
    ordered.forEach((team, idx) => {
      const poolIdx = Math.min(groupCount - 1, Math.floor(idx / targetSize));
      buckets[poolIdx].push(team);
    });
    // Guard against a lone 1-team trailing group so every pool can play fixtures
    if (groupCount >= 2 && buckets[groupCount - 1].length === 1 && buckets[groupCount - 2].length >= 3) {
      const moved = buckets[groupCount - 2].pop();
      if (moved) buckets[groupCount - 1].unshift(moved);
    }
  }

  const assignments: PoolAssignment[] = [];
  buckets.forEach((bucket, gIdx) => {
    const label = getPoolLabelByIndex(gIdx);
    for (const t of bucket) {
      assignments.push({teamId: t.id, poolGroup: label});
    }
  });
  return assignments;
}

export interface LeagueScheduleSummary {
  isPooled: boolean;
  poolCount: number;
  poolDetails: {
    pool: string;
    teamCount: number;
    matches: number;
    matchdays: number;
  }[];
  totalMatches: number;
  maxMatchdays: number;
  unassignedCount: number;
  singleTeamPools: string[];
}

export function previewLeagueScheduleSummary(teams: Team[]): LeagueScheduleSummary {
  const {assignedGroups, unassignedTeams, hasPools} = groupTeamsByPool(teams);

  if (!hasPools) {
    const count = teams.length;
    const mdsPerLeg = count >= 2 ? (count % 2 === 0 ? count - 1 : count) : 0;
    const matches = count >= 2 ? count * (count - 1) : 0;
    return {
      isPooled: false,
      poolCount: 0,
      poolDetails: [],
      totalMatches: matches,
      maxMatchdays: mdsPerLeg * 2,
      unassignedCount: count,
      singleTeamPools: [],
    };
  }

  const singleTeamPools: string[] = [];
  const poolDetails = assignedGroups.map((g) => {
    const c = g.teams.length;
    if (c < 2) singleTeamPools.push(g.pool);
    const mdsPerLeg = c >= 2 ? (c % 2 === 0 ? c - 1 : c) : 0;
    const matches = c >= 2 ? c * (c - 1) : 0;
    return {
      pool: g.pool,
      teamCount: c,
      matches,
      matchdays: mdsPerLeg * 2,
    };
  });

  return {
    isPooled: true,
    poolCount: assignedGroups.length,
    poolDetails,
    totalMatches: poolDetails.reduce((sum, p) => sum + p.matches, 0),
    maxMatchdays: poolDetails.reduce((max, p) => Math.max(max, p.matchdays), 0),
    unassignedCount: unassignedTeams.length,
    singleTeamPools,
  };
}

/**
 * Picks top qualifiers from each pool and arranges them into a cross-paired
 * snake seeding order so same-group teams sit on opposite sides of the bracket.
 */
export function buildPoolSeededKnockoutEntrants(
  teams: Team[],
  qualifiersPerGroup: number,
): Team[] {
  const {assignedGroups, hasPools} = groupTeamsByPool(teams);
  if (!hasPools) return sortTeamsByStandings(teams);

  const safePerGroup = Math.max(1, Math.round(qualifiersPerGroup));
  const result: Team[] = [];
  const usedIds = new Set<string>();

  for (let rank = 0; rank < safePerGroup; rank++) {
    const groupOrder =
      rank % 2 === 0 ? assignedGroups : [...assignedGroups].reverse();
    for (const group of groupOrder) {
      const candidate = group.teams[rank];
      if (candidate && !usedIds.has(candidate.id)) {
        result.push(candidate);
        usedIds.add(candidate.id);
      }
    }
  }

  return result;
}

function nextPowerOfTwo(n: number): number {
  let p = 2;
  while (p < n) p *= 2;
  return p;
}

export function getRoundLabel(teamsInRound: number): string {
  if (teamsInRound <= 2) return 'Grand Final';
  if (teamsInRound === 4) return 'Semi-Finals';
  if (teamsInRound === 8) return 'Quarter-Finals';
  if (teamsInRound === 16) return 'Round of 16';
  return `Round of ${teamsInRound}`;
}

export function getBracketRoundSequence(bracketSize: number): string[] {
  const rounds: string[] = [];
  let size = bracketSize;
  while (size >= 2) {
    rounds.push(getRoundLabel(size));
    size = size / 2;
  }
  return rounds;
}

/**
 * Computes valid Knockout Bracket layout choices tailored to the current number of teams.
 */
export function getKnockoutLayoutOptions(teamCount: number): KnockoutLayoutOption[] {
  if (teamCount < 2) return [];

  const options: KnockoutLayoutOption[] = [];
  const seen = new Set<number>();

  const pushOption = (qualifiers: number, prefix: string) => {
    const clamped = Math.min(teamCount, Math.max(2, qualifiers));
    if (seen.has(clamped)) return;
    seen.add(clamped);
    const bracketSize = nextPowerOfTwo(clamped);
    const byes = bracketSize - clamped;
    const rounds = getBracketRoundSequence(bracketSize);
    const byeNote =
      byes > 0 ? ` · Top ${byes} seed${byes > 1 ? 's' : ''} get Round 1 Bye` : '';
    options.push({
      qualifiers: clamped,
      bracketSize,
      label: `${prefix} (${clamped} Teams)`,
      description: `${rounds.join(' → ')}${byeNote}`,
      byes,
      rounds,
    });
  };

  // Primary auto-recommended option based on exact team count
  if (teamCount === 2) {
    pushOption(2, 'Direct Final');
  } else if (teamCount <= 4) {
    pushOption(teamCount, teamCount === 4 ? 'Top 4 Semi-Finals' : 'All Teams Knockout');
    if (teamCount >= 3) pushOption(2, 'Top 2 Direct Final');
  } else if (teamCount <= 8) {
    pushOption(teamCount, teamCount === 8 ? 'Top 8 Quarter-Finals' : 'Full Bracket');
    pushOption(4, 'Top 4 Semi-Finals');
    pushOption(2, 'Top 2 Direct Final');
  } else if (teamCount <= 16) {
    pushOption(teamCount, teamCount === 16 ? 'Top 16 Round of 16' : 'Full Bracket');
    pushOption(8, 'Top 8 Quarter-Finals');
    pushOption(4, 'Top 4 Semi-Finals');
  } else {
    pushOption(Math.min(32, teamCount), 'Full Bracket');
    pushOption(16, 'Top 16 Round of 16');
    pushOption(8, 'Top 8 Quarter-Finals');
    pushOption(4, 'Top 4 Semi-Finals');
  }

  return options;
}

/**
 * Generates standard tournament bracket seed pairing order for a power-of-2 bracket size.
 * Example: size 4 -> [1, 4, 2, 3]; size 8 -> [1, 8, 4, 5, 2, 7, 3, 6].
 */
function buildStandardSeedOrder(bracketSize: number): number[] {
  let order = [1, 2];
  while (order.length < bracketSize) {
    const nextSize = order.length * 2;
    const nextOrder: number[] = [];
    for (const seed of order) {
      nextOrder.push(seed, nextSize + 1 - seed);
    }
    order = nextOrder;
  }
  return order;
}

function buildTwoLegCircleFixtures(
  tournamentId: string,
  teams: Team[],
  poolGroup: string,
): GeneratedFixtureDraft[] {
  if (teams.length < 2) return [];

  const participants: (Team | null)[] = [...teams];
  if (participants.length % 2 !== 0) {
    participants.push(null); // Bye slot for odd team counts
  }

  const n = participants.length;
  const half = n / 2;
  const leg1Rounds = n - 1;

  // Circle rotation array (index 0 fixed, indices 1..n-1 rotate)
  const rotating = participants.slice(1);
  const leg1Matchdays: {home: Team; away: Team}[][] = [];

  for (let round = 0; round < leg1Rounds; round++) {
    const circle = [participants[0], ...rotating];
    const pairings: {home: Team; away: Team}[] = [];

    for (let i = 0; i < half; i++) {
      const a = circle[i];
      const b = circle[n - 1 - i];
      if (!a || !b) continue; // Skip BYE

      // Alternate home/away cleanly across rounds so no team gets consecutive heavy bias
      const flip = i === 0 ? round % 2 === 1 : (round + i) % 2 === 1;
      pairings.push(flip ? {home: b, away: a} : {home: a, away: b});
    }

    leg1Matchdays.push(pairings);
    // Rotate clockwise
    const last = rotating.pop();
    if (last !== undefined) {
      rotating.unshift(last);
    }
  }

  const fixtures: GeneratedFixtureDraft[] = [];
  const cleanPool = normalizePoolGroup(poolGroup);
  const idPrefix = cleanPool ? `fix_lg_p${cleanPool.toLowerCase()}` : 'fix_lg';
  const roundPrefix = cleanPool ? `Group ${cleanPool} · ` : '';

  // Leg 1: Matchdays 1 .. leg1Rounds
  leg1Matchdays.forEach((matches, roundIdx) => {
    const md = roundIdx + 1;
    matches.forEach((pair, slotIdx) => {
      fixtures.push({
        id: `${idPrefix}_1_md${md}_s${slotIdx + 1}`,
        tournamentId,
        stage: 'league',
        poolGroup: cleanPool,
        leg: 1,
        matchday: md,
        roundName: `${roundPrefix}Matchday ${md} · Leg 1`.slice(0, 80),
        bracketSlot: slotIdx + 1,
        homeTeamId: pair.home.id,
        homeTeamName: pair.home.name.slice(0, 100),
        homeTeamCode: pair.home.shortCode.slice(0, 10),
        awayTeamId: pair.away.id,
        awayTeamName: pair.away.name.slice(0, 100),
        awayTeamCode: pair.away.shortCode.slice(0, 10),
        homeScore: null,
        awayScore: null,
        status: 'scheduled',
        winnerTeamId: '',
        nextFixtureId: '',
        nextFixtureSlot: '',
        notes: '',
      });
    });
  });

  // Leg 2: Reverse Home/Away for Matchdays leg1Rounds+1 .. leg1Rounds*2
  leg1Matchdays.forEach((matches, roundIdx) => {
    const md = leg1Rounds + roundIdx + 1;
    matches.forEach((pair, slotIdx) => {
      fixtures.push({
        id: `${idPrefix}_2_md${md}_s${slotIdx + 1}`,
        tournamentId,
        stage: 'league',
        poolGroup: cleanPool,
        leg: 2,
        matchday: md,
        roundName: `${roundPrefix}Matchday ${md} · Leg 2`.slice(0, 80),
        bracketSlot: slotIdx + 1,
        homeTeamId: pair.away.id,
        homeTeamName: pair.away.name.slice(0, 100),
        homeTeamCode: pair.away.shortCode.slice(0, 10),
        awayTeamId: pair.home.id,
        awayTeamName: pair.home.name.slice(0, 100),
        awayTeamCode: pair.home.shortCode.slice(0, 10),
        homeScore: null,
        awayScore: null,
        status: 'scheduled',
        winnerTeamId: '',
        nextFixtureId: '',
        nextFixtureSlot: '',
        notes: '',
      });
    });
  });

  return fixtures;
}

/**
 * Generates a full 2-Leg Round-Robin schedule (Leg 1 Home/Away + Leg 2 Reverse Fixtures)
 * using the balanced Circle / Berger method.
 * When teams are assigned into Pool Groups (A, B, C, ...), generates 2-leg fixtures
 * inside each pool; otherwise generates a single unified league schedule.
 */
export function generateTwoLegLeagueFixtures(
  tournamentId: string,
  teams: Team[],
): GeneratedFixtureDraft[] {
  if (teams.length < 2) return [];

  const {assignedGroups, hasPools} = groupTeamsByPool(teams);
  if (!hasPools) {
    return buildTwoLegCircleFixtures(tournamentId, teams, '');
  }

  const allPoolFixtures: GeneratedFixtureDraft[] = [];
  for (const group of assignedGroups) {
    if (group.teams.length < 2) continue;
    allPoolFixtures.push(...buildTwoLegCircleFixtures(tournamentId, group.teams, group.pool));
  }
  return allPoolFixtures;
}

/**
 * Generates a dynamic seeded Knockout Bracket adapted to the number of qualifying teams.
 * Automatically awards Round 1 Byes to top seeds and pre-advances them into Round 2.
 */
export function generateKnockoutBracketFixtures(
  tournamentId: string,
  seededTeams: Team[],
  qualifierCount?: number,
): GeneratedFixtureDraft[] {
  const count = Math.min(seededTeams.length, Math.max(2, qualifierCount ?? seededTeams.length));
  if (count < 2) return [];

  const entrants = seededTeams.slice(0, count);
  const bracketSize = nextPowerOfTwo(count);
  const totalRounds = Math.round(Math.log2(bracketSize));
  const seedOrder = buildStandardSeedOrder(bracketSize);

  const fixtureId = (round: number, slot: number) => `fix_ko_r${round}_s${slot}`;

  // Build skeleton rounds
  const byId = new Map<string, GeneratedFixtureDraft>();
  const allFixtures: GeneratedFixtureDraft[] = [];

  for (let round = 1; round <= totalRounds; round++) {
    const matchesInRound = bracketSize / Math.pow(2, round);
    const teamsInRound = matchesInRound * 2;
    const roundName = getRoundLabel(teamsInRound);

    for (let slot = 1; slot <= matchesInRound; slot++) {
      const id = fixtureId(round, slot);
      const hasNext = round < totalRounds;
      const nextSlot = Math.ceil(slot / 2);
      const nextFixtureId = hasNext ? fixtureId(round + 1, nextSlot) : '';
      const nextFixtureSlot: '' | 'home' | 'away' = hasNext
        ? slot % 2 === 1
          ? 'home'
          : 'away'
        : '';

      const draft: GeneratedFixtureDraft = {
        id,
        tournamentId,
        stage: 'knockout',
        poolGroup: '',
        leg: 1,
        matchday: round,
        roundName,
        bracketSlot: slot,
        homeTeamId: '',
        homeTeamName: round === 1 ? 'BYE' : 'TBD',
        homeTeamCode: round === 1 ? 'BYE' : 'TBD',
        awayTeamId: '',
        awayTeamName: round === 1 ? 'BYE' : 'TBD',
        awayTeamCode: round === 1 ? 'BYE' : 'TBD',
        homeScore: null,
        awayScore: null,
        status: 'scheduled',
        winnerTeamId: '',
        nextFixtureId,
        nextFixtureSlot,
        notes: '',
      };

      byId.set(id, draft);
      allFixtures.push(draft);
    }
  }

  // Populate Round 1 according to standard tournament seeding
  const r1Matches = bracketSize / 2;
  for (let slot = 1; slot <= r1Matches; slot++) {
    const homeSeed = seedOrder[(slot - 1) * 2];
    const awaySeed = seedOrder[(slot - 1) * 2 + 1];
    const homeTeam = entrants[homeSeed - 1] || null;
    const awayTeam = entrants[awaySeed - 1] || null;

    const match = byId.get(fixtureId(1, slot));
    if (!match) continue;

    if (homeTeam) {
      match.homeTeamId = homeTeam.id;
      match.homeTeamName = homeTeam.name.slice(0, 100);
      match.homeTeamCode = homeTeam.shortCode.slice(0, 10);
    } else {
      match.homeTeamId = '';
      match.homeTeamName = 'BYE';
      match.homeTeamCode = 'BYE';
    }

    if (awayTeam) {
      match.awayTeamId = awayTeam.id;
      match.awayTeamName = awayTeam.name.slice(0, 100);
      match.awayTeamCode = awayTeam.shortCode.slice(0, 10);
    } else {
      match.awayTeamId = '';
      match.awayTeamName = 'BYE';
      match.awayTeamCode = 'BYE';
    }

    // Automatic Bye advancement to Round 2
    if (homeTeam && !awayTeam) {
      match.status = 'completed';
      match.winnerTeamId = homeTeam.id;
      match.notes = `Seed #${homeSeed} Automatic Bye`;
      if (match.nextFixtureId) {
        const nextMatch = byId.get(match.nextFixtureId);
        if (nextMatch) {
          if (match.nextFixtureSlot === 'home') {
            nextMatch.homeTeamId = homeTeam.id;
            nextMatch.homeTeamName = homeTeam.name.slice(0, 100);
            nextMatch.homeTeamCode = homeTeam.shortCode.slice(0, 10);
          } else if (match.nextFixtureSlot === 'away') {
            nextMatch.awayTeamId = homeTeam.id;
            nextMatch.awayTeamName = homeTeam.name.slice(0, 100);
            nextMatch.awayTeamCode = homeTeam.shortCode.slice(0, 10);
          }
        }
      }
    } else if (!homeTeam && awayTeam) {
      match.status = 'completed';
      match.winnerTeamId = awayTeam.id;
      match.notes = `Seed #${awaySeed} Automatic Bye`;
      if (match.nextFixtureId) {
        const nextMatch = byId.get(match.nextFixtureId);
        if (nextMatch) {
          if (match.nextFixtureSlot === 'home') {
            nextMatch.homeTeamId = awayTeam.id;
            nextMatch.homeTeamName = awayTeam.name.slice(0, 100);
            nextMatch.homeTeamCode = awayTeam.shortCode.slice(0, 10);
          } else if (match.nextFixtureSlot === 'away') {
            nextMatch.awayTeamId = awayTeam.id;
            nextMatch.awayTeamName = awayTeam.name.slice(0, 100);
            nextMatch.awayTeamCode = awayTeam.shortCode.slice(0, 10);
          }
        }
      }
    }
  }

  return allFixtures;
}

export interface ComputedTeamStanding {
  teamId: string;
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
  netRating: number;
}

export function getFixtureTeamPoints(fx: TournamentFixture): {
  homePoints: number | null;
  awayPoints: number | null;
} {
  if (fx.stage !== 'league' || fx.status !== 'completed') {
    return {homePoints: null, awayPoints: null};
  }
  const hScore = fx.homeScore;
  const aScore = fx.awayScore;
  if (hScore === null || aScore === null) {
    return {homePoints: null, awayPoints: null};
  }
  const defaultHome = hScore > aScore ? 3 : hScore === aScore ? 1 : 0;
  const defaultAway = aScore > hScore ? 3 : aScore === hScore ? 1 : 0;
  const homePoints =
    typeof fx.homeTeamPoints === 'number' && Number.isFinite(fx.homeTeamPoints)
      ? Math.max(0, Math.min(100, Math.round(fx.homeTeamPoints)))
      : defaultHome;
  const awayPoints =
    typeof fx.awayTeamPoints === 'number' && Number.isFinite(fx.awayTeamPoints)
      ? Math.max(0, Math.min(100, Math.round(fx.awayTeamPoints)))
      : defaultAway;
  return {homePoints, awayPoints};
}

/**
 * Recomputes official league Points Table rows from all completed 2-leg league fixtures.
 * Uses per-fixture Team Points when customized by Super Admin, otherwise Win = 3, Draw = 1, Loss = 0.
 */
export function computeStandingsFromLeagueFixtures(
  teams: Team[],
  fixtures: TournamentFixture[],
): ComputedTeamStanding[] {
  const map = new Map<string, ComputedTeamStanding>();
  for (const team of teams) {
    map.set(team.id, {
      teamId: team.id,
      matchesPlayed: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      netRating: 0,
    });
  }

  for (const fx of fixtures) {
    if (fx.stage !== 'league' || fx.status !== 'completed') continue;
    if (fx.homeScore === null || fx.awayScore === null) continue;
    const home = map.get(fx.homeTeamId);
    const away = map.get(fx.awayTeamId);
    if (!home || !away) continue;

    home.matchesPlayed += 1;
    away.matchesPlayed += 1;
    home.goalsFor += fx.homeScore;
    home.goalsAgainst += fx.awayScore;
    away.goalsFor += fx.awayScore;
    away.goalsAgainst += fx.homeScore;

    if (fx.homeScore > fx.awayScore) {
      home.wins += 1;
      away.losses += 1;
    } else if (fx.awayScore > fx.homeScore) {
      away.wins += 1;
      home.losses += 1;
    } else {
      home.draws += 1;
      away.draws += 1;
    }

    const {homePoints, awayPoints} = getFixtureTeamPoints(fx);
    home.points += homePoints ?? 0;
    away.points += awayPoints ?? 0;
  }

  return Array.from(map.values()).map((row) => {
    const goalsFor = Math.max(0, Math.min(5000, Math.round(row.goalsFor)));
    const goalsAgainst = Math.max(0, Math.min(5000, Math.round(row.goalsAgainst)));
    const gd = Math.max(-5000, Math.min(5000, goalsFor - goalsAgainst));
    return {
      ...row,
      points: Math.max(0, Math.min(5000, Math.round(row.points))),
      goalsFor,
      goalsAgainst,
      netRating: gd,
    };
  });
}

export interface ComputedPlayerFixtureStats {
  playerId: string;
  matchesPlayed: number;
  matchWins: number;
  matchDraws: number;
  matchLosses: number;
  startsCount: number;
  subsCount: number;
  matchScoreTotal: number;
  goals: number;
  assists: number;
  mvpAwards: number;
  winRate: number;
}

/**
 * Aggregates every player's tournament appearances (Starting Lineup vs Substitutes),
 * W/D/L results, Goals, Assists, Match Score totals, and MVPs from completed fixtures.
 */
export function computePlayerStatsFromFixtures(
  playerIds: string[],
  fixtures: TournamentFixture[],
): ComputedPlayerFixtureStats[] {
  const map = new Map<string, ComputedPlayerFixtureStats>();
  for (const id of playerIds) {
    map.set(id, {
      playerId: id,
      matchesPlayed: 0,
      matchWins: 0,
      matchDraws: 0,
      matchLosses: 0,
      startsCount: 0,
      subsCount: 0,
      matchScoreTotal: 0,
      goals: 0,
      assists: 0,
      mvpAwards: 0,
      winRate: 0,
    });
  }

  for (const fx of fixtures) {
    if (fx.status !== 'completed' || !Array.isArray(fx.playerStats) || fx.playerStats.length === 0) {
      continue;
    }

    const h = fx.homeScore;
    const a = fx.awayScore;
    const homeWon =
      Boolean(fx.winnerTeamId && fx.winnerTeamId === fx.homeTeamId) ||
      (h !== null && a !== null && h > a);
    const awayWon =
      Boolean(fx.winnerTeamId && fx.winnerTeamId === fx.awayTeamId) ||
      (h !== null && a !== null && a > h);
    const isDraw = !homeWon && !awayWon && h !== null && a !== null && h === a;

    const seenInFixture = new Set<string>();
    for (const entry of fx.playerStats) {
      if (!entry || !entry.playerId || seenInFixture.has(entry.playerId)) continue;
      seenInFixture.add(entry.playerId);

      const acc = map.get(entry.playerId);
      if (!acc) continue;

      acc.matchesPlayed = Math.min(1000, acc.matchesPlayed + 1);
      if (entry.role === 'sub') {
        acc.subsCount = Math.min(1000, acc.subsCount + 1);
      } else {
        acc.startsCount = Math.min(1000, acc.startsCount + 1);
      }

      const isHomeTeam = entry.teamId === fx.homeTeamId;
      const isAwayTeam = entry.teamId === fx.awayTeamId;
      if ((isHomeTeam && homeWon) || (isAwayTeam && awayWon)) {
        acc.matchWins = Math.min(1000, acc.matchWins + 1);
      } else if (isDraw) {
        acc.matchDraws = Math.min(1000, acc.matchDraws + 1);
      } else if (isHomeTeam || isAwayTeam) {
        acc.matchLosses = Math.min(1000, acc.matchLosses + 1);
      }

      acc.goals = Math.min(2000, acc.goals + Math.max(0, Math.round(entry.goals || 0)));
      acc.assists = Math.min(2000, acc.assists + Math.max(0, Math.round(entry.assists || 0)));
      acc.matchScoreTotal = Math.min(
        1_000_000,
        acc.matchScoreTotal + Math.max(0, Math.round(entry.matchScore || 0)),
      );
      if (entry.mvp) {
        acc.mvpAwards = Math.min(500, acc.mvpAwards + 1);
      }
    }
  }

  return Array.from(map.values()).map((row) => ({
    ...row,
    winRate:
      row.matchesPlayed > 0
        ? Math.min(100, Math.round((row.matchWins / row.matchesPlayed) * 100))
        : 0,
  }));
}
