import React, {useMemo, useState} from 'react';
import {Download, FileJson, FileSpreadsheet, RotateCcw, Search, Trash2} from 'lucide-react';
import {exportDraftHistoryCsv, exportFullTournamentReportJson} from '../lib/exportReport';
import {
  cancelSoldBidAndRebidPlayer,
  clearDraftHistory,
  deleteDraftHistoryRecord,
} from '../services/auctionService';
import type {DraftHistoryRecord, Player, Team, Tournament} from '../types/auction';

interface DraftHistoryViewProps {
  tournament: Tournament | null;
  teams: Team[];
  players: Player[];
  records: DraftHistoryRecord[];
  isAdmin?: boolean;
  onSwitchToAuction?: () => void;
}

export const DraftHistoryView: React.FC<DraftHistoryViewProps> = ({
  tournament,
  teams,
  players,
  records,
  isAdmin = false,
  onSwitchToAuction,
}) => {
  const [search, setSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'sold' | 'unsold'>('all');
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState<{type: 'ok' | 'err'; text: string} | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (outcomeFilter !== 'all' && r.outcome !== outcomeFilter) return false;
      if (teamFilter !== 'all' && r.teamId !== teamFilter) return false;
      if (
        q &&
        !r.playerName.toLowerCase().includes(q) &&
        !r.playerIgn.toLowerCase().includes(q) &&
        !r.teamName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [records, search, outcomeFilter, teamFilter]);

  const metrics = useMemo(() => {
    const sold = records.filter((r) => r.outcome === 'sold');
    const totalSpend = sold.reduce((acc, r) => acc + r.finalPrice, 0);
    const highest = sold.reduce((max, r) => Math.max(max, r.finalPrice), 0);
    return {
      totalPicks: records.length,
      soldCount: sold.length,
      unsoldCount: records.length - sold.length,
      totalSpend,
      highest,
    };
  }, [records]);

  if (!tournament) {
    return (
      <div className="rounded-xl bg-[#121216] border border-zinc-800 p-10 text-center text-sm text-zinc-400">
        Select a tournament to inspect and export Draft History reports.
      </div>
    );
  }

  const handleCancelAndRebid = async (rec: DraftHistoryRecord) => {
    setBusyId(rec.id);
    setNotice(null);
    try {
      const res = await cancelSoldBidAndRebidPlayer(tournament.id, rec.playerId, true);
      setNotice({
        type: 'ok',
        text:
          res.refundedAmount > 0 && res.refundedTeamName
            ? `Cancelled ${res.playerName}'s bid, refunded ${res.refundedAmount.toLocaleString()} vc to ${res.refundedTeamName}, and opened re-bid on the Live Stage.`
            : `${res.playerName} opened for re-bid on the Live Stage.`,
      });
      onSwitchToAuction?.();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not cancel bid for re-bid.',
      });
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteRecord = async (rec: DraftHistoryRecord) => {
    setBusyId(rec.id);
    setNotice(null);
    try {
      await deleteDraftHistoryRecord(tournament.id, rec.id);
      setNotice({
        type: 'ok',
        text: `Removed pick #${String(rec.pickNumber).padStart(2, '0')} (${rec.playerName}) from Draft History.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not delete draft history record.',
      });
    } finally {
      setBusyId('');
    }
  };

  const handleClearAllHistory = async () => {
    setBusyId('__clear_all__');
    setNotice(null);
    try {
      const count = await clearDraftHistory(tournament.id);
      setNotice({
        type: 'ok',
        text: `Cleared ${count} draft history ${count === 1 ? 'record' : 'records'}.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not clear draft history.',
      });
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-wide text-white">
            Draft History &amp; Exportable Reports
          </h1>
          <p className="text-xs text-zinc-400">
            Complete pick-by-pick auction ledger for {tournament.name}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => exportDraftHistoryCsv(tournament, filtered)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-40 text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Export CSV Report
          </button>
          <button
            type="button"
            onClick={() => exportFullTournamentReportJson(tournament, teams, players, records)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileJson className="w-4 h-4 text-[#E11D2E]" />
            Export Full JSON
          </button>
          {isAdmin && records.length > 0 && (
            <button
              type="button"
              disabled={busyId !== ''}
              onClick={() => void handleClearAllHistory()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-red-950/60 hover:bg-red-900/70 border border-red-800/70 text-red-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear History
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-lg px-4 py-3 text-xs border ${
            notice.type === 'ok'
              ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
              : 'bg-red-950/40 border-red-900/70 text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-4">
          <div className="text-xs text-zinc-400">Total Finalized Picks</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {metrics.totalPicks}
          </div>
          <div className="text-xs text-zinc-500 mt-0.5">
            {metrics.soldCount} sold · {metrics.unsoldCount} unsold
          </div>
        </div>
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-4">
          <div className="text-xs text-zinc-400">Total Purse Spent</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {metrics.totalSpend.toLocaleString()}
          </div>
          <div className="text-xs text-zinc-500 mt-0.5">Credits across {teams.length} teams</div>
        </div>
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-4">
          <div className="text-xs text-zinc-400">Top Signing Bid</div>
          <div className="font-mono text-2xl font-bold text-[#E11D2E] tabular-nums mt-1">
            {metrics.highest.toLocaleString()}
          </div>
          <div className="text-xs text-zinc-500 mt-0.5">Single-pick record</div>
        </div>
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-4">
          <div className="text-xs text-zinc-400">Avg Sold Valuation</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {metrics.soldCount > 0
              ? Math.round(metrics.totalSpend / metrics.soldCount).toLocaleString()
              : '0'}
          </div>
          <div className="text-xs text-zinc-500 mt-0.5">Credits per acquired player</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search player, IGN, or team..."
            className="pl-9 pr-3.5 py-2 bg-[#121216] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none w-60"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#121216] border border-zinc-800 rounded-lg">
          {(['all', 'sold', 'unsold'] as const).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setOutcomeFilter(opt)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                outcomeFilter === opt
                  ? 'bg-[#E11D2E] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {opt.charAt(0).toUpperCase() + opt.slice(1)}
            </button>
          ))}
        </div>

        <select
          aria-label="Filter by team"
          value={teamFilter}
          onChange={(e) => setTeamFilter(e.target.value)}
          className="px-3 py-2 bg-[#121216] border border-zinc-800 rounded-lg text-xs text-zinc-200 outline-none"
        >
          <option value="all">All Teams</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>

      {/* Ledger Table */}
      <div className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <Download className="w-7 h-7 text-zinc-600 mx-auto" />
            <div className="text-sm text-zinc-400">
              No finalized draft picks recorded yet for this filter.
            </div>
            <div className="text-xs text-zinc-500">
              Complete picks on the Live Auction Stage to populate exportable draft reports.
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400 bg-[#0d0d11]">
                  <th className="py-3 px-4 font-medium">Pick #</th>
                  <th className="py-3 px-4 font-medium">Player / IGN</th>
                  <th className="py-3 px-4 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium text-right">Base</th>
                  <th className="py-3 px-4 font-medium text-right">Final Price</th>
                  <th className="py-3 px-4 font-medium">Outcome / Winning Team</th>
                  <th className="py-3 px-4 font-medium text-right">Recorded</th>
                  {isAdmin && <th className="py-3 px-4 font-medium text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70 text-sm">
                {filtered.map((rec) => {
                  const delta = rec.outcome === 'sold' ? rec.finalPrice - rec.basePrice : 0;
                  return (
                    <tr key={rec.id} className="hover:bg-zinc-900/50 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-zinc-400 tabular-nums">
                        #{String(rec.pickNumber).padStart(2, '0')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-white">{rec.playerName}</div>
                        {rec.playerIgn && (
                          <div className="text-xs font-mono text-zinc-400">{rec.playerIgn}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-300">{rec.playerRole || '—'}</td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-zinc-400 tabular-nums">
                        {rec.basePrice > 0 ? rec.basePrice.toLocaleString() : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <div className="font-semibold text-white">
                          {rec.outcome === 'sold' ? rec.finalPrice.toLocaleString() : '—'}
                        </div>
                        {delta > 0 && (
                          <div className="text-[11px] text-emerald-400">+{delta.toLocaleString()}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {rec.outcome === 'sold' ? (
                          <div>
                            <span className="text-emerald-400 font-semibold">{rec.teamName}</span>
                            <span className="text-zinc-500"> · {rec.captainName}</span>
                          </div>
                        ) : (
                          <span className="text-amber-400 font-medium">Unsold</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                        {rec.createdAt
                          ? rec.createdAt.toDate().toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '—'}
                      </td>
                      {isAdmin && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {rec.outcome === 'sold' && (
                              <button
                                type="button"
                                disabled={busyId !== ''}
                                onClick={() => void handleCancelAndRebid(rec)}
                                title={`Cancel winning bid (${rec.finalPrice} vc refunded to ${rec.teamName}) & re-bid ${rec.playerName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-amber-950/60 hover:bg-amber-900/70 border border-amber-700/60 text-amber-200 rounded transition-colors disabled:opacity-40"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Cancel &amp; Re-Bid
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyId !== ''}
                              onClick={() => void handleDeleteRecord(rec)}
                              aria-label={`Delete pick record for ${rec.playerName}`}
                              className="p-1.5 text-zinc-500 hover:text-red-400 rounded transition-colors disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
      </div>
    </div>
  );
};

