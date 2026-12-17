import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Gavel,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Trash2,
  Trophy,
  UserCheck,
  Volume2,
  Zap,
} from 'lucide-react';
import {AuctionTimerDial} from './AuctionTimerDial';
import {OFFICIAL_APP_LOGO_URL} from './GenZLogo';
import {LiveChatPanel, type LiveChatSharedProps} from './LiveChatBox';
import {OutcomeSoundStudioModal} from './OutcomeSoundStudioModal';
import type {BidAnnouncementState} from '../lib/bidAnnouncer';
import {
  calculateTeamBidAllowance,
  DIVISIONS,
  formatRating,
  getPlayerMonogram,
  hasPlayerDivision,
  hasPlayerRating,
} from '../lib/media';
import {
  cancelAllLiveBidsAndRebid,
  cancelSoldBidAndRebidPlayer,
  deleteBidEvent,
  deletePlayer,
  finalizeCurrentPick,
  placeBidIncrement,
  putPlayerOnBlock,
  reopenAllUnsoldPlayers,
  reopenUnsoldPlayer,
  resetLiveAuctionBlock,
  updateTournamentRosterLimit,
  updateTournamentSettings,
} from '../services/auctionService';
import type {
  BidEvent,
  DraftHistoryRecord,
  Player,
  Team,
  Tournament,
  UnlockedCaptainSession,
} from '../types/auction';

const ARENA_HERO_IMG = '/src/assets/images/auction_arena_hero_1797325990459.jpg';
const ATHLETE_ONE_IMG = '/src/assets/images/athlete_spotlight_one_1797325991028.jpg';
const ATHLETE_TWO_IMG = '/src/assets/images/athlete_spotlight_two_1797325991721.jpg';
const TROPHY_IMG = '/src/assets/images/trophy_crest_emblem_1797325992230.jpg';

interface LiveAuctionStageProps {
  tournament: Tournament | null;
  teams: Team[];
  players: Player[];
  bids: BidEvent[];
  draftHistory: DraftHistoryRecord[];
  isAdmin: boolean;
  isVisitor?: boolean;
  unlockedCaptain: UnlockedCaptainSession | null;
  onOpenCaptainAuth: () => void;
  onOpenAdmin: () => void;
  onSignIn?: () => void;
  bidAnnouncement: BidAnnouncementState;
  onReadBidAloud: (bid: BidEvent) => void;
  onPreviewCelebration?: (outcome: 'sold' | 'unsold') => void;
  chatProps: LiveChatSharedProps;
}

function getPlayerPortrait(key: Player['avatarKey']): string | null {
  if (key === 'one') return ATHLETE_ONE_IMG;
  if (key === 'two') return ATHLETE_TWO_IMG;
  if (key === 'crest') return TROPHY_IMG;
  return null;
}

export const LiveAuctionStage: React.FC<LiveAuctionStageProps> = ({
  tournament,
  teams,
  players,
  bids,
  draftHistory,
  isAdmin,
  isVisitor = false,
  unlockedCaptain,
  onOpenCaptainAuth,
  onOpenAdmin,
  onSignIn,
  bidAnnouncement,
  onReadBidAloud,
  onPreviewCelebration,
  chatProps,
}) => {
  const [simTeamId, setSimTeamId] = useState<string>('');
  const [autoBotSim, setAutoBotSim] = useState(false);
  const [simSpeed, setSimSpeed] = useState<'normal' | 'rapid' | 'blitz'>('rapid');
  const [autoGavelOnZero, setAutoGavelOnZero] = useState(true);
  const [bulkAutoNext, setBulkAutoNext] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [biddingBusy, setBiddingBusy] = useState(false);
  const [pendingBidInc, setPendingBidInc] = useState<50 | 100 | null>(null);
  const [adminBusy, setAdminBusy] = useState(false);
  const [feedback, setFeedback] = useState<{type: 'ok' | 'err'; text: string} | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [queueDivisionFilter, setQueueDivisionFilter] = useState<'all' | 'none' | number>('all');
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerStatusFilter, setPickerStatusFilter] = useState<'eligible' | 'available' | 'unsold' | 'all'>('eligible');
  const [pickerDivisionFilter, setPickerDivisionFilter] = useState<'all' | 'none' | number>('all');
  const [pickerOpenPriceStr, setPickerOpenPriceStr] = useState('');
  const [rosterLimitDraft, setRosterLimitDraft] = useState<string>(() =>
    String(tournament?.rosterLimit ?? 6),
  );
  const [soundStudioOpen, setSoundStudioOpen] = useState(false);

  const finalizingRef = useRef(false);
  const inFlightBidRef = useRef(false);
  const autoNextTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (autoNextTimerRef.current !== null) {
        window.clearTimeout(autoNextTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (tournament?.rosterLimit !== undefined) {
      setRosterLimitDraft(String(tournament.rosterLimit));
    }
  }, [tournament?.id, tournament?.rosterLimit]);

  // Sync default simulation team when teams load
  useEffect(() => {
    if (teams.length > 0 && !teams.some((t) => t.id === simTeamId)) {
      setSimTeamId(teams[0].id);
    }
  }, [teams, simTeamId]);

  // High-resolution countdown timer tick
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(id);
  }, []);

  const activePlayer = useMemo(
    () => players.find((p) => p.id === tournament?.activePlayerId) || null,
    [players, tournament?.activePlayerId],
  );

  useEffect(() => {
    setImgFailed(false);
  }, [activePlayer?.id]);

  const availablePlayers = useMemo(
    () =>
      players
        .filter((p) => p.status === 'available')
        .sort((a, b) => {
          const aDiv = hasPlayerDivision(a.division) ? a.division : 99;
          const bDiv = hasPlayerDivision(b.division) ? b.division : 99;
          if (aDiv !== bDiv) return aDiv - bDiv;
          return (b.rating ?? -1) - (a.rating ?? -1);
        }),
    [players],
  );

  const divisionQueueCounts = useMemo(() => {
    const counts = new Map<number, number>();
    let unassigned = 0;
    for (const p of availablePlayers) {
      if (hasPlayerDivision(p.division)) {
        counts.set(p.division, (counts.get(p.division) || 0) + 1);
      } else {
        unassigned++;
      }
    }
    return {counts, unassigned};
  }, [availablePlayers]);

  const filteredAvailablePlayers = useMemo(() => {
    if (queueDivisionFilter === 'all') return availablePlayers;
    if (queueDivisionFilter === 'none') {
      return availablePlayers.filter((p) => !hasPlayerDivision(p.division));
    }
    return availablePlayers.filter((p) => hasPlayerDivision(p.division) && p.division === queueDivisionFilter);
  }, [availablePlayers, queueDivisionFilter]);

  const unsoldPlayers = useMemo(
    () =>
      players
        .filter((p) => p.status === 'unsold')
        .sort((a, b) => {
          const aDiv = hasPlayerDivision(a.division) ? a.division : 99;
          const bDiv = hasPlayerDivision(b.division) ? b.division : 99;
          if (aDiv !== bDiv) return aDiv - bDiv;
          return (b.rating ?? -1) - (a.rating ?? -1);
        }),
    [players],
  );

  const pickerFilteredPlayers = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return [...players]
      .filter((p) => {
        if (pickerStatusFilter === 'eligible' && p.status !== 'available' && p.status !== 'unsold') {
          return false;
        }
        if (pickerStatusFilter === 'available' && p.status !== 'available') return false;
        if (pickerStatusFilter === 'unsold' && p.status !== 'unsold') return false;
        if (pickerDivisionFilter === 'none' && hasPlayerDivision(p.division)) return false;
        if (
          typeof pickerDivisionFilter === 'number' &&
          (!hasPlayerDivision(p.division) || p.division !== pickerDivisionFilter)
        ) {
          return false;
        }
        if (q) {
          const hay = [
            p.name,
            p.ign,
            p.role,
            p.tier,
            hasPlayerDivision(p.division) ? `division ${p.division} div ${p.division}` : 'unassigned',
            p.statsSummary,
            p.soldToTeamName,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const order = (s: Player['status']) =>
          s === 'live' ? 0 : s === 'available' ? 1 : s === 'unsold' ? 2 : 3;
        const stDiff = order(a.status) - order(b.status);
        if (stDiff !== 0) return stDiff;
        const aDiv = hasPlayerDivision(a.division) ? a.division : 99;
        const bDiv = hasPlayerDivision(b.division) ? b.division : 99;
        if (aDiv !== bDiv) return aDiv - bDiv;
        return (b.rating ?? -1) - (a.rating ?? -1);
      });
  }, [players, pickerSearch, pickerStatusFilter, pickerDivisionFilter]);

  const activePlayerBids = useMemo(() => {
    if (!activePlayer) return bids.slice(0, 25);
    return bids.filter((b) => b.playerId === activePlayer.id).slice(0, 25);
  }, [bids, activePlayer]);

  // Determine which team the current user is bidding for
  const actingTeam: Team | null = useMemo(() => {
    if (unlockedCaptain && tournament && unlockedCaptain.tournamentId === tournament.id) {
      const capTeam = teams.find((t) => t.id === unlockedCaptain.teamId);
      if (capTeam) return capTeam;
    }
    if (isAdmin && tournament?.simulationMode) {
      return teams.find((t) => t.id === simTeamId) || teams[0] || null;
    }
    return null;
  }, [unlockedCaptain, tournament, teams, isAdmin, simTeamId]);

  const upcomingPool = useMemo(
    () => players.filter((p) => p.status === 'available' || p.status === 'unsold'),
    [players],
  );

  const teamAllowances = useMemo(() => {
    const map = new Map<string, ReturnType<typeof calculateTeamBidAllowance>>();
    const trnLimit = tournament?.rosterLimit || 6;
    for (const t of teams) {
      map.set(
        t.id,
        calculateTeamBidAllowance({
          budgetRemaining: t.budgetRemaining,
          rosterCount: t.rosterCount,
          teamRosterLimit: t.rosterLimit,
          tournamentRosterLimit: trnLimit,
          upcomingPlayers: upcomingPool,
          activePlayerId: activePlayer?.id,
        }),
      );
    }
    return map;
  }, [teams, tournament?.rosterLimit, upcomingPool, activePlayer?.id]);

  const actingTeamAllowance = useMemo(
    () => (actingTeam ? teamAllowances.get(actingTeam.id) || null : null),
    [actingTeam, teamAllowances],
  );

  const secondsLeft = useMemo(() => {
    if (!tournament || tournament.status !== 'live' || !tournament.timerEndsAt) return 0;
    return Math.max(0, (tournament.timerEndsAt - nowMs) / 1000);
  }, [tournament, nowMs]);

  // Auto-finalize when countdown timer reaches 0 (supports both Live Speed Auction & Simulation Mode)
  useEffect(() => {
    if (
      !isAdmin ||
      !tournament ||
      !autoGavelOnZero ||
      tournament.status !== 'live' ||
      !activePlayer ||
      !tournament.timerEndsAt
    ) {
      return;
    }
    if (nowMs >= tournament.timerEndsAt && !finalizingRef.current) {
      finalizingRef.current = true;
      void finalizeCurrentPick(tournament, activePlayer, draftHistory.length + 1, {
        requireExpiredTimer: true,
      })
        .then((res) => {
          setFeedback({
            type: 'ok',
            text:
              res.outcome === 'sold'
                ? `Timer expired — ${activePlayer.name} SOLD to ${res.winningTeamName} for ${res.finalPrice.toLocaleString()} credits.`
                : `Timer expired — ${activePlayer.name} went UNSOLD.`,
          });
          if (bulkAutoNext) {
            const upcoming = filteredAvailablePlayers.filter((p) => p.id !== activePlayer.id);
            const nextPick = upcoming[0];
            if (nextPick) {
              if (autoNextTimerRef.current !== null) {
                window.clearTimeout(autoNextTimerRef.current);
              }
              autoNextTimerRef.current = window.setTimeout(() => {
                autoNextTimerRef.current = null;
                void putPlayerOnBlock(tournament, nextPick).catch(() => {
                  // ignore if admin paused or switched queue manually
                });
              }, 850);
            }
          }
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'Auto-finalize failed.';
          if (!msg.toLowerCase().includes('extended')) {
            setFeedback({
              type: 'err',
              text: msg,
            });
          }
        })
        .finally(() => {
          finalizingRef.current = false;
        });
    }
  }, [
    isAdmin,
    tournament,
    autoGavelOnZero,
    bulkAutoNext,
    activePlayer,
    filteredAvailablePlayers,
    nowMs,
    draftHistory.length,
  ]);

  // Automated Simulation Bot Bidder (supports Normal, Rapid, & Blitz Concurrent bursts)
  useEffect(() => {
    if (
      !isAdmin ||
      !autoBotSim ||
      !tournament ||
      !tournament.simulationMode ||
      tournament.status !== 'live' ||
      !activePlayer
    ) {
      return;
    }

    const delayMs = simSpeed === 'blitz' ? 220 : simSpeed === 'rapid' ? 650 : 2400;

    const timer = window.setTimeout(() => {
      const eligible = teams.filter((t) => {
        if (t.id === tournament.activeBidderTeamId) return false;
        if (t.rosterCount >= tournament.rosterLimit) return false;
        const allow = teamAllowances.get(t.id);
        const cap = allow ? allow.maxAllowedBid : t.budgetRemaining;
        return t.budgetRemaining >= tournament.activeBidAmount + 50 && cap >= tournament.activeBidAmount + 50;
      });
      if (eligible.length === 0) return;

      // Soft value ceiling so simulation doesn't bid infinitely
      const baseFloor = Math.max(100, activePlayer.basePrice || 100);
      const softCeiling = Math.min(
        baseFloor * 3,
        Math.max(...eligible.map((t) => teamAllowances.get(t.id)?.maxAllowedBid ?? t.budgetRemaining)),
      );
      if (tournament.activeBidAmount >= softCeiling && tournament.activeBidderTeamId) {
        return;
      }

      const pick = eligible[Math.floor(Math.random() * eligible.length)];
      const pickCap = teamAllowances.get(pick.id)?.maxAllowedBid ?? pick.budgetRemaining;
      const canHundred =
        pick.budgetRemaining >= tournament.activeBidAmount + 100 &&
        pickCap >= tournament.activeBidAmount + 100;
      const inc: 50 | 100 = canHundred && Math.random() > 0.55 ? 100 : 50;

      void placeBidIncrement(tournament.id, pick, activePlayer.name, inc, upcomingPool)
        .then((amount) => {
          setFeedback({
            type: 'ok',
            text: `Simulation: ${pick.name} bid +${inc} -> ${amount.toLocaleString()} credits.`,
          });
        })
        .catch(() => {
          // ignore concurrent race during simulation
        });

      // In Blitz mode, fire a second concurrent team bid to exercise simultaneous transaction retries
      if (simSpeed === 'blitz' && eligible.length >= 2) {
        const secondPick = eligible.find((t) => t.id !== pick.id);
        if (secondPick) {
          const secondCap = teamAllowances.get(secondPick.id)?.maxAllowedBid ?? secondPick.budgetRemaining;
          const nextInc: 50 | 100 =
            secondPick.budgetRemaining >= tournament.activeBidAmount + 150 &&
            secondCap >= tournament.activeBidAmount + 150
              ? 100
              : 50;
          if (
            secondPick.budgetRemaining >= tournament.activeBidAmount + nextInc + 50 &&
            secondCap >= tournament.activeBidAmount + nextInc + 50
          ) {
            void placeBidIncrement(
              tournament.id,
              secondPick,
              activePlayer.name,
              nextInc,
              upcomingPool,
            ).catch(() => {
              // transaction either serialized sequentially or rejected cleanly
            });
          }
        }
      }
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    isAdmin,
    autoBotSim,
    simSpeed,
    tournament,
    activePlayer,
    teams,
    teamAllowances,
    upcomingPool,
    tournament?.activeBidAmount,
    tournament?.activeBidderTeamId,
  ]);

  // Keyboard shortcuts [1] (+50) and [2] (+100) for ultra-fast Captain Desk bidding
  useEffect(() => {
    if (!tournament || tournament.status !== 'live' || !activePlayer || !actingTeam) {
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key !== '1' && e.key !== '2') return;
      if (inFlightBidRef.current) return;
      if (tournament.activeBidderTeamId === actingTeam.id) return;
      if (actingTeam.rosterCount >= tournament.rosterLimit) return;

      const inc: 50 | 100 = e.key === '1' ? 50 : 100;
      const nextTarget = tournament.activeBidAmount + inc;
      const cap = actingTeamAllowance ? actingTeamAllowance.maxAllowedBid : actingTeam.budgetRemaining;
      if (actingTeam.budgetRemaining < nextTarget || cap < nextTarget) return;

      e.preventDefault();
      inFlightBidRef.current = true;
      setBiddingBusy(true);
      setPendingBidInc(inc);
      setFeedback(null);

      void placeBidIncrement(tournament.id, actingTeam, activePlayer.name, inc, upcomingPool)
        .then((nextPrice) => {
          setFeedback({
            type: 'ok',
            text: `${actingTeam.name} raised bid by +${inc} to ${nextPrice.toLocaleString()} credits.`,
          });
        })
        .catch((err) => {
          setFeedback({
            type: 'err',
            text: err instanceof Error ? err.message : 'Bid could not be placed.',
          });
        })
        .finally(() => {
          inFlightBidRef.current = false;
          setBiddingBusy(false);
          setPendingBidInc(null);
        });
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    tournament,
    activePlayer,
    actingTeam,
    actingTeamAllowance,
    upcomingPool,
  ]);

  if (!tournament) {
    return (
      <div className="rounded-xl bg-[#121216] border border-zinc-800 p-10 text-center space-y-4">
        <Trophy className="w-10 h-10 text-[#E11D2E] mx-auto" />
        <h2 className="font-display text-2xl font-semibold text-white">
          No Tournament Selected
        </h2>
        <p className="text-sm text-zinc-400 max-w-md mx-auto">
          Create a tournament or load the sample GENERATION Z eFootball Championship from the Super
          Admin Dashboard to open the live auction stage.
        </p>
        {isAdmin && (
          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#E11D2E] hover:bg-[#c81827] text-white text-sm font-semibold rounded-lg transition-colors"
          >
            Open Super Admin Dashboard
          </button>
        )}
      </div>
    );
  }

  const handleBid = async (increment: 50 | 100) => {
    if (!activePlayer || !actingTeam || inFlightBidRef.current) return;
    inFlightBidRef.current = true;
    setFeedback(null);
    setBiddingBusy(true);
    setPendingBidInc(increment);
    try {
      const nextPrice = await placeBidIncrement(
        tournament.id,
        actingTeam,
        activePlayer.name,
        increment,
        upcomingPool,
      );
      setFeedback({
        type: 'ok',
        text: `${actingTeam.name} raised bid by +${increment} to ${nextPrice.toLocaleString()} credits.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bid could not be placed.',
      });
    } finally {
      inFlightBidRef.current = false;
      setBiddingBusy(false);
      setPendingBidInc(null);
    }
  };

  const handlePutNextPlayer = async (target?: Player, overridePrice?: number) => {
    const nextPlr = target || filteredAvailablePlayers[0];
    if (!nextPlr) {
      setFeedback({
        type: 'err',
        text:
          queueDivisionFilter !== 'all' && availablePlayers.length > 0
            ? `No available players left in the selected Division. Switch to another Division or All Divisions.`
            : unsoldPlayers.length > 0
              ? 'No available players queued. Re-queue unsold players or pick any player below to bid.'
              : 'No remaining available players in this tournament.',
      });
      return;
    }
    const wasUnsold = nextPlr.status === 'unsold';
    const metaBits = [
      hasPlayerDivision(nextPlr.division) ? `Div ${nextPlr.division}` : '',
      nextPlr.ign?.trim() || '',
    ].filter(Boolean);
    const metaLabel = metaBits.length > 0 ? ` (${metaBits.join(' · ')})` : '';
    const startPrice =
      typeof overridePrice === 'number' && Number.isFinite(overridePrice)
        ? Math.max(0, Math.round(overridePrice))
        : nextPlr.basePrice;

    setAdminBusy(true);
    setFeedback(null);
    try {
      await putPlayerOnBlock(tournament, nextPlr, activePlayer?.id, overridePrice);
      setFeedback({
        type: 'ok',
        text: wasUnsold
          ? `Unsold player ${nextPlr.name}${metaLabel} re-opened for live bidding at ${startPrice.toLocaleString()} credits.`
          : `${nextPlr.name}${metaLabel} is now live on the auction block at ${startPrice.toLocaleString()} credits.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to start player pick.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleRequeueUnsold = async (player: Player) => {
    setAdminBusy(true);
    setFeedback(null);
    try {
      await reopenUnsoldPlayer(tournament.id, player);
      setFeedback({
        type: 'ok',
        text: `${player.name}${player.ign ? ` (${player.ign})` : ''} returned to the active bidding queue.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not re-queue unsold player.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleRequeueAllUnsold = async () => {
    if (unsoldPlayers.length === 0) return;
    setAdminBusy(true);
    setFeedback(null);
    try {
      const count = await reopenAllUnsoldPlayers(tournament.id, unsoldPlayers);
      setFeedback({
        type: 'ok',
        text: `Re-queued ${count} unsold ${count === 1 ? 'player' : 'players'} for another bidding round.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not re-queue unsold players.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleDropGavel = async () => {
    if (!activePlayer) return;
    setAdminBusy(true);
    setFeedback(null);
    try {
      const res = await finalizeCurrentPick(tournament, activePlayer, draftHistory.length + 1);
      setFeedback({
        type: 'ok',
        text:
          res.outcome === 'sold'
            ? `SOLD! ${activePlayer.name} joins ${res.winningTeamName} for ${res.finalPrice.toLocaleString()} credits.`
            : `UNSOLD — ${activePlayer.name} logged to draft history.`,
      });
      if (bulkAutoNext) {
        const nextPick = filteredAvailablePlayers.find((p) => p.id !== activePlayer.id);
        if (nextPick) {
          if (autoNextTimerRef.current !== null) {
            window.clearTimeout(autoNextTimerRef.current);
          }
          autoNextTimerRef.current = window.setTimeout(() => {
            autoNextTimerRef.current = null;
            void putPlayerOnBlock(tournament, nextPick).catch(() => {
              // ignore if paused manually
            });
          }, 850);
        }
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not finalize pick.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleTogglePause = async () => {
    setAdminBusy(true);
    try {
      if (tournament.status === 'live') {
        await updateTournamentSettings(tournament.id, {status: 'paused', timerEndsAt: 0});
      } else {
        await updateTournamentSettings(tournament.id, {
          status: 'live',
          timerEndsAt: activePlayer ? Date.now() + tournament.pickTimerSeconds * 1000 : 0,
        });
      }
    } finally {
      setAdminBusy(false);
    }
  };

  const handleToggleSimulation = async () => {
    setAdminBusy(true);
    try {
      const nextSim = !tournament.simulationMode;
      if (!nextSim) setAutoBotSim(false);
      await updateTournamentSettings(tournament.id, {simulationMode: nextSim});
    } finally {
      setAdminBusy(false);
    }
  };

  const handleSetRapidTimerSeconds = async (seconds: number) => {
    setAdminBusy(true);
    setFeedback(null);
    try {
      const patch: {pickTimerSeconds: number; timerEndsAt?: number} = {
        pickTimerSeconds: seconds,
      };
      if (activePlayer && tournament.status === 'live') {
        patch.timerEndsAt = Date.now() + seconds * 1000;
      }
      await updateTournamentSettings(tournament.id, patch);
      setFeedback({
        type: 'ok',
        text: `Auction timer speed set to ${seconds}s${activePlayer ? ' (countdown synced).' : '.'}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update timer speed.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleResetTimer = async () => {
    if (!activePlayer) return;
    await updateTournamentSettings(tournament.id, {
      status: 'live',
      timerEndsAt: Date.now() + tournament.pickTimerSeconds * 1000,
    });
  };

  const handleApplyRosterLimit = async () => {
    if (!tournament) return;
    const parsed = Number.parseInt(rosterLimitDraft.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 50) {
      setFeedback({
        type: 'err',
        text: 'Enter a valid max players number between 1 and 50.',
      });
      return;
    }
    setAdminBusy(true);
    setFeedback(null);
    try {
      const res = await updateTournamentRosterLimit(tournament.id, parsed);
      setRosterLimitDraft(String(res.rosterLimit));
      setFeedback({
        type: 'ok',
        text: `Updated max players to ${res.rosterLimit} per team across all ${res.updatedTeamsCount} teams.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update max players limit.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleCancelAllLiveBids = async () => {
    if (!activePlayer) return;
    setAdminBusy(true);
    setFeedback(null);
    try {
      await cancelAllLiveBidsAndRebid(tournament.id);
      setFeedback({
        type: 'ok',
        text: `Cancelled live bids for ${activePlayer.name} — re-bidding opened from ${activePlayer.basePrice.toLocaleString()} vc.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not cancel live bids.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleResetLiveBlock = async () => {
    if (!activePlayer) return;
    setAdminBusy(true);
    setFeedback(null);
    try {
      await resetLiveAuctionBlock(tournament.id);
      setFeedback({
        type: 'ok',
        text: `Cleared ${activePlayer.name} from the live block back to Available queue.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not reset live block.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleDeleteSingleBid = async (bid: BidEvent) => {
    setAdminBusy(true);
    setFeedback(null);
    try {
      await deleteBidEvent(tournament.id, bid.id);
      setFeedback({
        type: 'ok',
        text: `Cancelled ${bid.teamName}'s bid of ${bid.amount.toLocaleString()} vc and rolled back active bid.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not cancel bid.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleCancelSoldAndRebid = async (plr: Player) => {
    setAdminBusy(true);
    setFeedback(null);
    try {
      const res = await cancelSoldBidAndRebidPlayer(tournament.id, plr.id, true);
      setFeedback({
        type: 'ok',
        text:
          res.refundedAmount > 0 && res.refundedTeamName
            ? `Cancelled winning bid (${res.refundedAmount.toLocaleString()} vc refunded to ${res.refundedTeamName}). ${res.playerName} is back on the live block for re-bid!`
            : `${res.playerName} returned to the live block for re-bid.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not cancel winning bid for re-bid.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleDeleteAndRefundPlayer = async (plr: Player) => {
    setAdminBusy(true);
    setFeedback(null);
    try {
      const res = await deletePlayer(tournament.id, plr.id, tournament.name);
      setFeedback({
        type: 'ok',
        text:
          res.refundedAmount > 0 && res.refundedTeamName
            ? `Removed ${plr.name} and refunded ${res.refundedAmount.toLocaleString()} vc back to ${res.refundedTeamName}.`
            : `Removed ${plr.name} to the 10-day Recycle Bin.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not remove player.',
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const nextBid50 = tournament.activeBidAmount + 50;
  const nextBid100 = tournament.activeBidAmount + 100;
  const isLeading = Boolean(actingTeam && tournament.activeBidderTeamId === actingTeam.id);
  const rosterFull = Boolean(actingTeam && actingTeam.rosterCount >= tournament.rosterLimit);
  const maxAllowedBid = actingTeamAllowance
    ? actingTeamAllowance.maxAllowedBid
    : actingTeam?.budgetRemaining ?? 0;
  const canAfford50 = Boolean(
    actingTeam && actingTeam.budgetRemaining >= nextBid50 && maxAllowedBid >= nextBid50,
  );
  const canAfford100 = Boolean(
    actingTeam && actingTeam.budgetRemaining >= nextBid100 && maxAllowedBid >= nextBid100,
  );
  const hitUpcomingReserve50 = Boolean(
    actingTeam &&
      actingTeam.budgetRemaining >= nextBid50 &&
      maxAllowedBid < nextBid50 &&
      (actingTeamAllowance?.reservedForUpcoming ?? 0) > 0,
  );
  const biddingOpen = tournament.status === 'live' && Boolean(activePlayer);

  const portraitUrl = activePlayer
    ? activePlayer.photoUrl || getPlayerPortrait(activePlayer.avatarKey)
    : null;
  const arenaBackdropUrl = tournament.imageUrl || ARENA_HERO_IMG;

  return (
    <div className="space-y-6">
      {/* Main Broadcast Auction Hero Stage */}
      <div className="relative rounded-xl overflow-hidden border border-zinc-800 bg-[#121216]">
        {/* Stadium Backdrop with Measured Scrim */}
        <div className="absolute inset-0 pointer-events-none">
          <img
            src={arenaBackdropUrl}
            alt={`${tournament.name} banner`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-25"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#09090B] via-[#09090B]/90 to-[#09090B]/80" />
        </div>

        <div className="relative p-5 lg:p-7 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left 8 Columns: Active Player Card + Right-Side Graphical Chronograph Timer */}
          <div className="lg:col-span-8 flex flex-col justify-between gap-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <img
                  src={tournament.logoUrl || tournament.imageUrl || OFFICIAL_APP_LOGO_URL}
                  alt={`${tournament.name} logo`}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-lg object-cover border border-[#E11D2E]/50 shrink-0 bg-[#09090B]"
                />
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs text-zinc-400 flex items-center gap-2 flex-wrap">
                    <span>{tournament.gameTitle}</span>
                    <span aria-hidden="true">·</span>
                    <span>{tournament.season}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        tournament.status === 'live'
                          ? 'text-emerald-400 font-medium'
                          : tournament.status === 'paused'
                            ? 'text-amber-400 font-medium'
                            : 'text-zinc-300 font-medium'
                      }
                    >
                      Auction {tournament.status.charAt(0).toUpperCase() + tournament.status.slice(1)}
                    </span>
                  </div>
                  <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-wide text-white truncate">
                    {tournament.name}
                  </h1>
                </div>
              </div>
            </div>

            {activePlayer ? (
              (() => {
                const hasDiv = hasPlayerDivision(activePlayer.division);
                const hasRtg = hasPlayerRating(activePlayer.rating);
                const hasIgn = Boolean(activePlayer.ign?.trim());
                const hasRole = Boolean(activePlayer.role?.trim());
                const hasTier = Boolean(activePlayer.tier);
                const hasBase = activePlayer.basePrice > 0;
                const hasStats = Boolean(activePlayer.statsSummary?.trim());
                const hasPortraitFooter = hasIgn || hasTier || hasRtg;

                const metaItems: React.ReactNode[] = [];
                if (hasDiv) {
                  metaItems.push(
                    <span key="div" className="font-mono font-semibold text-[#E11D2E]">
                      Division {activePlayer.division}
                    </span>,
                  );
                }
                if (hasRole) {
                  metaItems.push(<span key="role">{activePlayer.role}</span>);
                }
                if (hasBase) {
                  metaItems.push(
                    <span key="base">
                      Base Price{' '}
                      <span className="font-mono text-zinc-200 tabular-nums">
                        {activePlayer.basePrice.toLocaleString()}
                      </span>
                    </span>,
                  );
                }

                return (
                  <div className="flex flex-col md:flex-row gap-5 items-stretch">
                    {/* Player Card */}
                    <div className="flex-1 min-w-0 bg-[#09090B]/75 border border-zinc-800/90 rounded-xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                      {/* Player Portrait Frame */}
                      <div className="sm:col-span-5">
                        <div className="aspect-[3/4] w-full max-w-[210px] mx-auto rounded-lg overflow-hidden border border-zinc-800 bg-[#18181B] relative">
                          {portraitUrl && !imgFailed ? (
                            <img
                              src={portraitUrl}
                              alt={activePlayer.name}
                              referrerPolicy="no-referrer"
                              onError={() => setImgFailed(true)}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-zinc-900 to-[#09090B] p-5 text-center">
                              <span className="font-display text-5xl font-bold text-[#E11D2E]">
                                {getPlayerMonogram(activePlayer.name, activePlayer.ign, 3)}
                              </span>
                              {hasRtg && (
                                <span className="mt-2 text-xs text-zinc-400 font-mono">
                                  Rating {formatRating(activePlayer.rating)}
                                </span>
                              )}
                            </div>
                          )}
                          {hasDiv && (
                            <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-[#09090B]/90 border border-[#E11D2E]/60 font-mono text-[11px] font-bold tracking-wider text-white">
                              DIVISION {activePlayer.division}
                            </div>
                          )}
                          {hasPortraitFooter && (
                            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/65 to-transparent p-3">
                              <div className="flex items-end justify-between gap-2">
                                <div className="min-w-0">
                                  {hasIgn && (
                                    <div className="font-mono text-xs text-[#E11D2E] font-semibold truncate">
                                      {activePlayer.ign}
                                    </div>
                                  )}
                                  {hasTier && (
                                    <div className="text-xs font-semibold text-white">
                                      {activePlayer.tier} Tier
                                    </div>
                                  )}
                                </div>
                                {hasRtg && (
                                  <div className="text-right shrink-0">
                                    <div className="text-[10px] text-zinc-400">RATING</div>
                                    <div className="font-mono text-xl font-bold text-white tabular-nums leading-none">
                                      {formatRating(activePlayer.rating)}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Player Details (blank fields omitted) & Live Current Price */}
                      <div className="sm:col-span-7 space-y-4 min-w-0">
                        <div className="space-y-1.5">
                          {metaItems.length > 0 && (
                            <div className="text-xs text-zinc-400 flex items-center gap-2 flex-wrap">
                              {metaItems.map((item, idx) => (
                                <React.Fragment key={idx}>
                                  {idx > 0 && <span aria-hidden="true">·</span>}
                                  {item}
                                </React.Fragment>
                              ))}
                            </div>
                          )}
                          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight break-words">
                            {activePlayer.name}
                          </h2>
                          {hasStats && (
                            <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                              {activePlayer.statsSummary}
                            </p>
                          )}
                        </div>

                        {/* Live Current Price Readout */}
                        <div className="bg-[#121216] border border-zinc-800 rounded-lg p-4 space-y-2.5">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="text-xs font-medium text-zinc-400">
                              {tournament.activeBidderTeamId
                                ? 'Current Highest Bid'
                                : 'Opening Ask Price'}
                            </span>
                            {hasBase && (
                              <span className="font-mono text-xs text-zinc-500 tabular-nums">
                                Base {activePlayer.basePrice.toLocaleString()}
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-3xl sm:text-4xl font-bold text-white tabular-nums tracking-tight">
                            {tournament.activeBidAmount.toLocaleString()}
                            <span className="text-sm font-normal text-zinc-400 ml-2">credits</span>
                          </div>
                          <div className="pt-2 border-t border-zinc-800/90 flex items-start justify-between gap-2 text-xs">
                            <span className="text-zinc-400 shrink-0">Leading Team</span>
                            {tournament.activeBidderTeamName ? (
                              <span className="font-semibold text-emerald-400 break-words leading-snug text-right">
                                {tournament.activeBidderTeamName} · {tournament.activeBidderCaptainName}
                              </span>
                            ) : (
                              <span className="text-zinc-500 text-right">
                                Awaiting opening bid (+50 or +100)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Right Side of Player Card: Uniquely Designed Graphical Auction Timer */}
                    <div className="md:w-[215px] shrink-0 flex flex-col justify-center">
                      <AuctionTimerDial
                        secondsLeft={secondsLeft}
                        totalSeconds={tournament.pickTimerSeconds}
                        isLive={tournament.status === 'live'}
                        isPaused={tournament.status === 'paused'}
                        hasActivePlayer={true}
                        hasLeadingBid={Boolean(tournament.activeBidderTeamId)}
                      />
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="flex flex-col md:flex-row gap-5 items-stretch">
                <div className="flex-1 py-10 text-center space-y-4 bg-[#09090B]/70 border border-zinc-800/80 rounded-xl px-6 flex flex-col items-center justify-center">
                  <Gavel className="w-8 h-8 text-zinc-500 mx-auto" />
                  <div className="space-y-1">
                    <h2 className="font-display text-2xl font-semibold text-white">
                      Auction Stage Ready
                    </h2>
                    <p className="text-sm text-zinc-400 max-w-md mx-auto">
                      {availablePlayers.length > 0
                        ? `${availablePlayers.length} players queued in the pool. Admin can select any player below or launch the next pick to start bidding.`
                        : unsoldPlayers.length > 0
                          ? `Main queue finished with ${unsoldPlayers.length} unsold ${unsoldPlayers.length === 1 ? 'player' : 'players'}. Admins can bring any unsold player back for bidding.`
                          : 'All listed players have been processed. Add or import players from Excel/Word in Super Admin.'}
                    </p>
                  </div>
                  {isAdmin && filteredAvailablePlayers.length > 0 && (
                    <button
                      type="button"
                      disabled={adminBusy}
                      onClick={() => void handlePutNextPlayer()}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#E11D2E] hover:bg-[#c81827] text-white text-sm font-semibold rounded-lg transition-colors"
                    >
                      <Play className="w-4 h-4" />
                      Put Next On Block (
                      {hasPlayerDivision(filteredAvailablePlayers[0].division)
                        ? `Div ${filteredAvailablePlayers[0].division} · `
                        : ''}
                      {filteredAvailablePlayers[0].name})
                    </button>
                  )}
                  {isAdmin && availablePlayers.length === 0 && unsoldPlayers.length > 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        disabled={adminBusy}
                        onClick={() => void handlePutNextPlayer(unsoldPlayers[0])}
                        className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#E11D2E] hover:bg-[#c81827] text-white text-sm font-semibold rounded-lg transition-colors"
                      >
                        <Play className="w-4 h-4" />
                        Re-Bid Unsold ({unsoldPlayers[0].name})
                      </button>
                      <button
                        type="button"
                        disabled={adminBusy}
                        onClick={() => void handleRequeueAllUnsold()}
                        className="inline-flex items-center gap-2 px-4 py-2.5 bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-medium rounded-lg transition-colors"
                      >
                        <RotateCcw className="w-4 h-4 text-amber-400" />
                        Re-Queue All Unsold ({unsoldPlayers.length})
                      </button>
                    </div>
                  )}
                </div>

                {/* Right Side Standby Graphical Timer */}
                <div className="md:w-[215px] shrink-0 flex flex-col justify-center">
                  <AuctionTimerDial
                    secondsLeft={secondsLeft}
                    totalSeconds={tournament.pickTimerSeconds}
                    isLive={tournament.status === 'live'}
                    isPaused={tournament.status === 'paused'}
                    hasActivePlayer={false}
                    hasLeadingBid={false}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Right 4 Columns: Captain +50 / +100 Bidding Desk & Real-Time Controls */}
          <div className="lg:col-span-4 flex flex-col justify-between gap-5 bg-[#09090B]/95 border border-zinc-800 rounded-xl p-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <div>
                  <h3 className="font-display text-lg font-semibold text-white">
                    {isVisitor ? 'Live Spectator Feed' : 'Captain Bidding Desk'}
                  </h3>
                  <p className="text-xs text-zinc-400">
                    {isVisitor
                      ? 'Watching real-time bids and team budgets live'
                      : 'Real-time atomic bid increments (+50 / +100)'}
                  </p>
                </div>
                {isVisitor ? (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-md transition-colors whitespace-nowrap"
                  >
                    Sign In
                  </button>
                ) : unlockedCaptain && unlockedCaptain.tournamentId === tournament.id ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                    <ShieldCheck className="w-4 h-4" />
                    OTP Verified
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenCaptainAuth}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-md transition-colors whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5 text-[#E11D2E]" />
                    Captain Login
                  </button>
                )}
              </div>

              {/* Active Bidding Team Selector (Simulation Mode) or Verified Captain Card */}
              {isAdmin && tournament.simulationMode && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="sim-team-select"
                    className="block text-xs font-medium text-amber-300"
                  >
                    Simulation Mode — Active Bidding Team
                  </label>
                  <select
                    id="sim-team-select"
                    value={simTeamId}
                    onChange={(e) => setSimTeamId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#121216] border border-zinc-700 rounded-lg text-sm text-white outline-none focus:border-[#E11D2E]"
                  >
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.captainName}) — {t.budgetRemaining.toLocaleString()} left ·{' '}
                        {t.rosterCount}/{t.rosterLimit}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {actingTeam ? (
                <div className="bg-[#121216] border border-zinc-800 rounded-lg p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {actingTeam.logoUrl ? (
                        <img
                          src={actingTeam.logoUrl}
                          alt={actingTeam.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-lg object-cover border-2 shrink-0 bg-[#09090B]"
                          style={{borderColor: actingTeam.accentColor}}
                        />
                      ) : (
                        <span
                          className="w-2.5 h-9 rounded-sm shrink-0"
                          style={{backgroundColor: actingTeam.accentColor}}
                        />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white break-words leading-snug">
                          {actingTeam.name}
                        </div>
                        <div className="text-xs text-zinc-400 flex items-start gap-1.5 mt-0.5">
                          {actingTeam.captainPhotoUrl && (
                            <img
                              src={actingTeam.captainPhotoUrl}
                              alt={actingTeam.captainName}
                              referrerPolicy="no-referrer"
                              className="w-4 h-4 rounded-full object-cover border border-zinc-600 shrink-0 mt-0.5"
                            />
                          )}
                          <span className="break-words leading-snug">
                            Captain:{' '}
                            <span className="text-zinc-200 font-medium">
                              {actingTeam.captainName}
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-xs font-bold text-zinc-300 shrink-0">
                      {actingTeam.shortCode}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-zinc-800/80 text-xs">
                    <div>
                      <div className="text-zinc-500">Allocated Remaining</div>
                      <div className="font-mono text-base font-bold text-white tabular-nums">
                        {actingTeam.budgetRemaining.toLocaleString()}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-zinc-500">Roster Slots</div>
                      <div className="font-mono text-base font-bold text-white tabular-nums">
                        {actingTeam.rosterCount} / {tournament.rosterLimit}
                      </div>
                    </div>
                  </div>
                  {actingTeamAllowance && (
                    <div className="pt-2 border-t border-zinc-800/70 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-zinc-400">
                        Max Bid Limit{' '}
                        {actingTeamAllowance.reservedForUpcoming > 0 && (
                          <span className="text-zinc-500">
                            (Reserves {actingTeamAllowance.reservedForUpcoming.toLocaleString()} vc
                            for {actingTeamAllowance.futureSlotsNeeded} upcoming)
                          </span>
                        )}
                      </span>
                      <span className="font-mono font-bold text-amber-300 tabular-nums shrink-0">
                        {actingTeamAllowance.maxAllowedBid.toLocaleString()} vc
                      </span>
                    </div>
                  )}
                </div>
              ) : isVisitor ? (
                <div className="bg-[#121216] border border-zinc-800 rounded-lg p-4 space-y-3">
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    You are watching in <strong className="text-white">Visitor Live Mode</strong>.
                    Live bids, countdown timers, team budgets, and points table updates stream in
                    real time. Sign in with Google to bid as a Captain or view your Player Data
                    &amp; Overall Growth.
                  </p>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="w-full py-2 px-3 bg-[#E11D2E] hover:bg-[#c81827] text-white text-xs font-semibold rounded-lg transition-colors"
                  >
                    Sign In with Google (Captain / Player / Admin)
                  </button>
                </div>
              ) : (
                <div className="bg-[#121216] border border-zinc-800 rounded-lg p-4 space-y-3">
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Verify your Captain Gmail with your Super Admin-generated password and Email OTP
                    to activate live <span className="font-mono text-white">+50</span> and{' '}
                    <span className="font-mono text-white">+100</span> bidding buttons.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenCaptainAuth}
                    className="w-full py-2 px-3 bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold rounded-lg transition-colors"
                  >
                    Verify Captain Desk (Password + Email OTP)
                  </button>
                </div>
              )}

              {/* The Two Mandatory Bidding Buttons: +50 and +100 with Keyboard Hotkeys [1] / [2] */}
              <div className="space-y-2.5 pt-1">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={
                      !biddingOpen ||
                      !actingTeam ||
                      biddingBusy ||
                      isLeading ||
                      rosterFull ||
                      !canAfford50
                    }
                    onClick={() => void handleBid(50)}
                    className="relative flex flex-col items-center justify-center py-4 px-4 rounded-lg bg-[#E11D2E] hover:bg-[#c81827] active:scale-[0.98] disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-semibold transition-all cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span className="hidden sm:inline-block absolute top-1.5 right-2 font-mono text-[10px] opacity-65">
                      [1]
                    </span>
                    <span className="font-display text-2xl font-bold tracking-wide">+50</span>
                    <span className="font-mono text-xs tabular-nums opacity-90">
                      {pendingBidInc === 50
                        ? 'Bidding...'
                        : biddingOpen
                          ? `Bid ${nextBid50.toLocaleString()}`
                          : 'Standby'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={
                      !biddingOpen ||
                      !actingTeam ||
                      biddingBusy ||
                      isLeading ||
                      rosterFull ||
                      !canAfford100
                    }
                    onClick={() => void handleBid(100)}
                    className="relative flex flex-col items-center justify-center py-4 px-4 rounded-lg bg-zinc-100 hover:bg-white active:scale-[0.98] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold transition-all cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span className="hidden sm:inline-block absolute top-1.5 right-2 font-mono text-[10px] opacity-55">
                      [2]
                    </span>
                    <span className="font-display text-2xl font-bold tracking-wide">+100</span>
                    <span className="font-mono text-xs tabular-nums opacity-85">
                      {pendingBidInc === 100
                        ? 'Bidding...'
                        : biddingOpen
                          ? `Bid ${nextBid100.toLocaleString()}`
                          : 'Standby'}
                    </span>
                  </button>
                </div>

                {actingTeam && biddingOpen && isLeading && (
                  <p className="text-xs text-emerald-400 text-center">
                    {actingTeam.name} currently holds the highest bid.
                  </p>
                )}
                {actingTeam && biddingOpen && rosterFull && (
                  <p className="text-xs text-amber-400 text-center">
                    Roster limit reached ({actingTeam.rosterCount}/{tournament.rosterLimit}).
                  </p>
                )}
                {actingTeam && biddingOpen && !rosterFull && hitUpcomingReserve50 && !isLeading && (
                  <p className="text-xs text-amber-400 text-center">
                    Max bid cap reached ({maxAllowedBid.toLocaleString()} vc max —{' '}
                    {actingTeamAllowance?.reservedForUpcoming.toLocaleString()} vc reserved for{' '}
                    {actingTeamAllowance?.futureSlotsNeeded} upcoming{' '}
                    {actingTeamAllowance?.futureSlotsNeeded === 1 ? 'player' : 'players'}).
                  </p>
                )}
                {actingTeam &&
                  biddingOpen &&
                  !rosterFull &&
                  !hitUpcomingReserve50 &&
                  !canAfford50 &&
                  !isLeading && (
                    <p className="text-xs text-red-400 text-center">
                      Remaining budget ({actingTeam.budgetRemaining.toLocaleString()}) is below the
                      next +50 increment.
                    </p>
                  )}
              </div>

              {feedback && (
                <div
                  className={`rounded-lg px-3.5 py-2.5 text-xs border ${
                    feedback.type === 'ok'
                      ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
                      : 'bg-red-950/40 border-red-900/70 text-red-200'
                  }`}
                >
                  {feedback.text}
                </div>
              )}
            </div>

            {/* Super Admin Live Stage & Simulation Controls */}
            {isAdmin && (
              <div className="pt-4 border-t border-zinc-800 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-300">Super Admin Stage Controls</span>
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() => void handleToggleSimulation()}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                      tournament.simulationMode
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    {tournament.simulationMode ? 'Simulation Mode On' : 'Enable Simulation'}
                  </button>
                </div>

                {/* Bulk Rapid Speed Auction Controls (Timer Presets + Auto-Sell + Auto-Next) */}
                <div className="space-y-2 bg-[#121216] border border-zinc-800 rounded-lg px-3 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-zinc-400">
                      Speed Timer Presets
                    </span>
                    <div className="flex items-center gap-1 flex-wrap">
                      {[5, 8, 10, 15, 20, 30].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          disabled={adminBusy}
                          onClick={() => void handleSetRapidTimerSeconds(sec)}
                          className={`px-2 py-0.5 rounded font-mono text-[11px] transition-colors ${
                            tournament.pickTimerSeconds === sec
                              ? 'bg-[#E11D2E] text-white font-semibold'
                              : 'bg-[#09090B] border border-zinc-800 text-zinc-300 hover:border-zinc-600'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 border-t border-zinc-800/70 text-zinc-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoGavelOnZero}
                        onChange={(e) => setAutoGavelOnZero(e.target.checked)}
                        className="accent-[#E11D2E]"
                      />
                      Auto-sell on timer 0s
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bulkAutoNext}
                        onChange={(e) => setBulkAutoNext(e.target.checked)}
                        className="accent-[#E11D2E]"
                      />
                      Bulk Auto-Next Pick
                    </label>
                  </div>
                </div>

                {tournament.simulationMode && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-300 bg-[#121216] border border-zinc-800 rounded-lg px-3 py-2">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoBotSim}
                        onChange={(e) => setAutoBotSim(e.target.checked)}
                        className="accent-[#E11D2E]"
                      />
                      Auto-simulate concurrent bids
                    </label>
                    <div className="inline-flex items-center gap-1">
                      {(
                        [
                          ['normal', '2.4s'],
                          ['rapid', '650ms'],
                          ['blitz', '220ms Blitz'],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setSimSpeed(mode)}
                          className={`px-2 py-0.5 rounded font-mono text-[10px] ${
                            simSpeed === mode
                              ? 'bg-amber-500 text-black font-semibold'
                              : 'bg-[#09090B] text-zinc-400 hover:text-white border border-zinc-800'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Division-Wise (1-10) Bidding Queue Selector */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Division-Wise Bidding Queue (Div 1–10)</span>
                    <span className="font-mono text-zinc-300 tabular-nums">
                      {filteredAvailablePlayers.length} queued
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setQueueDivisionFilter('all')}
                      className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                        queueDivisionFilter === 'all'
                          ? 'bg-[#E11D2E] text-white font-semibold'
                          : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
                      }`}
                    >
                      All ({availablePlayers.length})
                    </button>
                    {DIVISIONS.map((div) => {
                      const count = divisionQueueCounts.counts.get(div) || 0;
                      return (
                        <button
                          key={div}
                          type="button"
                          onClick={() => setQueueDivisionFilter(div)}
                          className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                            queueDivisionFilter === div
                              ? 'bg-[#E11D2E] text-white font-semibold'
                              : count > 0
                                ? 'bg-zinc-900 text-zinc-200 hover:bg-zinc-800 border border-zinc-800'
                                : 'bg-zinc-950 text-zinc-600 border border-zinc-900'
                          }`}
                        >
                          D{div}
                          {count > 0 ? `(${count})` : ''}
                        </button>
                      );
                    })}
                    {divisionQueueCounts.unassigned > 0 && (
                      <button
                        type="button"
                        onClick={() => setQueueDivisionFilter('none')}
                        className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                          queueDivisionFilter === 'none'
                            ? 'bg-[#E11D2E] text-white font-semibold'
                            : 'bg-zinc-900 text-zinc-200 hover:bg-zinc-800 border border-zinc-800'
                        }`}
                      >
                        No Div({divisionQueueCounts.unassigned})
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={adminBusy || filteredAvailablePlayers.length === 0}
                    onClick={() => void handlePutNextPlayer()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    {queueDivisionFilter === 'all'
                      ? 'Next Pick'
                      : queueDivisionFilter === 'none'
                        ? 'Next Unassigned'
                        : `Next D${queueDivisionFilter}`}
                  </button>
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() => void handleTogglePause()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    {tournament.status === 'live' ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        Resume
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={adminBusy || !activePlayer}
                    onClick={() => void handleResetTimer()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset {tournament.pickTimerSeconds}s
                  </button>
                  <button
                    type="button"
                    disabled={adminBusy || !activePlayer}
                    onClick={() => void handleDropGavel()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Gavel className="w-3.5 h-3.5" />
                    {tournament.activeBidderTeamId ? 'Sell Player' : 'Mark Unsold'}
                  </button>
                  {activePlayer && (
                    <button
                      type="button"
                      disabled={adminBusy || (!tournament.activeBidderTeamId && activePlayerBids.length === 0)}
                      onClick={() => void handleCancelAllLiveBids()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-amber-950/60 hover:bg-amber-900/70 border border-amber-700/60 disabled:opacity-40 text-amber-200 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Cancel Bids &amp; Re-Bid
                    </button>
                  )}
                  {activePlayer && (
                    <button
                      type="button"
                      disabled={adminBusy}
                      onClick={() => void handleResetLiveBlock()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 disabled:opacity-40 text-zinc-200 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-red-400" />
                      Clear Live Block
                    </button>
                  )}
                </div>

                {/* Live Max Players Per Team Control (All Teams) */}
                <div className="flex items-center justify-between gap-2 bg-[#121216] border border-zinc-800 rounded-lg px-3 py-2">
                  <span className="text-[11px] text-zinc-400 whitespace-nowrap">
                    Max Players / Team (All)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={50}
                      aria-label="Max players per team for all teams"
                      value={rosterLimitDraft}
                      onChange={(e) => setRosterLimitDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleApplyRosterLimit();
                        }
                      }}
                      className="w-12 px-1.5 py-1 bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded text-xs font-mono tabular-nums text-white text-center outline-none"
                    />
                    <button
                      type="button"
                      disabled={adminBusy}
                      onClick={() => void handleApplyRosterLimit()}
                      className="px-2.5 py-1 bg-zinc-800 hover:bg-[#E11D2E] disabled:opacity-40 text-[11px] font-medium text-white rounded transition-colors whitespace-nowrap"
                    >
                      Apply All
                    </button>
                  </div>
                </div>

                {/* Custom Sold & Unsold Sound + Celebration Graphics Studio Trigger */}
                <button
                  type="button"
                  onClick={() => setSoundStudioOpen(true)}
                  className="w-full flex items-center justify-between gap-2 bg-[#121216] hover:bg-zinc-900 border border-zinc-800 hover:border-[#E11D2E]/60 rounded-lg px-3 py-2 text-xs transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 font-medium text-zinc-200">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    Sold &amp; Unsold Sounds &amp; Celebration
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400 whitespace-nowrap">
                    {tournament.soldSoundUrl || tournament.unsoldSoundUrl ? 'Custom Audio' : 'Configure'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Auction Chat & Voice + Real-Time Bid Stream (Always visible during auction) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Live Auction Chat & Voice Box */}
        <div className="lg:col-span-7">
          <LiveChatPanel variant="embedded" {...chatProps} />
        </div>

        {/* Live Real-Time Bid Stream */}
        <div className="lg:col-span-5 bg-[#121216] border border-zinc-800 rounded-xl p-5 flex flex-col justify-between gap-4 h-[500px]">
          <div className="space-y-4 min-h-0 flex-1 flex flex-col">
            <div className="flex items-center justify-between shrink-0">
              <div>
                <h2 className="font-display text-lg font-semibold text-white">
                  Real-Time Bid Ticker
                </h2>
                <p className="text-xs text-zinc-400">
                  Live Firestore updates for {activePlayer ? activePlayer.name : 'current session'}
                </p>
              </div>
              <span className="font-mono text-xs text-zinc-500 tabular-nums">
                {activePlayerBids.length} bids
              </span>
            </div>

            {/* Live System Voice Bid Announcer Callout */}
            <div
              className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2.5 shrink-0 transition-colors ${
                bidAnnouncement.isSpeaking
                  ? 'bg-[#E11D2E]/15 border-[#E11D2E]/50'
                  : 'bg-[#09090B] border-zinc-800'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Volume2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    bidAnnouncement.isSpeaking ? 'text-[#E11D2E]' : 'text-emerald-400'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                    {bidAnnouncement.isSpeaking
                      ? 'System Voice Reading Latest'
                      : 'Latest Bid & Verdict Voice'}
                  </div>
                  <div className="text-[11px] text-zinc-200 truncate">
                    {bidAnnouncement.lastText ||
                      'Reads only the latest bid, stops on final bid, then announces Sold or Unsold once.'}
                  </div>
                </div>
              </div>
              {activePlayerBids[0] && (
                <button
                  type="button"
                  onClick={() => onReadBidAloud(activePlayerBids[0])}
                  className="px-2 py-1 text-[10px] font-mono font-semibold bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Read Latest
                </button>
              )}
            </div>

            {activePlayerBids.length === 0 ? (
              <div className="flex-1 flex items-center justify-center py-8 text-center text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-lg px-4">
                No bids recorded yet for this pick. Click +50 or +100 to open the bidding.
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/70 flex-1 overflow-y-auto pr-1">
                {activePlayerBids.map((bid, idx) => (
                  <div
                    key={bid.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-white break-words leading-snug">
                        {bid.teamName}{' '}
                        <span className="text-zinc-400 font-normal">· {bid.captainName}</span>
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        {bid.playerName} ·{' '}
                        {bid.createdAt
                          ? bid.createdAt.toDate().toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })
                          : 'Just now'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onReadBidAloud(bid)}
                        title="Read this bid aloud"
                        aria-label={`Read ${bid.teamName} bid of ${bid.amount} aloud`}
                        className="p-1 text-zinc-500 hover:text-zinc-200 rounded hover:bg-zinc-800 transition-colors cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={adminBusy}
                          onClick={() => void handleDeleteSingleBid(bid)}
                          title={`Cancel ${bid.teamName} bid of ${bid.amount}`}
                          aria-label={`Cancel ${bid.teamName} bid of ${bid.amount}`}
                          className="p-1 text-zinc-500 hover:text-[#E11D2E] rounded hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <div className="text-right font-mono tabular-nums">
                        <div
                          className={`text-sm font-bold ${idx === 0 ? 'text-[#E11D2E]' : 'text-zinc-200'}`}
                        >
                          {bid.amount.toLocaleString()}
                        </div>
                        <div className="text-[11px] text-emerald-400">+{bid.increment}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Upcoming Queue & Unsold Re-Bid Controls for Admins */}
          {isAdmin && (availablePlayers.length > 0 || unsoldPlayers.length > 0) && (
            <div className="pt-3 border-t border-zinc-800 space-y-2.5 shrink-0">
              {filteredAvailablePlayers.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-zinc-400">
                    Quick-Launch Queued Players
                    {queueDivisionFilter !== 'all' ? ` · Division ${queueDivisionFilter}` : ' (Div 1–10)'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {filteredAvailablePlayers.slice(0, 5).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={adminBusy}
                        onClick={() => void handlePutNextPlayer(p)}
                        className="px-2 py-1 text-xs bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 rounded-md transition-colors whitespace-nowrap"
                      >
                        {hasPlayerDivision(p.division) && (
                          <span className="font-mono text-[#E11D2E] mr-1">D{p.division}</span>
                        )}
                        {p.ign || p.name}
                        {p.basePrice > 0 ? ` · ${p.basePrice}` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {unsoldPlayers.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-zinc-800/70">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-amber-300">
                      Unsold ({unsoldPlayers.length})
                    </span>
                    <button
                      type="button"
                      disabled={adminBusy}
                      onClick={() => void handleRequeueAllUnsold()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300 hover:text-amber-200 transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Re-Queue All
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {unsoldPlayers.slice(0, 4).map((p) => (
                      <div
                        key={p.id}
                        className="inline-flex items-center rounded-md border border-amber-500/30 bg-amber-950/20 overflow-hidden"
                      >
                        <button
                          type="button"
                          disabled={adminBusy}
                          onClick={() => void handlePutNextPlayer(p)}
                          title={`Put ${p.name} back on live bidding`}
                          className="px-2 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                        >
                          Re-Bid{' '}
                          {hasPlayerDivision(p.division) ? `D${p.division} ` : ''}
                          {p.ign || p.name}
                        </button>
                        <button
                          type="button"
                          disabled={adminBusy}
                          onClick={() => void handleRequeueUnsold(p)}
                          title={`Return ${p.name} to Available queue`}
                          aria-label={`Return ${p.name} to Available queue`}
                          className="px-1.5 py-1 text-amber-400 hover:bg-amber-500/20 border-l border-amber-500/25 transition-colors"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Admin Instant Picker: Select ANY Player Anytime for Live Bidding */}
      {isAdmin && players.length > 0 && (
        <div className="bg-[#121216] border border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3.5">
            <div className="flex items-center gap-2.5">
              <UserCheck className="w-4 h-4 text-[#E11D2E]" />
              <div>
                <h2 className="font-display text-lg font-semibold text-white">
                  Select Any Player for Live Bidding
                </h2>
                <p className="text-xs text-zinc-400">
                  Admin override: pick any player at any time to put them directly onto the live
                  auction block (switches cleanly if another player is active)
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                min={0}
                step={50}
                value={pickerOpenPriceStr}
                onChange={(e) => setPickerOpenPriceStr(e.target.value)}
                placeholder="Opening price (optional)"
                aria-label="Optional opening bid override"
                className="w-44 px-3 py-1.5 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs font-mono text-white outline-none"
              />
              {unsoldPlayers.length > 0 && (
                <button
                  type="button"
                  disabled={adminBusy}
                  onClick={() => void handleRequeueAllUnsold()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Re-Queue Unsold ({unsoldPlayers.length})
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="Search any player by name, IGN, role, division..."
                className="w-full pl-9 pr-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#09090B] border border-zinc-800 rounded-lg">
              {(
                [
                  ['eligible', 'Eligible'],
                  ['available', 'Available'],
                  ['unsold', 'Unsold'],
                  ['all', 'All'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPickerStatusFilter(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    pickerStatusFilter === key
                      ? 'bg-[#E11D2E] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter player picker by division"
              value={pickerDivisionFilter}
              onChange={(e) => {
                const v = e.target.value;
                setPickerDivisionFilter(v === 'all' || v === 'none' ? v : Number(v));
              }}
              className="px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-xs text-zinc-200 outline-none"
            >
              <option value="all">All Divisions</option>
              {DIVISIONS.map((d) => (
                <option key={d} value={d}>
                  Division {d}
                </option>
              ))}
              <option value="none">No Division</option>
            </select>
          </div>

          {pickerFilteredPlayers.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-lg">
              No players match your current search or filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[260px] overflow-y-auto pr-1">
              {pickerFilteredPlayers.map((p) => {
                const isLiveNow = activePlayer?.id === p.id;
                const isSold = p.status === 'sold';
                const parsedOverride =
                  pickerOpenPriceStr.trim() !== '' && Number.isFinite(Number(pickerOpenPriceStr))
                    ? Math.max(0, Math.round(Number(pickerOpenPriceStr)))
                    : undefined;
                const details = [
                  hasPlayerDivision(p.division) ? `Div ${p.division}` : '',
                  p.ign?.trim() || '',
                  p.role?.trim() || '',
                  hasPlayerRating(p.rating) ? `Rtg ${formatRating(p.rating)}` : '',
                  p.basePrice > 0 ? `Base ${p.basePrice.toLocaleString()}` : '',
                ].filter(Boolean);

                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2.5 transition-colors ${
                      isLiveNow
                        ? 'bg-[#E11D2E]/10 border-[#E11D2E]/60'
                        : 'bg-[#09090B] border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {p.photoUrl ? (
                        <img
                          src={p.photoUrl}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-md object-cover border border-zinc-700 shrink-0 bg-zinc-900"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-md border border-zinc-800 bg-zinc-900 flex items-center justify-center font-mono text-[11px] font-bold text-[#E11D2E] shrink-0">
                          {getPlayerMonogram(p.name, p.ign, 2)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                          <span className="truncate">{p.name}</span>
                          {p.status === 'unsold' && (
                            <span className="font-mono text-[10px] text-amber-400 shrink-0">
                              UNSOLD
                            </span>
                          )}
                          {isSold && (
                            <span className="font-mono text-[10px] text-emerald-400 shrink-0">
                              SOLD
                            </span>
                          )}
                        </div>
                        {details.length > 0 && (
                          <div className="text-[11px] text-zinc-400 font-mono truncate">
                            {details.join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>

                    {isLiveNow ? (
                      <span className="px-2.5 py-1 text-[11px] font-mono font-semibold text-[#E11D2E] shrink-0">
                        Live Now
                      </span>
                    ) : isSold ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={adminBusy}
                          onClick={() => void handleCancelSoldAndRebid(p)}
                          title={`Cancel ${p.soldToTeamName || 'winning'} bid (${p.soldPrice} vc) and re-bid ${p.name}`}
                          className="px-2 py-1 text-[10px] font-semibold bg-amber-950/60 hover:bg-amber-900/70 border border-amber-700/60 text-amber-200 rounded transition-colors whitespace-nowrap"
                        >
                          Cancel &amp; Re-Bid
                        </button>
                        <button
                          type="button"
                          disabled={adminBusy}
                          onClick={() => void handleDeleteAndRefundPlayer(p)}
                          title={`Remove ${p.name} and refund ${p.soldPrice} vc`}
                          aria-label={`Remove ${p.name} and refund ${p.soldPrice} vc`}
                          className="p-1 text-zinc-500 hover:text-red-400 rounded transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={adminBusy}
                        onClick={() => void handlePutNextPlayer(p, parsedOverride)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-40 text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        {p.status === 'unsold' ? 'Re-Bid' : 'Bid Now'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Full-Width Real-Time Team Budgets & Roster Limits */}
      <div className="bg-[#121216] border border-zinc-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">
              Team Budgets &amp; Roster Limits
            </h2>
            <p className="text-xs text-zinc-400">
              Real-time purse allocation across {teams.length} competing squads ·{' '}
              {upcomingPool.length} upcoming {upcomingPool.length === 1 ? 'player' : 'players'} (Base
              pool{' '}
              {upcomingPool
                .reduce(
                  (sum, p) =>
                    sum + (p.basePrice > 0 ? p.basePrice : hasPlayerDivision(p.division) ? (p.division === 1 ? 200 : p.division <= 3 ? 100 : 50) : 0),
                  0,
                )
                .toLocaleString()}{' '}
              vc)
            </p>
          </div>
          <span className="text-xs font-mono text-zinc-400 tabular-nums">
            Limit: {tournament.rosterLimit} players
          </span>
        </div>

        {teams.length === 0 ? (
          <div className="py-8 text-center text-sm text-zinc-500">
            No teams added yet. Add teams and captains in Super Admin Dashboard.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                  <th className="py-2.5 pr-3 font-medium">Team</th>
                  <th className="py-2.5 px-3 font-medium">Captain</th>
                  <th className="py-2.5 px-3 font-medium text-right">Remaining</th>
                  <th className="py-2.5 px-3 font-medium text-right">Max Bid Limit</th>
                  <th className="py-2.5 px-3 font-medium text-right">Spent</th>
                  <th className="py-2.5 pl-3 font-medium text-right">Roster</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70 text-sm">
                {teams.map((team) => {
                  const isCurrentLeader = tournament.activeBidderTeamId === team.id;
                  const pctRemaining =
                    team.budgetTotal > 0
                      ? Math.round((team.budgetRemaining / team.budgetTotal) * 100)
                      : 0;
                  const allow = teamAllowances.get(team.id);
                  return (
                    <tr
                      key={team.id}
                      className={`transition-colors ${
                        isCurrentLeader ? 'bg-[#E11D2E]/10' : 'hover:bg-zinc-900/60'
                      }`}
                    >
                      <td className="py-3 pr-3">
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
                              className="w-2 h-6 rounded-sm shrink-0"
                              style={{backgroundColor: team.accentColor}}
                              aria-hidden="true"
                            />
                          )}
                          <div>
                            <div className="font-medium text-white whitespace-nowrap">
                              {team.name}
                            </div>
                            <div className="text-xs font-mono text-zinc-500">
                              {team.shortCode}
                              {isCurrentLeader ? ' · Leading Bid' : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-zinc-300 min-w-[150px]">
                        <div className="inline-flex items-center gap-2">
                          {team.captainPhotoUrl && (
                            <img
                              src={team.captainPhotoUrl}
                              alt={team.captainName}
                              referrerPolicy="no-referrer"
                              className="w-6 h-6 rounded-full object-cover border border-zinc-700 shrink-0"
                            />
                          )}
                          <span className="break-words leading-snug font-medium text-zinc-200">
                            {team.captainName}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        <div className="text-white font-semibold">
                          {team.budgetRemaining.toLocaleString()}
                        </div>
                        <div className="text-[11px] text-zinc-500">{pctRemaining}% left</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        <div className="text-amber-300 font-semibold">
                          {(allow?.maxAllowedBid ?? team.budgetRemaining).toLocaleString()}
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          {allow && allow.reservedForUpcoming > 0
                            ? `${allow.reservedForUpcoming.toLocaleString()} reserved`
                            : 'Full purse'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-zinc-400">
                        {team.budgetSpent.toLocaleString()}
                      </td>
                      <td className="py-3 pl-3 text-right font-mono tabular-nums">
                        <span
                          className={
                            team.rosterCount >= tournament.rosterLimit
                              ? 'text-amber-400 font-semibold'
                              : 'text-zinc-200'
                          }
                        >
                          {team.rosterCount} / {tournament.rosterLimit}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isAdmin && (
        <OutcomeSoundStudioModal
          isOpen={soundStudioOpen}
          tournament={tournament}
          onClose={() => setSoundStudioOpen(false)}
          onPreviewCelebration={(outcome) => onPreviewCelebration?.(outcome)}
        />
      )}
    </div>
  );
};
