import {getTeamGoalDifference, getTeamGoalsAgainst, getTeamGoalsFor} from './fixturesGenerator';
import {formatRating, hasPlayerDivision, hasPlayerRating} from './media';
import type {
  DraftHistoryRecord,
  Player,
  PlayerProfile,
  Team,
  TeamSecret,
  Tournament,
} from '../types/auction';

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], {type: mimeType});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportDraftHistoryCsv(
  tournament: Tournament,
  records: DraftHistoryRecord[],
) {
  const headers = [
    'Pick #',
    'Tournament',
    'Player Name',
    'IGN',
    'Role',
    'Base Price',
    'Final Price',
    'Outcome',
    'Winning Team',
    'Captain',
    'Timestamp',
  ];

  const rows = records.map((r) => [
    r.pickNumber,
    tournament.name,
    r.playerName,
    r.playerIgn,
    r.playerRole,
    r.basePrice,
    r.finalPrice,
    r.outcome.toUpperCase(),
    r.teamName || 'Unsold',
    r.captainName || '-',
    r.createdAt ? r.createdAt.toDate().toISOString() : '',
  ]);

  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];

  const slug = tournament.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  triggerDownload(
    `genz-draft-history-${slug}.csv`,
    csvLines.join('\n'),
    'text/csv;charset=utf-8;',
  );
}

export function exportFullTournamentReportJson(
  tournament: Tournament,
  teams: Team[],
  players: Player[],
  records: DraftHistoryRecord[],
) {
  const payload = {
    application: 'GENERATION Z ESPORTS AUCTION',
    copyright: 'DEVELOPER RAHUL BISWAS (NEXON) , GENARATION Z ESPORTS',
    exportedAt: new Date().toISOString(),
    tournament: {
      id: tournament.id,
      name: tournament.name,
      gameTitle: tournament.gameTitle,
      season: tournament.season,
      status: tournament.status,
      defaultBudget: tournament.defaultBudget,
      rosterLimit: tournament.rosterLimit,
    },
    standings: teams.map((t) => ({
      name: t.name,
      shortCode: t.shortCode,
      captainName: t.captainName,
      budgetTotal: t.budgetTotal,
      budgetSpent: t.budgetSpent,
      budgetRemaining: t.budgetRemaining,
      rosterCount: t.rosterCount,
      rosterLimit: t.rosterLimit,
      matchesPlayed: t.matchesPlayed,
      wins: t.wins,
      draws: t.draws,
      losses: t.losses,
      points: t.points,
      goalsFor: getTeamGoalsFor(t),
      goalsAgainst: getTeamGoalsAgainst(t),
      goalDifference: getTeamGoalDifference(t),
      netRating: getTeamGoalDifference(t),
    })),
    players: players.map((p) => ({
      division: hasPlayerDivision(p.division) ? p.division : null,
      name: p.name,
      ign: p.ign || '',
      role: p.role || '',
      tier: p.tier || '',
      rating: hasPlayerRating(p.rating) ? formatRating(p.rating) : null,
      basePrice: p.basePrice,
      soldPrice: p.soldPrice,
      status: p.status,
      soldToTeamName: p.soldToTeamName || null,
    })),
    draftHistory: records.map((r) => ({
      pickNumber: r.pickNumber,
      playerName: r.playerName,
      playerIgn: r.playerIgn,
      playerRole: r.playerRole,
      basePrice: r.basePrice,
      finalPrice: r.finalPrice,
      outcome: r.outcome,
      teamName: r.teamName || null,
      captainName: r.captainName || null,
      timestamp: r.createdAt ? r.createdAt.toDate().toISOString() : null,
    })),
  };

  const slug = tournament.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  triggerDownload(
    `genz-tournament-report-${slug}.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8;',
  );
}

export function exportPlayerAndCaptainsSheetCsv(
  tournament: Tournament,
  players: Player[],
  playerProfiles: PlayerProfile[],
  teams: Team[],
  teamSecrets: TeamSecret[],
  includeContacts: boolean,
) {
  const profileByPlayerId = new Map(playerProfiles.map((p) => [p.playerId, p]));
  const secretByTeamId = new Map(teamSecrets.map((s) => [s.teamId, s]));

  const sortedPlayers = [...players].sort((a, b) => {
    const aDiv = hasPlayerDivision(a.division) ? a.division : 99;
    const bDiv = hasPlayerDivision(b.division) ? b.division : 99;
    if (aDiv !== bDiv) return aDiv - bDiv;
    return (b.rating ?? -1) - (a.rating ?? -1);
  });

  const playerHeaders = [
    'Division',
    'Player Name',
    'IGN',
    'Role',
    'Tier',
    'Rating (0000)',
    'Base Price',
    'Final Price',
    'Status',
    'Drafted Squad',
    ...(includeContacts ? ['Player WhatsApp', 'Player Gmail'] : []),
  ];

  const playerRows = sortedPlayers.map((p) => {
    const profile = profileByPlayerId.get(p.id);
    return [
      hasPlayerDivision(p.division) ? `Division ${p.division}` : '',
      p.name,
      p.ign || '',
      p.role || '',
      p.tier || '',
      hasPlayerRating(p.rating) ? formatRating(p.rating) : '',
      p.basePrice > 0 ? p.basePrice : '',
      p.soldPrice || 0,
      p.status.toUpperCase(),
      p.soldToTeamName || '-',
      ...(includeContacts
        ? [profile?.whatsappNumber || '', profile?.playerEmail || '']
        : []),
    ];
  });

  const captainHeaders = [
    'Team Name',
    'Tag',
    'Captain Name',
    'Purse Total',
    'Purse Remaining',
    'Roster',
    'Points',
    ...(includeContacts ? ['Captain WhatsApp', 'Captain Gmail'] : []),
  ];

  const sortedTeams = [...teams].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  const captainRows = sortedTeams.map((t) => {
    const secret = secretByTeamId.get(t.id);
    return [
      t.name,
      t.shortCode,
      t.captainName,
      t.budgetTotal,
      t.budgetRemaining,
      `${t.rosterCount}/${t.rosterLimit}`,
      t.points,
      ...(includeContacts
        ? [secret?.captainWhatsapp || '', secret?.captainEmail || '']
        : []),
    ];
  });

  const csvLines = [
    [escapeCsvCell(`${tournament.name} — PLAYERS DATA SHEET (DIVISION 1-10)`)].join(','),
    playerHeaders.map(escapeCsvCell).join(','),
    ...playerRows.map((row) => row.map(escapeCsvCell).join(',')),
    '',
    [escapeCsvCell(`${tournament.name} — CAPTAINS DATA SHEET`)].join(','),
    captainHeaders.map(escapeCsvCell).join(','),
    ...captainRows.map((row) => row.map(escapeCsvCell).join(',')),
  ];

  const slug = tournament.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  triggerDownload(
    `genz-player-captains-datasheet-${slug}.csv`,
    csvLines.join('\n'),
    'text/csv;charset=utf-8;',
  );
}
