/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  Award,
  Eye,
  FileSpreadsheet,
  Gavel,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  Shield,
  Smartphone,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {AppDownloadModal} from './components/AppDownloadModal';
import {AuctionMusicPlayer} from './components/AuctionMusicPlayer';
import {CaptainAdminVoiceCall, type VoiceCallIdentity} from './components/CaptainAdminVoiceCall';
import {CaptainAuthModal} from './components/CaptainAuthModal';
import {DraftHistoryView} from './components/DraftHistoryView';
import {GenZLogo, OFFICIAL_APP_LOGO_URL} from './components/GenZLogo';
import {LiveAuctionStage} from './components/LiveAuctionStage';
import type {LiveChatSharedProps} from './components/LiveChatBox';
import {PlayerPoolView} from './components/PlayerPoolView';
import {PlayerPortalView} from './components/PlayerPortalView';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {
  PickOutcomeCelebrationOverlay,
  type PickCelebrationPayload,
} from './components/PickOutcomeCelebrationOverlay';
import {StandingsPointsView} from './components/StandingsPointsView';
import {SuperAdminDashboard} from './components/SuperAdminDashboard';
import {TeamVaultView} from './components/TeamVaultView';
import {
  auth,
  authPersistenceReady,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  SUPER_ADMIN_EMAIL,
} from './firebase';
import {
  announceLatestBid,
  announcePickOutcome,
  enqueueAuctionAnnouncement,
  formatBidAnnouncement,
  notifyActiveAuctionPlayer,
  resetBidAnnouncerQueue,
  subscribeBidAnnouncer,
  type BidAnnouncementState,
} from './lib/bidAnnouncer';
import {extractOutcomeSoundConfig} from './lib/outcomeSoundEngine';
import {
  linkPlayerUidToProfile,
  purgeExpiredRecycleBinItems,
  updateTournamentSettings,
} from './services/auctionService';
import type {
  AdminRecord,
  AppDistributionConfig,
  AppSection,
  AuctionMusicTrack,
  BidEvent,
  ChatMessage,
  ChatSenderRole,
  DraftHistoryRecord,
  Player,
  PlayerProfile,
  RecycleBinItem,
  Team,
  TeamSecret,
  Tournament,
  TournamentFixture,
  UnlockedCaptainSession,
  VoiceCallPeer,
  VoiceCallSignal,
  WebMusicConfig,
} from './types/auction';

const ARENA_HERO_IMG = '/src/assets/images/auction_arena_hero_1797325990459.jpg';
const CAPTAIN_SESSION_PREFIX = 'genz_captain_session_v1::';

function getCaptainSessionStorageKey(tournamentId: string, captainEmail: string): string {
  return `${CAPTAIN_SESSION_PREFIX}${tournamentId}::${captainEmail.trim().toLowerCase()}`;
}

function loadSavedCaptainSession(
  tournamentId: string,
  captainEmail: string,
): UnlockedCaptainSession | null {
  if (!tournamentId || !captainEmail) return null;
  try {
    const raw = window.localStorage.getItem(
      getCaptainSessionStorageKey(tournamentId, captainEmail),
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UnlockedCaptainSession>;
    if (
      !parsed ||
      parsed.tournamentId !== tournamentId ||
      !parsed.teamId ||
      !parsed.captainEmail ||
      !parsed.passphraseInMemory
    ) {
      return null;
    }
    return parsed as UnlockedCaptainSession;
  } catch {
    return null;
  }
}

function saveCaptainSessionToStorage(session: UnlockedCaptainSession): void {
  try {
    window.localStorage.setItem(
      getCaptainSessionStorageKey(session.tournamentId, session.captainEmail),
      JSON.stringify(session),
    );
  } catch {
    // ignore storage quota errors
  }
}

function clearSavedCaptainSession(tournamentId: string, captainEmail: string): void {
  if (!tournamentId || !captainEmail) return;
  try {
    window.localStorage.removeItem(getCaptainSessionStorageKey(tournamentId, captainEmail));
  } catch {
    // ignore storage errors
  }
}

function clearAllSavedCaptainSessionsForEmail(captainEmail: string): void {
  const emailLower = captainEmail.trim().toLowerCase();
  if (!emailLower) return;
  try {
    const suffix = `::${emailLower}`;
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(CAPTAIN_SESSION_PREFIX) && k.endsWith(suffix)) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isPrimarySuperAdmin, setIsPrimarySuperAdmin] = useState(false);
  const [isCoSuperAdmin, setIsCoSuperAdmin] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const [section, setSection] = useState<AppSection>('auction');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [visitorMode, setVisitorMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('genz_visitor_mode') === '1';
    } catch {
      return false;
    }
  });

  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [selectedTournamentId, setSelectedTournamentId] = useState<string>(() => {
    try {
      return window.localStorage.getItem('genz_selected_tournament_id') || '';
    } catch {
      return '';
    }
  });
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamSecrets, setTeamSecrets] = useState<TeamSecret[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [playerProfiles, setPlayerProfiles] = useState<PlayerProfile[]>([]);
  const [bids, setBids] = useState<BidEvent[]>([]);
  const [draftHistory, setDraftHistory] = useState<DraftHistoryRecord[]>([]);
  const [fixtures, setFixtures] = useState<TournamentFixture[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [musicTracks, setMusicTracks] = useState<AuctionMusicTrack[]>([]);
  const [voicePeers, setVoicePeers] = useState<VoiceCallPeer[]>([]);
  const [voiceSignals, setVoiceSignals] = useState<VoiceCallSignal[]>([]);
  const [voiceListenerError, setVoiceListenerError] = useState('');
  const [voiceDevicePeerId] = useState<string>(() => {
    try {
      const existing = window.sessionStorage.getItem('genz_voice_peer_id');
      if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) return existing;
      const bytes = new Uint8Array(6);
      crypto.getRandomValues(bytes);
      const rand = Array.from(bytes)
        .map((b) => b.toString(36).padStart(2, '0'))
        .join('')
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 10);
      const created = `vp_${Date.now().toString(36)}_${rand || 'dev'}`;
      window.sessionStorage.setItem('genz_voice_peer_id', created);
      return created;
    } catch {
      const rand = Math.random().toString(36).slice(2, 10);
      return `vp_${Date.now().toString(36)}_${rand || 'dev'}`;
    }
  });
  const [viewerUid] = useState<string>(() => {
    try {
      const existing = window.localStorage.getItem('genz_viewer_uid');
      if (existing && /^viewer_[a-zA-Z0-9_-]{6,40}$/.test(existing)) return existing;
      const rand = Math.random().toString(36).slice(2, 10);
      const created = `viewer_${Date.now().toString(36)}_${rand}`;
      window.localStorage.setItem('genz_viewer_uid', created);
      return created;
    } catch {
      return `viewer_${Date.now().toString(36)}_guest`;
    }
  });
  const [viewerName, setViewerName] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('genz_viewer_name');
      if (saved && saved.trim()) return saved.trim().slice(0, 40);
      const num = Math.floor(1000 + Math.random() * 9000);
      const initial = `Viewer ${num}`;
      window.localStorage.setItem('genz_viewer_name', initial);
      return initial;
    } catch {
      return 'Live Viewer';
    }
  });
  const [bidAnnouncement, setBidAnnouncement] = useState<BidAnnouncementState>({
    isSpeaking: false,
    lastText: '',
    queueLength: 0,
    supported: true,
  });
  const [pickCelebration, setPickCelebration] = useState<PickCelebrationPayload | null>(null);
  const seenBidIdsRef = useRef<Set<string>>(new Set());
  const bidsInitializedRef = useRef(false);
  const seenHistoryIdsRef = useRef<Set<string>>(new Set());
  const historyInitializedRef = useRef(false);
  const activePlayerIdRef = useRef('');
  const prevAnnouncerTidRef = useRef('');
  const selectedTournamentRef = useRef<Tournament | null>(null);
  const playersRef = useRef<Player[]>([]);
  const teamsRef = useRef<Team[]>([]);

  const [captainModalOpen, setCaptainModalOpen] = useState(false);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<
    | 'tournaments'
    | 'teams'
    | 'players'
    | 'passwords'
    | 'admins'
    | 'apk'
    | 'recycle-bin'
    | undefined
  >(undefined);
  const [recycleBinItems, setRecycleBinItems] = useState<RecycleBinItem[]>([]);
  const [distribution, setDistribution] = useState<AppDistributionConfig | null>(null);
  const [webMusicConfig, setWebMusicConfig] = useState<WebMusicConfig | null>(() => {
    try {
      const raw = window.localStorage.getItem('genz_web_music_cfg_v1');
      return raw ? (JSON.parse(raw) as WebMusicConfig) : null;
    } catch {
      return null;
    }
  });
  const [globalMusicTracks, setGlobalMusicTracks] = useState<AuctionMusicTrack[]>(() => {
    try {
      const raw = window.localStorage.getItem('genz_web_music_tracks_v1');
      return raw ? (JSON.parse(raw) as AuctionMusicTrack[]) : [];
    } catch {
      return [];
    }
  });
  const [unlockedCaptain, setUnlockedCaptain] = useState<UnlockedCaptainSession | null>(null);
  const [unlockedSecret, setUnlockedSecret] = useState<TeamSecret | null>(null);
  const [secretsReadyTid, setSecretsReadyTid] = useState<string>('');
  const [captainLockNotice, setCaptainLockNotice] = useState('');

  const handleChangeViewerName = (nextName: string) => {
    const cleaned = nextName.slice(0, 40);
    setViewerName(cleaned);
    try {
      window.localStorage.setItem('genz_viewer_name', cleaned);
    } catch {
      // ignore storage quota error
    }
  };

  // Subscribe to System Bid Voice Announcer state
  useEffect(() => {
    return subscribeBidAnnouncer(setBidAnnouncement);
  }, []);

  // 0. Subscribe to public Android APK distribution config & global web music (loads immediately when web opens!)
  useEffect(() => {
    const unsubDist = onSnapshot(
      doc(db, 'appConfig', 'distribution'),
      (snap) => {
        setDistribution(snap.exists() ? (snap.data() as AppDistributionConfig) : null);
      },
      () => {
        // Keep last distribution state on transient reconnect errors
      },
    );
    const unsubMusicCfg = onSnapshot(
      doc(db, 'appConfig', 'music'),
      (snap) => {
        const nextCfg = snap.exists() ? (snap.data() as WebMusicConfig) : null;
        setWebMusicConfig(nextCfg);
        try {
          if (nextCfg) {
            window.localStorage.setItem('genz_web_music_cfg_v1', JSON.stringify(nextCfg));
          } else {
            window.localStorage.removeItem('genz_web_music_cfg_v1');
          }
        } catch {
          // ignore storage quota error
        }
      },
      () => {
        // Keep last known music config so brief network/auth blips never stop playback
      },
    );
    const unsubWebMusic = onSnapshot(
      query(collection(db, 'webMusicTracks'), where('scope', '==', 'global')),
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AuctionMusicTrack, 'id'>),
        }));
        list.sort((a, b) => {
          const ordDiff = (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
          if (ordDiff !== 0) return ordDiff;
          return (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0);
        });
        setGlobalMusicTracks(list);
        try {
          const cacheSafe = list.map((t) => ({
            id: t.id,
            scope: t.scope,
            title: t.title,
            url: t.url,
            orderIndex: t.orderIndex,
            durationSec: t.durationSec,
            createdBy: t.createdBy,
          }));
          window.localStorage.setItem('genz_web_music_tracks_v1', JSON.stringify(cacheSafe));
        } catch {
          // ignore storage quota error
        }
      },
      () => {
        // Preserve playlist on transient reconnects so music plays uninterrupted
      },
    );
    return () => {
      unsubDist();
      unsubMusicCfg();
      unsubWebMusic();
    };
  }, []);

  // 1. Auth readiness gate & real-time Super Admin / Delegated Admin verification
  useEffect(() => {
    let unsubAdminSelf: (() => void) | null = null;
    let unsubscribeAuth: (() => void) | null = null;
    let mounted = true;

    void authPersistenceReady.then(() => {
      if (!mounted) return;
      unsubscribeAuth = onAuthStateChanged(auth, (nextUser) => {
        if (unsubAdminSelf) {
          unsubAdminSelf();
          unsubAdminSelf = null;
        }

        const nextEmailLower = (nextUser?.email || '').toLowerCase();
        setUser(nextUser);
        setUnlockedCaptain((prev) =>
          nextUser && prev && prev.captainEmail.toLowerCase() === nextEmailLower ? prev : null,
        );
        setUnlockedSecret((prev) =>
          nextUser && prev && prev.captainEmail.toLowerCase() === nextEmailLower ? prev : null,
        );
        if (nextUser) {
          setVisitorMode(false);
          try {
            window.localStorage.removeItem('genz_visitor_mode');
          } catch {
            // ignore
          }
        }

        if (!nextUser) {
          setIsPrimarySuperAdmin(false);
          setIsCoSuperAdmin(false);
          setIsAdmin(false);
          setAuthReady(true);
          return;
        }

      const emailLower = (nextUser.email || '').toLowerCase();
      if (emailLower === SUPER_ADMIN_EMAIL && nextUser.emailVerified) {
        setIsPrimarySuperAdmin(true);
        setIsCoSuperAdmin(false);
        setIsAdmin(true);
        setAuthReady(true);
        return;
      }

      setIsPrimarySuperAdmin(false);
      if (!emailLower || !nextUser.emailVerified) {
        setIsCoSuperAdmin(false);
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      unsubAdminSelf = onSnapshot(
        doc(db, 'admins', emailLower),
        (snap) => {
          const data = snap.exists() ? (snap.data() as Omit<AdminRecord, 'id'>) : null;
          const active = Boolean(data && data.status === 'active');
          setIsAdmin(active);
          setIsCoSuperAdmin(Boolean(active && data?.role === 'super_admin'));
          setAuthReady(true);
        },
        () => {
          setIsAdmin(false);
          setIsCoSuperAdmin(false);
          setAuthReady(true);
        },
      );
      });
    });

    return () => {
      mounted = false;
      if (unsubAdminSelf) unsubAdminSelf();
      if (unsubscribeAuth) unsubscribeAuth();
    };
  }, []);

  // 1b. Real-time Admin Roster subscription (for Super Admin & Admins)
  const uid = user?.uid || '';
  useEffect(() => {
    if (!authReady || !uid || !isAdmin) {
      setAdmins([]);
      return;
    }

    const q = query(
      collection(db, 'admins'),
      where('role', 'in', ['super_admin', 'admin']),
      limit(50),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdminRecord, 'id'>),
        }));
        list.sort((a, b) => a.displayName.localeCompare(b.displayName));
        setAdmins(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'admins');
      },
    );
    return unsub;
  }, [authReady, uid, isAdmin]);

  // 1c. Real-time 10-Day Recycle Bin subscription (Main Super Admin ONLY) & auto-purge
  useEffect(() => {
    if (!authReady || !uid || !isPrimarySuperAdmin) {
      setRecycleBinItems([]);
      return;
    }

    const q = query(
      collection(db, 'recycleBin'),
      where('expiresAtMs', '>', 0),
      limit(100),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const now = Date.now();
        const allItems = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<RecycleBinItem, 'id'>),
        }));
        const expired = allItems.filter(
          (item) => Number.isFinite(item.expiresAtMs) && item.expiresAtMs <= now,
        );
        if (expired.length > 0) {
          void purgeExpiredRecycleBinItems(expired);
        }
        const active = allItems.filter(
          (item) => !Number.isFinite(item.expiresAtMs) || item.expiresAtMs > now,
        );
        active.sort((a, b) => (b.deletedAtMs ?? 0) - (a.deletedAtMs ?? 0));
        setRecycleBinItems(active);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'recycleBin');
      },
    );
    return unsub;
  }, [authReady, uid, isPrimarySuperAdmin]);

  // Periodic background auto-purge check every 60s while Main Super Admin is active
  useEffect(() => {
    if (!authReady || !uid || !isPrimarySuperAdmin || recycleBinItems.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      const expired = recycleBinItems.filter(
        (item) => Number.isFinite(item.expiresAtMs) && item.expiresAtMs <= now,
      );
      if (expired.length > 0) {
        void purgeExpiredRecycleBinItems(expired);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [authReady, uid, isPrimarySuperAdmin, recycleBinItems]);

  // 2. Real-time Tournaments subscription (signed-in users OR live visitor mode; zero composite indexes)
  const canReadPublic = authReady && (Boolean(uid) || visitorMode);
  useEffect(() => {
    if (!canReadPublic) {
      setTournaments([]);
      return;
    }

    const q = isAdmin
      ? query(collection(db, 'tournaments'), limit(25))
      : query(
          collection(db, 'tournaments'),
          where('visibility', '==', 'public'),
          limit(25),
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Tournament, 'id'>),
        }));
        items.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        setTournaments(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'tournaments');
      },
    );
    return unsub;
  }, [canReadPublic, isAdmin]);

  // Keep selected tournament synchronized and saved across reloads
  useEffect(() => {
    if (tournaments.length === 0) {
      setSelectedTournamentId('');
      return;
    }
    if (!tournaments.some((t) => t.id === selectedTournamentId)) {
      setSelectedTournamentId(tournaments[0].id);
    }
  }, [tournaments, selectedTournamentId]);

  useEffect(() => {
    if (!selectedTournamentId) return;
    try {
      window.localStorage.setItem('genz_selected_tournament_id', selectedTournamentId);
    } catch {
      // ignore storage quota errors
    }
  }, [selectedTournamentId]);

  const selectedTournament = useMemo(
    () => tournaments.find((t) => t.id === selectedTournamentId) || null,
    [tournaments, selectedTournamentId],
  );
  selectedTournamentRef.current = selectedTournament;
  playersRef.current = players;
  teamsRef.current = teams;

  const activeTournamentId = selectedTournament?.id || '';
  const activePlayerId = selectedTournament?.activePlayerId || '';

  useEffect(() => {
    activePlayerIdRef.current = activePlayerId;
    notifyActiveAuctionPlayer(activeTournamentId, activePlayerId);
  }, [activeTournamentId, activePlayerId]);

  // Backfill visibility='public' once for legacy tournaments created before visitor mode
  const backfilledVisibilityRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!isAdmin || !selectedTournament) return;
    if (selectedTournament.visibility) return;
    if (backfilledVisibilityRef.current.has(selectedTournament.id)) return;
    backfilledVisibilityRef.current.add(selectedTournament.id);
    void updateTournamentSettings(selectedTournament.id, {visibility: 'public'}).catch(() => {
      // ignore if another admin updated concurrently
    });
  }, [isAdmin, selectedTournament]);

  // 3. Real-time Subcollections for Selected Tournament (PII-free collections open to Visitors; PII isolated)
  const userEmailLower = (user?.email || '').trim().toLowerCase();
  useEffect(() => {
    if (!canReadPublic || !activeTournamentId) {
      setTeams([]);
      setPlayers([]);
      setBids([]);
      setDraftHistory([]);
      setFixtures([]);
      setChatMessages([]);
      setMusicTracks([]);
      setPickCelebration(null);
      seenBidIdsRef.current = new Set();
      bidsInitializedRef.current = false;
      seenHistoryIdsRef.current = new Set();
      historyInitializedRef.current = false;
      prevAnnouncerTidRef.current = '';
      resetBidAnnouncerQueue(true);
      setTeamSecrets([]);
      setPlayerProfiles([]);
      return;
    }

    const tid = activeTournamentId;
    const switchedTournament = prevAnnouncerTidRef.current !== tid;
    prevAnnouncerTidRef.current = tid;
    seenBidIdsRef.current = new Set();
    bidsInitializedRef.current = false;
    seenHistoryIdsRef.current = new Set();
    historyInitializedRef.current = false;
    resetBidAnnouncerQueue(switchedTournament);

    const teamsQ = query(
      collection(db, 'tournaments', tid, 'teams'),
      where('tournamentId', '==', tid),
      limit(40),
    );
    const unsubTeams = onSnapshot(
      teamsQ,
      (snap) => {
        setTeams(snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Team, 'id'>)})));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `tournaments/${tid}/teams`),
    );

    const playersQ = query(
      collection(db, 'tournaments', tid, 'players'),
      where('tournamentId', '==', tid),
      limit(300),
    );
    const unsubPlayers = onSnapshot(
      playersQ,
      (snap) => {
        const list = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Player, 'id'>)}));
        list.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
        setPlayers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `tournaments/${tid}/players`),
    );

    const bidsQ = query(
      collection(db, 'tournaments', tid, 'bids'),
      where('tournamentId', '==', tid),
      limit(500),
    );
    const unsubBids = onSnapshot(
      bidsQ,
      (snap) => {
        const list = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<BidEvent, 'id'>)}));
        list.sort(
          (a, b) =>
            (b.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER) -
            (a.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER) || b.amount - a.amount,
        );

        if (!bidsInitializedRef.current) {
          seenBidIdsRef.current = new Set(list.map((b) => b.id));
          bidsInitializedRef.current = true;
        } else {
          const freshBids = list
            .filter((b) => !seenBidIdsRef.current.has(b.id))
            .sort((a, b) => {
              const tDiff =
                (a.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER) -
                (b.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER);
              if (tDiff !== 0) return tDiff;
              return a.amount - b.amount;
            });
          for (const b of freshBids) {
            seenBidIdsRef.current.add(b.id);
          }
          // Only read the single latest bid if that player is still live on the block
          const latestBid = freshBids[freshBids.length - 1];
          if (
            latestBid &&
            activePlayerIdRef.current &&
            latestBid.playerId === activePlayerIdRef.current
          ) {
            announceLatestBid(latestBid);
          }
        }
        setBids(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `tournaments/${tid}/bids`),
    );

    const historyQ = query(
      collection(db, 'tournaments', tid, 'draftHistory'),
      where('tournamentId', '==', tid),
      limit(150),
    );
    const unsubHistory = onSnapshot(
      historyQ,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<DraftHistoryRecord, 'id'>),
        }));
        list.sort((a, b) => b.pickNumber - a.pickNumber);

        if (!historyInitializedRef.current) {
          seenHistoryIdsRef.current = new Set(list.map((r) => r.id));
          historyInitializedRef.current = true;
        } else {
          const freshRecords = list
            .filter((r) => !seenHistoryIdsRef.current.has(r.id))
            .sort((a, b) => a.pickNumber - b.pickNumber);
          for (const r of freshRecords) {
            seenHistoryIdsRef.current.add(r.id);
          }
          const latestRecord = freshRecords[freshRecords.length - 1];
          if (latestRecord) {
            announcePickOutcome(
              latestRecord,
              extractOutcomeSoundConfig(selectedTournamentRef.current),
            );
            const matchedPlayer =
              playersRef.current.find((p) => p.id === latestRecord.playerId) || null;
            const matchedTeam = latestRecord.teamId
              ? teamsRef.current.find((t) => t.id === latestRecord.teamId) || null
              : null;
            setPickCelebration({
              key: `${latestRecord.tournamentId}:${latestRecord.id}:${latestRecord.pickNumber}`,
              record: latestRecord,
              player: matchedPlayer,
              team: matchedTeam,
            });
          }
        }
        setDraftHistory(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `tournaments/${tid}/draftHistory`),
    );

    const musicQ = query(
      collection(db, 'tournaments', tid, 'musicTracks'),
      where('tournamentId', '==', tid),
    );
    const unsubMusic = onSnapshot(
      musicQ,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AuctionMusicTrack, 'id'>),
        }));
        list.sort((a, b) => {
          const ordDiff = (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
          if (ordDiff !== 0) return ordDiff;
          return (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0);
        });
        setMusicTracks(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `tournaments/${tid}/musicTracks`),
    );

    const fixturesQ = query(
      collection(db, 'tournaments', tid, 'fixtures'),
      where('tournamentId', '==', tid),
      limit(300),
    );
    const unsubFixtures = onSnapshot(
      fixturesQ,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TournamentFixture, 'id'>),
        }));
        list.sort((a, b) => {
          if (a.stage !== b.stage) return a.stage === 'league' ? -1 : 1;
          if (a.matchday !== b.matchday) return a.matchday - b.matchday;
          return a.bracketSlot - b.bracketSlot;
        });
        setFixtures(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `tournaments/${tid}/fixtures`),
    );

    const chatQ = query(
      collection(db, 'tournaments', tid, 'chatMessages'),
      where('tournamentId', '==', tid),
      limit(150),
    );
    const unsubChat = onSnapshot(
      chatQ,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }));
        list.sort(
          (a, b) =>
            (a.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER) -
            (b.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER),
        );
        setChatMessages(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `tournaments/${tid}/chatMessages`),
    );

    let unsubSecrets: (() => void) | null = null;
    setSecretsReadyTid('');
    if (uid && isAdmin) {
      const secretsQ = query(
        collection(db, 'tournaments', tid, 'teamSecrets'),
        where('tournamentId', '==', tid),
        limit(40),
      );
      unsubSecrets = onSnapshot(
        secretsQ,
        (snap) => {
          setTeamSecrets(
            snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TeamSecret, 'id'>)})),
          );
          setSecretsReadyTid(tid);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `tournaments/${tid}/teamSecrets`),
      );
    } else if (uid && userEmailLower) {
      const myCaptainSecretQ = query(
        collection(db, 'tournaments', tid, 'teamSecrets'),
        where('tournamentId', '==', tid),
        where('captainEmail', '==', userEmailLower),
        limit(10),
      );
      unsubSecrets = onSnapshot(
        myCaptainSecretQ,
        (snap) => {
          setTeamSecrets(
            snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TeamSecret, 'id'>)})),
          );
          setSecretsReadyTid(tid);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `tournaments/${tid}/teamSecrets`),
      );
    } else {
      setTeamSecrets([]);
    }

    let unsubProfiles: (() => void) | null = null;
    if (uid && isAdmin) {
      const profilesQ = query(
        collection(db, 'tournaments', tid, 'playerProfiles'),
        where('tournamentId', '==', tid),
        limit(150),
      );
      unsubProfiles = onSnapshot(
        profilesQ,
        (snap) => {
          setPlayerProfiles(
            snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<PlayerProfile, 'id'>)})),
          );
        },
        (err) =>
          handleFirestoreError(err, OperationType.LIST, `tournaments/${tid}/playerProfiles`),
      );
    } else if (uid && userEmailLower) {
      const myProfileQ = query(
        collection(db, 'tournaments', tid, 'playerProfiles'),
        where('tournamentId', '==', tid),
        where('playerEmail', '==', userEmailLower),
        limit(5),
      );
      unsubProfiles = onSnapshot(
        myProfileQ,
        (snap) => {
          setPlayerProfiles(
            snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<PlayerProfile, 'id'>)})),
          );
        },
        (err) =>
          handleFirestoreError(err, OperationType.LIST, `tournaments/${tid}/playerProfiles`),
      );
    } else {
      setPlayerProfiles([]);
    }

    return () => {
      unsubTeams();
      unsubPlayers();
      unsubBids();
      unsubHistory();
      unsubMusic();
      unsubFixtures();
      unsubChat();
      if (unsubSecrets) unsubSecrets();
      if (unsubProfiles) unsubProfiles();
    };
  }, [canReadPublic, uid, userEmailLower, activeTournamentId, isAdmin]);

  // Auto-link authenticated Player UID to their matched PlayerProfile once
  const myMatchedProfile = useMemo(() => {
    if (!userEmailLower) return null;
    return playerProfiles.find((pp) => pp.playerEmail.toLowerCase() === userEmailLower) || null;
  }, [playerProfiles, userEmailLower]);

  useEffect(() => {
    if (!uid || !selectedTournamentId || !myMatchedProfile) return;
    if (myMatchedProfile.playerUid === uid) return;
    void linkPlayerUidToProfile(selectedTournamentId, myMatchedProfile.playerId).catch(() => {
      // ignore concurrent link attempts
    });
  }, [uid, selectedTournamentId, myMatchedProfile]);

  // Auto-restore permanently saved Captain session on load or tournament switch (valid until Admin changes/locks/revokes it)
  useEffect(() => {
    if (!authReady || !user || !userEmailLower || !activeTournamentId) return;
    if (secretsReadyTid !== activeTournamentId) return;

    if (unlockedCaptain && unlockedCaptain.tournamentId === activeTournamentId) return;

    if (unlockedCaptain && unlockedCaptain.tournamentId !== activeTournamentId) {
      setUnlockedCaptain(null);
      setUnlockedSecret(null);
    }

    const saved = loadSavedCaptainSession(activeTournamentId, userEmailLower);
    if (!saved) return;

    const latestSecret = teamSecrets.find(
      (s) => s.tournamentId === activeTournamentId && s.teamId === saved.teamId,
    );

    if (!latestSecret) {
      clearSavedCaptainSession(activeTournamentId, userEmailLower);
      return;
    }

    const isLocked = Boolean(latestSecret.passwordLocked);
    const isRevoked = !latestSecret.otpVerifiedAt;
    const emailChanged = latestSecret.captainEmail.toLowerCase() !== userEmailLower;
    const passwordChanged = Boolean(
      saved.passwordHashSnapshot && latestSecret.passwordHash !== saved.passwordHashSnapshot,
    );

    if (isLocked || isRevoked || emailChanged || passwordChanged) {
      clearSavedCaptainSession(activeTournamentId, userEmailLower);
      setCaptainLockNotice(
        isLocked
          ? `Access for ${saved.teamName} was locked by the Super Admin.`
          : `Saved password or session for ${saved.teamName} was changed by the Super Admin. Sign in again with the new password.`,
      );
      return;
    }

    setUnlockedCaptain(saved);
    setUnlockedSecret(latestSecret);
  }, [authReady, user, userEmailLower, activeTournamentId, secretsReadyTid, teamSecrets, unlockedCaptain]);

  // Enforce Super Admin password lock, password change/rotation, or session revocation in real time
  useEffect(() => {
    if (!unlockedCaptain) return;
    if (secretsReadyTid !== unlockedCaptain.tournamentId) return;

    const latestSecret = teamSecrets.find(
      (s) =>
        s.tournamentId === unlockedCaptain.tournamentId &&
        s.teamId === unlockedCaptain.teamId,
    );
    if (!latestSecret) return;

    const isLocked = Boolean(latestSecret.passwordLocked);
    const isRevoked = !latestSecret.otpVerifiedAt;
    const emailChanged =
      latestSecret.captainEmail.toLowerCase() !== unlockedCaptain.captainEmail.toLowerCase();
    const passwordChanged = Boolean(
      unlockedCaptain.passwordHashSnapshot &&
        latestSecret.passwordHash !== unlockedCaptain.passwordHashSnapshot,
    );

    if (isLocked || isRevoked || emailChanged || passwordChanged) {
      clearSavedCaptainSession(unlockedCaptain.tournamentId, unlockedCaptain.captainEmail);
      setUnlockedCaptain(null);
      setUnlockedSecret(null);
      setCaptainLockNotice(
        isLocked
          ? `Access for ${unlockedCaptain.teamName} was locked by the Super Admin.`
          : `Credentials for ${unlockedCaptain.teamName} were updated by the Super Admin. Sign in again with the new password.`,
      );
      return;
    }

    if (latestSecret !== unlockedSecret) {
      setUnlockedSecret(latestSecret);
    }
  }, [unlockedCaptain, unlockedSecret, secretsReadyTid, teamSecrets]);

  const chatSenderIdentity = useMemo<{
    senderName: string;
    senderRole: ChatSenderRole;
    teamId: string;
    teamTag: string;
    accentColor: string;
  }>(() => {
    const fallbackName = (user?.displayName || 'Esports Fan').trim();
    if (!user && visitorMode) {
      return {
        senderName: viewerName,
        senderRole: 'viewer',
        teamId: '',
        teamTag: '',
        accentColor: '#06B6D4',
      };
    }
    if (isPrimarySuperAdmin) {
      return {
        senderName: fallbackName || 'Rahul Biswas (Nexon)',
        senderRole: 'super_admin',
        teamId: '',
        teamTag: '',
        accentColor: '#E11D2E',
      };
    }
    if (isAdmin) {
      return {
        senderName: fallbackName || 'Tournament Admin',
        senderRole: 'admin',
        teamId: '',
        teamTag: '',
        accentColor: '#F59E0B',
      };
    }

    // Check active captain for this tournament
    const captainTeam =
      (unlockedCaptain && unlockedCaptain.tournamentId === activeTournamentId
        ? teams.find((t) => t.id === unlockedCaptain.teamId)
        : null) ||
      (() => {
        const matchedSecret = teamSecrets.find(
          (s) =>
            (s.captainUid && s.captainUid === uid) ||
            (userEmailLower && s.captainEmail.toLowerCase() === userEmailLower),
        );
        return matchedSecret ? teams.find((t) => t.id === matchedSecret.teamId) || null : null;
      })();

    if (captainTeam) {
      return {
        senderName: captainTeam.captainName || fallbackName,
        senderRole: 'captain',
        teamId: captainTeam.id,
        teamTag: captainTeam.shortCode,
        accentColor: captainTeam.accentColor || '#38BDF8',
      };
    }

    if (myMatchedProfile) {
      const matchedPlayer = players.find((p) => p.id === myMatchedProfile.playerId);
      if (matchedPlayer) {
        const draftedTeam = matchedPlayer.soldToTeamId
          ? teams.find((t) => t.id === matchedPlayer.soldToTeamId) || null
          : null;
        return {
          senderName: matchedPlayer.ign?.trim()
            ? `${matchedPlayer.name} (${matchedPlayer.ign.trim()})`
            : matchedPlayer.name,
          senderRole: 'player',
          teamId: draftedTeam?.id || '',
          teamTag: draftedTeam?.shortCode || '',
          accentColor: draftedTeam?.accentColor || '#10B981',
        };
      }
    }

    return {
      senderName: fallbackName || 'Esports Fan',
      senderRole: 'member',
      teamId: '',
      teamTag: '',
      accentColor: '#3B82F6',
    };
  }, [
    user,
    visitorMode,
    viewerName,
    isPrimarySuperAdmin,
    isAdmin,
    unlockedCaptain,
    activeTournamentId,
    teams,
    teamSecrets,
    uid,
    userEmailLower,
    myMatchedProfile,
    players,
  ]);

  const voiceCallIdentity = useMemo<VoiceCallIdentity | null>(() => {
    if (!activeTournamentId) return null;

    if (!user && visitorMode) {
      return {
        peerId: voiceDevicePeerId,
        uid: viewerUid,
        displayName: viewerName.trim() || 'Live Visitor',
        role: 'viewer',
        teamId: '',
        teamName: '',
        teamTag: '',
        accentColor: '#06B6D4',
      };
    }

    if (!uid || !user?.emailVerified) return null;
    const fallbackName = (user.displayName || 'Esports Command').trim();

    if (isPrimarySuperAdmin) {
      return {
        peerId: voiceDevicePeerId,
        uid,
        displayName: fallbackName || 'Rahul Biswas (Nexon)',
        role: 'super_admin',
        teamId: '',
        teamName: '',
        teamTag: '',
        accentColor: '#E11D2E',
      };
    }
    if (isAdmin) {
      return {
        peerId: voiceDevicePeerId,
        uid,
        displayName: fallbackName || 'Tournament Admin',
        role: 'admin',
        teamId: '',
        teamName: '',
        teamTag: '',
        accentColor: '#F59E0B',
      };
    }

    const captainTeam =
      (unlockedCaptain && unlockedCaptain.tournamentId === activeTournamentId
        ? teams.find((t) => t.id === unlockedCaptain.teamId)
        : null) ||
      (() => {
        const matchedSecret = teamSecrets.find(
          (s) =>
            (s.captainUid && s.captainUid === uid) ||
            (userEmailLower && s.captainEmail.toLowerCase() === userEmailLower),
        );
        return matchedSecret ? teams.find((t) => t.id === matchedSecret.teamId) || null : null;
      })();

    if (captainTeam) {
      return {
        peerId: voiceDevicePeerId,
        uid,
        displayName: captainTeam.captainName || fallbackName,
        role: 'captain',
        teamId: captainTeam.id,
        teamName: captainTeam.name,
        teamTag: captainTeam.shortCode,
        accentColor: captainTeam.accentColor || '#38BDF8',
      };
    }

    if (myMatchedProfile) {
      const matchedPlayer = players.find((p) => p.id === myMatchedProfile.playerId);
      if (matchedPlayer) {
        return {
          peerId: voiceDevicePeerId,
          uid,
          displayName: matchedPlayer.ign?.trim()
            ? `${matchedPlayer.name} (${matchedPlayer.ign.trim()})`
            : matchedPlayer.name,
          role: 'player',
          teamId: '',
          teamName: '',
          teamTag: '',
          accentColor: '#10B981',
        };
      }
    }

    return {
      peerId: voiceDevicePeerId,
      uid,
      displayName: fallbackName || 'Esports Fan',
      role: 'member',
      teamId: '',
      teamName: '',
      teamTag: '',
      accentColor: '#3B82F6',
    };
  }, [
    voiceDevicePeerId,
    uid,
    user,
    visitorMode,
    viewerUid,
    viewerName,
    activeTournamentId,
    isPrimarySuperAdmin,
    isAdmin,
    unlockedCaptain,
    teams,
    teamSecrets,
    userEmailLower,
    myMatchedProfile,
    players,
  ]);

  // 3b. Real-time WebRTC Voice Call peers & incoming signals (Everyone: Admins, Captains, Players, Members & Visitors)
  useEffect(() => {
    if (!authReady || !activeTournamentId || !voiceCallIdentity) {
      setVoicePeers([]);
      setVoiceSignals([]);
      setVoiceListenerError('');
      return;
    }

    const tid = activeTournamentId;
    const listenerUid = voiceCallIdentity.uid;
    const peersQ = query(
      collection(db, 'tournaments', tid, 'voiceCallPeers'),
      where('tournamentId', '==', tid),
      limit(50),
    );
    const unsubPeers = onSnapshot(
      peersQ,
      (snap) => {
        setVoiceListenerError('');
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<VoiceCallPeer, 'id'>),
        }));
        list.sort((a, b) => (a.joinedAt?.toMillis() ?? 0) - (b.joinedAt?.toMillis() ?? 0));
        setVoicePeers(list);
      },
      (err) => {
        setVoicePeers([]);
        setVoiceListenerError(
          err instanceof Error ? `Voice peers sync error: ${err.message}` : 'Voice peers sync error.',
        );
      },
    );

    const signalsQ = query(
      collection(db, 'tournaments', tid, 'voiceSignals'),
      where('toUid', '==', listenerUid),
      limit(100),
    );
    const unsubSignals = onSnapshot(
      signalsQ,
      (snap) => {
        setVoiceListenerError('');
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<VoiceCallSignal, 'id'>),
        }));
        list.sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
        setVoiceSignals(list);
      },
      (err) => {
        setVoiceSignals([]);
        setVoiceListenerError(
          err instanceof Error
            ? `Voice signal listener error: ${err.message}`
            : 'Voice signal listener error.',
        );
      },
    );

    return () => {
      unsubPeers();
      unsubSignals();
    };
  }, [authReady, activeTournamentId, voiceCallIdentity]);

  const handleGoogleLogin = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await authPersistenceReady;
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In failed. Please allow popups.',
      );
    } finally {
      setSigningIn(false);
    }
  };

  const enterVisitorMode = () => {
    setSection('auction');
    setVisitorMode(true);
    try {
      window.localStorage.setItem('genz_visitor_mode', '1');
    } catch {
      // ignore storage quota error
    }
  };

  const exitVisitorMode = () => {
    setVisitorMode(false);
    try {
      window.localStorage.removeItem('genz_visitor_mode');
    } catch {
      // ignore storage quota error
    }
  };

  const handleLogout = async () => {
    if (user?.email) {
      clearAllSavedCaptainSessionsForEmail(user.email);
    }
    try {
      window.localStorage.removeItem('genz_visitor_mode');
    } catch {
      // ignore
    }
    setVisitorMode(false);
    setUnlockedCaptain(null);
    setUnlockedSecret(null);
    await signOut(auth);
  };

  const isVisitor = !user && visitorMode;

  const navItems: {
    id: AppSection;
    label: string;
    icon: React.ReactNode;
    adminOnly?: boolean;
    authOnly?: boolean;
  }[] = [
    {id: 'auction', label: 'Live Auction', icon: <Gavel className="w-4 h-4" />},
    {id: 'admin', label: 'Super Admin', icon: <Shield className="w-4 h-4" />, adminOnly: true},
    {id: 'players', label: 'Player Data Sheet', icon: <Users className="w-4 h-4" />},
    {id: 'standings', label: 'Points & Fixtures', icon: <Award className="w-4 h-4" />},
    {
      id: 'my-profile',
      label: 'My Player & Growth',
      icon: <TrendingUp className="w-4 h-4" />,
      authOnly: true,
    },
    {id: 'vault', label: 'Team Vaults', icon: <Lock className="w-4 h-4" />, authOnly: true},
    {id: 'history', label: 'Draft History', icon: <FileSpreadsheet className="w-4 h-4" />},
  ];

  const visibleNav = navItems.filter((item) => {
    if (item.adminOnly && !isAdmin) return false;
    if (item.authOnly && isVisitor) return false;
    return true;
  });
  const activeNavLabel = visibleNav.find((n) => n.id === section)?.label || 'Live Auction';

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col">
      {/* Persistent Global Non-Stop Web Music Deck (Always active anytime the website is open) */}
      <div className="sticky top-0 z-40">
        <AuctionMusicPlayer
          globalTracks={globalMusicTracks}
          globalActiveTrackId={webMusicConfig?.activeTrackId || ''}
          globalMusicConfig={webMusicConfig}
          tournament={selectedTournament}
          tournamentTracks={musicTracks}
          isAdmin={isAdmin}
          isSuperAdmin={isPrimarySuperAdmin || isCoSuperAdmin}
        />
      </div>

      {!authReady ? (
        <div className="flex-1 bg-[#09090B] flex items-center justify-center p-6">
          <div className="flex flex-col items-center gap-4">
            <GenZLogo size={72} />
            <div className="font-display text-lg tracking-wider text-zinc-300">
              GENERATION Z ESPORTS AUCTION
            </div>
          </div>
        </div>
      ) : !user && !visitorMode ? (
        <div className="flex-1 bg-[#09090B] text-zinc-100 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute inset-0 pointer-events-none">
            <img
              src={ARENA_HERO_IMG}
              alt="GENERATION Z ESPORTS Arena"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-20"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#09090B]/90 via-[#09090B]/85 to-[#09090B]" />
          </div>

          <header className="relative z-10 max-w-6xl w-full mx-auto px-6 py-5 flex items-center justify-between gap-4 border-b border-zinc-800/80">
            <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
              <GenZLogo size={40} />
              <span className="font-display text-lg font-bold tracking-wider text-white">
                GENERATION Z ESPORTS AUCTION
              </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0 flex-wrap justify-end">
              <button
                type="button"
                onClick={enterVisitorMode}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-emerald-400" />
                Watch Live Auction
              </button>
              <PWAInstallButton variant="compact" />
              <button
                type="button"
                onClick={() => setDownloadModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <Smartphone className="w-3.5 h-3.5 text-[#E11D2E]" />
                Download App / APK
              </button>
            </div>
          </header>

          <main className="relative z-10 max-w-6xl w-full mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="text-xs text-zinc-400 font-medium">
                Official Player Auction Console · Real-Time +50 / +100 Bidding · Live Visitor Broadcast · Player Growth Portal
              </div>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-white leading-[1.06]">
                GENERATION Z ESPORTS AUCTION
              </h1>
              <p className="text-base text-zinc-300 max-w-xl leading-relaxed">
                Manage tournaments, player base prices, live countdown auctions, and league points
                tables in real time. Visitors can watch the live auction instantly, Captains verify
                via Gmail + Password + Email OTP, and Players log in with their Gmail to track their
                personal data, points table, and overall growth.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 pt-4 border-t border-zinc-800/80 text-xs">
                <div>
                  <div className="font-mono text-lg font-bold text-white">+50 / +100</div>
                  <div className="text-zinc-400">Atomic live bid raises</div>
                </div>
                <div>
                  <div className="font-mono text-lg font-bold text-white">Live Visitor</div>
                  <div className="text-zinc-400">Open broadcast viewing</div>
                </div>
                <div>
                  <div className="font-mono text-lg font-bold text-white">Player Portal</div>
                  <div className="text-zinc-400">Points &amp; overall growth</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 bg-[#121216] border border-zinc-800 rounded-xl p-7 space-y-5">
              <div className="flex flex-col items-center text-center space-y-3">
                <GenZLogo size={88} />
                <div>
                  <h2 className="font-display text-2xl font-bold text-white">
                    Sign In or Watch Live
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Super Admins, Admins, Captains &amp; Players sign in with Google (Gmail). Visitors
                    can jump straight into the live auction stream.
                  </p>
                </div>
              </div>

              {authError && (
                <div className="rounded-lg bg-red-950/50 border border-red-900/70 px-3.5 py-2.5 text-xs text-red-200">
                  {authError}
                </div>
              )}

              <div className="space-y-3">
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void handleGoogleLogin()}
                  className="w-full py-3 px-4 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  {signingIn ? 'Connecting to Google...' : 'Continue with Google (Gmail)'}
                </button>

                <button
                  type="button"
                  onClick={enterVisitorMode}
                  className="w-full py-3 px-4 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  <Eye className="w-4 h-4 text-emerald-400" />
                  Watch Live Auction as Visitor
                </button>
              </div>

              <div className="text-[11px] text-zinc-500 text-center leading-relaxed">
                Verified Google login unlocks Super Admin controls, Captain OTP bidding desks, and
                Player Growth dashboards. Visitors get live access to auctions, chat, &amp; standings.
              </div>
            </div>
          </main>

          <footer className="relative z-10 border-t border-zinc-800/80 py-5 px-6 text-center text-xs text-zinc-400">
            Copyright reserved for DEVELOPER RAHUL BISWAS (NEXON) , GENARATION Z ESPORTS ©️
          </footer>

          <AppDownloadModal
            isOpen={downloadModalOpen}
            onClose={() => setDownloadModalOpen(false)}
            distribution={distribution}
            isAdmin={false}
          />
        </div>
      ) : (
        <div className="flex-1 flex min-w-0">
      {/* Desktop Sidebar Navigation (256px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-[#0d0d11] border-r border-zinc-800/90 shrink-0 justify-between">
        <div className="p-5 space-y-6">
          <div className="flex items-center gap-3">
            <GenZLogo size={42} />
            <div className="min-w-0">
              <div className="font-display text-sm font-bold tracking-wider text-white leading-tight truncate">
                GENERATION Z
              </div>
              <div className="text-[11px] font-mono text-[#E11D2E] font-semibold tracking-wide">
                ESPORTS AUCTION
              </div>
            </div>
          </div>

          {/* Active Tournament Selector */}
          <div className="space-y-1.5">
            <label
              htmlFor="sidebar-tournament-select"
              className="block text-[11px] font-medium text-zinc-500"
            >
              Active Tournament
            </label>
            <div className="flex items-center gap-2">
              <img
                src={
                  selectedTournament?.logoUrl ||
                  selectedTournament?.imageUrl ||
                  OFFICIAL_APP_LOGO_URL
                }
                alt={selectedTournament?.name || 'GENERATION Z ESPORTS'}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-md object-cover border border-[#E11D2E]/50 shrink-0 bg-[#09090B]"
              />
              <select
                id="sidebar-tournament-select"
                value={selectedTournamentId}
                onChange={(e) => setSelectedTournamentId(e.target.value)}
                className="w-full min-w-0 px-3 py-2 bg-[#121216] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
              >
                {tournaments.length === 0 ? (
                  <option value="">No tournaments yet</option>
                ) : (
                  tournaments.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav className="space-y-1" aria-label="Primary Workspace Navigation">
            {visibleNav.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#E11D2E] text-white'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Bottom Account & App / APK Download */}
        <div className="p-5 border-t border-zinc-800/80 space-y-3">
          <button
            type="button"
            onClick={() => setDownloadModalOpen(true)}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Smartphone className="w-3.5 h-3.5 text-[#E11D2E]" />
            Download App / APK
          </button>
          <PWAInstallButton />

          {isVisitor ? (
            <>
              <div className="text-xs space-y-0.5">
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-emerald-400" />
                  Visitor Mode
                </div>
                <div className="text-[11px] text-zinc-400">
                  Live read-only auction &amp; standings view
                </div>
              </div>
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleGoogleLogin()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-[#E11D2E] hover:bg-[#c81827] rounded-lg transition-colors whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {signingIn ? 'Connecting...' : 'Sign In with Google'}
              </button>
              <button
                type="button"
                onClick={exitVisitorMode}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
              >
                Back to Welcome Screen
              </button>
            </>
          ) : (
            <>
              <div className="text-xs space-y-0.5">
                <div className="font-semibold text-white truncate">
                  {user?.displayName || 'Authenticated User'}
                </div>
                <div className="font-mono text-[11px] text-zinc-400 truncate">{user?.email}</div>
                <div className="text-[11px] text-zinc-500 break-words">
                  {isPrimarySuperAdmin
                    ? 'Primary Super Admin'
                    : isAdmin
                      ? 'Admin (Full Control)'
                      : unlockedCaptain
                        ? `Captain: ${unlockedCaptain.captainName} · ${unlockedCaptain.teamName}`
                        : myMatchedProfile
                          ? 'Verified Player Portal'
                          : 'Captain / Player'}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-72 max-w-[85vw] bg-[#0d0d11] border-r border-zinc-800 p-5 flex flex-col justify-between z-10">
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <GenZLogo size={36} />
                  <span className="font-display text-sm font-bold text-white">
                    GEN Z ESPORTS
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="p-1.5 text-zinc-400 hover:text-white"
                  aria-label="Close navigation menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <img
                  src={
                    selectedTournament?.logoUrl ||
                    selectedTournament?.imageUrl ||
                    OFFICIAL_APP_LOGO_URL
                  }
                  alt={selectedTournament?.name || 'GENERATION Z ESPORTS'}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-md object-cover border border-[#E11D2E]/50 shrink-0 bg-[#09090B]"
                />
                <select
                  aria-label="Active tournament"
                  value={selectedTournamentId}
                  onChange={(e) => setSelectedTournamentId(e.target.value)}
                  className="w-full min-w-0 px-3 py-2 bg-[#121216] border border-zinc-800 rounded-lg text-xs text-white outline-none"
                >
                  {tournaments.length === 0 ? (
                    <option value="">No tournaments yet</option>
                  ) : (
                    tournaments.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <nav className="space-y-1">
                {visibleNav.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium ${
                      section === item.id
                        ? 'bg-[#E11D2E] text-white'
                        : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </nav>
            </div>

            <div className="space-y-2.5 pt-4 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setDownloadModalOpen(true);
                }}
                className="w-full flex items-center justify-center gap-2 py-2 text-xs font-medium bg-zinc-900 text-zinc-100 rounded-lg border border-zinc-700"
              >
                <Smartphone className="w-3.5 h-3.5 text-[#E11D2E]" />
                Download App / APK
              </button>
              <PWAInstallButton />
              {isVisitor ? (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => {
                    setMobileNavOpen(false);
                    void handleGoogleLogin();
                  }}
                  className="w-full py-2 text-xs font-semibold bg-[#E11D2E] text-white rounded-lg"
                >
                  {signingIn ? 'Connecting...' : 'Sign In with Google'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="w-full py-2 text-xs font-medium bg-zinc-900 text-zinc-200 rounded-lg border border-zinc-800"
                >
                  Sign Out
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Contextual Breadcrumb Top Bar */}
        <header className="relative z-20 bg-[#09090B]/95 border-b border-zinc-800/90 px-4 lg:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 text-zinc-300 hover:text-white rounded-md"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="font-display font-semibold tracking-wide text-zinc-400 whitespace-nowrap hidden sm:inline">
                GENERATION Z ESPORTS AUCTION
              </span>
              <span className="text-zinc-600 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="text-zinc-300 truncate max-w-[180px] sm:max-w-[260px]">
                {selectedTournament ? selectedTournament.name : 'Overview'}
              </span>
              <span className="text-zinc-600" aria-hidden="true">
                /
              </span>
              <span className="text-white font-medium whitespace-nowrap">{activeNavLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {isVisitor ? (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleGoogleLogin()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {signingIn ? 'Connecting...' : 'Sign In with Google'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setCaptainModalOpen(true)}
                disabled={!selectedTournament}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-40 text-white rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {unlockedCaptain && unlockedCaptain.tournamentId === selectedTournamentId
                  ? `Captain: ${unlockedCaptain.teamName}`
                  : 'Captain Desk Login'}
              </button>
            )}
          </div>
        </header>

        {/* Persistent Discord / WhatsApp-style Voice Call Bar (Everyone: Admins, Captains, Players & Visitors) */}
        {voiceCallIdentity && (
          <CaptainAdminVoiceCall
            tournament={selectedTournament}
            teams={teams}
            identity={voiceCallIdentity}
            peers={voicePeers}
            signals={voiceSignals}
            isAdmin={isAdmin}
            listenerError={voiceListenerError}
            onChangeViewerName={isVisitor ? handleChangeViewerName : undefined}
          />
        )}

        {/* Active View Viewport */}
        <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 lg:px-8 py-6 lg:py-8">
          {captainLockNotice && (
            <div className="mb-4 rounded-xl bg-amber-950/60 border border-amber-700/70 px-4 py-3 text-xs text-amber-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{captainLockNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setCaptainLockNotice('')}
                className="text-amber-300 hover:text-white text-xs font-medium"
              >
                Dismiss
              </button>
            </div>
          )}
          {section === 'auction' && (
            <LiveAuctionStage
              tournament={selectedTournament}
              teams={teams}
              players={players}
              bids={bids}
              draftHistory={draftHistory}
              isAdmin={isAdmin}
              isVisitor={isVisitor}
              unlockedCaptain={unlockedCaptain}
              onOpenCaptainAuth={() => setCaptainModalOpen(true)}
              onOpenAdmin={() => setSection('admin')}
              onSignIn={() => void handleGoogleLogin()}
              bidAnnouncement={bidAnnouncement}
              onReadBidAloud={(bid) => enqueueAuctionAnnouncement(formatBidAnnouncement(bid))}
              onPreviewCelebration={(outcome) => {
                if (!selectedTournament) return;
                const samplePlayer =
                  players.find((p) => p.id === selectedTournament.activePlayerId) ||
                  players[0] ||
                  null;
                const sampleTeam =
                  teams.find((t) => t.id === selectedTournament.activeBidderTeamId) ||
                  teams[0] ||
                  null;
                const previewBase = samplePlayer?.basePrice || 500;
                const previewRecord: DraftHistoryRecord = {
                  id: `preview_${Date.now()}`,
                  tournamentId: selectedTournament.id,
                  pickNumber: draftHistory.length + 1,
                  playerId: samplePlayer?.id || 'preview_player',
                  playerName: samplePlayer?.name || 'Sample Player',
                  playerIgn: samplePlayer?.ign || '',
                  playerRole: samplePlayer?.role || 'Striker',
                  teamId: outcome === 'sold' ? sampleTeam?.id || 'preview_team' : '',
                  teamName: outcome === 'sold' ? sampleTeam?.name || 'Champions Squad' : '',
                  captainName: outcome === 'sold' ? sampleTeam?.captainName || 'Team Captain' : '',
                  outcome,
                  basePrice: previewBase,
                  finalPrice:
                    outcome === 'sold'
                      ? Math.max(previewBase + 400, selectedTournament.activeBidAmount || 1500)
                      : 0,
                  recordedBy: uid || 'preview',
                  createdAt: null,
                };
                setPickCelebration({
                  key: `preview:${outcome}:${Date.now()}`,
                  record: previewRecord,
                  player: samplePlayer,
                  team: outcome === 'sold' ? sampleTeam : null,
                  isPreview: true,
                });
              }}
              chatProps={
                {
                  tournament: selectedTournament,
                  messages: chatMessages,
                  currentUserUid: isVisitor ? viewerUid : uid,
                  senderName: chatSenderIdentity.senderName,
                  senderRole: chatSenderIdentity.senderRole,
                  senderTeamId: chatSenderIdentity.teamId,
                  senderTeamTag: chatSenderIdentity.teamTag,
                  senderAccentColor: chatSenderIdentity.accentColor,
                  isAdmin,
                  isVisitor,
                  onChangeViewerName: isVisitor ? handleChangeViewerName : undefined,
                } satisfies LiveChatSharedProps
              }
            />
          )}

          {section === 'admin' && isAdmin && user && (
            <SuperAdminDashboard
              adminEmail={user.email || SUPER_ADMIN_EMAIL}
              isPrimarySuperAdmin={isPrimarySuperAdmin}
              admins={admins}
              recycleBinItems={recycleBinItems}
              distribution={distribution}
              initialTab={adminInitialTab}
              tournaments={tournaments}
              selectedTournament={selectedTournament}
              onSelectTournament={(id) => setSelectedTournamentId(id)}
              teams={teams}
              teamSecrets={teamSecrets}
              players={players}
              playerProfiles={playerProfiles}
              onSwitchToAuction={() => setSection('auction')}
              onPreviewCelebration={(outcome) => {
                if (!selectedTournament) return;
                const samplePlayer =
                  players.find((p) => p.id === selectedTournament.activePlayerId) ||
                  players[0] ||
                  null;
                const sampleTeam =
                  teams.find((t) => t.id === selectedTournament.activeBidderTeamId) ||
                  teams[0] ||
                  null;
                const previewBase = samplePlayer?.basePrice || 500;
                const previewRecord: DraftHistoryRecord = {
                  id: `preview_${Date.now()}`,
                  tournamentId: selectedTournament.id,
                  pickNumber: draftHistory.length + 1,
                  playerId: samplePlayer?.id || 'preview_player',
                  playerName: samplePlayer?.name || 'Sample Player',
                  playerIgn: samplePlayer?.ign || '',
                  playerRole: samplePlayer?.role || 'Striker',
                  teamId: outcome === 'sold' ? sampleTeam?.id || 'preview_team' : '',
                  teamName: outcome === 'sold' ? sampleTeam?.name || 'Champions Squad' : '',
                  captainName: outcome === 'sold' ? sampleTeam?.captainName || 'Team Captain' : '',
                  outcome,
                  basePrice: previewBase,
                  finalPrice:
                    outcome === 'sold'
                      ? Math.max(previewBase + 400, selectedTournament.activeBidAmount || 1500)
                      : 0,
                  recordedBy: uid || 'preview',
                  createdAt: null,
                };
                setPickCelebration({
                  key: `preview:${outcome}:${Date.now()}`,
                  record: previewRecord,
                  player: samplePlayer,
                  team: outcome === 'sold' ? sampleTeam : null,
                  isPreview: true,
                });
              }}
            />
          )}

          {section === 'players' && (
            <PlayerPoolView
              tournament={selectedTournament}
              players={players}
              teams={teams}
              teamSecrets={teamSecrets}
              playerProfiles={playerProfiles}
              isAdmin={isAdmin}
              userEmail={user?.email || ''}
              onSwitchToAuction={() => setSection('auction')}
            />
          )}

          {section === 'standings' && (
            <StandingsPointsView
              tournament={selectedTournament}
              teams={teams}
              players={players}
              fixtures={fixtures}
              isAdmin={isAdmin}
            />
          )}

          {section === 'my-profile' && !isVisitor && user && (
            <PlayerPortalView
              userEmail={user.email || ''}
              tournament={selectedTournament}
              players={players}
              teams={teams}
              playerProfiles={playerProfiles}
              isAdmin={isAdmin}
              onSwitchSection={(nextSec) => setSection(nextSec)}
            />
          )}

          {section === 'vault' && !isVisitor && (
            <TeamVaultView
              tournament={selectedTournament}
              teams={teams}
              players={players}
              isAdmin={isAdmin}
              unlockedCaptain={unlockedCaptain}
              unlockedSecret={unlockedSecret}
              onOpenCaptainAuth={() => setCaptainModalOpen(true)}
              onLockVault={() => {
                if (unlockedCaptain) {
                  clearSavedCaptainSession(unlockedCaptain.tournamentId, unlockedCaptain.captainEmail);
                }
                setUnlockedCaptain(null);
                setUnlockedSecret(null);
              }}
            />
          )}

          {section === 'history' && (
            <DraftHistoryView
              tournament={selectedTournament}
              teams={teams}
              players={players}
              records={draftHistory}
              isAdmin={isAdmin}
              onSwitchToAuction={() => setSection('auction')}
            />
          )}
        </main>

        {/* Required Copyright Attribution Footer */}
        <footer className="border-t border-zinc-800/80 px-6 py-4 text-center text-xs text-zinc-500">
          Copyright reserved for DEVELOPER RAHUL BISWAS (NEXON) , GENARATION Z ESPORTS ©️
        </footer>
      </div>

      {/* Captain Gmail + Super Admin Password + Email OTP Modal */}
      {!isVisitor && user && (
        <CaptainAuthModal
          isOpen={captainModalOpen}
          onClose={() => setCaptainModalOpen(false)}
          userEmail={user.email || ''}
          tournament={selectedTournament}
          teams={teams}
          onUnlocked={(session, secret) => {
            setCaptainLockNotice('');
            saveCaptainSessionToStorage(session);
            setUnlockedCaptain(session);
            setUnlockedSecret(secret);
          }}
        />
      )}

          <AppDownloadModal
            isOpen={downloadModalOpen}
            onClose={() => setDownloadModalOpen(false)}
            distribution={distribution}
            isAdmin={isAdmin}
            onOpenAdminApkSettings={() => {
              setAdminInitialTab('apk');
              setSection('admin');
            }}
          />
        </div>
      )}

      <PickOutcomeCelebrationOverlay
        celebration={pickCelebration}
        tournamentName={selectedTournament?.name}
        onDismiss={() => setPickCelebration(null)}
      />

      <OfflineIndicator />
    </div>
  );
}
