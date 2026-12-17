import React, {useMemo, useState} from 'react';
import {
  Camera,
  Download,
  Layers,
  Lock,
  Mail,
  MessageCircle,
  Play,
  RotateCcw,
  Search,
  Shield,
  Users,
  X,
} from 'lucide-react';
import {exportPlayerAndCaptainsSheetCsv} from '../lib/exportReport';
import {
  buildWhatsAppUrl,
  compressImageFileToDataUrl,
  DIVISIONS,
  formatRating,
  getPlayerMonogram,
  hasPlayerDivision,
  hasPlayerRating,
} from '../lib/media';
import {
  putPlayerOnBlock,
  reopenAllUnsoldPlayers,
  reopenUnsoldPlayer,
  updatePlayerDetails,
} from '../services/auctionService';
import type {
  Player,
  PlayerProfile,
  PlayerStatus,
  PlayerTier,
  Team,
  TeamSecret,
  Tournament,
} from '../types/auction';

interface PlayerPoolViewProps {
  tournament: Tournament | null;
  players: Player[];
  teams: Team[];
  teamSecrets: TeamSecret[];
  playerProfiles: PlayerProfile[];
  isAdmin: boolean;
  userEmail?: string;
  onSwitchToAuction: () => void;
}

export const PlayerPoolView: React.FC<PlayerPoolViewProps> = ({
  tournament,
  players,
  teams,
  teamSecrets,
  playerProfiles,
  isAdmin,
  userEmail = '',
  onSwitchToAuction,
}) => {
  const [sheetTab, setSheetTab] = useState<'all' | 'players' | 'captains'>('all');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PlayerStatus>('all');
  const [tierFilter, setTierFilter] = useState<'all' | PlayerTier>('all');
  const [divisionFilter, setDivisionFilter] = useState<'all' | 'none' | number>('all');
  const [groupByDivision, setGroupByDivision] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [requeueAllBusy, setRequeueAllBusy] = useState(false);

  const normalizedUserEmail = userEmail.trim().toLowerCase();

  const profileByPlayerId = useMemo(
    () => new Map(playerProfiles.map((pp) => [pp.playerId, pp])),
    [playerProfiles],
  );

  const secretByTeamId = useMemo(
    () => new Map(teamSecrets.map((s) => [s.teamId, s])),
    [teamSecrets],
  );

  const unsoldPlayers = useMemo(
    () => players.filter((p) => p.status === 'unsold'),
    [players],
  );

  const divisionCounts = useMemo(() => {
    const counts = new Map<number, number>();
    let unassigned = 0;
    for (const p of players) {
      if (hasPlayerDivision(p.division)) {
        counts.set(p.division, (counts.get(p.division) || 0) + 1);
      } else {
        unassigned++;
      }
    }
    return {counts, unassigned};
  }, [players]);

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players
      .filter((p) => {
        if (statusFilter !== 'all' && p.status !== statusFilter) return false;
        if (tierFilter !== 'all' && p.tier !== tierFilter) return false;
        if (divisionFilter === 'none' && hasPlayerDivision(p.division)) {
          return false;
        }
        if (
          typeof divisionFilter === 'number' &&
          (!hasPlayerDivision(p.division) || p.division !== divisionFilter)
        ) {
          return false;
        }
        if (q) {
          const profile = profileByPlayerId.get(p.id);
          const hay = [
            p.name,
            p.ign,
            p.role,
            p.tier ? `tier ${p.tier} ${p.tier}` : '',
            p.status,
            hasPlayerDivision(p.division) ? `division ${p.division} div ${p.division}` : 'unassigned',
            p.soldToTeamName || '',
            profile?.whatsappNumber || '',
            profile?.playerEmail || '',
            p.statsSummary || '',
            profile?.coachFeedback || '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aDiv = hasPlayerDivision(a.division) ? a.division : 99;
        const bDiv = hasPlayerDivision(b.division) ? b.division : 99;
        if (aDiv !== bDiv) return aDiv - bDiv;
        return (b.rating ?? -1) - (a.rating ?? -1);
      });
  }, [players, search, statusFilter, tierFilter, divisionFilter, profileByPlayerId]);

  const groupedPlayers = useMemo(() => {
    const groups: {key: string; label: string; items: Player[]}[] = [];
    for (const div of DIVISIONS) {
      const items = filteredPlayers.filter((p) => hasPlayerDivision(p.division) && p.division === div);
      if (items.length > 0) {
        groups.push({key: String(div), label: `Division ${div}`, items});
      }
    }
    const unassignedItems = filteredPlayers.filter((p) => !hasPlayerDivision(p.division));
    if (unassignedItems.length > 0) {
      groups.push({key: 'unassigned', label: 'Unassigned Division', items: unassignedItems});
    }
    return groups;
  }, [filteredPlayers]);

  const filteredTeams = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...teams]
      .filter((t) => {
        if (!q) return true;
        const sec = secretByTeamId.get(t.id);
        const hay = [
          t.name,
          t.shortCode,
          t.captainName,
          t.poolGroup ? `group ${t.poolGroup} pool ${t.poolGroup}` : '',
          sec?.captainWhatsapp || '',
          sec?.captainEmail || '',
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  }, [teams, search, secretByTeamId]);

  const hasAnyVisibleContacts = isAdmin || playerProfiles.length > 0 || teamSecrets.length > 0;

  const handleLaunch = async (player: Player) => {
    if (!tournament) return;
    setBusyId(player.id);
    try {
      await putPlayerOnBlock(tournament, player, tournament.activePlayerId);
      onSwitchToAuction();
    } finally {
      setBusyId('');
    }
  };

  const handleRequeueOne = async (player: Player) => {
    if (!tournament) return;
    setBusyId(player.id);
    try {
      await reopenUnsoldPlayer(tournament.id, player);
    } finally {
      setBusyId('');
    }
  };

  const handleRequeueAll = async () => {
    if (!tournament || unsoldPlayers.length === 0) return;
    setRequeueAllBusy(true);
    try {
      await reopenAllUnsoldPlayers(tournament.id, unsoldPlayers);
    } finally {
      setRequeueAllBusy(false);
    }
  };

  const handleUploadPlayerImage = async (
    player: Player,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !tournament) return;
    setBusyId(player.id);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 360,
        maxHeight: 480,
        maxChars: 85_000,
      });
      await updatePlayerDetails(tournament.id, player.id, {photoUrl: dataUrl});
    } finally {
      setBusyId('');
    }
  };

  const renderPlayerRows = (list: Player[]) =>
    list.map((p) => {
      const profile = profileByPlayerId.get(p.id);
      const waUrl = buildWhatsAppUrl(profile?.whatsappNumber);
      const isSelf =
        Boolean(normalizedUserEmail) &&
        Boolean(profile?.playerEmail) &&
        profile?.playerEmail.toLowerCase() === normalizedUserEmail;
      const canSeeContact = isAdmin || isSelf;

      const subDetails = [p.ign?.trim(), p.statsSummary?.trim()].filter(Boolean).join(' · ');

      return (
        <tr key={p.id} className="hover:bg-zinc-900/50 transition-colors">
          <td className="py-3 px-4 whitespace-nowrap">
            {hasPlayerDivision(p.division) ? (
              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded bg-[#09090B] border border-zinc-800 font-mono text-xs font-bold text-[#E11D2E]">
                Div {p.division}
              </span>
            ) : (
              <span className="text-xs text-zinc-600">—</span>
            )}
          </td>
          <td className="py-3 px-4">
            <div className="flex items-center gap-3">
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
                <div className="font-semibold text-white">{p.name}</div>
                {subDetails && (
                  <div className="text-xs text-zinc-400 font-mono truncate max-w-xs">
                    {subDetails}
                  </div>
                )}
              </div>
            </div>
          </td>
          <td className="py-3 px-4 text-xs whitespace-nowrap">
            {p.role?.trim() || p.tier ? (
              <>
                {p.role?.trim() && <div className="text-zinc-200">{p.role}</div>}
                {p.tier && <div className="text-zinc-500">{p.tier}</div>}
              </>
            ) : (
              <span className="text-zinc-600">—</span>
            )}
          </td>
          <td className="py-3 px-4 text-right font-mono font-semibold text-white tabular-nums">
            {hasPlayerRating(p.rating) ? (
              formatRating(p.rating)
            ) : (
              <span className="text-zinc-600 font-normal">—</span>
            )}
          </td>
          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
            <div className="text-zinc-200">
              {p.basePrice > 0 ? p.basePrice.toLocaleString() : '—'}
            </div>
            {p.soldPrice > 0 && (
              <div className="text-[11px] text-emerald-400">
                Sold {p.soldPrice.toLocaleString()}
              </div>
            )}
          </td>
          <td className="py-3 px-4 text-xs whitespace-nowrap">
            {p.status === 'sold' ? (
              <span className="text-emerald-400 font-medium">Sold · {p.soldToTeamName}</span>
            ) : p.status === 'live' ? (
              <span className="text-[#E11D2E] font-semibold">Live On Block</span>
            ) : p.status === 'unsold' ? (
              <span className="text-amber-400">Unsold</span>
            ) : (
              <span className="text-zinc-400">Available</span>
            )}
          </td>
          <td className="py-3 px-4 text-xs whitespace-nowrap">
            {canSeeContact ? (
              <div className="space-y-1">
                {profile?.whatsappNumber ? (
                  waUrl ? (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-mono text-[11px] transition-colors"
                    >
                      <MessageCircle className="w-3 h-3 shrink-0" />
                      {profile.whatsappNumber}
                    </a>
                  ) : (
                    <span className="font-mono text-zinc-300">{profile.whatsappNumber}</span>
                  )
                ) : (
                  <span className="text-zinc-500">No WhatsApp</span>
                )}
                {profile?.playerEmail && (
                  <div className="text-[11px] font-mono text-zinc-400 flex items-center gap-1">
                    <Mail className="w-3 h-3 shrink-0 text-zinc-500" />
                    <span className="truncate max-w-[170px]">{profile.playerEmail}</span>
                  </div>
                )}
              </div>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
                <Lock className="w-3 h-3" />
                Admin / Self
              </span>
            )}
          </td>
          {isAdmin && (
            <td className="py-3 px-4 text-right">
              <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                <label
                  title={`Add or change image for ${p.name}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-md cursor-pointer transition-colors whitespace-nowrap"
                >
                  <Camera className="w-3 h-3 text-[#E11D2E]" />
                  {p.photoUrl ? 'Image' : 'Add Image'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={busyId === p.id}
                    onChange={(e) => void handleUploadPlayerImage(p, e)}
                    className="hidden"
                  />
                </label>
                {p.status === 'unsold' && (
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={() => void handleRequeueOne(p)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-amber-300 rounded-md transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Re-Queue
                  </button>
                )}
                {(p.status === 'available' || p.status === 'unsold') && (
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={() => void handleLaunch(p)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-md transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3 h-3" />
                    {p.status === 'unsold' ? 'Re-Bid Live' : 'Bid Live'}
                  </button>
                )}
              </div>
            </td>
          )}
        </tr>
      );
    });

  return (
    <div className="space-y-6">
      {/* Header & Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-wide text-white">
            Player &amp; Captains Data Sheet
          </h1>
          <p className="text-xs text-zinc-400">
            {tournament
              ? `Division-wise (Div 1–10) bidding sheet · ${players.length} players & ${teams.length} captains under ${tournament.name}`
              : 'Select a tournament to view Division 1–10 players and captains data'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Sheet Section Switcher */}
          <div className="flex items-center gap-1 p-1 bg-[#121216] border border-zinc-800 rounded-lg">
            {(
              [
                ['all', 'Full Data Sheet'],
                ['players', `Players (${players.length})`],
                ['captains', `Captains (${teams.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSheetTab(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sheetTab === key ? 'bg-[#E11D2E] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tournament && (
            <button
              type="button"
              onClick={() =>
                exportPlayerAndCaptainsSheetCsv(
                  tournament,
                  players,
                  playerProfiles,
                  teams,
                  teamSecrets,
                  hasAnyVisibleContacts,
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#E11D2E]" />
              Export CSV Sheet
            </button>
          )}
        </div>
      </div>

      {/* Global Search + Filters + Division 1–10 Selector */}
      <div className="bg-[#121216] border border-zinc-800 rounded-xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search player, IGN, captain, team, WhatsApp..."
                className="pl-9 pr-9 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white placeholder-zinc-500 outline-none w-64 sm:w-80 transition-colors"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-zinc-400 hover:text-white"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {sheetTab !== 'captains' && (
              <>
                <div className="flex items-center gap-1 p-1 bg-[#09090B] border border-zinc-800 rounded-lg">
                  {(['all', 'available', 'live', 'sold', 'unsold'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        statusFilter === st
                          ? 'bg-[#E11D2E] text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {st.charAt(0).toUpperCase() + st.slice(1)}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Filter by player tier"
                  value={tierFilter}
                  onChange={(e) => setTierFilter(e.target.value as 'all' | PlayerTier)}
                  className="px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-xs text-zinc-200 outline-none"
                >
                  <option value="all">All Tiers</option>
                  <option value="Marquee">Marquee</option>
                  <option value="Elite">Elite</option>
                  <option value="Pro">Pro</option>
                  <option value="Rising">Rising</option>
                </select>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sheetTab !== 'captains' && (
              <button
                type="button"
                onClick={() => setGroupByDivision((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  groupByDivision
                    ? 'bg-[#E11D2E]/15 border-[#E11D2E]/50 text-white'
                    : 'bg-[#09090B] border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-[#E11D2E]" />
                Group by Division (1–10)
              </button>
            )}

            {isAdmin && unsoldPlayers.length > 0 && sheetTab !== 'captains' && (
              <button
                type="button"
                disabled={requeueAllBusy}
                onClick={() => void handleRequeueAll()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Re-Queue Unsold ({unsoldPlayers.length})
              </button>
            )}
          </div>
        </div>

        {/* Division 1–10 Filter Row */}
        {sheetTab !== 'captains' && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-800/80">
            <span className="text-[11px] font-medium text-zinc-400 mr-1">Division Filter:</span>
            <button
              type="button"
              onClick={() => setDivisionFilter('all')}
              className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors ${
                divisionFilter === 'all'
                  ? 'bg-[#E11D2E] text-white font-semibold'
                  : 'bg-[#09090B] text-zinc-300 hover:bg-zinc-800 border border-zinc-800'
              }`}
            >
              All Divs ({players.length})
            </button>
            {DIVISIONS.map((div) => {
              const count = divisionCounts.counts.get(div) || 0;
              return (
                <button
                  key={div}
                  type="button"
                  onClick={() => setDivisionFilter(div)}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors ${
                    divisionFilter === div
                      ? 'bg-[#E11D2E] text-white font-semibold'
                      : count > 0
                        ? 'bg-[#09090B] text-zinc-200 hover:bg-zinc-800 border border-zinc-800'
                        : 'bg-[#09090B]/60 text-zinc-600 border border-zinc-900 hover:text-zinc-400'
                  }`}
                >
                  Div {div}
                  {count > 0 ? ` (${count})` : ''}
                </button>
              );
            })}
            {divisionCounts.unassigned > 0 && (
              <button
                type="button"
                onClick={() => setDivisionFilter('none')}
                className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors ${
                  divisionFilter === 'none'
                    ? 'bg-[#E11D2E] text-white font-semibold'
                    : 'bg-[#09090B] text-zinc-200 hover:bg-zinc-800 border border-zinc-800'
                }`}
              >
                Unassigned ({divisionCounts.unassigned})
              </button>
            )}
          </div>
        )}
      </div>

      {/* SECTION 1: PLAYERS DATA SHEET (DIVISION 1–10) */}
      {sheetTab !== 'captains' && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#E11D2E]" />
              <h2 className="font-display text-xl font-semibold text-white">
                Players Data Sheet — Division Wise (1–10)
              </h2>
            </div>
            <span className="font-mono text-xs text-zinc-400 tabular-nums">
              Showing {filteredPlayers.length} of {players.length} players
            </span>
          </div>

          {filteredPlayers.length === 0 ? (
            <div className="rounded-xl bg-[#121216] border border-zinc-800 py-14 text-center space-y-3">
              <p className="text-sm text-zinc-400">
                {search.trim()
                  ? `No players match "${search}" with current filters.`
                  : 'No players match the current Division or filter criteria.'}
              </p>
              {(Boolean(search.trim()) || statusFilter !== 'all' || tierFilter !== 'all' || divisionFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('all');
                    setTierFilter('all');
                    setDivisionFilter('all');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg transition-colors"
                >
                  Reset Search &amp; Filters
                </button>
              )}
            </div>
          ) : groupByDivision && divisionFilter === 'all' ? (
            <div className="space-y-4">
              {groupedPlayers.map(({key, label, items}) => (
                <div
                  key={key}
                  className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden"
                >
                  <div className="px-4 py-2.5 bg-[#0d0d11] border-b border-zinc-800 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className="font-display text-base font-bold tracking-wide text-white">
                        {label}
                      </span>
                      <span className="text-xs font-mono text-zinc-400">
                        · {items.length} {items.length === 1 ? 'player' : 'players'}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-zinc-500">
                      Available: {items.filter((i) => i.status === 'available').length} · Sold:{' '}
                      {items.filter((i) => i.status === 'sold').length}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-zinc-800/80 text-xs text-zinc-400 bg-[#0b0b0f]">
                          <th className="py-2.5 px-4 font-medium">Division</th>
                          <th className="py-2.5 px-4 font-medium">Player / IGN</th>
                          <th className="py-2.5 px-4 font-medium">Role / Tier</th>
                          <th className="py-2.5 px-4 font-medium text-right">Rating</th>
                          <th className="py-2.5 px-4 font-medium text-right">Base / Final</th>
                          <th className="py-2.5 px-4 font-medium">Status / Squad</th>
                          <th className="py-2.5 px-4 font-medium">WhatsApp / Contact</th>
                          {isAdmin && <th className="py-2.5 px-4 font-medium text-right">Auction</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70 text-sm">
                        {renderPlayerRows(items)}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-[#0d0d11]">
                      <th className="py-3 px-4 font-medium">Division</th>
                      <th className="py-3 px-4 font-medium">Player / IGN</th>
                      <th className="py-3 px-4 font-medium">Role / Tier</th>
                      <th className="py-3 px-4 font-medium text-right">Rating</th>
                      <th className="py-3 px-4 font-medium text-right">Base / Final</th>
                      <th className="py-3 px-4 font-medium">Status / Squad</th>
                      <th className="py-3 px-4 font-medium">WhatsApp / Contact</th>
                      {isAdmin && <th className="py-3 px-4 font-medium text-right">Auction</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 text-sm">
                    {renderPlayerRows(filteredPlayers)}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* SECTION 2: CAPTAINS DATA SHEET */}
      {sheetTab !== 'players' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#E11D2E]" />
              <h2 className="font-display text-xl font-semibold text-white">
                Captains Data Sheet &amp; WhatsApp Directory
              </h2>
            </div>
            <span className="font-mono text-xs text-zinc-400 tabular-nums">
              {filteredTeams.length} of {teams.length} captains
            </span>
          </div>

          {filteredTeams.length === 0 ? (
            <div className="rounded-xl bg-[#121216] border border-zinc-800 py-12 text-center space-y-3">
              <p className="text-sm text-zinc-400">
                {search.trim()
                  ? `No captains or teams match "${search}".`
                  : 'No teams or captains registered yet.'}
              </p>
              {Boolean(search.trim()) && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg transition-colors"
                >
                  Clear Search
                </button>
              )}
            </div>
          ) : (
            <div className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-[#0d0d11]">
                      <th className="py-3 px-4 font-medium">Team / Franchise</th>
                      <th className="py-3 px-4 font-medium">Captain Name</th>
                      <th className="py-3 px-4 font-medium">Captain WhatsApp</th>
                      <th className="py-3 px-4 font-medium">Captain Gmail</th>
                      <th className="py-3 px-4 font-medium text-right">Purse Left / Total</th>
                      <th className="py-3 px-4 font-medium text-right">Roster</th>
                      <th className="py-3 px-4 font-medium text-right">Pts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 text-sm">
                    {filteredTeams.map((team) => {
                      const sec = secretByTeamId.get(team.id);
                      const waUrl = buildWhatsAppUrl(sec?.captainWhatsapp);
                      const isCaptainSelf =
                        Boolean(normalizedUserEmail) &&
                        Boolean(sec?.captainEmail) &&
                        sec?.captainEmail.toLowerCase() === normalizedUserEmail;
                      const canSeeCaptainContact = isAdmin || isCaptainSelf;

                      return (
                        <tr key={team.id} className="hover:bg-zinc-900/50 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <span
                                className="w-2 h-7 rounded-sm shrink-0"
                                style={{backgroundColor: team.accentColor}}
                                aria-hidden="true"
                              />
                              <div>
                                <div className="font-semibold text-white whitespace-nowrap flex items-center gap-1.5">
                                  {team.name}
                                  {team.poolGroup && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-zinc-800 border border-zinc-700 text-zinc-300">
                                      Group {team.poolGroup}
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-xs text-zinc-500">
                                  {team.shortCode}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-sm font-medium text-zinc-100 whitespace-nowrap">
                            {team.captainName}
                          </td>
                          <td className="py-3 px-4 text-xs whitespace-nowrap">
                            {canSeeCaptainContact ? (
                              sec?.captainWhatsapp ? (
                                waUrl ? (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-mono text-xs transition-colors"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                                    {sec.captainWhatsapp}
                                  </a>
                                ) : (
                                  <span className="font-mono text-zinc-200">
                                    {sec.captainWhatsapp}
                                  </span>
                                )
                              ) : (
                                <span className="text-zinc-500">Not added yet</span>
                              )
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
                                <Lock className="w-3 h-3" />
                                Admin / Captain
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs font-mono text-zinc-300 whitespace-nowrap">
                            {canSeeCaptainContact ? (
                              sec?.captainEmail || '—'
                            ) : (
                              <span className="text-zinc-500 font-sans text-[11px]">Protected</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="font-semibold text-white">
                              {team.budgetRemaining.toLocaleString()}
                            </span>
                            <span className="text-zinc-500">
                              {' '}
                              / {team.budgetTotal.toLocaleString()}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-200 whitespace-nowrap">
                            {team.rosterCount} / {team.rosterLimit}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-white">
                            {team.points}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {!isAdmin && (
            <p className="text-xs text-zinc-500">
              WhatsApp numbers and Gmail addresses are privacy-protected and visible to authorized
              Admins, the matched Player, or the matched Team Captain.
            </p>
          )}
        </section>
      )}
    </div>
  );
};
