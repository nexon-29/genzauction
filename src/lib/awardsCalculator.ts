import type {Player, Team, TournamentFixture} from '../types/auction';
import {
  getTeamGoalDifference,
  getTeamGoalsAgainst,
  getTeamGoalsFor,
  sortTeamsByStandings,
} from './fixturesGenerator';

export interface PlayerPerformanceRow {
  player: Player;
  team: Team | null;
  teamRank: number;
  isTop4Team: boolean;
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  startsCount: number;
  subsCount: number;
  matchScoreTotal: number;
  avgMatchScore: number;
  goals: number;
  assists: number;
  mvpAwards: number;
  winRate: number;
  /** Per-match W/D/L growth points: Win +3, Draw +1, Loss -1 */
  matchGrowthPoints: number;
  /** Overall performance points combining W/D/L, Goals, Assists, MVPs & Match Scores */
  performancePoints: number;
  goalsPerMatch: number;
  isLowMoneyPurchase: boolean;
  /** Value-adjusted score rewarding high performance on a low auction price */
  darkHorseScore: number;
}

export type FinalistCaptainStatus =
  | 'champion'
  | 'runner_up'
  | 'grand_finalist'
  | 'top2_contender'
  | 'league';

export interface CaptainPerformanceRow {
  team: Team;
  captainName: string;
  teamRank: number;
  isFinalist: boolean;
  isOfficialFinalist: boolean;
  finalistStatus: FinalistCaptainStatus;
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  winRate: number;
  pointsPerMatch: number;
  goalsPerMatch: number;
  /** Team match growth delta: Win +3, Draw +1, Loss -1 */
  matchGrowthPoints: number;
  /** Points conversion / growth rate percentage (0 - 100%) */
  growthRatePct: number;
  /** Net win/loss growth momentum percentage (-100% to +100%) */
  netMomentumPct: number;
  knockoutWins: number;
  knockoutMatches: number;
  squadSize: number;
  squadGoals: number;
  squadAssists: number;
  squadMvps: number;
  squadPerformancePoints: number;
  squadGrowthPoints: number;
  avgSquadPerfPoints: number;
  avgSquadWinRate: number;
  budgetSpent: number;
  budgetRemaining: number;
  budgetUsedPct: number;
  pointsPer1kSpent: number;
  captainPerformanceScore: number;
  squadRows: PlayerPerformanceRow[];
}

export interface TournamentAwardsSummary {
  top4Teams: Team[];
  finalistTeams: Team[];
  finalistSource: 'grand_final' | 'top2_standings';
  lowMoneyThreshold: number;
  avgSoldPrice: number;
  allPerformanceRows: PlayerPerformanceRow[];
  playerOfTournamentRace: PlayerPerformanceRow[];
  darkHorseRace: PlayerPerformanceRow[];
  goldenBootRace: PlayerPerformanceRow[];
  allCaptainRows: CaptainPerformanceRow[];
  bestCaptainRace: CaptainPerformanceRow[];
  leaders: {
    playerOfTournament: PlayerPerformanceRow | null;
    darkHorse: PlayerPerformanceRow | null;
    goldenBoot: PlayerPerformanceRow | null;
    bestCaptain: CaptainPerformanceRow | null;
  };
}

/**
 * Counts per-match Win (+10), Draw (+4), Loss (-3), Goal (+5), Assist (+3), and MVP (+8)
 * to compute transparent Overall Performance Points and W/D/L Growth Delta.
 */
export function calculatePerformanceMetrics(stats: {
  wins: number;
  draws: number;
  losses: number;
  goals: number;
  assists: number;
  mvpAwards: number;
  startsCount?: number;
  subsCount?: number;
  matchScoreTotal?: number;
}) {
  const wins = Math.max(0, Math.round(stats.wins));
  const draws = Math.max(0, Math.round(stats.draws));
  const losses = Math.max(0, Math.round(stats.losses));
  const goals = Math.max(0, Math.round(stats.goals));
  const assists = Math.max(0, Math.round(stats.assists));
  const mvpAwards = Math.max(0, Math.round(stats.mvpAwards));
  const startsCount = Math.max(0, Math.round(stats.startsCount ?? 0));
  const subsCount = Math.max(0, Math.round(stats.subsCount ?? 0));
  const matchScoreTotal = Math.max(0, Math.round(stats.matchScoreTotal ?? 0));
  const matchesPlayed = wins + draws + losses;
  const winRate = matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0;
  const matchScoreBonus = Math.round(matchScoreTotal / 10);
  const matchGrowthPoints = wins * 3 + draws * 1 - losses * 1 + Math.round(matchScoreTotal / 25);
  const rawPerf =
    wins * 10 +
    draws * 4 -
    losses * 3 +
    goals * 5 +
    assists * 3 +
    mvpAwards * 8 +
    matchScoreBonus;
  const performancePoints = Math.max(0, rawPerf);
  const goalsPerMatch = matchesPlayed > 0 ? Number((goals / matchesPlayed).toFixed(2)) : 0;
  const avgMatchScore =
    matchesPlayed > 0 && matchScoreTotal > 0
      ? Number((matchScoreTotal / matchesPlayed).toFixed(1))
      : 0;

  return {
    matchesPlayed,
    wins,
    draws,
    losses,
    startsCount,
    subsCount,
    matchScoreTotal,
    avgMatchScore,
    goals,
    assists,
    mvpAwards,
    winRate,
    matchGrowthPoints,
    performancePoints,
    goalsPerMatch,
  };
}

export function computeTournamentAwards(
  players: Player[],
  teams: Team[],
  fixtures: TournamentFixture[] = [],
): TournamentAwardsSummary {
  const rankedTeams = sortTeamsByStandings(teams);
  const top4Teams = rankedTeams.slice(0, 4);
  const teamMap = new Map<string, Team>();
  const teamRankMap = new Map<string, number>();

  rankedTeams.forEach((team, idx) => {
    teamMap.set(team.id, team);
    teamRankMap.set(team.id, idx + 1);
  });

  // Detect Knockout Grand Finalists, Champion, Runner-Up, and Knockout win counts
  const knockoutFixtures = fixtures.filter((f) => f.stage === 'knockout');
  const knockoutWinsByTeam = new Map<string, number>();
  const knockoutMatchesByTeam = new Map<string, number>();

  for (const fx of knockoutFixtures) {
    if (fx.status !== 'completed') continue;
    if (fx.homeTeamId) {
      knockoutMatchesByTeam.set(
        fx.homeTeamId,
        (knockoutMatchesByTeam.get(fx.homeTeamId) || 0) + 1,
      );
    }
    if (fx.awayTeamId) {
      knockoutMatchesByTeam.set(
        fx.awayTeamId,
        (knockoutMatchesByTeam.get(fx.awayTeamId) || 0) + 1,
      );
    }
    if (fx.winnerTeamId) {
      knockoutWinsByTeam.set(
        fx.winnerTeamId,
        (knockoutWinsByTeam.get(fx.winnerTeamId) || 0) + 1,
      );
    }
  }

  let championTeamId = '';
  let runnerUpTeamId = '';
  const officialFinalistIds = new Set<string>();
  let finalistSource: 'grand_final' | 'top2_standings' = 'top2_standings';

  if (knockoutFixtures.length > 0) {
    const maxRound = Math.max(...knockoutFixtures.map((f) => f.matchday));
    const finalFx = knockoutFixtures.find((f) => f.matchday === maxRound);
    if (finalFx) {
      if (finalFx.homeTeamId && teamMap.has(finalFx.homeTeamId)) {
        officialFinalistIds.add(finalFx.homeTeamId);
      }
      if (finalFx.awayTeamId && teamMap.has(finalFx.awayTeamId)) {
        officialFinalistIds.add(finalFx.awayTeamId);
      }
      if (officialFinalistIds.size >= 2) {
        finalistSource = 'grand_final';
      }
      if (finalFx.status === 'completed' && finalFx.winnerTeamId) {
        championTeamId = finalFx.winnerTeamId;
        const otherId =
          finalFx.winnerTeamId === finalFx.homeTeamId
            ? finalFx.awayTeamId
            : finalFx.homeTeamId;
        if (otherId && teamMap.has(otherId)) {
          runnerUpTeamId = otherId;
        }
      }
    }
  }

  const finalistTeamIds = new Set<string>(officialFinalistIds);
  if (finalistTeamIds.size < 2) {
    for (const t of rankedTeams) {
      if (finalistTeamIds.size >= 2) break;
      finalistTeamIds.add(t.id);
    }
  }
  const finalistTeams = rankedTeams.filter((t) => finalistTeamIds.has(t.id));

  // Compute dynamic low-money purchase threshold across all sold players
  const soldPrices = players
    .filter((p) => p.status === 'sold' && p.soldPrice > 0)
    .map((p) => p.soldPrice)
    .sort((a, b) => a - b);

  const avgSoldPrice =
    soldPrices.length > 0
      ? Math.round(soldPrices.reduce((sum, v) => sum + v, 0) / soldPrices.length)
      : 0;

  let lowMoneyThreshold = 0;
  if (soldPrices.length === 1) {
    lowMoneyThreshold = soldPrices[0];
  } else if (soldPrices.length > 1) {
    // Bottom 50% (median) of sold prices qualify as low-money / value buys
    const midIdx = Math.floor((soldPrices.length - 1) / 2);
    lowMoneyThreshold = soldPrices[midIdx];
  }

  const maxSoldPrice = soldPrices.length > 0 ? soldPrices[soldPrices.length - 1] : 100;

  const allPerformanceRows: PlayerPerformanceRow[] = players.map((player) => {
    const team = player.soldToTeamId ? teamMap.get(player.soldToTeamId) || null : null;
    const teamRank = team ? teamRankMap.get(team.id) || 0 : 0;
    const isTop4Team = teamRank >= 1 && teamRank <= 4;

    const metrics = calculatePerformanceMetrics({
      wins: player.matchWins ?? 0,
      draws: player.matchDraws ?? 0,
      losses: player.matchLosses ?? 0,
      goals: player.goals ?? 0,
      assists: player.assists ?? 0,
      mvpAwards: player.mvpAwards ?? 0,
      startsCount: player.startsCount ?? 0,
      subsCount: player.subsCount ?? 0,
      matchScoreTotal: player.matchScoreTotal ?? 0,
    });

    const isLowMoneyPurchase =
      player.status === 'sold' &&
      player.soldPrice > 0 &&
      lowMoneyThreshold > 0 &&
      player.soldPrice <= lowMoneyThreshold;

    // Value multiplier rewards strong tournament output relative to a low auction purchase price
    const priceRatio =
      isLowMoneyPurchase && player.soldPrice > 0
        ? Math.min(4, maxSoldPrice / Math.max(50, player.soldPrice))
        : 0;
    const darkHorseScore =
      isLowMoneyPurchase && metrics.performancePoints > 0
        ? Number((metrics.performancePoints * (1 + priceRatio * 0.45)).toFixed(1))
        : 0;

    return {
      player,
      team,
      teamRank,
      isTop4Team,
      ...metrics,
      isLowMoneyPurchase,
      darkHorseScore,
    };
  });

  // Overall Performance & Growth ranking
  allPerformanceRows.sort((a, b) => {
    if (b.performancePoints !== a.performancePoints) {
      return b.performancePoints - a.performancePoints;
    }
    if (b.matchGrowthPoints !== a.matchGrowthPoints) {
      return b.matchGrowthPoints - a.matchGrowthPoints;
    }
    if (b.goals !== a.goals) return b.goals - a.goals;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return (b.player.rating ?? -1) - (a.player.rating ?? -1);
  });

  // 1. PLAYER OF THE TOURNAMENT: Strictly players from Top 4 Teams with best overall performance
  const playerOfTournamentRace = allPerformanceRows
    .filter((row) => row.isTop4Team)
    .sort((a, b) => {
      if (b.performancePoints !== a.performancePoints) {
        return b.performancePoints - a.performancePoints;
      }
      if (b.matchGrowthPoints !== a.matchGrowthPoints) {
        return b.matchGrowthPoints - a.matchGrowthPoints;
      }
      if (b.goals !== a.goals) return b.goals - a.goals;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.teamRank - b.teamRank;
    });

  // 2. DARK HORSE: Low-money sold players who performed strongly in the tournament
  const darkHorseRace = allPerformanceRows
    .filter((row) => row.isLowMoneyPurchase)
    .sort((a, b) => {
      if (b.darkHorseScore !== a.darkHorseScore) return b.darkHorseScore - a.darkHorseScore;
      if (b.performancePoints !== a.performancePoints) {
        return b.performancePoints - a.performancePoints;
      }
      return a.player.soldPrice - b.player.soldPrice;
    });

  // 3. GOLDEN BOOT: Top goal scorer of the tournament
  const goldenBootRace = [...allPerformanceRows].sort((a, b) => {
    if (b.goals !== a.goals) return b.goals - a.goals;
    if (b.goalsPerMatch !== a.goalsPerMatch) return b.goalsPerMatch - a.goalsPerMatch;
    if (b.assists !== a.assists) return b.assists - a.assists;
    return b.performancePoints - a.performancePoints;
  });

  // 4. BEST CAPTAIN (Finalist Teams' Captains: Performance, Leadership & Growth Rate)
  const allCaptainRows: CaptainPerformanceRow[] = rankedTeams.map((team, idx) => {
    const teamRank = idx + 1;
    const isFinalist = finalistTeamIds.has(team.id);
    const isOfficialFinalist = officialFinalistIds.has(team.id);

    let finalistStatus: FinalistCaptainStatus = 'league';
    if (team.id === championTeamId) finalistStatus = 'champion';
    else if (team.id === runnerUpTeamId) finalistStatus = 'runner_up';
    else if (isOfficialFinalist) finalistStatus = 'grand_finalist';
    else if (isFinalist) finalistStatus = 'top2_contender';

    const wins = Math.max(0, Math.round(team.wins));
    const draws = Math.max(0, Math.round(team.draws));
    const losses = Math.max(0, Math.round(team.losses));
    const matchesPlayed = wins + draws + losses;
    const points = Math.max(0, Math.round(team.points || wins * 3 + draws));
    const goalsFor = getTeamGoalsFor(team);
    const goalsAgainst = getTeamGoalsAgainst(team);
    const goalDiff = getTeamGoalDifference(team);

    const winRate = matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0;
    const pointsPerMatch = matchesPlayed > 0 ? Number((points / matchesPlayed).toFixed(2)) : 0;
    const goalsPerMatch = matchesPlayed > 0 ? Number((goalsFor / matchesPlayed).toFixed(2)) : 0;
    const matchGrowthPoints = wins * 3 + draws * 1 - losses * 1;
    const growthRatePct =
      matchesPlayed > 0 ? Number(((points / (matchesPlayed * 3)) * 100).toFixed(1)) : 0;
    const netMomentumPct =
      matchesPlayed > 0 ? Number((((wins - losses) / matchesPlayed) * 100).toFixed(1)) : 0;

    const knockoutWins = knockoutWinsByTeam.get(team.id) || 0;
    const knockoutMatches = knockoutMatchesByTeam.get(team.id) || 0;

    const squadRows = allPerformanceRows.filter(
      (r) => r.player.status === 'sold' && r.player.soldToTeamId === team.id,
    );
    const squadSize = squadRows.length;
    const squadGoals = squadRows.reduce((s, r) => s + r.goals, 0);
    const squadAssists = squadRows.reduce((s, r) => s + r.assists, 0);
    const squadMvps = squadRows.reduce((s, r) => s + r.mvpAwards, 0);
    const squadPerformancePoints = squadRows.reduce((s, r) => s + r.performancePoints, 0);
    const squadGrowthPoints = squadRows.reduce((s, r) => s + r.matchGrowthPoints, 0);
    const avgSquadPerfPoints =
      squadSize > 0 ? Number((squadPerformancePoints / squadSize).toFixed(1)) : 0;
    const avgSquadWinRate =
      squadSize > 0
        ? Math.round(squadRows.reduce((s, r) => s + r.winRate, 0) / squadSize)
        : 0;

    const budgetSpent = Math.max(0, Math.round(team.budgetSpent));
    const budgetRemaining = Math.max(0, Math.round(team.budgetRemaining));
    const budgetUsedPct =
      team.budgetTotal > 0 ? Math.round((budgetSpent / team.budgetTotal) * 100) : 0;
    const pointsPer1kSpent =
      budgetSpent > 0 ? Number(((points / budgetSpent) * 1000).toFixed(2)) : 0;

    const hasPerformanceData =
      matchesPlayed > 0 || knockoutWins > 0 || squadPerformancePoints > 0;
    const finalistBonus =
      (finalistStatus === 'champion' ? 25 : isOfficialFinalist ? 15 : 0) + knockoutWins * 8;
    const rawCaptainScore =
      wins * 12 +
      draws * 4 -
      losses * 3 +
      Math.max(-15, Math.min(35, goalDiff * 2)) +
      Math.round(avgSquadPerfPoints * 0.45) +
      squadMvps * 4 +
      finalistBonus;
    const captainPerformanceScore = hasPerformanceData ? Math.max(0, rawCaptainScore) : 0;

    return {
      team,
      captainName: team.captainName?.trim() || `${team.shortCode} Captain`,
      teamRank,
      isFinalist,
      isOfficialFinalist,
      finalistStatus,
      matchesPlayed,
      wins,
      draws,
      losses,
      points,
      goalsFor,
      goalsAgainst,
      goalDiff,
      winRate,
      pointsPerMatch,
      goalsPerMatch,
      matchGrowthPoints,
      growthRatePct,
      netMomentumPct,
      knockoutWins,
      knockoutMatches,
      squadSize,
      squadGoals,
      squadAssists,
      squadMvps,
      squadPerformancePoints,
      squadGrowthPoints,
      avgSquadPerfPoints,
      avgSquadWinRate,
      budgetSpent,
      budgetRemaining,
      budgetUsedPct,
      pointsPer1kSpent,
      captainPerformanceScore,
      squadRows,
    };
  });

  const compareCaptains = (a: CaptainPerformanceRow, b: CaptainPerformanceRow) => {
    if (b.captainPerformanceScore !== a.captainPerformanceScore) {
      return b.captainPerformanceScore - a.captainPerformanceScore;
    }
    const aChamp = a.finalistStatus === 'champion' ? 1 : 0;
    const bChamp = b.finalistStatus === 'champion' ? 1 : 0;
    if (bChamp !== aChamp) return bChamp - aChamp;
    if (b.points !== a.points) return b.points - a.points;
    if (b.growthRatePct !== a.growthRatePct) return b.growthRatePct - a.growthRatePct;
    if (b.goalDiff !== a.goalDiff) return b.goalDiff - a.goalDiff;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return a.teamRank - b.teamRank;
  };

  allCaptainRows.sort(compareCaptains);
  const bestCaptainRace = allCaptainRows.filter((row) => row.isFinalist).sort(compareCaptains);

  const pottLeader =
    playerOfTournamentRace.find((r) => r.performancePoints > 0 || r.matchesPlayed > 0) || null;
  const darkHorseLeader = darkHorseRace.find((r) => r.darkHorseScore > 0) || null;
  const goldenBootLeader = goldenBootRace.find((r) => r.goals > 0) || null;
  const bestCaptainLeader =
    bestCaptainRace.find(
      (r) =>
        r.captainPerformanceScore > 0 ||
        r.matchesPlayed > 0 ||
        r.squadPerformancePoints > 0 ||
        r.knockoutWins > 0,
    ) || null;

  return {
    top4Teams,
    finalistTeams,
    finalistSource,
    lowMoneyThreshold,
    avgSoldPrice,
    allPerformanceRows,
    playerOfTournamentRace,
    darkHorseRace,
    goldenBootRace,
    allCaptainRows,
    bestCaptainRace,
    leaders: {
      playerOfTournament: pottLeader,
      darkHorse: darkHorseLeader,
      goldenBoot: goldenBootLeader,
      bestCaptain: bestCaptainLeader,
    },
  };
}
