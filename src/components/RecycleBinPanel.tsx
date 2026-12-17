import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  Clock,
  MessageSquare,
  Music,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Trophy,
  UserCheck,
  Users,
  Calendar,
} from 'lucide-react';
import {
  emptyRecycleBin,
  permanentlyDeleteRecycleBinItem,
  purgeExpiredRecycleBinItems,
  RECYCLE_BIN_RETENTION_DAYS,
  restoreRecycleBinItem,
} from '../services/auctionService';
import type {RecycleBinEntityType, RecycleBinItem} from '../types/auction';

interface RecycleBinPanelProps {
  items: RecycleBinItem[];
  isPrimarySuperAdmin: boolean;
  onRestoredItem?: (item: RecycleBinItem) => void;
}

const ENTITY_META: Record<
  RecycleBinEntityType,
  {label: string; badgeClass: string; icon: React.ReactNode}
> = {
  tournament: {
    label: 'Tournament',
    badgeClass: 'bg-red-950/60 border-red-800/70 text-red-300',
    icon: <Trophy className="w-3.5 h-3.5 text-[#E11D2E]" />,
  },
  team: {
    label: 'Team',
    badgeClass: 'bg-cyan-950/60 border-cyan-800/70 text-cyan-300',
    icon: <ShieldAlert className="w-3.5 h-3.5 text-cyan-400" />,
  },
  player: {
    label: 'Player',
    badgeClass: 'bg-emerald-950/60 border-emerald-800/70 text-emerald-300',
    icon: <Users className="w-3.5 h-3.5 text-emerald-400" />,
  },
  admin: {
    label: 'Admin Seat',
    badgeClass: 'bg-amber-950/60 border-amber-800/70 text-amber-300',
    icon: <UserCheck className="w-3.5 h-3.5 text-amber-400" />,
  },
  music_track: {
    label: 'Music Track',
    badgeClass: 'bg-purple-950/60 border-purple-800/70 text-purple-300',
    icon: <Music className="w-3.5 h-3.5 text-purple-400" />,
  },
  fixture_batch: {
    label: 'Fixtures',
    badgeClass: 'bg-sky-950/60 border-sky-800/70 text-sky-300',
    icon: <Calendar className="w-3.5 h-3.5 text-sky-400" />,
  },
  chat_message: {
    label: 'Live Chat',
    badgeClass: 'bg-zinc-900 border-zinc-700 text-zinc-300',
    icon: <MessageSquare className="w-3.5 h-3.5 text-zinc-300" />,
  },
};

function formatRemainingTime(expiresAtMs: number, nowMs: number): {
  label: string;
  urgent: boolean;
} {
  const diff = Math.max(0, expiresAtMs - nowMs);
  if (diff <= 0) return {label: 'Expiring now...', urgent: true};
  const totalMinutes = Math.floor(diff / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days >= 1) {
    return {
      label: `${days}d ${hours}h left`,
      urgent: days < 2,
    };
  }
  if (hours >= 1) {
    return {
      label: `${hours}h ${mins}m left`,
      urgent: true,
    };
  }
  return {
    label: `${Math.max(1, mins)}m left`,
    urgent: true,
  };
}

export const RecycleBinPanel: React.FC<RecycleBinPanelProps> = ({
  items,
  isPrimarySuperAdmin,
  onRestoredItem,
}) => {
  const [filterType, setFilterType] = useState<'all' | RecycleBinEntityType>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [confirmEmptyAll, setConfirmEmptyAll] = useState(false);
  const [notice, setNotice] = useState<{type: 'ok' | 'err'; text: string} | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Automatically trigger permanent purge for any item whose 10-day window has elapsed
  useEffect(() => {
    if (!isPrimarySuperAdmin || items.length === 0) return;
    const hasExpired = items.some((i) => Number.isFinite(i.expiresAtMs) && i.expiresAtMs <= nowMs);
    if (hasExpired) {
      void purgeExpiredRecycleBinItems(items);
    }
  }, [isPrimarySuperAdmin, items, nowMs]);

  const activeItems = useMemo(
    () =>
      items
        .filter((i) => !Number.isFinite(i.expiresAtMs) || i.expiresAtMs > nowMs)
        .sort((a, b) => (b.deletedAtMs || 0) - (a.deletedAtMs || 0)),
    [items, nowMs],
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeItems.filter((item) => {
      if (filterType !== 'all' && item.entityType !== filterType) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.tournamentName.toLowerCase().includes(q) ||
        item.deletedByEmail.toLowerCase().includes(q)
      );
    });
  }, [activeItems, filterType, searchQuery]);

  if (!isPrimarySuperAdmin) {
    return (
      <div className="bg-[#121216] border border-red-900/60 rounded-xl p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-[#E11D2E] mx-auto" />
        <h2 className="font-display text-lg font-bold text-white">
          Main Super Admin Access Only
        </h2>
        <p className="text-xs text-zinc-400 max-w-md mx-auto">
          The 10-day Recycle Bin can only be accessed, restored, or permanently deleted by the Main
          Super Admin.
        </p>
      </div>
    );
  }

  const handleRestore = async (item: RecycleBinItem) => {
    setNotice(null);
    setBusyId(item.id);
    try {
      const msg = await restoreRecycleBinItem(item);
      setNotice({type: 'ok', text: msg});
      onRestoredItem?.(item);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to restore item.',
      });
    } finally {
      setBusyId('');
    }
  };

  const handlePermanentDelete = async (item: RecycleBinItem) => {
    if (confirmDeleteId !== item.id) {
      setConfirmDeleteId(item.id);
      return;
    }
    setNotice(null);
    setBusyId(item.id);
    try {
      await permanentlyDeleteRecycleBinItem(item.id);
      setConfirmDeleteId('');
      setNotice({
        type: 'ok',
        text: `Permanently deleted "${item.title}" from the Recycle Bin.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to permanently delete item.',
      });
    } finally {
      setBusyId('');
    }
  };

  const handleEmptyBin = async () => {
    if (activeItems.length === 0) return;
    if (!confirmEmptyAll) {
      setConfirmEmptyAll(true);
      return;
    }
    setNotice(null);
    setBusyId('empty-all');
    try {
      const count = await emptyRecycleBin(activeItems);
      setConfirmEmptyAll(false);
      setNotice({
        type: 'ok',
        text: `Permanently deleted ${count} ${count === 1 ? 'item' : 'items'} from the Recycle Bin.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to empty Recycle Bin.',
      });
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Main Super Admin Exclusivity Banner */}
      <div className="bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <Trash2 className="w-5 h-5 text-[#E11D2E]" />
              <h2 className="font-display text-xl font-bold text-white">
                Recycle Bin ({activeItems.length})
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-red-950/60 border border-red-800/70 text-red-200">
                Main Super Admin Only
              </span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300">
                Auto-Purge After {RECYCLE_BIN_RETENTION_DAYS} Days
              </span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Deleted tournaments, players, admins, music tracks, fixtures, and cleared chat logs are
              safely stored here for <strong>{RECYCLE_BIN_RETENTION_DAYS} days</strong>. Restore any
              item with one click, or let it automatically delete permanently after 10 days.
            </p>
          </div>

          {activeItems.length > 0 && (
            <div className="flex items-center gap-2">
              {confirmEmptyAll ? (
                <>
                  <button
                    type="button"
                    disabled={busyId === 'empty-all'}
                    onClick={() => void handleEmptyBin()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white rounded-lg transition-colors"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {busyId === 'empty-all'
                      ? 'Deleting All...'
                      : `Confirm Delete All (${activeItems.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEmptyAll(false)}
                    className="px-3 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => setConfirmEmptyAll(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-900 hover:bg-red-950/60 border border-zinc-700 hover:border-red-800 text-zinc-200 hover:text-red-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#E11D2E]" />
                  Empty Recycle Bin
                </button>
              )}
            </div>
          )}
        </div>

        {notice && (
          <div
            className={`rounded-lg px-4 py-2.5 text-xs border ${
              notice.type === 'ok'
                ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
                : 'bg-red-950/40 border-red-900/70 text-red-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-800/80">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'All'],
                ['tournament', 'Tournaments'],
                ['player', 'Players'],
                ['admin', 'Admins'],
                ['music_track', 'Music'],
                ['fixture_batch', 'Fixtures'],
                ['chat_message', 'Chat'],
              ] as const
            ).map(([key, label]) => {
              const count =
                key === 'all'
                  ? activeItems.length
                  : activeItems.filter((i) => i.entityType === key).length;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterType(key)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    filterType === key
                      ? 'bg-[#E11D2E] text-white'
                      : 'bg-[#09090B] border border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  {label} ({count})
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search deleted items..."
              className="w-full pl-8 pr-3 py-1.5 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
            />
          </div>
        </div>
      </div>

      {/* Recycle Bin List */}
      <div className="bg-[#121216] border border-zinc-800 rounded-xl overflow-hidden">
        {filteredItems.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-2">
            <Trash2 className="w-8 h-8 text-zinc-700 mx-auto" />
            <div className="text-sm font-medium text-zinc-300">
              {activeItems.length === 0
                ? 'Recycle Bin is empty'
                : 'No deleted items match your filter'}
            </div>
            <p className="text-xs text-zinc-500 max-w-md mx-auto">
              Whenever a tournament, player, admin seat, music track, fixture stage, or chat log is
              deleted, it appears here for {RECYCLE_BIN_RETENTION_DAYS} days before permanent removal.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/80">
            {filteredItems.map((item) => {
              const meta = ENTITY_META[item.entityType] || ENTITY_META.player;
              const remaining = formatRemainingTime(item.expiresAtMs, nowMs);
              const isBusy = busyId === item.id;
              const isConfirmingDel = confirmDeleteId === item.id;

              return (
                <div
                  key={item.id}
                  className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 hover:bg-zinc-900/35 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded border ${meta.badgeClass}`}
                      >
                        {meta.icon}
                        {meta.label}
                      </span>
                      <span className="text-sm font-semibold text-white truncate">
                        {item.title}
                      </span>
                      {item.tournamentName && (
                        <span className="text-xs text-zinc-400 truncate">
                          · {item.tournamentName}
                        </span>
                      )}
                    </div>

                    {item.subtitle && (
                      <div className="text-xs text-zinc-400 truncate">{item.subtitle}</div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-zinc-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock
                          className={`w-3 h-3 ${
                            remaining.urgent ? 'text-amber-400' : 'text-zinc-400'
                          }`}
                        />
                        <span className={remaining.urgent ? 'text-amber-300 font-semibold' : ''}>
                          {remaining.label}
                        </span>
                      </span>
                      <span>
                        Deleted:{' '}
                        {item.deletedAtMs ? new Date(item.deletedAtMs).toLocaleString() : 'Just now'}
                      </span>
                      {item.deletedByEmail && <span>By: {item.deletedByEmail}</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void handleRestore(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {isBusy ? 'Restoring...' : 'Restore'}
                    </button>

                    {isConfirmingDel ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => void handlePermanentDelete(item)}
                          className="px-2.5 py-1.5 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg whitespace-nowrap"
                        >
                          Confirm Forever
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId('')}
                          className="px-2 py-1.5 text-xs text-zinc-400 hover:text-white bg-zinc-800 rounded-lg"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(busyId)}
                        onClick={() => void handlePermanentDelete(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-zinc-900 hover:bg-red-950/60 border border-zinc-700 hover:border-red-800 text-zinc-300 hover:text-red-200 rounded-lg transition-colors whitespace-nowrap"
                        title="Delete permanently right now"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Forever
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
