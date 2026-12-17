import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  TrendingUp,
  Trophy,
  Unlock,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  Volume2,
  X,
} from 'lucide-react';
import {OutcomeSoundStudioModal} from './OutcomeSoundStudioModal';
import {RecycleBinPanel} from './RecycleBinPanel';
import {SUPER_ADMIN_EMAIL} from '../firebase';
import {generateAdminTeamPassword, generateCustomAdminPassword} from '../lib/crypto';
import {
  buildWhatsAppUrl,
  compressImageFileToDataUrl,
  DIVISIONS,
  formatRating,
  getDivisionDefaultBasePrice,
  getPlayerMonogram,
  hasPlayerDivision,
  hasPlayerRating,
  parseOptionalDivision,
  parseOptionalRatingInput,
  parseRatingInput,
} from '../lib/media';
import {
  downloadPlayerImportTemplateXlsx,
  parsePlayersFromFile,
  toCreatePlayerInputs,
  type PlayerFileParseResult,
} from '../lib/playerImport';
import {
  addDelegatedAdmin,
  bulkCreatePlayers,
  cancelSoldBidAndRebidPlayer,
  clearAllTournamentFixtures,
  clearDraftHistory,
  clearTournamentBids,
  clearTournamentVoiceRoom,
  createPlayer,
  createTeamWithCaptain,
  createTournament,
  deletePlayer,
  deleteTeam,
  deleteTournament,
  emptyRecycleBin,
  factoryResetEntireWeb,
  putPlayerOnBlock,
  reassignOrReleasePlayer,
  recalculateTournamentBasePricesByDivision,
  removeAllDelegatedAdmins,
  removeDelegatedAdmin,
  removePlayerFromRosterToUnsold,
  reopenAllUnsoldPlayers,
  reopenUnsoldPlayer,
  resetAllTournamentRosters,
  resetAppDistributionConfig,
  resetGlobalMusicConfig,
  resetLiveAuctionBlock,
  resetTeamRoster,
  resetTournamentAuction,
  resetTournamentChatRoom,
  resetTournamentMusicPlaylist,
  resetTournamentPlayerStats,
  resetTournamentStandings,
  revokeCaptainSession,
  rotateTeamPassword,
  saveAppDistributionConfig,
  seedSampleTournament,
  setTeamPasswordLock,
  toggleDelegatedAdminStatus,
  updateCaptainAssignment,
  updateCaptainContact,
  updatePlayerDetails,
  updatePlayerPurse,
  updateTeamAccentColor,
  updateTeamDetails,
  updateTeamMedia,
  updateTournamentRosterLimit,
  updateTournamentSettings,
  upsertPlayerProfile,
  wipeTournamentAllData,
  type SeededCredential,
} from '../services/auctionService';
import type {
  AdminRecord,
  AppDistributionConfig,
  Player,
  PlayerAvatarKey,
  PlayerProfile,
  PlayerTier,
  RecycleBinItem,
  Team,
  TeamSecret,
  Tournament,
  TournamentStatus,
  TournamentVisibility,
} from '../types/auction';

interface SuperAdminDashboardProps {
  adminEmail: string;
  isPrimarySuperAdmin: boolean;
  admins: AdminRecord[];
  recycleBinItems?: RecycleBinItem[];
  distribution: AppDistributionConfig | null;
  tournaments: Tournament[];
  selectedTournament: Tournament | null;
  onSelectTournament: (id: string) => void;
  teams: Team[];
  teamSecrets: TeamSecret[];
  players: Player[];
  playerProfiles: PlayerProfile[];
  onSwitchToAuction: () => void;
  onPreviewCelebration?: (outcome: 'sold' | 'unsold') => void;
  initialTab?:
    | 'tournaments'
    | 'teams'
    | 'players'
    | 'passwords'
    | 'admins'
    | 'apk'
    | 'recycle-bin'
    | 'owner-reset';
}

const ACCENT_SWATCHES = [
  '#E11D2E',
  '#EF4444',
  '#F43F5E',
  '#FB7185',
  '#EA580C',
  '#F97316',
  '#FB923C',
  '#F59E0B',
  '#EAB308',
  '#84CC16',
  '#22C55E',
  '#10B981',
  '#059669',
  '#16A34A',
  '#14B8A6',
  '#0D9488',
  '#06B6D4',
  '#0EA5E9',
  '#38BDF8',
  '#3B82F6',
  '#2563EB',
  '#1D4ED8',
  '#6366F1',
  '#4F46E5',
  '#8B5CF6',
  '#7C3AED',
  '#A855F7',
  '#D946EF',
  '#EC4899',
  '#F4F4F5',
  '#94A3B8',
  '#C28840',
];

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  adminEmail,
  isPrimarySuperAdmin,
  admins,
  recycleBinItems = [],
  distribution,
  tournaments,
  selectedTournament,
  onSelectTournament,
  teams,
  teamSecrets,
  players,
  playerProfiles,
  onSwitchToAuction,
  onPreviewCelebration,
  initialTab,
}) => {
  const [subTab, setSubTab] = useState<
    | 'tournaments'
    | 'teams'
    | 'players'
    | 'passwords'
    | 'admins'
    | 'apk'
    | 'recycle-bin'
    | 'owner-reset'
  >(
    (initialTab === 'recycle-bin' || initialTab === 'owner-reset') && !isPrimarySuperAdmin
      ? 'tournaments'
      : initialTab || 'tournaments',
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{type: 'ok' | 'err'; text: string} | null>(null);
  const [issuedCredentials, setIssuedCredentials] = useState<SeededCredential[]>([]);
  const [copiedKey, setCopiedKey] = useState<string>('');

  // App & APK Distribution Form
  const [apkUrl, setApkUrl] = useState(distribution?.apkDownloadUrl || '');
  const [apkVersion, setApkVersion] = useState(distribution?.apkVersion || '1.0.0');
  const [apkNotes, setApkNotes] = useState(
    distribution?.releaseNotes ||
      'Official GENERATION Z ESPORTS AUCTION Android APK with real-time bidding and OTP login.',
  );
  const [apkSha256, setApkSha256] = useState(distribution?.sha256Fingerprint || '');

  React.useEffect(() => {
    if (initialTab) {
      if ((initialTab === 'recycle-bin' || initialTab === 'owner-reset') && !isPrimarySuperAdmin) {
        return;
      }
      setSubTab(initialTab);
    }
  }, [initialTab, isPrimarySuperAdmin]);

  React.useEffect(() => {
    if (!isPrimarySuperAdmin && (subTab === 'recycle-bin' || subTab === 'owner-reset')) {
      setSubTab('tournaments');
    }
  }, [isPrimarySuperAdmin, subTab]);

  React.useEffect(() => {
    if (distribution) {
      setApkUrl(distribution.apkDownloadUrl || '');
      setApkVersion(distribution.apkVersion || '1.0.0');
      setApkNotes(distribution.releaseNotes || '');
      setApkSha256(distribution.sha256Fingerprint || '');
    }
  }, [distribution]);

  // Add Delegated Admin Form (Primary Super Admin only)
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<'admin' | 'super_admin'>('admin');

  // Create Tournament Form
  const [tName, setTName] = useState('');
  const [tGame, setTGame] = useState('eFootball 2026 Esports');
  const [tSeason, setTSeason] = useState('Season 2026');
  const [tBudget, setTBudget] = useState(2500);
  const [tRosterLimit, setTRosterLimit] = useState(6);
  const [tTimer, setTTimer] = useState(20);
  const [tPlayingLineup, setTPlayingLineup] = useState(5);
  const [tSubLimit, setTSubLimit] = useState(1);
  const [tLogoUrl, setTLogoUrl] = useState('');
  const [tImageUrl, setTImageUrl] = useState('');
  const [rosterLimitDrafts, setRosterLimitDrafts] = useState<Record<string, string>>({});
  const [soundStudioTournament, setSoundStudioTournament] = useState<Tournament | null>(null);

  // Create Team + Captain Form
  const [teamName, setTeamName] = useState('');
  const [teamCode, setTeamCode] = useState('');
  const [teamAccent, setTeamAccent] = useState('#E11D2E');
  const [captainName, setCaptainName] = useState('');
  const [captainEmail, setCaptainEmail] = useState('');
  const [captainWhatsapp, setCaptainWhatsapp] = useState('');
  const [teamBudget, setTeamBudget] = useState(selectedTournament?.defaultBudget || 2500);
  const [teamLogoUrl, setTeamLogoUrl] = useState('');
  const [captainPhotoUrl, setCaptainPhotoUrl] = useState('');
  const [createPassMode, setCreatePassMode] = useState<'auto' | 'manual'>('auto');
  const [generatedPassDraft, setGeneratedPassDraft] = useState(() => generateAdminTeamPassword());
  const [showCreatePass, setShowCreatePass] = useState(true);
  const [editingCaptainTeamId, setEditingCaptainTeamId] = useState('');
  const [editingCaptainWhatsapp, setEditingCaptainWhatsapp] = useState('');

  // Per-team inline password & credential control panel state
  const [managingTeamId, setManagingTeamId] = useState('');
  const [teamManualPassDraft, setTeamManualPassDraft] = useState('');
  const [teamForceRelogin, setTeamForceRelogin] = useState(true);
  const [showTeamPassDraft, setShowTeamPassDraft] = useState(true);
  const [editCaptName, setEditCaptName] = useState('');
  const [editCaptEmail, setEditCaptEmail] = useState('');
  const [editCaptWa, setEditCaptWa] = useState('');
  const [editTeamLogoUrl, setEditTeamLogoUrl] = useState('');
  const [editCaptainPhotoUrl, setEditCaptainPhotoUrl] = useState('');
  const [revealedPasswordTeamIds, setRevealedPasswordTeamIds] = useState<Record<string, boolean>>({});

  // Dedicated Password Control Studio state
  const [studioTargetTeamId, setStudioTargetTeamId] = useState('');
  const [studioPrefix, setStudioPrefix] = useState('GZ');
  const [studioLength, setStudioLength] = useState(10);
  const [studioIncludeSymbols, setStudioIncludeSymbols] = useState(false);
  const [studioManualPassword, setStudioManualPassword] = useState(() =>
    generateCustomAdminPassword({prefix: 'GZ', length: 10, includeSymbols: false}),
  );
  const [studioRevokeSession, setStudioRevokeSession] = useState(true);
  const [studioShowPassword, setStudioShowPassword] = useState(true);

  React.useEffect(() => {
    if (selectedTournament?.defaultBudget) {
      setTeamBudget(selectedTournament.defaultBudget);
    }
  }, [selectedTournament?.id, selectedTournament?.defaultBudget]);

  React.useEffect(() => {
    if (teams.length > 0 && !teams.some((t) => t.id === studioTargetTeamId)) {
      setStudioTargetTeamId(teams[0].id);
    }
  }, [teams, studioTargetTeamId]);

  // Create Player Form (only Name is required; blank details are hidden on player cards)
  const [pName, setPName] = useState('');
  const [pIgn, setPIgn] = useState('');
  const [pRole, setPRole] = useState('');
  const [pTier, setPTier] = useState<PlayerTier>('');
  const [pDivision, setPDivision] = useState<number | null>(null);
  const [pRatingStr, setPRatingStr] = useState('');
  const [pBasePriceStr, setPBasePriceStr] = useState('');
  const [pAvatar, setPAvatar] = useState<PlayerAvatarKey>('one');
  const [pPhotoUrl, setPPhotoUrl] = useState('');
  const [pEmail, setPEmail] = useState('');
  const [pWhatsapp, setPWhatsapp] = useState('');
  const [pStats, setPStats] = useState('');
  const [playerDivisionFilter, setPlayerDivisionFilter] = useState<'all' | 'none' | number>('all');
  const [playerSearch, setPlayerSearch] = useState('');
  const [adminPlayerStatusFilter, setAdminPlayerStatusFilter] = useState<
    'all' | 'available' | 'sold' | 'unsold'
  >('all');
  const [teamSearch, setTeamSearch] = useState('');
  const [passwordTeamSearch, setPasswordTeamSearch] = useState('');

  const filteredAdminTeams = useMemo(() => {
    const q = teamSearch.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter((t) => {
      const sec = teamSecrets.find((s) => s.teamId === t.id);
      const hay = [
        t.name,
        t.shortCode,
        t.captainName,
        t.poolGroup ? `group ${t.poolGroup} pool ${t.poolGroup}` : '',
        sec?.captainEmail || '',
        sec?.captainWhatsapp || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [teams, teamSearch, teamSecrets]);

  const filteredPasswordTeams = useMemo(() => {
    const q = passwordTeamSearch.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter((t) => {
      const sec = teamSecrets.find((s) => s.teamId === t.id);
      const hay = [
        t.name,
        t.shortCode,
        t.captainName,
        t.poolGroup ? `group ${t.poolGroup} pool ${t.poolGroup}` : '',
        sec?.captainEmail || '',
        sec?.captainWhatsapp || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [teams, passwordTeamSearch, teamSecrets]);

  const filteredAdminPlayers = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    return [...players]
      .filter((p) => {
        if (playerDivisionFilter === 'none') {
          if (hasPlayerDivision(p.division)) return false;
        } else if (typeof playerDivisionFilter === 'number') {
          if (!hasPlayerDivision(p.division) || p.division !== playerDivisionFilter) {
            return false;
          }
        }
        if (adminPlayerStatusFilter !== 'all') {
          if (p.status !== adminPlayerStatusFilter) return false;
        }
        if (!q) return true;
        const profile = playerProfiles.find((pp) => pp.playerId === p.id);
        const hay = [
          p.name,
          p.ign || '',
          p.role || '',
          p.tier || '',
          hasPlayerDivision(p.division) ? `div ${p.division} division ${p.division}` : 'no division',
          p.soldToTeamName || '',
          profile?.whatsappNumber || '',
          profile?.playerEmail || '',
          p.statsSummary || '',
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const aDiv = hasPlayerDivision(a.division) ? a.division : 99;
        const bDiv = hasPlayerDivision(b.division) ? b.division : 99;
        if (aDiv !== bDiv) return aDiv - bDiv;
        return (b.rating ?? -1) - (a.rating ?? -1);
      });
  }, [players, playerSearch, playerDivisionFilter, adminPlayerStatusFilter, playerProfiles]);

  // Excel & Word Bulk Player Import State
  const [importParsing, setImportParsing] = useState(false);
  const [importPreview, setImportPreview] = useState<PlayerFileParseResult | null>(null);
  const [importError, setImportError] = useState('');

  // Inline Player Rating & Purse Edit
  const [editingRatingPlayerId, setEditingRatingPlayerId] = useState('');
  const [editingRatingValue, setEditingRatingValue] = useState('');
  const [editingPursePlayerId, setEditingPursePlayerId] = useState('');
  const [editingPurseValue, setEditingPurseValue] = useState('');
  const [confirmRemoveFromRosterId, setConfirmRemoveFromRosterId] = useState('');
  const [confirmResetAllRosters, setConfirmResetAllRosters] = useState(false);
  const [confirmResetTeamRosterId, setConfirmResetTeamRosterId] = useState('');

  // Player Contact, Division & Overall Growth Modal State
  const [growthModalPlayer, setGrowthModalPlayer] = useState<Player | null>(null);
  const [growthEmail, setGrowthEmail] = useState('');
  const [growthWhatsapp, setGrowthWhatsapp] = useState('');
  const [growthDivision, setGrowthDivision] = useState<number | null>(null);
  const [growthBasePriceStr, setGrowthBasePriceStr] = useState('');
  const [growthBaseRatingStr, setGrowthBaseRatingStr] = useState('0000');
  const [growthCurrRatingStr, setGrowthCurrRatingStr] = useState('');
  const [growthMatches, setGrowthMatches] = useState(0);
  const [growthWins, setGrowthWins] = useState(0);
  const [growthMvps, setGrowthMvps] = useState(0);
  const [growthFeedback, setGrowthFeedback] = useState('');

  // Full Edit Tournament Modal State
  const [editTrnModal, setEditTrnModal] = useState<Tournament | null>(null);
  const [editTrnName, setEditTrnName] = useState('');
  const [editTrnGame, setEditTrnGame] = useState('');
  const [editTrnSeason, setEditTrnSeason] = useState('');
  const [editTrnBudget, setEditTrnBudget] = useState(2500);
  const [editTrnRosterLimit, setEditTrnRosterLimit] = useState(6);
  const [editTrnTimer, setEditTrnTimer] = useState(20);
  const [editTrnPlayingLineup, setEditTrnPlayingLineup] = useState(5);
  const [editTrnSubLimit, setEditTrnSubLimit] = useState(1);
  const [editTrnVisibility, setEditTrnVisibility] = useState<TournamentVisibility>('public');
  const [editTrnStatus, setEditTrnStatus] = useState<TournamentStatus>('setup');

  // Edit Team Details + Confirm Delete State
  const [editTeamName, setEditTeamName] = useState('');
  const [editTeamCode, setEditTeamCode] = useState('');
  const [editTeamPurse, setEditTeamPurse] = useState(2500);
  const [editTeamRosterLimit, setEditTeamRosterLimit] = useState(6);
  const [confirmDeleteTeamId, setConfirmDeleteTeamId] = useState('');

  // Full Edit Player Details & Status/Team Assignment Modal State
  const [editPlayerModal, setEditPlayerModal] = useState<Player | null>(null);
  const [editPlrName, setEditPlrName] = useState('');
  const [editPlrIgn, setEditPlrIgn] = useState('');
  const [editPlrRole, setEditPlrRole] = useState('');
  const [editPlrTier, setEditPlrTier] = useState<PlayerTier>('');
  const [editPlrDivision, setEditPlrDivision] = useState<number | null>(null);
  const [editPlrBasePriceStr, setEditPlrBasePriceStr] = useState('');
  const [editPlrStats, setEditPlrStats] = useState('');
  const [editPlrStatus, setEditPlrStatus] = useState<'available' | 'unsold' | 'sold'>('available');
  const [editPlrTeamId, setEditPlrTeamId] = useState('');
  const [editPlrSoldPriceStr, setEditPlrSoldPriceStr] = useState('0');

  // Owner Web Reset Center Confirmation State
  const [confirmResetAction, setConfirmResetAction] = useState<string>('');
  const [factoryResetText, setFactoryResetText] = useState('');

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // clipboard blocked fallback
    }
  };

  const handleSeedDemo = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const {tournamentId, credentials} = await seedSampleTournament(adminEmail);
      onSelectTournament(tournamentId);
      setIssuedCredentials(credentials);
      setNotice({
        type: 'ok',
        text: 'Sample GEN Z eFootball Premier Cup created with 4 encrypted captain accounts and 8 players. Copy the one-time passwords below.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to seed sample tournament.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTournamentLogoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 256,
        maxHeight: 256,
        maxChars: 65_000,
      });
      setTLogoUrl(dataUrl);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not process tournament logo.',
      });
    }
  };

  const handleUpdateExistingTournamentLogo = async (
    tournamentId: string,
    tournamentName: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 256,
        maxHeight: 256,
        maxChars: 65_000,
      });
      await updateTournamentSettings(tournamentId, {logoUrl: dataUrl});
      setNotice({type: 'ok', text: `Updated logo for "${tournamentName}".`});
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update tournament logo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTournamentImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 640,
        maxHeight: 360,
        maxChars: 85_000,
      });
      setTImageUrl(dataUrl);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not process tournament image.',
      });
    }
  };

  const handleUpdateExistingTournamentImage = async (
    tournamentId: string,
    tournamentName: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setNotice(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 640,
        maxHeight: 360,
        maxChars: 85_000,
      });
      await updateTournamentSettings(tournamentId, {imageUrl: dataUrl});
      setNotice({type: 'ok', text: `Updated banner image for "${tournamentName}".`});
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update tournament image.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTeamLogoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 256,
        maxHeight: 256,
        maxChars: 65_000,
      });
      setTeamLogoUrl(dataUrl);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not process team logo.',
      });
    }
  };

  const handleCaptainPhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 256,
        maxHeight: 256,
        maxChars: 65_000,
      });
      setCaptainPhotoUrl(dataUrl);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not process captain photo.',
      });
    }
  };

  const handleUpdateExistingTeamLogo = async (
    team: Team,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 256,
        maxHeight: 256,
        maxChars: 65_000,
      });
      await updateTeamMedia(selectedTournament.id, team.id, {logoUrl: dataUrl});
      if (managingTeamId === team.id) setEditTeamLogoUrl(dataUrl);
      setNotice({type: 'ok', text: `Updated team logo for ${team.name}.`});
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update team logo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateExistingCaptainPhoto = async (
    team: Team,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 256,
        maxHeight: 256,
        maxChars: 65_000,
      });
      await updateTeamMedia(selectedTournament.id, team.id, {captainPhotoUrl: dataUrl});
      if (managingTeamId === team.id) setEditCaptainPhotoUrl(dataUrl);
      setNotice({type: 'ok', text: `Updated captain image for ${team.captainName} (${team.name}).`});
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update captain image.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTeamMediaUrls = async (
    team: Team,
    patch: {logoUrl?: string; captainPhotoUrl?: string},
    label: string,
  ) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      await updateTeamMedia(selectedTournament.id, team.id, patch);
      if (patch.logoUrl !== undefined && managingTeamId === team.id) {
        setEditTeamLogoUrl(patch.logoUrl);
      }
      if (patch.captainPhotoUrl !== undefined && managingTeamId === team.id) {
        setEditCaptainPhotoUrl(patch.captainPhotoUrl);
      }
      setNotice({type: 'ok', text: label});
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save team image.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePlayerPhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNotice(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 360,
        maxHeight: 480,
        maxChars: 85_000,
      });
      setPPhotoUrl(dataUrl);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not process player photo.',
      });
    }
  };

  const handleUpdateExistingPlayerPhoto = async (
    player: Player,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 360,
        maxHeight: 480,
        maxChars: 85_000,
      });
      await updatePlayerDetails(selectedTournament.id, player.id, {photoUrl: dataUrl});
      setNotice({type: 'ok', text: `Updated photo for ${player.name}.`});
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update player photo.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveInlineRating = async (player: Player) => {
    if (!selectedTournament) return;
    const nextRating = parseOptionalRatingInput(editingRatingValue);
    setBusy(true);
    setNotice(null);
    try {
      await updatePlayerDetails(selectedTournament.id, player.id, {rating: nextRating});
      setEditingRatingPlayerId('');
      setEditingRatingValue('');
      setNotice({
        type: 'ok',
        text: hasPlayerRating(nextRating)
          ? `Updated ${player.name} rating to ${formatRating(nextRating)}.`
          : `Cleared rating for ${player.name} (hidden on player card).`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update player rating.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tName.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const id = await createTournament({
        name: tName,
        gameTitle: tGame,
        season: tSeason,
        defaultBudget: Number(tBudget),
        rosterLimit: Number(tRosterLimit),
        pickTimerSeconds: Number(tTimer),
        playingLineupCount: Number(tPlayingLineup),
        subLimitCount: Number(tSubLimit),
        logoUrl: tLogoUrl,
        imageUrl: tImageUrl,
      });
      onSelectTournament(id);
      setTName('');
      setTLogoUrl('');
      setTImageUrl('');
      setNotice({type: 'ok', text: `Tournament "${tName}" created successfully.`});
      setSubTab('teams');
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not create tournament.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTournamentRosterLimit = async (trn: Tournament, rawValue: string) => {
    const parsed = Number.parseInt(rawValue.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 50) {
      setNotice({
        type: 'err',
        text: 'Max players per team must be a number between 1 and 50.',
      });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const res = await updateTournamentRosterLimit(trn.id, parsed);
      setRosterLimitDrafts((prev) => ({
        ...prev,
        [trn.id]: String(res.rosterLimit),
      }));
      setNotice({
        type: 'ok',
        text: `Updated "${trn.name}" max players to ${res.rosterLimit} per team across ${res.updatedTeamsCount} ${res.updatedTeamsCount === 1 ? 'team' : 'teams'}.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update tournament max players.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTournament) return;
    const trimmedPass = generatedPassDraft.trim();
    if (trimmedPass.length < 4 || trimmedPass.length > 64) {
      setNotice({
        type: 'err',
        text: 'Captain password must be between 4 and 64 characters.',
      });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const {generatedPassword} = await createTeamWithCaptain({
        tournamentId: selectedTournament.id,
        name: teamName,
        shortCode: teamCode || teamName.slice(0, 3).toUpperCase(),
        accentColor: teamAccent,
        logoUrl: teamLogoUrl,
        captainName,
        captainPhotoUrl,
        captainEmail,
        captainWhatsapp,
        budgetTotal: Number(teamBudget || selectedTournament.defaultBudget),
        rosterLimit: selectedTournament.rosterLimit,
        customPassword: trimmedPass,
        passwordMode: createPassMode,
      });

      setIssuedCredentials((prev) => [
        {
          teamName,
          captainName,
          captainEmail: captainEmail.trim().toLowerCase(),
          password: generatedPassword,
        },
        ...prev,
      ]);
      setTeamName('');
      setTeamCode('');
      setTeamLogoUrl('');
      setCaptainName('');
      setCaptainPhotoUrl('');
      setCaptainEmail('');
      setCaptainWhatsapp('');
      setGeneratedPassDraft(createPassMode === 'auto' ? generateAdminTeamPassword() : '');
      setNotice({
        type: 'ok',
        text: `Team added with ${
          createPassMode === 'manual' ? 'Super Admin manual password' : 'auto-generated password'
        } (PBKDF2-SHA256 hash + AES-256-GCM vault). Copy or send via WhatsApp below.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to create team.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCaptainWhatsapp = async (team: Team) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      await updateCaptainContact(selectedTournament.id, team.id, editingCaptainWhatsapp);
      setEditingCaptainTeamId('');
      setEditingCaptainWhatsapp('');
      setNotice({
        type: 'ok',
        text: `Updated WhatsApp contact for ${team.captainName} (${team.name}).`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update captain WhatsApp number.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleApplyTeamPassword = async (
    team: Team,
    customPassword?: string,
    revokeActiveSession = true,
  ) => {
    if (!selectedTournament) return;
    const trimmed = customPassword?.trim() || '';
    if (customPassword !== undefined && (trimmed.length < 4 || trimmed.length > 64)) {
      setNotice({
        type: 'err',
        text: 'Manual password must be between 4 and 64 characters.',
      });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      const newPassword = await rotateTeamPassword(
        selectedTournament.id,
        team.id,
        team.name,
        trimmed || undefined,
        revokeActiveSession,
      );
      const sec = teamSecrets.find((s) => s.teamId === team.id);
      setIssuedCredentials((prev) => [
        {
          teamName: team.name,
          captainName: team.captainName,
          captainEmail: sec?.captainEmail || 'assigned-captain',
          password: newPassword,
        },
        ...prev,
      ]);
      setTeamManualPassDraft('');
      setNotice({
        type: 'ok',
        text: `${
          trimmed ? 'Manual password applied' : 'Auto-generated password updated'
        } for ${team.name}${
          revokeActiveSession ? ' (captain session reset — re-login required).' : '.'
        } Copy or share it below.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update team password.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePasswordLock = async (team: Team, nextLocked: boolean) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      await setTeamPasswordLock(selectedTournament.id, team.id, nextLocked);
      setNotice({
        type: 'ok',
        text: nextLocked
          ? `Locked password access for ${team.name}. Captain login & bidding desk are now blocked until unlocked.`
          : `Unlocked password access for ${team.name}. Captain can now sign in with their Super Admin password.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update password lock state.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeCaptainSession = async (team: Team) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      await revokeCaptainSession(selectedTournament.id, team.id);
      setNotice({
        type: 'ok',
        text: `Revoked active OTP session for ${team.name}. Captain must re-enter Super Admin password and Email OTP.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not revoke captain session.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCaptainAssignment = async (team: Team) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      await updateCaptainAssignment(selectedTournament.id, team.id, {
        captainName: editCaptName,
        captainEmail: editCaptEmail,
        captainWhatsapp: editCaptWa,
        resetSession: true,
      });
      setManagingTeamId('');
      setNotice({
        type: 'ok',
        text: `Updated captain assignment for ${team.name} (${editCaptEmail.trim().toLowerCase()}).`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update captain details.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateTeamAccentColor = async (team: Team, hex: string) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      await updateTeamAccentColor(selectedTournament.id, team.id, hex);
      setNotice({
        type: 'ok',
        text: `Updated accent color for ${team.name} to ${hex}.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update team accent color.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleBulkLockPasswords = async (locked: boolean) => {
    if (!selectedTournament || teams.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      await Promise.all(
        teams.map((t) => setTeamPasswordLock(selectedTournament.id, t.id, locked)),
      );
      setNotice({
        type: 'ok',
        text: locked
          ? `Locked passwords for all ${teams.length} teams in ${selectedTournament.name}.`
          : `Unlocked passwords for all ${teams.length} teams in ${selectedTournament.name}.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bulk lock update failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleBulkRotatePasswords = async () => {
    if (!selectedTournament || teams.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const created: SeededCredential[] = [];
      for (const t of teams) {
        const pw = await rotateTeamPassword(selectedTournament.id, t.id, t.name, undefined, true);
        const sec = teamSecrets.find((s) => s.teamId === t.id);
        created.push({
          teamName: t.name,
          captainName: t.captainName,
          captainEmail: sec?.captainEmail || 'assigned-captain',
          password: pw,
        });
      }
      setIssuedCredentials((prev) => [...created, ...prev]);
      setNotice({
        type: 'ok',
        text: `Generated fresh passwords and reset active sessions for all ${teams.length} teams.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bulk password rotation failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const openTeamManager = (team: Team, sec?: TeamSecret) => {
    if (managingTeamId === team.id) {
      setManagingTeamId('');
      setConfirmDeleteTeamId('');
      return;
    }
    setManagingTeamId(team.id);
    setConfirmDeleteTeamId('');
    setTeamManualPassDraft('');
    setTeamForceRelogin(true);
    setEditCaptName(team.captainName);
    setEditCaptEmail(sec?.captainEmail || '');
    setEditCaptWa(sec?.captainWhatsapp || '');
    setEditTeamLogoUrl(team.logoUrl || '');
    setEditCaptainPhotoUrl(team.captainPhotoUrl || '');
    setEditTeamName(team.name);
    setEditTeamCode(team.shortCode);
    setEditTeamPurse(team.budgetTotal);
    setEditTeamRosterLimit(team.rosterLimit);
  };

  const handleSaveTeamDetails = async (team: Team) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      await updateTeamDetails(selectedTournament.id, team.id, {
        name: editTeamName,
        shortCode: editTeamCode,
        budgetTotal: Number(editTeamPurse),
        rosterLimit: Number(editTeamRosterLimit),
      });
      setNotice({
        type: 'ok',
        text: `Updated team "${editTeamName.trim()}" (${editTeamCode.trim().toUpperCase()}) purse & roster limit.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update team details.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTeam = async (team: Team) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      await deleteTeam(selectedTournament.id, team.id, selectedTournament.name);
      setManagingTeamId('');
      setConfirmDeleteTeamId('');
      setNotice({
        type: 'ok',
        text: `Removed team "${team.name}" (drafted players released back to pool) and archived to the 10-day Recycle Bin.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not delete team.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      const parsedBase =
        pBasePriceStr.trim() !== '' && Number.isFinite(Number(pBasePriceStr))
          ? Math.max(0, Math.round(Number(pBasePriceStr)))
          : 0;
      const parsedRating = parseOptionalRatingInput(pRatingStr);

      await createPlayer({
        tournamentId: selectedTournament.id,
        name: pName,
        ign: pIgn,
        role: pRole,
        tier: pTier,
        division: pDivision,
        rating: parsedRating,
        basePrice: parsedBase,
        avatarKey: pAvatar,
        photoUrl: pPhotoUrl,
        playerEmail: pEmail,
        whatsappNumber: pWhatsapp,
        statsSummary: pStats,
      });
      const divLabel = hasPlayerDivision(pDivision) ? ` (Division ${pDivision})` : '';
      setPName('');
      setPIgn('');
      setPRole('');
      setPTier('');
      setPDivision(null);
      setPRatingStr('');
      setPBasePriceStr('');
      setPPhotoUrl('');
      setPEmail('');
      setPWhatsapp('');
      setPStats('');
      setNotice({
        type: 'ok',
        text: `Player added${divLabel} under ${selectedTournament.name}. Any blank fields are automatically hidden on player cards.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to add player.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleImportFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError('');
    setImportPreview(null);
    setImportParsing(true);
    try {
      const parsed = await parsePlayersFromFile(file);
      if (parsed.players.length === 0) {
        setImportError(
          parsed.warnings[0] ||
            'No player rows could be detected in this file. Make sure there is a Name or IGN column or list.',
        );
      } else {
        setImportPreview(parsed);
      }
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Could not read the uploaded Excel or Word file.',
      );
    } finally {
      setImportParsing(false);
    }
  };

  const handleConfirmBulkImport = async () => {
    if (!selectedTournament || !importPreview || importPreview.players.length === 0) return;
    setBusy(true);
    setNotice(null);
    setImportError('');
    try {
      const inputs = toCreatePlayerInputs(selectedTournament.id, importPreview.players);
      const count = await bulkCreatePlayers(selectedTournament.id, inputs);
      const sourceFile = importPreview.fileName;
      setImportPreview(null);
      setNotice({
        type: 'ok',
        text: `Imported ${count} ${count === 1 ? 'player' : 'players'} from "${sourceFile}" into ${selectedTournament.name}.`,
      });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import players.');
    } finally {
      setBusy(false);
    }
  };

  const openPlayerGrowthModal = (player: Player) => {
    const existing = playerProfiles.find((pp) => pp.playerId === player.id);
    setGrowthModalPlayer(player);
    setGrowthEmail(existing?.playerEmail || '');
    setGrowthWhatsapp(existing?.whatsappNumber || '');
    const initialDiv = hasPlayerDivision(player.division) ? player.division : null;
    setGrowthDivision(initialDiv);
    setGrowthBasePriceStr(
      player.basePrice > 0
        ? String(player.basePrice)
        : hasPlayerDivision(initialDiv)
          ? String(getDivisionDefaultBasePrice(initialDiv))
          : '',
    );
    setGrowthBaseRatingStr(
      formatRating(existing?.baseRating ?? (hasPlayerRating(player.rating) ? player.rating : 0)),
    );
    setGrowthCurrRatingStr(hasPlayerRating(player.rating) ? formatRating(player.rating) : '');
    setGrowthMatches(existing?.matchesPlayed ?? 0);
    setGrowthWins(existing?.wins ?? 0);
    setGrowthMvps(existing?.mvpAwards ?? 0);
    setGrowthFeedback(existing?.coachFeedback || '');
  };

  const handleSavePlayerGrowth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTournament || !growthModalPlayer) return;
    setBusy(true);
    setNotice(null);
    try {
      const parsedBasePrice =
        growthBasePriceStr.trim() !== '' && Number.isFinite(Number(growthBasePriceStr))
          ? Math.max(0, Math.round(Number(growthBasePriceStr)))
          : getDivisionDefaultBasePrice(growthDivision);

      await upsertPlayerProfile(selectedTournament.id, growthModalPlayer.id, {
        playerEmail: growthEmail,
        whatsappNumber: growthWhatsapp,
        division: growthDivision,
        basePrice: parsedBasePrice,
        baseRating: parseRatingInput(growthBaseRatingStr),
        currentRating: parseOptionalRatingInput(growthCurrRatingStr),
        matchesPlayed: Number(growthMatches),
        wins: Number(growthWins),
        mvpAwards: Number(growthMvps),
        coachFeedback: growthFeedback,
      });
      setNotice({
        type: 'ok',
        text: `Saved ${hasPlayerDivision(growthDivision) ? `Division ${growthDivision}` : 'Unassigned Division'} (${parsedBasePrice} vc base), WhatsApp/Gmail contact, and overall growth metrics for ${growthModalPlayer.name}.`,
      });
      setGrowthModalPlayer(null);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update player details and growth data.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRecalculateBasePrices = async () => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await recalculateTournamentBasePricesByDivision(selectedTournament.id);
      setNotice({
        type: 'ok',
        text:
          updated > 0
            ? `Auto-calculated division base values (Div 1: 200 vc · Div 2–3: 100 vc · Div 4+: 50 vc) for ${updated} ${updated === 1 ? 'player' : 'players'}.`
            : 'All queued & unsold players with divisions already match the division base value rule.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not recalculate player base values.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLaunchPlayer = async (player: Player) => {
    if (!selectedTournament) return;
    setBusy(true);
    try {
      await putPlayerOnBlock(selectedTournament, player, selectedTournament.activePlayerId);
      onSwitchToAuction();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not put player on auction block.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRequeueUnsoldPlayer = async (player: Player) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      await reopenUnsoldPlayer(selectedTournament.id, player);
      setNotice({
        type: 'ok',
        text: `${player.name}${player.ign ? ` (${player.ign})` : ''} moved from Unsold back to Available bidding queue.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not re-queue unsold player.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRequeueAllUnsold = async () => {
    if (!selectedTournament) return;
    const unsoldList = players.filter((p) => p.status === 'unsold');
    if (unsoldList.length === 0) return;
    setBusy(true);
    setNotice(null);
    try {
      const count = await reopenAllUnsoldPlayers(selectedTournament.id, unsoldList);
      setNotice({
        type: 'ok',
        text: `Re-queued ${count} unsold ${count === 1 ? 'player' : 'players'} for bidding again.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not re-queue unsold players.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPrimarySuperAdmin) return;
    const normalized = newAdminEmail.trim().toLowerCase();
    if (normalized === SUPER_ADMIN_EMAIL) {
      setNotice({type: 'err', text: 'This email is already the Primary Super Admin.'});
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await addDelegatedAdmin({
        email: normalized,
        displayName: newAdminName,
        role: newAdminRole,
      });
      setNewAdminName('');
      setNewAdminEmail('');
      setNotice({
        type: 'ok',
        text: `Added ${normalized} with full Admin control. They can sign in with Google right away.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not add admin.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAdmin = async (rec: AdminRecord) => {
    if (!isPrimarySuperAdmin) return;
    setBusy(true);
    setNotice(null);
    try {
      const nextStatus = rec.status === 'active' ? 'suspended' : 'active';
      await toggleDelegatedAdminStatus(rec.email, nextStatus);
      setNotice({
        type: 'ok',
        text: `${rec.displayName} (${rec.email}) is now ${nextStatus}.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update admin status.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveAdmin = async (rec: AdminRecord) => {
    if (!isPrimarySuperAdmin) return;
    setBusy(true);
    setNotice(null);
    try {
      await removeDelegatedAdmin(rec.email);
      setNotice({
        type: 'ok',
        text: `Removed admin privileges for ${rec.email} and archived to the 10-day Recycle Bin (Main Super Admin only).`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not remove admin.',
      });
    } finally {
      setBusy(false);
    }
  };

  const openEditTournamentModal = (trn: Tournament) => {
    const defaultPlay = trn.playingLineupCount ?? Math.min(11, trn.rosterLimit);
    const defaultSubs = trn.subLimitCount ?? Math.max(0, trn.rosterLimit - defaultPlay);
    setEditTrnModal(trn);
    setEditTrnName(trn.name);
    setEditTrnGame(trn.gameTitle);
    setEditTrnSeason(trn.season);
    setEditTrnBudget(trn.defaultBudget);
    setEditTrnRosterLimit(trn.rosterLimit);
    setEditTrnTimer(trn.pickTimerSeconds);
    setEditTrnPlayingLineup(defaultPlay);
    setEditTrnSubLimit(defaultSubs);
    setEditTrnVisibility(trn.visibility || 'public');
    setEditTrnStatus(trn.status);
  };

  const handleSaveEditTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTrnModal) return;
    setBusy(true);
    setNotice(null);
    try {
      await updateTournamentSettings(editTrnModal.id, {
        name: editTrnName,
        gameTitle: editTrnGame,
        season: editTrnSeason,
        defaultBudget: Number(editTrnBudget),
        pickTimerSeconds: Number(editTrnTimer),
        playingLineupCount: Number(editTrnPlayingLineup),
        subLimitCount: Number(editTrnSubLimit),
        visibility: editTrnVisibility,
        status: editTrnStatus,
      });
      if (Number(editTrnRosterLimit) !== editTrnModal.rosterLimit) {
        await updateTournamentRosterLimit(editTrnModal.id, Number(editTrnRosterLimit));
      }
      setEditTrnModal(null);
      setNotice({
        type: 'ok',
        text: `Updated tournament "${editTrnName.trim()}".`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update tournament settings.',
      });
    } finally {
      setBusy(false);
    }
  };

  const openEditPlayerModal = (plr: Player) => {
    setEditPlayerModal(plr);
    setEditPlrName(plr.name);
    setEditPlrIgn(plr.ign || '');
    setEditPlrRole(plr.role || '');
    setEditPlrTier(plr.tier || '');
    setEditPlrDivision(hasPlayerDivision(plr.division) ? plr.division : null);
    setEditPlrBasePriceStr(String(plr.basePrice || 0));
    setEditPlrStats(plr.statsSummary || '');
    setEditPlrStatus(plr.status === 'live' ? 'available' : plr.status);
    setEditPlrTeamId(plr.soldToTeamId || teams[0]?.id || '');
    setEditPlrSoldPriceStr(String(plr.soldPrice || plr.basePrice || 0));
  };

  const handleSaveEditPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTournament || !editPlayerModal) return;
    setBusy(true);
    setNotice(null);
    try {
      const parsedBase =
        editPlrBasePriceStr.trim() !== '' && Number.isFinite(Number(editPlrBasePriceStr))
          ? Math.max(0, Math.round(Number(editPlrBasePriceStr)))
          : getDivisionDefaultBasePrice(editPlrDivision);

      await updatePlayerDetails(selectedTournament.id, editPlayerModal.id, {
        name: editPlrName,
        ign: editPlrIgn,
        role: editPlrRole,
        tier: editPlrTier,
        division: editPlrDivision,
        basePrice: parsedBase,
        statsSummary: editPlrStats,
      });

      const currentStatusForEdit = editPlayerModal.status;
      const statusChanged =
        editPlrStatus !== currentStatusForEdit ||
        (editPlrStatus === 'sold' &&
          (editPlrTeamId !== editPlayerModal.soldToTeamId ||
            Number(editPlrSoldPriceStr) !== editPlayerModal.soldPrice));

      if (statusChanged) {
        await reassignOrReleasePlayer(selectedTournament.id, editPlayerModal.id, {
          status: editPlrStatus,
          soldToTeamId: editPlrStatus === 'sold' ? editPlrTeamId : '',
          soldPrice: editPlrStatus === 'sold' ? Math.max(0, Math.round(Number(editPlrSoldPriceStr) || 0)) : 0,
        });
      }

      setEditPlayerModal(null);
      setNotice({
        type: 'ok',
        text: `Updated player "${editPlrName.trim()}" and synced team purses.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update player.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelSoldPlayerAndRebid = async (plr: Player) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await cancelSoldBidAndRebidPlayer(selectedTournament.id, plr.id, true);
      setNotice({
        type: 'ok',
        text:
          res.refundedAmount > 0 && res.refundedTeamName
            ? `Cancelled winning bid for ${res.playerName} (${res.refundedAmount.toLocaleString()} vc refunded to ${res.refundedTeamName}). Live Stage opened for re-bidding.`
            : `${res.playerName} returned to the Live Stage for re-bidding.`,
      });
      onSwitchToAuction();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not cancel winning bid.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveInlinePlayerPurse = async (plr: Player) => {
    if (!selectedTournament) return;
    const parsedPurse = Math.max(0, Math.round(Number(editingPurseValue) || 0));
    setBusy(true);
    setNotice(null);
    try {
      const res = await updatePlayerPurse(selectedTournament.id, plr.id, parsedPurse);
      setEditingPursePlayerId('');
      setNotice({
        type: 'ok',
        text:
          res.mode === 'sold'
            ? `Updated ${res.playerName} buying purse to ${res.newPurse.toLocaleString()} vc (${res.teamName} remaining purse synced).`
            : `Updated ${res.playerName} base purse to ${res.newPurse.toLocaleString()} vc.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update player purse.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemovePlayerFromRosterToUnsold = async (plr: Player) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await removePlayerFromRosterToUnsold(selectedTournament.id, plr.id);
      setConfirmRemoveFromRosterId('');
      setNotice({
        type: 'ok',
        text:
          res.refundedAmount > 0 && res.teamName
            ? `Removed ${res.playerName} from ${res.teamName} roster -> moved back to Unsold & refunded ${res.refundedAmount.toLocaleString()} vc.`
            : `Moved ${res.playerName} back to Unsold.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not remove player from roster.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResetTeamRoster = async (team: Team) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await resetTeamRoster(selectedTournament.id, team.id);
      setConfirmResetTeamRosterId('');
      setNotice({
        type: 'ok',
        text: `Reset ${res.teamName} roster: ${res.releasedCount} player(s) moved to Unsold & ${res.refundedAmount.toLocaleString()} vc refunded to team purse.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not reset team roster.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResetAllRosters = async () => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await resetAllTournamentRosters(selectedTournament.id);
      setConfirmResetAllRosters(false);
      setNotice({
        type: 'ok',
        text: `Reset all team rosters in "${selectedTournament.name}": ${res.releasedCount} player(s) moved to Unsold & ${res.refundedTotal.toLocaleString()} vc refunded.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not reset tournament rosters.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTournament = async (trn: Tournament) => {
    setBusy(true);
    setNotice(null);
    try {
      await deleteTournament(trn.id);
      setNotice({
        type: 'ok',
        text: `Moved tournament "${trn.name}" and its data to the 10-day Recycle Bin (Main Super Admin only).`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not delete tournament.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePlayer = async (plr: Player) => {
    if (!selectedTournament) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await deletePlayer(selectedTournament.id, plr.id, selectedTournament.name);
      setNotice({
        type: 'ok',
        text:
          res.refundedAmount > 0 && res.refundedTeamName
            ? `Removed player "${plr.name}", refunded ${res.refundedAmount.toLocaleString()} vc back to ${res.refundedTeamName}, and archived to Recycle Bin.`
            : `Moved player "${plr.name}" to the 10-day Recycle Bin.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not delete player.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRunOwnerResetAction = async (actionKey: string) => {
    if (!isPrimarySuperAdmin) return;
    setBusy(true);
    setNotice(null);
    try {
      if (actionKey === 'live-block' && selectedTournament) {
        await resetLiveAuctionBlock(selectedTournament.id);
        setNotice({type: 'ok', text: `Reset Live Auction Block for "${selectedTournament.name}".`});
      } else if (actionKey === 'bids-ledger' && selectedTournament) {
        const count = await clearTournamentBids(selectedTournament.id);
        setNotice({type: 'ok', text: `Cleared ${count} live bid events from "${selectedTournament.name}".`});
      } else if (actionKey === 'draft-history' && selectedTournament) {
        const count = await clearDraftHistory(selectedTournament.id);
        setNotice({type: 'ok', text: `Cleared ${count} draft history records from "${selectedTournament.name}".`});
      } else if (actionKey === 'reset-all-rosters' && selectedTournament) {
        const res = await resetAllTournamentRosters(selectedTournament.id);
        setNotice({
          type: 'ok',
          text: `Reset all team rosters for "${selectedTournament.name}": ${res.releasedCount} player(s) moved to Unsold & ${res.refundedTotal.toLocaleString()} vc refunded.`,
        });
      } else if (actionKey === 'full-auction' && selectedTournament) {
        await resetTournamentAuction(selectedTournament.id);
        setNotice({
          type: 'ok',
          text: `Reset entire auction for "${selectedTournament.name}": purses restored, players set to Available, bids & draft history cleared.`,
        });
      } else if (actionKey === 'standings' && selectedTournament) {
        const count = await resetTournamentStandings(selectedTournament.id);
        setNotice({type: 'ok', text: `Reset standings & points table to zero across ${count} teams.`});
      } else if (actionKey === 'player-stats' && selectedTournament) {
        const count = await resetTournamentPlayerStats(selectedTournament.id);
        setNotice({type: 'ok', text: `Reset match goals/assists/MVP stats across ${count} players.`});
      } else if (actionKey === 'fixtures' && selectedTournament) {
        const count = await clearAllTournamentFixtures(selectedTournament.id);
        setNotice({type: 'ok', text: `Deleted ${count} league & knockout fixtures from "${selectedTournament.name}".`});
      } else if (actionKey === 'chat' && selectedTournament) {
        const count = await resetTournamentChatRoom(selectedTournament.id);
        setNotice({type: 'ok', text: `Cleared ${count} live chat messages.`});
      } else if (actionKey === 'voice' && selectedTournament) {
        await clearTournamentVoiceRoom(selectedTournament.id);
        setNotice({type: 'ok', text: `Cleared all voice call peers and signaling records.`});
      } else if (actionKey === 'trn-music' && selectedTournament) {
        const count = await resetTournamentMusicPlaylist(selectedTournament.id);
        setNotice({type: 'ok', text: `Cleared ${count} tournament music tracks.`});
      } else if (actionKey === 'wipe-tournament' && selectedTournament) {
        await wipeTournamentAllData(selectedTournament.id);
        setNotice({
          type: 'ok',
          text: `Wiped all teams, players, bids, fixtures, chat, voice & music inside "${selectedTournament.name}".`,
        });
      } else if (actionKey === 'delete-tournament' && selectedTournament) {
        const trnName = selectedTournament.name;
        await deleteTournament(selectedTournament.id);
        setNotice({
          type: 'ok',
          text: `Archived & deleted tournament "${trnName}" and all its subcollections.`,
        });
      } else if (actionKey === 'apk-config') {
        await resetAppDistributionConfig();
        setApkUrl('');
        setApkVersion('1.0.0');
        setApkSha256('');
        setNotice({type: 'ok', text: `Reset Android APK distribution configuration.`});
      } else if (actionKey === 'global-music') {
        const count = await resetGlobalMusicConfig();
        setNotice({type: 'ok', text: `Cleared ${count} global web music tracks & player config.`});
      } else if (actionKey === 'remove-admins') {
        const count = await removeAllDelegatedAdmins();
        setNotice({type: 'ok', text: `Removed ${count} delegated co-admin accounts.`});
      } else if (actionKey === 'empty-recycle') {
        const count = await emptyRecycleBin(recycleBinItems);
        setNotice({type: 'ok', text: `Permanently emptied ${count} items from Recycle Bin.`});
      } else if (actionKey === 'factory-reset') {
        if (factoryResetText.trim().toUpperCase() !== 'RESET WEB') {
          setNotice({type: 'err', text: 'Type RESET WEB exactly to confirm factory reset.'});
          return;
        }
        await factoryResetEntireWeb(tournaments, recycleBinItems);
        try {
          const keysToRemove: string[] = [];
          for (let i = 0; i < window.localStorage.length; i++) {
            const k = window.localStorage.key(i);
            if (k && k.startsWith('genz_')) keysToRemove.push(k);
          }
          for (const k of keysToRemove) window.localStorage.removeItem(k);
        } catch {
          // ignore localStorage access failures
        }
        onSelectTournament('');
        setFactoryResetText('');
        setNotice({
          type: 'ok',
          text: 'Factory Reset completed. All tournaments, teams, players, chat, voice, music, co-admins, and recycle bin items were wiped.',
        });
      }
      setConfirmResetAction('');
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Reset operation failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveApkDistribution = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await saveAppDistributionConfig({
        apkDownloadUrl: apkUrl,
        apkVersion,
        releaseNotes: apkNotes,
        packageId: 'com.generationzesports.auction',
        sha256Fingerprint: apkSha256,
      });
      setNotice({
        type: 'ok',
        text: apkUrl.trim()
          ? `Signed Android APK v${apkVersion} published. Every device can now download it directly from Download App / APK.`
          : 'APK distribution settings updated.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save APK release config.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Row & Segmented Admin Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-wide text-white">
            Super Admin Command Center
          </h1>
          <p className="text-xs text-zinc-400">
            Manage tournaments, captain encrypted credentials, player base prices, and live stage
            controls
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#121216] border border-zinc-800 rounded-lg">
            {(
              [
                ['tournaments', 'Tournaments'],
                ['teams', `Teams & Captains (${teams.length})`],
                ['players', `Players (${players.length})`],
                ['passwords', 'Passwords'],
                ['admins', `Admins (${admins.length + 1})`],
                ['apk', 'App & APK'],
                ...(isPrimarySuperAdmin
                  ? ([
                      ['recycle-bin', `Recycle Bin (${recycleBinItems.length})`],
                      ['owner-reset', 'Owner Reset'],
                    ] as const)
                  : []),
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSubTab(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  subTab === key
                    ? 'bg-[#E11D2E] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSeedDemo()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <Trophy className="w-3.5 h-3.5 text-[#E11D2E]" />
            Load Sample GEN Z Cup
          </button>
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

      {/* Recently Issued & Permanently Saved Captain Passwords Drawer */}
      {issuedCredentials.length > 0 && (
        <div className="rounded-xl bg-[#121216] border border-amber-500/40 p-5 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-amber-300">
              <KeyRound className="w-4 h-4" />
              <h2 className="text-sm font-semibold">
                Recently Set Captain Passwords (Saved Permanently Until Changed by Admins)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setIssuedCredentials([])}
              className="text-xs text-zinc-400 hover:text-white"
            >
              Dismiss
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {issuedCredentials.map((cred, idx) => {
              const matchedSec = teamSecrets.find(
                (s) => s.captainEmail.toLowerCase() === cred.captainEmail.toLowerCase(),
              );
              const shareText = encodeURIComponent(
                `GENERATION Z ESPORTS AUCTION\nTeam: ${cred.teamName}\nCaptain Gmail: ${cred.captainEmail}\nPassword: ${cred.password}`,
              );
              const waBase = buildWhatsAppUrl(matchedSec?.captainWhatsapp);
              const waHref = waBase ? `${waBase}?text=${shareText}` : null;

              return (
                <div
                  key={`${cred.captainEmail}-${idx}`}
                  className="flex items-center justify-between gap-3 bg-[#09090B] border border-zinc-800 rounded-lg px-3.5 py-2.5"
                >
                  <div className="min-w-0 text-xs">
                    <div className="font-semibold text-white break-words leading-snug">
                      {cred.teamName} · {cred.captainName}
                    </div>
                    <div className="font-mono text-zinc-400 break-all">{cred.captainEmail}</div>
                    <div className="font-mono text-sm font-bold text-[#E11D2E] mt-0.5">
                      {cred.password}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 rounded-md"
                        title="Send credentials via WhatsApp"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Send
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => void copyText(cred.password, `${cred.captainEmail}-${idx}`)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-md"
                    >
                      {copiedKey === `${cred.captainEmail}-${idx}` ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 1: TOURNAMENTS */}
      {subTab === 'tournaments' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateTournament}
            className="lg:col-span-5 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2 border-b border-zinc-800 pb-3">
              <Plus className="w-4 h-4 text-[#E11D2E]" />
              <h2 className="font-display text-lg font-semibold text-white">Add Tournament</h2>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Tournament Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={tName}
                  onChange={(e) => setTName(e.target.value)}
                  placeholder="GEN Z Champions League S2"
                  className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Game Title</label>
                  <input
                    type="text"
                    required
                    value={tGame}
                    onChange={(e) => setTGame(e.target.value)}
                    placeholder="eFootball / BGMI / Valorant"
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Season</label>
                  <input
                    type="text"
                    required
                    value={tSeason}
                    onChange={(e) => setTSeason(e.target.value)}
                    placeholder="Season 2026"
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Team Budget</label>
                  <input
                    type="number"
                    min={100}
                    max={10000000}
                    step={50}
                    required
                    value={tBudget}
                    onChange={(e) => setTBudget(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Roster Limit</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={tRosterLimit}
                    onChange={(e) => setTRosterLimit(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Pick Timer (s)</label>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    required
                    value={tTimer}
                    onChange={(e) => setTTimer(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Playing Lineup (Match Starters)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={tPlayingLineup}
                    onChange={(e) => setTPlayingLineup(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Substitutes Allowed (Subs)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    required
                    value={tSubLimit}
                    onChange={(e) => setTSubLimit(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                  />
                </div>
              </div>

              {/* Tournament Logo Upload / HTTPS URL */}
              <div className="space-y-2 pt-1">
                <label className="block text-xs text-zinc-400">
                  Tournament Logo (Square Crest / Emblem)
                </label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                    <ImagePlus className="w-3.5 h-3.5 text-[#E11D2E]" />
                    Add Tournament Logo
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleTournamentLogoSelect(e)}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="url"
                    value={tLogoUrl.startsWith('data:') ? '' : tLogoUrl}
                    onChange={(e) => setTLogoUrl(e.target.value)}
                    placeholder="Or paste https:// logo URL"
                    className="flex-1 min-w-0 px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                  />
                </div>
                {tLogoUrl && (
                  <div className="flex items-center gap-3 p-2 rounded-lg bg-[#09090B] border border-zinc-800">
                    <img
                      src={tLogoUrl}
                      alt="Tournament logo preview"
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-lg object-cover border border-zinc-700 shrink-0"
                    />
                    <div className="text-xs text-zinc-300 flex-1">Tournament logo ready</div>
                    <button
                      type="button"
                      onClick={() => setTLogoUrl('')}
                      aria-label="Remove tournament logo"
                      className="p-1 text-zinc-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Tournament Image Upload / HTTPS URL */}
              <div className="space-y-2">
                <label className="block text-xs text-zinc-400">
                  Tournament Banner Image (Optional Stage Backdrop)
                </label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5 text-[#E11D2E]" />
                    Add Banner Image
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleTournamentImageSelect(e)}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="url"
                    value={tImageUrl.startsWith('data:') ? '' : tImageUrl}
                    onChange={(e) => setTImageUrl(e.target.value)}
                    placeholder="Or paste https:// banner URL"
                    className="flex-1 min-w-0 px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                  />
                </div>
                {tImageUrl && (
                  <div className="relative rounded-lg overflow-hidden border border-zinc-800 bg-[#09090B] h-24">
                    <img
                      src={tImageUrl}
                      alt="Tournament banner preview"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setTImageUrl('')}
                      aria-label="Remove tournament banner"
                      className="absolute top-2 right-2 p-1 rounded bg-black/75 text-zinc-200 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              Create Tournament
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">
              Active Tournaments ({tournaments.length})
            </h2>

            {tournaments.length === 0 ? (
              <div className="py-10 text-center text-sm text-zinc-500">
                No tournaments yet. Create your first tournament or click Load Sample GEN Z Cup.
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/80">
                {tournaments.map((trn) => {
                  const isSelected = selectedTournament?.id === trn.id;
                  const thumbSrc = trn.logoUrl || trn.imageUrl;
                  return (
                    <div
                      key={trn.id}
                      className="py-4 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {thumbSrc ? (
                          <img
                            src={thumbSrc}
                            alt={trn.name}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-lg object-cover border border-zinc-700 shrink-0 bg-zinc-900"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-lg border border-zinc-800 bg-zinc-900 flex items-center justify-center text-zinc-500 shrink-0">
                            <Trophy className="w-5 h-5" />
                          </div>
                        )}
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectTournament(trn.id)}
                              className={`text-base font-semibold text-left hover:underline truncate ${
                                isSelected ? 'text-[#E11D2E]' : 'text-white'
                              }`}
                            >
                              {trn.name}
                            </button>
                            {isSelected && (
                              <span className="text-xs text-zinc-400 shrink-0">· Selected</span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-400 font-mono tabular-nums">
                            {trn.gameTitle} · {trn.season} · Budget{' '}
                            {trn.defaultBudget.toLocaleString()} · Max {trn.rosterLimit} players ·{' '}
                            {trn.playingLineupCount ?? Math.min(11, trn.rosterLimit)} Play +{' '}
                            {trn.subLimitCount ??
                              Math.max(0, trn.rosterLimit - (trn.playingLineupCount ?? Math.min(11, trn.rosterLimit)))}{' '}
                            Sub · {trn.pickTimerSeconds}s timer
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          title={`Add or change logo for ${trn.name}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-md cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <ImagePlus className="w-3.5 h-3.5 text-[#E11D2E]" />
                          {trn.logoUrl ? 'Logo' : 'Add Logo'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={busy}
                            onChange={(e) =>
                              void handleUpdateExistingTournamentLogo(trn.id, trn.name, e)
                            }
                            className="hidden"
                          />
                        </label>

                        <label
                          title={`Add or change banner image for ${trn.name}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-md cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <Upload className="w-3.5 h-3.5 text-zinc-400" />
                          Banner
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={busy}
                            onChange={(e) =>
                              void handleUpdateExistingTournamentImage(trn.id, trn.name, e)
                            }
                            className="hidden"
                          />
                        </label>

                        <div className="inline-flex items-center gap-1.5 bg-[#09090B] border border-zinc-800 rounded-md px-2 py-1">
                          <span className="text-[11px] text-zinc-400 whitespace-nowrap">
                            Max Players
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            aria-label={`Max players per team for ${trn.name}`}
                            value={rosterLimitDrafts[trn.id] ?? String(trn.rosterLimit)}
                            onChange={(e) =>
                              setRosterLimitDrafts((prev) => ({
                                ...prev,
                                [trn.id]: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveTournamentRosterLimit(
                                  trn,
                                  rosterLimitDrafts[trn.id] ?? String(trn.rosterLimit),
                                );
                              }
                            }}
                            className="w-12 px-1.5 py-0.5 bg-[#121216] border border-zinc-700 focus:border-[#E11D2E] rounded text-xs font-mono tabular-nums text-white text-center outline-none"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleSaveTournamentRosterLimit(
                                trn,
                                rosterLimitDrafts[trn.id] ?? String(trn.rosterLimit),
                              )
                            }
                            className="px-2 py-0.5 bg-zinc-800 hover:bg-[#E11D2E] disabled:opacity-50 text-[11px] font-medium text-white rounded transition-colors whitespace-nowrap"
                          >
                            Apply All
                          </button>
                        </div>

                        <select
                          aria-label={`Status for ${trn.name}`}
                          value={trn.status}
                          onChange={(e) =>
                            void updateTournamentSettings(trn.id, {
                              status: e.target.value as TournamentStatus,
                            })
                          }
                          className="px-2.5 py-1.5 bg-[#09090B] border border-zinc-800 rounded-md text-xs text-zinc-200 outline-none"
                        >
                          <option value="setup">Setup</option>
                          <option value="live">Live</option>
                          <option value="paused">Paused</option>
                          <option value="completed">Completed</option>
                        </select>

                        <button
                          type="button"
                          onClick={() => setSoundStudioTournament(trn)}
                          title="Configure custom Sold & Unsold sounds and preview celebrations"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 text-emerald-300 rounded-md transition-colors whitespace-nowrap"
                        >
                          <Volume2 className="w-3 h-3" />
                          Sounds
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditTournamentModal(trn)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-md transition-colors whitespace-nowrap"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            onSelectTournament(trn.id);
                            setSubTab('players');
                          }}
                          className="px-2.5 py-1.5 text-xs bg-zinc-800 hover:bg-zinc-700 text-white rounded-md transition-colors whitespace-nowrap"
                        >
                          Manage
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteTournament(trn)}
                          aria-label={`Delete ${trn.name}`}
                          className="p-1.5 text-zinc-500 hover:text-red-400 disabled:opacity-50 rounded-md transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: TEAMS & CAPTAINS */}
      {subTab === 'teams' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateTeam}
            className="lg:col-span-5 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2 border-b border-zinc-800 pb-3">
              <Users className="w-4 h-4 text-[#E11D2E]" />
              <h2 className="font-display text-lg font-semibold text-white">
                Add Team &amp; Captain Credentials
              </h2>
            </div>

            {!selectedTournament ? (
              <p className="text-xs text-zinc-400">Select or create a tournament first.</p>
            ) : (
              <>
                <div className="text-xs text-zinc-400">
                  Tournament: <span className="text-white font-medium">{selectedTournament.name}</span>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block text-xs text-zinc-400 mb-1">Team Name</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={80}
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      placeholder="Nexon Vanguards"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Tag (2-6)</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={6}
                      value={teamCode}
                      onChange={(e) =>
                        setTeamCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                      }
                      placeholder="NXN"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono uppercase text-white outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Captain Name</label>
                    <input
                      type="text"
                      required
                      value={captainName}
                      onChange={(e) => setCaptainName(e.target.value)}
                      placeholder="Captain Full Name"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Allocated Budget</label>
                    <input
                      type="number"
                      min={100}
                      step={50}
                      required
                      value={teamBudget}
                      onChange={(e) => setTeamBudget(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Captain Gmail Address (Login &amp; OTP)
                    </label>
                    <input
                      type="email"
                      required
                      value={captainEmail}
                      onChange={(e) => setCaptainEmail(e.target.value)}
                      placeholder="captain@gmail.com"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Captain WhatsApp Number (Contact)
                    </label>
                    <input
                      type="tel"
                      maxLength={25}
                      value={captainWhatsapp}
                      onChange={(e) => setCaptainWhatsapp(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs text-zinc-400">Captain Access Password</label>
                    <div className="inline-flex rounded-md bg-[#09090B] border border-zinc-800 p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setCreatePassMode('auto');
                          setGeneratedPassDraft(generateAdminTeamPassword());
                        }}
                        className={`px-2 py-0.5 rounded transition-colors ${
                          createPassMode === 'auto'
                            ? 'bg-[#E11D2E] text-white font-semibold'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Auto-Generate
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatePassMode('manual');
                          setGeneratedPassDraft('');
                        }}
                        className={`px-2 py-0.5 rounded transition-colors ${
                          createPassMode === 'manual'
                            ? 'bg-[#E11D2E] text-white font-semibold'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Manual Password
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <input
                        type={showCreatePass ? 'text' : 'password'}
                        required
                        minLength={4}
                        maxLength={64}
                        value={generatedPassDraft}
                        onChange={(e) => {
                          setGeneratedPassDraft(e.target.value);
                          setCreatePassMode('manual');
                        }}
                        placeholder={
                          createPassMode === 'manual'
                            ? 'Enter custom password (min 4 chars)'
                            : 'GZ-XXXX-XXXX-XXXX'
                        }
                        className="w-full pl-3 pr-9 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-amber-300 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCreatePass((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                        aria-label={showCreatePass ? 'Hide password' : 'Show password'}
                      >
                        {showCreatePass ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCreatePassMode('auto');
                        setGeneratedPassDraft(generateAdminTeamPassword());
                      }}
                      className="px-2.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg text-xs inline-flex items-center gap-1 shrink-0"
                      title="Generate random password"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-[#E11D2E]" />
                      Gen
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    {createPassMode === 'manual'
                      ? 'Manual Super Admin password — hashed with PBKDF2-SHA256 + AES-256-GCM vault.'
                      : 'Auto-generated password — hashed with PBKDF2-SHA256 (100k iterations) before saving.'}
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs text-zinc-400">
                      Team Accent Color (32-Color Palette)
                    </label>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-zinc-300">
                      <span
                        className="w-3 h-3 rounded-sm border border-zinc-600"
                        style={{backgroundColor: teamAccent}}
                      />
                      {teamAccent}
                    </span>
                  </div>
                  <div className="grid grid-cols-8 gap-2">
                    {ACCENT_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setTeamAccent(hex)}
                        className={`w-7 h-7 rounded-md border-2 transition-transform ${
                          teamAccent === hex
                            ? 'border-white scale-110 ring-1 ring-white/50'
                            : 'border-zinc-800/80 hover:scale-105'
                        }`}
                        style={{backgroundColor: hex}}
                        title={hex}
                        aria-label={`Select color ${hex}`}
                      />
                    ))}
                  </div>
                </div>

                {/* Team Logo & Captain Image (Optional) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1.5">
                    <label className="block text-xs text-zinc-400">Team Logo (Optional)</label>
                    <div className="flex items-center gap-1.5">
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                        <ImagePlus className="w-3.5 h-3.5 text-[#E11D2E]" />
                        Upload Logo
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => void handleTeamLogoSelect(e)}
                          className="hidden"
                        />
                      </label>
                      <input
                        type="url"
                        value={teamLogoUrl.startsWith('data:') ? '' : teamLogoUrl}
                        onChange={(e) => setTeamLogoUrl(e.target.value)}
                        placeholder="https:// logo URL"
                        className="flex-1 min-w-0 px-2.5 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                      />
                    </div>
                    {teamLogoUrl && (
                      <div className="flex items-center gap-2 p-1.5 rounded-lg bg-[#09090B] border border-zinc-800">
                        <img
                          src={teamLogoUrl}
                          alt="Team logo preview"
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-md object-cover border border-zinc-700 shrink-0"
                        />
                        <span className="text-[11px] text-zinc-300 flex-1 truncate">
                          Logo ready
                        </span>
                        <button
                          type="button"
                          onClick={() => setTeamLogoUrl('')}
                          aria-label="Remove team logo"
                          className="p-1 text-zinc-400 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs text-zinc-400">
                      Captain Image (Optional)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                        <Camera className="w-3.5 h-3.5 text-[#E11D2E]" />
                        Upload Photo
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => void handleCaptainPhotoSelect(e)}
                          className="hidden"
                        />
                      </label>
                      <input
                        type="url"
                        value={captainPhotoUrl.startsWith('data:') ? '' : captainPhotoUrl}
                        onChange={(e) => setCaptainPhotoUrl(e.target.value)}
                        placeholder="https:// captain photo URL"
                        className="flex-1 min-w-0 px-2.5 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                      />
                    </div>
                    {captainPhotoUrl && (
                      <div className="flex items-center gap-2 p-1.5 rounded-lg bg-[#09090B] border border-zinc-800">
                        <img
                          src={captainPhotoUrl}
                          alt="Captain image preview"
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover border border-zinc-700 shrink-0"
                        />
                        <span className="text-[11px] text-zinc-300 flex-1 truncate">
                          Photo ready
                        </span>
                        <button
                          type="button"
                          onClick={() => setCaptainPhotoUrl('')}
                          aria-label="Remove captain photo"
                          className="p-1 text-zinc-400 hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
                >
                  Create Team &amp; Encrypt Credentials
                </button>
              </>
            )}
          </form>

          <div className="lg:col-span-7 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold text-white">
                Registered Teams &amp; Encrypted Captain Seats ({teams.length})
              </h2>
              {selectedTournament && (
                <div className="inline-flex items-center gap-2 bg-[#09090B] border border-zinc-800 rounded-lg px-3 py-1.5">
                  <span className="text-xs text-zinc-400 whitespace-nowrap">
                    Max Players (All Teams)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    aria-label="Max players per team for all teams"
                    value={
                      rosterLimitDrafts[selectedTournament.id] ??
                      String(selectedTournament.rosterLimit)
                    }
                    onChange={(e) =>
                      setRosterLimitDrafts((prev) => ({
                        ...prev,
                        [selectedTournament.id]: e.target.value,
                      }))
                    }
                    className="w-14 px-2 py-1 bg-[#121216] border border-zinc-700 focus:border-[#E11D2E] rounded text-xs font-mono tabular-nums text-white text-center outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleSaveTournamentRosterLimit(
                        selectedTournament,
                        rosterLimitDrafts[selectedTournament.id] ??
                          String(selectedTournament.rosterLimit),
                      )
                    }
                    className="px-2.5 py-1 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-xs font-semibold text-white rounded transition-colors whitespace-nowrap"
                  >
                    Apply All
                  </button>
                </div>
              )}
            </div>

            {teams.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={teamSearch}
                    onChange={(e) => setTeamSearch(e.target.value)}
                    placeholder="Search team name, tag, captain, WhatsApp, Gmail, pool group..."
                    className="w-full pl-9 pr-8 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                  />
                  {teamSearch && (
                    <button
                      type="button"
                      onClick={() => setTeamSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-zinc-400 hover:text-white"
                      aria-label="Clear team search"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="text-xs font-mono text-zinc-400 tabular-nums">
                  {teamSearch.trim() ? (
                    <span>
                      Showing <strong className="text-white">{filteredAdminTeams.length}</strong> of{' '}
                      {teams.length}
                    </span>
                  ) : (
                    <span>{teams.length} total</span>
                  )}
                </div>
              </div>
            )}

            {teams.length === 0 ? (
              <div className="py-10 text-center text-sm text-zinc-500">
                No teams registered under this tournament yet.
              </div>
            ) : filteredAdminTeams.length === 0 ? (
              <div className="py-10 text-center space-y-2 border border-dashed border-zinc-800 rounded-xl p-6">
                <p className="text-sm text-zinc-400">
                  No teams or captains matched &ldquo;<span className="text-white">{teamSearch}</span>&rdquo;
                </p>
                <button
                  type="button"
                  onClick={() => setTeamSearch('')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Clear Search
                </button>
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/80">
                {filteredAdminTeams.map((team) => {
                  const sec = teamSecrets.find((s) => s.teamId === team.id);
                  const waUrl = buildWhatsAppUrl(sec?.captainWhatsapp);
                  const isLocked = Boolean(sec?.passwordLocked);
                  const isManaging = managingTeamId === team.id;

                  return (
                    <div key={team.id} className="py-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="flex items-start gap-3">
                          <label
                            title={`Upload or change team logo for ${team.name}`}
                            className="relative group cursor-pointer shrink-0 mt-0.5"
                          >
                            {team.logoUrl ? (
                              <img
                                src={team.logoUrl}
                                alt={team.name}
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 rounded-lg object-cover border-2 bg-[#09090B]"
                                style={{borderColor: team.accentColor}}
                              />
                            ) : (
                              <div
                                className="w-11 h-11 rounded-lg border-2 bg-[#09090B] flex items-center justify-center font-mono text-xs font-bold text-white"
                                style={{borderColor: team.accentColor}}
                              >
                                {team.shortCode}
                              </div>
                            )}
                            <span className="absolute inset-0 rounded-lg bg-black/65 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <ImagePlus className="w-3.5 h-3.5 text-white" />
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              disabled={busy}
                              onChange={(e) => void handleUpdateExistingTeamLogo(team, e)}
                              className="hidden"
                            />
                          </label>
                          <div className="space-y-1">
                            <div className="text-sm font-semibold text-white flex flex-wrap items-center gap-2">
                              <span>
                                {team.name}{' '}
                                <span className="font-mono text-xs text-zinc-400">
                                  ({team.shortCode})
                                </span>
                              </span>
                              <span
                                className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                                  isLocked
                                    ? 'bg-red-950/60 border-red-800 text-red-300'
                                    : 'bg-emerald-950/50 border-emerald-800/70 text-emerald-300'
                                }`}
                              >
                                {isLocked ? 'LOCKED' : 'ACTIVE'}
                              </span>
                              <span className="text-[10px] font-mono text-zinc-400">
                                {sec?.passwordMode === 'manual' ? 'Manual Pass' : 'Auto Pass'}
                              </span>
                            </div>
                            <div className="text-xs text-zinc-400 flex items-center gap-2 flex-wrap">
                              <label
                                title={`Upload or change captain photo for ${team.captainName}`}
                                className="relative group inline-flex items-center cursor-pointer shrink-0"
                              >
                                {team.captainPhotoUrl ? (
                                  <img
                                    src={team.captainPhotoUrl}
                                    alt={team.captainName}
                                    referrerPolicy="no-referrer"
                                    className="w-6 h-6 rounded-full object-cover border border-zinc-600"
                                  />
                                ) : (
                                  <span className="w-6 h-6 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-[10px] font-mono font-bold text-zinc-300">
                                    {team.captainName.slice(0, 2).toUpperCase()}
                                  </span>
                                )}
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  disabled={busy}
                                  onChange={(e) => void handleUpdateExistingCaptainPhoto(team, e)}
                                  className="hidden"
                                />
                              </label>
                              <span className="break-words">
                                Captain:{' '}
                                <span className="font-medium text-zinc-200">
                                  {team.captainName}
                                </span>{' '}
                                · Gmail:{' '}
                                <span className="font-mono text-zinc-200 break-all">
                                  {sec?.captainEmail || 'Isolated'}
                                </span>
                              </span>
                            </div>
                            {editingCaptainTeamId === team.id ? (
                              <div className="flex items-center gap-1.5 pt-0.5">
                                <input
                                  type="tel"
                                  maxLength={25}
                                  value={editingCaptainWhatsapp}
                                  onChange={(e) => setEditingCaptainWhatsapp(e.target.value)}
                                  placeholder="+91 98765 43210"
                                  className="w-44 px-2 py-1 bg-[#09090B] border border-[#E11D2E] rounded font-mono text-xs text-white outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleSaveCaptainWhatsapp(team)}
                                  className="p-1 text-emerald-400 hover:text-emerald-300"
                                  aria-label="Save captain WhatsApp"
                                >
                                  <Check className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingCaptainTeamId('')}
                                  className="p-1 text-zinc-500 hover:text-zinc-300"
                                  aria-label="Cancel captain WhatsApp edit"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 text-xs">
                                {sec?.captainWhatsapp ? (
                                  waUrl ? (
                                    <a
                                      href={waUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-mono text-[11px]"
                                    >
                                      <MessageCircle className="w-3 h-3" />
                                      {sec.captainWhatsapp}
                                    </a>
                                  ) : (
                                    <span className="font-mono text-zinc-300">
                                      {sec.captainWhatsapp}
                                    </span>
                                  )
                                ) : (
                                  <span className="text-zinc-500 text-[11px]">
                                    No captain WhatsApp added
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCaptainTeamId(team.id);
                                    setEditingCaptainWhatsapp(sec?.captainWhatsapp || '');
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white"
                                >
                                  <Pencil className="w-3 h-3" />
                                  {sec?.captainWhatsapp ? 'Edit' : 'Add WhatsApp'}
                                </button>
                              </div>
                            )}
                            <div className="text-xs text-zinc-500 font-mono tabular-nums flex items-center gap-2">
                              <span>
                                Purse {team.budgetRemaining.toLocaleString()}/
                                {team.budgetTotal.toLocaleString()}
                              </span>
                              <span>·</span>
                              <span>
                                {sec?.otpVerifiedAt ? 'Email OTP Verified' : 'Awaiting Captain OTP'}
                              </span>
                            </div>
                            {sec?.savedPassword && (() => {
                              const isRevealed = Boolean(revealedPasswordTeamIds[team.id]);
                              const copyId = `saved-team-pw-${team.id}`;
                              const shareText = encodeURIComponent(
                                `GENERATION Z ESPORTS AUCTION\nTeam: ${team.name}\nCaptain Gmail: ${sec.captainEmail}\nPassword: ${sec.savedPassword}`,
                              );
                              const teamWaHref = waUrl ? `${waUrl}?text=${shareText}` : null;
                              return (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                  <span className="text-[11px] text-zinc-400">Saved Password:</span>
                                  <span className="font-mono text-xs font-semibold text-amber-300 bg-[#09090B] border border-zinc-800 px-2 py-0.5 rounded">
                                    {isRevealed ? sec.savedPassword : '••••••••••••'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRevealedPasswordTeamIds((prev) => ({
                                        ...prev,
                                        [team.id]: !prev[team.id],
                                      }))
                                    }
                                    className="p-1 text-zinc-400 hover:text-white rounded"
                                    title={isRevealed ? 'Hide saved password' : 'Show saved password'}
                                    aria-label={
                                      isRevealed ? 'Hide saved password' : 'Show saved password'
                                    }
                                  >
                                    {isRevealed ? (
                                      <EyeOff className="w-3.5 h-3.5" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void copyText(sec.savedPassword!, copyId)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded"
                                  >
                                    {copiedKey === copyId ? (
                                      <>
                                        <Check className="w-3 h-3 text-emerald-400" />
                                        Copied
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        Copy
                                      </>
                                    )}
                                  </button>
                                  {teamWaHref && (
                                    <a
                                      href={teamWaHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 rounded"
                                      title="Send saved credentials via WhatsApp"
                                    >
                                      <MessageCircle className="w-3 h-3" />
                                      Send
                                    </a>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <label
                            title={`Upload or change logo for ${team.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-md cursor-pointer transition-colors whitespace-nowrap"
                          >
                            <ImagePlus className="w-3.5 h-3.5 text-[#E11D2E]" />
                            {team.logoUrl ? 'Logo' : 'Add Logo'}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              disabled={busy}
                              onChange={(e) => void handleUpdateExistingTeamLogo(team, e)}
                              className="hidden"
                            />
                          </label>

                          <label
                            title={`Upload or change captain photo for ${team.captainName}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-md cursor-pointer transition-colors whitespace-nowrap"
                          >
                            <Camera className="w-3.5 h-3.5 text-sky-400" />
                            {team.captainPhotoUrl ? 'Captain Photo' : 'Add Captain Img'}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              disabled={busy}
                              onChange={(e) => void handleUpdateExistingCaptainPhoto(team, e)}
                              className="hidden"
                            />
                          </label>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleTogglePasswordLock(team, !isLocked)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                              isLocked
                                ? 'bg-emerald-950/60 hover:bg-emerald-900/70 border-emerald-700 text-emerald-200'
                                : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
                            }`}
                          >
                            {isLocked ? (
                              <>
                                <Unlock className="w-3.5 h-3.5" />
                                Unlock
                              </>
                            ) : (
                              <>
                                <Lock className="w-3.5 h-3.5 text-amber-400" />
                                Lock
                              </>
                            )}
                          </button>

                          {(team.rosterCount > 0 || team.budgetSpent > 0) && (
                            confirmResetTeamRosterId === team.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleResetTeamRoster(team)}
                                  className="px-2 py-1 text-[11px] font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded whitespace-nowrap"
                                >
                                  Confirm &rarr; Unsold
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmResetTeamRosterId('')}
                                  className="px-2 py-1 text-[11px] bg-zinc-800 text-zinc-300 rounded"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmResetTeamRosterId(team.id)}
                                title={`Reset ${team.name} roster: move all ${team.rosterCount} player(s) back to Unsold and refund ${team.budgetSpent.toLocaleString()} vc`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-amber-950/60 hover:bg-amber-900/70 border border-amber-700/60 text-amber-200 rounded-md transition-colors whitespace-nowrap"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Reset Roster
                              </button>
                            )
                          )}

                          <button
                            type="button"
                            onClick={() => openTeamManager(team, sec)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                              isManaging
                                ? 'bg-[#E11D2E] text-white'
                                : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                            }`}
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            {isManaging ? 'Close Controls' : 'Set / Control Password'}
                          </button>
                        </div>
                      </div>

                      {/* Expandable Super Admin Manual Password & Session Control Drawer */}
                      {isManaging && (
                        <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-4 space-y-4">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="space-y-2.5">
                              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                                <KeyRound className="w-3.5 h-3.5 text-[#E11D2E]" />
                                Set Manual Password or Auto-Generate
                              </div>
                              <div className="flex items-center gap-1.5">
                                <div className="relative flex-1">
                                  <input
                                    type={showTeamPassDraft ? 'text' : 'password'}
                                    minLength={4}
                                    maxLength={64}
                                    value={teamManualPassDraft}
                                    onChange={(e) => setTeamManualPassDraft(e.target.value)}
                                    placeholder="Type manual password (4-64 chars)"
                                    className="w-full pl-3 pr-8 py-1.5 bg-[#121216] border border-zinc-700 focus:border-[#E11D2E] rounded text-xs font-mono text-amber-300 outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowTeamPassDraft((v) => !v)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                                    aria-label="Toggle team password visibility"
                                  >
                                    {showTeamPassDraft ? (
                                      <EyeOff className="w-3.5 h-3.5" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTeamManualPassDraft(
                                      generateCustomAdminPassword({
                                        prefix: team.shortCode,
                                        length: 8,
                                      }),
                                    )
                                  }
                                  className="px-2.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded text-xs"
                                  title="Fill manual draft with custom code"
                                >
                                  Fill
                                </button>
                              </div>
                              <label className="flex items-center gap-2 text-[11px] text-zinc-400 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={teamForceRelogin}
                                  onChange={(e) => setTeamForceRelogin(e.target.checked)}
                                  className="accent-[#E11D2E]"
                                />
                                Force captain to re-enter new password &amp; Email OTP
                              </label>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={busy || teamManualPassDraft.trim().length < 4}
                                  onClick={() =>
                                    void handleApplyTeamPassword(
                                      team,
                                      teamManualPassDraft,
                                      teamForceRelogin,
                                    )
                                  }
                                  className="px-3 py-1.5 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-40 text-white rounded"
                                >
                                  Apply Manual Password
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleApplyTeamPassword(
                                      team,
                                      undefined,
                                      teamForceRelogin,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  Auto-Rotate
                                </button>
                                {sec?.otpVerifiedAt ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleRevokeCaptainSession(team)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-amber-950/60 hover:bg-amber-900/70 border border-amber-700/60 text-amber-200 rounded"
                                  >
                                    <LogOut className="w-3 h-3" />
                                    Revoke OTP Session
                                  </button>
                                ) : null}
                              </div>
                            </div>

                            <div className="space-y-2.5 border-t md:border-t-0 md:border-l border-zinc-800 pt-3 md:pt-0 md:pl-4">
                              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                                <Pencil className="w-3.5 h-3.5 text-zinc-400" />
                                Edit Team Purse, Name &amp; Captain Identity
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                <input
                                  type="text"
                                  value={editTeamName}
                                  onChange={(e) => setEditTeamName(e.target.value)}
                                  placeholder="Team Name"
                                  className="sm:col-span-2 px-2.5 py-1.5 bg-[#121216] border border-zinc-700 rounded text-xs text-white outline-none"
                                />
                                <input
                                  type="text"
                                  maxLength={6}
                                  value={editTeamCode}
                                  onChange={(e) => setEditTeamCode(e.target.value.toUpperCase())}
                                  placeholder="Tag"
                                  className="px-2.5 py-1.5 bg-[#121216] border border-zinc-700 rounded text-xs font-mono text-white outline-none"
                                />
                                <input
                                  type="number"
                                  min={1}
                                  max={50}
                                  value={editTeamRosterLimit}
                                  onChange={(e) => setEditTeamRosterLimit(Number(e.target.value))}
                                  title="Team Roster Limit"
                                  className="px-2.5 py-1.5 bg-[#121216] border border-zinc-700 rounded text-xs font-mono text-white outline-none"
                                />
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[11px] text-zinc-400">Total Purse:</span>
                                  <input
                                    type="number"
                                    min={100}
                                    max={10000000}
                                    step={50}
                                    value={editTeamPurse}
                                    onChange={(e) => setEditTeamPurse(Number(e.target.value))}
                                    className="w-24 px-2 py-1 bg-[#121216] border border-zinc-700 rounded text-xs font-mono text-white outline-none"
                                  />
                                </div>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleSaveTeamDetails(team)}
                                  className="px-2.5 py-1 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-40 text-white rounded"
                                >
                                  Save Team
                                </button>
                                {confirmDeleteTeamId === team.id ? (
                                  <div className="inline-flex items-center gap-1.5 ml-auto">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void handleDeleteTeam(team)}
                                      className="px-2.5 py-1 text-[11px] font-semibold bg-red-600 hover:bg-red-500 text-white rounded"
                                    >
                                      Confirm Remove Team
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteTeamId('')}
                                      className="px-2 py-1 text-[11px] bg-zinc-800 text-zinc-300 rounded"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setConfirmDeleteTeamId(team.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-red-950/60 hover:bg-red-900/70 border border-red-800/60 text-red-200 rounded ml-auto"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    Remove Team
                                  </button>
                                )}
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-zinc-800/70">
                                <input
                                  type="text"
                                  value={editCaptName}
                                  onChange={(e) => setEditCaptName(e.target.value)}
                                  placeholder="Captain Name"
                                  className="px-2.5 py-1.5 bg-[#121216] border border-zinc-700 rounded text-xs text-white outline-none"
                                />
                                <input
                                  type="tel"
                                  value={editCaptWa}
                                  onChange={(e) => setEditCaptWa(e.target.value)}
                                  placeholder="WhatsApp +91..."
                                  className="px-2.5 py-1.5 bg-[#121216] border border-zinc-700 rounded text-xs font-mono text-white outline-none"
                                />
                              </div>
                              <input
                                type="email"
                                value={editCaptEmail}
                                onChange={(e) => setEditCaptEmail(e.target.value)}
                                placeholder="captain@gmail.com"
                                className="w-full px-2.5 py-1.5 bg-[#121216] border border-zinc-700 rounded text-xs font-mono text-white outline-none"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSaveCaptainAssignment(team)}
                                className="px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded"
                              >
                                Save Captain Details
                              </button>

                              <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                                  <span>Team Accent Color (32-Color Palette)</span>
                                  <span className="font-mono text-zinc-300">
                                    {team.accentColor}
                                  </span>
                                </div>
                                <div className="grid grid-cols-8 gap-1.5">
                                  {ACCENT_SWATCHES.map((hex) => (
                                    <button
                                      key={hex}
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void handleUpdateTeamAccentColor(team, hex)}
                                      className={`w-6 h-6 rounded border transition-transform ${
                                        team.accentColor.toUpperCase() === hex
                                          ? 'border-white scale-110 ring-1 ring-white/60'
                                          : 'border-zinc-800 hover:scale-105'
                                      }`}
                                      style={{backgroundColor: hex}}
                                      title={`Change ${team.name} accent to ${hex}`}
                                      aria-label={`Change ${team.name} accent color to ${hex}`}
                                    />
                                  ))}
                                </div>
                              </div>

                              {/* Team Logo & Captain Image URL / Upload / Clear Controls */}
                              <div className="pt-2 border-t border-zinc-800 space-y-2.5">
                                <div className="text-[11px] font-medium text-zinc-300">
                                  Team Logo &amp; Captain Image
                                </div>
                                <div className="space-y-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="url"
                                      value={editTeamLogoUrl.startsWith('data:') ? '' : editTeamLogoUrl}
                                      onChange={(e) => setEditTeamLogoUrl(e.target.value)}
                                      placeholder="Team logo https:// URL"
                                      className="flex-1 min-w-0 px-2.5 py-1 bg-[#121216] border border-zinc-700 rounded text-xs text-white outline-none"
                                    />
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void handleSaveTeamMediaUrls(
                                          team,
                                          {logoUrl: editTeamLogoUrl},
                                          `Saved team logo for ${team.name}.`,
                                        )
                                      }
                                      className="px-2 py-1 text-[11px] font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded"
                                    >
                                      Save
                                    </button>
                                    {team.logoUrl && (
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          void handleSaveTeamMediaUrls(
                                            team,
                                            {logoUrl: ''},
                                            `Removed team logo for ${team.name}.`,
                                          )
                                        }
                                        className="px-2 py-1 text-[11px] text-red-300 bg-red-950/50 hover:bg-red-900/60 rounded"
                                      >
                                        Clear
                                      </button>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="url"
                                      value={
                                        editCaptainPhotoUrl.startsWith('data:')
                                          ? ''
                                          : editCaptainPhotoUrl
                                      }
                                      onChange={(e) => setEditCaptainPhotoUrl(e.target.value)}
                                      placeholder="Captain image https:// URL"
                                      className="flex-1 min-w-0 px-2.5 py-1 bg-[#121216] border border-zinc-700 rounded text-xs text-white outline-none"
                                    />
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void handleSaveTeamMediaUrls(
                                          team,
                                          {captainPhotoUrl: editCaptainPhotoUrl},
                                          `Saved captain image for ${team.captainName}.`,
                                        )
                                      }
                                      className="px-2 py-1 text-[11px] font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded"
                                    >
                                      Save
                                    </button>
                                    {team.captainPhotoUrl && (
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          void handleSaveTeamMediaUrls(
                                            team,
                                            {captainPhotoUrl: ''},
                                            `Removed captain image for ${team.captainName}.`,
                                          )
                                        }
                                        className="px-2 py-1 text-[11px] text-red-300 bg-red-950/50 hover:bg-red-900/60 rounded"
                                      >
                                        Clear
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Team Roster & Per-Player Purse Management */}
                          {(() => {
                            const teamPlayers = players.filter(
                              (pl) => pl.status === 'sold' && pl.soldToTeamId === team.id,
                            );
                            return (
                              <div className="pt-3 border-t border-zinc-800 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="text-xs font-semibold text-white">
                                    Team Roster &amp; Player Purses ({teamPlayers.length}) · Spent{' '}
                                    <span className="font-mono text-amber-300 tabular-nums">
                                      {team.budgetSpent.toLocaleString()} vc
                                    </span>{' '}
                                    / Left{' '}
                                    <span className="font-mono text-emerald-400 tabular-nums">
                                      {team.budgetRemaining.toLocaleString()} vc
                                    </span>
                                  </div>
                                  {(teamPlayers.length > 0 || team.budgetSpent > 0) &&
                                    (confirmResetTeamRosterId === team.id ? (
                                      <div className="inline-flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() => void handleResetTeamRoster(team)}
                                          className="px-2.5 py-1 text-[11px] font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded"
                                        >
                                          Confirm Reset Roster &rarr; Unsold
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmResetTeamRosterId('')}
                                          className="px-2 py-1 text-[11px] bg-zinc-800 text-zinc-300 rounded"
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => setConfirmResetTeamRosterId(team.id)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-amber-950/60 hover:bg-amber-900/70 border border-amber-700/60 text-amber-200 rounded"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        Reset Roster (Unsold &amp; Refund All VC)
                                      </button>
                                    ))}
                                </div>

                                {teamPlayers.length === 0 ? (
                                  <div className="text-[11px] text-zinc-500 py-2">
                                    No players currently on {team.name}&apos;s roster.
                                  </div>
                                ) : (
                                  <div className="divide-y divide-zinc-800/70 rounded-lg border border-zinc-800/80 bg-[#121216] px-3">
                                    {teamPlayers.map((tp) => (
                                      <div
                                        key={tp.id}
                                        className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          <span className="font-semibold text-white truncate">
                                            {tp.name}
                                          </span>
                                          {tp.role && (
                                            <span className="text-[11px] text-zinc-400">
                                              · {tp.role}
                                            </span>
                                          )}
                                          {hasPlayerDivision(tp.division) && (
                                            <span className="font-mono text-[10px] text-[#E11D2E]">
                                              Div {tp.division}
                                            </span>
                                          )}
                                        </div>

                                        <div className="flex items-center gap-2 ml-auto">
                                          {editingPursePlayerId === tp.id ? (
                                            <div className="inline-flex items-center gap-1">
                                              <input
                                                type="number"
                                                min={0}
                                                max={10000000}
                                                step={50}
                                                value={editingPurseValue}
                                                onChange={(e) => setEditingPurseValue(e.target.value)}
                                                className="w-24 px-2 py-0.5 bg-[#09090B] border border-[#E11D2E] rounded font-mono text-xs text-white text-right tabular-nums outline-none"
                                                aria-label={`Modify purse for ${tp.name}`}
                                              />
                                              <button
                                                type="button"
                                                disabled={busy}
                                                onClick={() => void handleSaveInlinePlayerPurse(tp)}
                                                className="p-0.5 text-emerald-400 hover:text-emerald-300"
                                                aria-label="Save player purse"
                                              >
                                                <Check className="w-3.5 h-3.5" />
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setEditingPursePlayerId('')}
                                                className="p-0.5 text-zinc-500 hover:text-zinc-300"
                                                aria-label="Cancel player purse edit"
                                              >
                                                <X className="w-3.5 h-3.5" />
                                              </button>
                                            </div>
                                          ) : (
                                            <>
                                              <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                                                {tp.soldPrice.toLocaleString()} vc
                                              </span>
                                              <button
                                                type="button"
                                                disabled={busy}
                                                onClick={() => {
                                                  setEditingPursePlayerId(tp.id);
                                                  setEditingPurseValue(String(tp.soldPrice ?? 0));
                                                }}
                                                title={`Modify buying purse for ${tp.name}`}
                                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded"
                                              >
                                                <Pencil className="w-3 h-3 text-sky-400" />
                                                Purse
                                              </button>
                                            </>
                                          )}

                                          {confirmRemoveFromRosterId === tp.id ? (
                                            <div className="inline-flex items-center gap-1">
                                              <button
                                                type="button"
                                                disabled={busy}
                                                onClick={() =>
                                                  void handleRemovePlayerFromRosterToUnsold(tp)
                                                }
                                                className="px-2 py-0.5 text-[11px] font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded"
                                              >
                                                Confirm Unsold
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setConfirmRemoveFromRosterId('')}
                                                className="px-1.5 py-0.5 text-[11px] bg-zinc-800 text-zinc-300 rounded"
                                              >
                                                Cancel
                                              </button>
                                            </div>
                                          ) : (
                                            <button
                                              type="button"
                                              disabled={busy}
                                              onClick={() => setConfirmRemoveFromRosterId(tp.id)}
                                              title={`Remove ${tp.name} from roster (returns to Unsold & refunds ${tp.soldPrice.toLocaleString()} vc)`}
                                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-amber-950/60 hover:bg-amber-900/70 border border-amber-700/60 text-amber-200 rounded"
                                            >
                                              <UserX className="w-3 h-3" />
                                              To Unsold
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PLAYERS UNDER TOURNAMENT */}
      {subTab === 'players' && (
        <div className="space-y-6">
          {/* Excel & Word Bulk Import Panel */}
          <div className="bg-[#121216] border border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-[#E11D2E] shrink-0" />
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    Import Players from Excel or Word File
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Upload <span className="font-mono text-zinc-200">.xlsx</span>,{' '}
                    <span className="font-mono text-zinc-200">.xls</span>,{' '}
                    <span className="font-mono text-zinc-200">.csv</span>, or Word{' '}
                    <span className="font-mono text-zinc-200">.docx</span> to auto-read and add
                    players into{' '}
                    <span className="text-white font-medium">
                      {selectedTournament ? selectedTournament.name : 'your selected tournament'}
                    </span>
                    . Blank cells stay hidden on player cards; Division 1 auto-sets 200 vc,
                    Division 2–3 auto-sets 100 vc, and Division 4–10 auto-sets 50 vc when Base
                    Price is blank.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => downloadPlayerImportTemplateXlsx(selectedTournament?.name)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#E11D2E]" />
                  Download Excel Template
                </button>
                <label
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    !selectedTournament || importParsing || busy
                      ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                      : 'bg-[#E11D2E] hover:bg-[#c81827] text-white cursor-pointer'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  {importParsing ? 'Reading File...' : 'Upload Excel / Word'}
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv,.docx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/csv"
                    disabled={!selectedTournament || importParsing || busy}
                    onChange={(e) => void handleImportFileSelect(e)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {importError && (
              <div className="rounded-lg bg-red-950/40 border border-red-900/70 px-3.5 py-2.5 text-xs text-red-200">
                {importError}
              </div>
            )}

            {importPreview && selectedTournament && (
              <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-white flex items-center gap-2 flex-wrap">
                      <span>{importPreview.fileName}</span>
                      <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                        {importPreview.sourceType}
                      </span>
                      <span className="font-mono text-emerald-400">
                        {importPreview.players.length} ready to import
                      </span>
                    </div>
                    {importPreview.skippedRows > 0 && (
                      <div className="text-[11px] text-zinc-500">
                        Skipped {importPreview.skippedRows} empty or header row(s).
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setImportPreview((prev) =>
                          prev
                            ? {
                                ...prev,
                                players: prev.players.map((row) => ({
                                  ...row,
                                  basePrice: hasPlayerDivision(row.division)
                                    ? getDivisionDefaultBasePrice(row.division)
                                    : row.basePrice,
                                })),
                              }
                            : prev,
                        )
                      }
                      className="px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 rounded-md transition-colors whitespace-nowrap"
                    >
                      Apply Div Base Values (200/100/50)
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setImportPreview(null)}
                      className="px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-md transition-colors"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConfirmBulkImport()}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-md transition-colors whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {busy
                        ? 'Importing...'
                        : `Import ${importPreview.players.length} Players into ${selectedTournament.name}`}
                    </button>
                  </div>
                </div>

                {importPreview.warnings.length > 0 && (
                  <div className="rounded bg-amber-950/30 border border-amber-500/30 px-3 py-2 text-[11px] text-amber-200 space-y-0.5">
                    {importPreview.warnings.slice(0, 4).map((w, idx) => (
                      <div key={idx}>{w}</div>
                    ))}
                    {importPreview.warnings.length > 4 && (
                      <div>+{importPreview.warnings.length - 4} more notice(s)</div>
                    )}
                  </div>
                )}

                <div className="overflow-x-auto max-h-56 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-zinc-800 text-zinc-400 bg-[#121216] sticky top-0">
                        <th className="py-2 px-3 font-medium">#</th>
                        <th className="py-2 px-3 font-medium">Name</th>
                        <th className="py-2 px-3 font-medium">IGN</th>
                        <th className="py-2 px-3 font-medium">Div</th>
                        <th className="py-2 px-3 font-medium">Role / Tier</th>
                        <th className="py-2 px-3 font-medium text-right">Rating</th>
                        <th className="py-2 px-3 font-medium text-right">Base Price</th>
                        <th className="py-2 px-3 font-medium">WhatsApp / Gmail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70">
                      {importPreview.players.map((row, idx) => (
                        <tr key={`${row.rowNumber}-${idx}`} className="hover:bg-zinc-900/40">
                          <td className="py-2 px-3 font-mono text-zinc-500">{idx + 1}</td>
                          <td className="py-2 px-3 font-semibold text-white">{row.name}</td>
                          <td className="py-2 px-3 font-mono text-zinc-300">{row.ign || '—'}</td>
                          <td className="py-2 px-3 font-mono text-[#E11D2E]">
                            {hasPlayerDivision(row.division) ? `Div ${row.division}` : '—'}
                          </td>
                          <td className="py-2 px-3 text-zinc-300">
                            {[row.role, row.tier].filter(Boolean).join(' · ') || '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-zinc-200 tabular-nums">
                            {hasPlayerRating(row.rating) ? formatRating(row.rating) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-zinc-200 tabular-nums">
                            {row.basePrice > 0 ? row.basePrice.toLocaleString() : '—'}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-zinc-400">
                            {[row.whatsappNumber, row.playerEmail].filter(Boolean).join(' · ') || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreatePlayer}
            className="lg:col-span-5 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4"
          >
            <div className="border-b border-zinc-800 pb-3 space-y-1">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#E11D2E]" />
                <h2 className="font-display text-lg font-semibold text-white">
                  Add Player Manually
                </h2>
              </div>
              <p className="text-[11px] text-zinc-400">
                Only Player Name is required. Leave any field blank and it will not appear on the
                player card.
              </p>
            </div>

            {!selectedTournament ? (
              <p className="text-xs text-zinc-400">Select or create a tournament first.</p>
            ) : (
              <>
                <div className="text-xs text-zinc-400">
                  Target Tournament:{' '}
                  <span className="text-white font-medium">{selectedTournament.name}</span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Player Full Name <span className="text-[#E11D2E]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      placeholder="Aarav Chatterjee"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      In-Game Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={pIgn}
                      onChange={(e) => setPIgn(e.target.value)}
                      placeholder="Leave blank to hide"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Role (Optional)</label>
                    <input
                      type="text"
                      value={pRole}
                      onChange={(e) => setPRole(e.target.value)}
                      placeholder="Striker / IGL"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Division (1–10)</label>
                    <select
                      value={pDivision ?? ''}
                      onChange={(e) => {
                        const nextDiv = parseOptionalDivision(e.target.value);
                        setPDivision(nextDiv);
                        setPBasePriceStr(
                          hasPlayerDivision(nextDiv)
                            ? String(getDivisionDefaultBasePrice(nextDiv))
                            : '',
                        );
                      }}
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                    >
                      <option value="">Blank (Hidden)</option>
                      {DIVISIONS.map((div) => (
                        <option key={div} value={div}>
                          Division {div} ({getDivisionDefaultBasePrice(div)} vc)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Tier (Optional)</label>
                    <select
                      value={pTier}
                      onChange={(e) => setPTier(e.target.value as PlayerTier)}
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm text-white outline-none"
                    >
                      <option value="">Blank (Hidden)</option>
                      <option value="Marquee">Marquee</option>
                      <option value="Elite">Elite</option>
                      <option value="Pro">Pro</option>
                      <option value="Rising">Rising</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs text-zinc-400">Base Value (vc)</label>
                      {hasPlayerDivision(pDivision) && (
                        <span className="text-[10px] font-mono text-emerald-400 tabular-nums">
                          Auto {getDivisionDefaultBasePrice(pDivision)}
                        </span>
                      )}
                    </div>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={pBasePriceStr}
                      onChange={(e) => setPBasePriceStr(e.target.value)}
                      placeholder="Div 1: 200 · 2-3: 100 · 4+: 50"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs text-zinc-400">Rating (0000)</label>
                      {pRatingStr.trim() !== '' && (
                        <span className="text-[11px] font-mono text-emerald-400 tabular-nums">
                          {formatRating(parseRatingInput(pRatingStr))}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={pRatingStr}
                      onChange={(e) => setPRatingStr(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      onBlur={() => {
                        if (pRatingStr.trim() !== '') {
                          setPRatingStr(formatRating(parseRatingInput(pRatingStr)));
                        }
                      }}
                      placeholder="Blank = hide"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Fallback Art</label>
                    <select
                      value={pAvatar}
                      onChange={(e) => setPAvatar(e.target.value as PlayerAvatarKey)}
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm text-white outline-none"
                    >
                      <option value="one">Athlete A</option>
                      <option value="two">Athlete B</option>
                      <option value="crest">Trophy Crest</option>
                      <option value="monogram">Monogram</option>
                    </select>
                  </div>
                </div>

                {/* Player Image Upload / HTTPS URL */}
                <div className="space-y-2">
                  <label className="block text-xs text-zinc-400">Player Image (Photo)</label>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                      <Camera className="w-3.5 h-3.5 text-[#E11D2E]" />
                      Add Player Image
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => void handlePlayerPhotoSelect(e)}
                        className="hidden"
                      />
                    </label>
                    <input
                      type="url"
                      value={pPhotoUrl.startsWith('data:') ? '' : pPhotoUrl}
                      onChange={(e) => setPPhotoUrl(e.target.value)}
                      placeholder="Or paste https:// player image URL"
                      className="flex-1 min-w-0 px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                    />
                  </div>
                  {pPhotoUrl && (
                    <div className="flex items-center gap-3 p-2 rounded-lg bg-[#09090B] border border-zinc-800">
                      <img
                        src={pPhotoUrl}
                        alt="Player photo preview"
                        referrerPolicy="no-referrer"
                        className="w-12 h-14 rounded-md object-cover border border-zinc-700 shrink-0"
                      />
                      <div className="text-xs text-zinc-300 flex-1">
                        Player photo ready for auction spotlight
                      </div>
                      <button
                        type="button"
                        onClick={() => setPPhotoUrl('')}
                        aria-label="Remove player photo"
                        className="p-1 text-zinc-400 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Player WhatsApp Number (Contact)
                    </label>
                    <input
                      type="tel"
                      maxLength={25}
                      value={pWhatsapp}
                      onChange={(e) => setPWhatsapp(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Player Gmail (Portal Login)
                    </label>
                    <input
                      type="email"
                      maxLength={120}
                      value={pEmail}
                      onChange={(e) => setPEmail(e.target.value)}
                      placeholder="player.name@gmail.com"
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-zinc-500 -mt-2">
                  WhatsApp and Gmail are saved securely for contact in the Player Data Sheet and
                  Player Growth Portal.
                </p>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Key Stats Summary</label>
                  <input
                    type="text"
                    maxLength={180}
                    value={pStats}
                    onChange={(e) => setPStats(e.target.value)}
                    placeholder="82% Win Rate · 2.8 Goals/Match · Div 1"
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
                >
                  Add Player to Pool
                </button>
              </>
            )}
          </form>

          <div className="lg:col-span-7 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold text-white">
                Tournament Player Pool ({players.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                {players.some(
                  (p) =>
                    (p.status === 'available' || p.status === 'unsold') &&
                    hasPlayerDivision(p.division),
                ) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRecalculateBasePrices()}
                    title="Auto-calculate queued & unsold player base values: Div 1 = 200 vc, Div 2-3 = 100 vc, Div 4-10 = 50 vc"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 rounded-md transition-colors whitespace-nowrap"
                  >
                    Auto-Price by Div (200/100/50)
                  </button>
                )}
                {players.some((p) => p.status === 'unsold') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRequeueAllUnsold()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 rounded-md transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Re-Queue All Unsold ({players.filter((p) => p.status === 'unsold').length})
                  </button>
                )}
                {players.some((p) => p.status === 'sold') &&
                  (confirmResetAllRosters ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleResetAllRosters()}
                        className="px-2.5 py-1.5 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-md whitespace-nowrap"
                      >
                        Confirm Reset All Rosters &rarr; Unsold
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetAllRosters(false)}
                        className="px-2 py-1.5 text-xs bg-zinc-800 text-zinc-300 rounded-md"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmResetAllRosters(true)}
                      title="Move all sold players back to Unsold and refund every team's spent purse"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-red-950/50 hover:bg-red-900/60 border border-red-800/60 text-red-200 rounded-md transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset All Rosters ({players.filter((p) => p.status === 'sold').length})
                    </button>
                  ))}
              </div>
            </div>

            {/* Player Search and Status Filter Row */}
            {players.length > 0 && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative flex-1 min-w-[240px]">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={playerSearch}
                      onChange={(e) => setPlayerSearch(e.target.value)}
                      placeholder="Search player by name, IGN, role, squad, WhatsApp, Gmail..."
                      className="w-full pl-9 pr-8 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                    />
                    {playerSearch && (
                      <button
                        type="button"
                        onClick={() => setPlayerSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-zinc-400 hover:text-white"
                        aria-label="Clear player search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 p-1 bg-[#09090B] border border-zinc-800 rounded-lg">
                      {(['all', 'available', 'sold', 'unsold'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setAdminPlayerStatusFilter(st)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            adminPlayerStatusFilter === st
                              ? 'bg-[#E11D2E] text-white font-semibold'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {st.charAt(0).toUpperCase() + st.slice(1)}
                        </button>
                      ))}
                    </div>

                    <span className="text-xs font-mono text-zinc-400 tabular-nums whitespace-nowrap">
                      {playerSearch.trim() ||
                      adminPlayerStatusFilter !== 'all' ||
                      playerDivisionFilter !== 'all' ? (
                        <span>
                          Showing{' '}
                          <strong className="text-white">{filteredAdminPlayers.length}</strong> of{' '}
                          {players.length}
                        </span>
                      ) : (
                        <span>{players.length} players</span>
                      )}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Division 1-10 Admin Filter Bar */}
            {players.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPlayerDivisionFilter('all')}
                  className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                    playerDivisionFilter === 'all'
                      ? 'bg-[#E11D2E] text-white font-semibold'
                      : 'bg-[#09090B] text-zinc-400 hover:text-white border border-zinc-800'
                  }`}
                >
                  All ({players.length})
                </button>
                {DIVISIONS.map((div) => {
                  const count = players.filter(
                    (pl) => hasPlayerDivision(pl.division) && pl.division === div,
                  ).length;
                  return (
                    <button
                      key={div}
                      type="button"
                      onClick={() => setPlayerDivisionFilter(div)}
                      className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                        playerDivisionFilter === div
                          ? 'bg-[#E11D2E] text-white font-semibold'
                          : count > 0
                            ? 'bg-[#09090B] text-zinc-200 hover:bg-zinc-800 border border-zinc-800'
                            : 'bg-[#09090B]/50 text-zinc-600 border border-zinc-900'
                      }`}
                    >
                      D{div}
                      {count > 0 ? `(${count})` : ''}
                    </button>
                  );
                })}
                {players.some((pl) => !hasPlayerDivision(pl.division)) && (
                  <button
                    type="button"
                    onClick={() => setPlayerDivisionFilter('none')}
                    className={`px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                      playerDivisionFilter === 'none'
                        ? 'bg-[#E11D2E] text-white font-semibold'
                        : 'bg-[#09090B] text-zinc-200 hover:bg-zinc-800 border border-zinc-800'
                    }`}
                  >
                    No Div({players.filter((pl) => !hasPlayerDivision(pl.division)).length})
                  </button>
                )}
              </div>
            )}

            {players.length === 0 ? (
              <div className="py-10 text-center text-sm text-zinc-500">
                No players listed under this tournament yet. Add manually or import an Excel/Word
                file above.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                      <th className="py-2 pr-3 font-medium">Player (Div 1–10)</th>
                      <th className="py-2 px-3 font-medium">Role / Tier</th>
                      <th className="py-2 px-3 font-medium text-right">Purse (Base / Sold)</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                      <th className="py-2 pl-3 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70 text-xs">
                    {filteredAdminPlayers.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-xs text-zinc-400">
                          <p className="mb-2">No players match your search and filter criteria.</p>
                          <button
                            type="button"
                            onClick={() => {
                              setPlayerSearch('');
                              setPlayerDivisionFilter('all');
                              setAdminPlayerStatusFilter('all');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Reset Player Filters
                          </button>
                        </td>
                      </tr>
                    )}
                    {filteredAdminPlayers.map((p) => {
                        const profile = playerProfiles.find((pp) => pp.playerId === p.id);
                        const waUrl = buildWhatsAppUrl(profile?.whatsappNumber);
                        const subMeta = [
                          p.ign?.trim() || '',
                          hasPlayerRating(p.rating) ? `Rating ${formatRating(p.rating)}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ');
                        return (
                          <tr key={p.id} className="hover:bg-zinc-900/50">
                            <td className="py-3 pr-3">
                              <div className="flex items-center gap-2.5">
                                <label
                                  title={`Upload or change photo for ${p.name}`}
                                  className="relative group cursor-pointer shrink-0"
                                >
                                  {p.photoUrl ? (
                                    <img
                                      src={p.photoUrl}
                                      alt={p.name}
                                      referrerPolicy="no-referrer"
                                      className="w-9 h-9 rounded-lg object-cover border border-zinc-700 bg-zinc-900"
                                    />
                                  ) : (
                                    <div className="w-9 h-9 rounded-lg border border-zinc-800 bg-zinc-900 flex items-center justify-center font-mono text-[11px] font-bold text-[#E11D2E]">
                                      {getPlayerMonogram(p.name, p.ign, 2)}
                                    </div>
                                  )}
                                  <span className="absolute inset-0 rounded-lg bg-black/65 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                    <Camera className="w-3.5 h-3.5 text-white" />
                                  </span>
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    disabled={busy}
                                    onChange={(e) => void handleUpdateExistingPlayerPhoto(p, e)}
                                    className="hidden"
                                  />
                                </label>
                                <div>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    {hasPlayerDivision(p.division) && (
                                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#09090B] border border-zinc-800 text-[#E11D2E]">
                                        Div {p.division}
                                      </span>
                                    )}
                                    <span className="font-semibold text-white">{p.name}</span>
                                  </div>
                                  {editingRatingPlayerId === p.id ? (
                                    <div className="flex items-center gap-1 mt-0.5">
                                      <span className="font-mono text-zinc-400">Rating</span>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        maxLength={4}
                                        value={editingRatingValue}
                                        placeholder="Blank"
                                        onChange={(e) =>
                                          setEditingRatingValue(
                                            e.target.value.replace(/\D/g, '').slice(0, 4),
                                          )
                                        }
                                        className="w-14 px-1.5 py-0.5 bg-[#09090B] border border-[#E11D2E] rounded font-mono text-xs text-white outline-none"
                                      />
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void handleSaveInlineRating(p)}
                                        className="p-0.5 text-emerald-400 hover:text-emerald-300"
                                        aria-label="Save rating"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingRatingPlayerId('')}
                                        className="p-0.5 text-zinc-500 hover:text-zinc-300"
                                        aria-label="Cancel rating edit"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="font-mono text-zinc-400 flex items-center gap-1.5">
                                      <span>{subMeta || 'Add rating'}</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingRatingPlayerId(p.id);
                                          setEditingRatingValue(
                                            hasPlayerRating(p.rating)
                                              ? formatRating(p.rating)
                                              : '',
                                          );
                                        }}
                                        title="Edit player rating (0000 format, or leave blank to hide)"
                                        aria-label={`Edit rating for ${p.name}`}
                                        className="text-zinc-500 hover:text-white"
                                      >
                                        <Pencil className="w-3 h-3" />
                                      </button>
                                    </div>
                                  )}
                                  {profile?.whatsappNumber && (
                                    <div className="mt-0.5">
                                      {waUrl ? (
                                        <a
                                          href={waUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-400 hover:underline"
                                        >
                                          <MessageCircle className="w-3 h-3 shrink-0" />
                                          {profile.whatsappNumber}
                                        </a>
                                      ) : (
                                        <span className="text-[11px] font-mono text-emerald-400">
                                          {profile.whatsappNumber}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                  {profile?.playerEmail && (
                                    <div className="text-[11px] font-mono text-zinc-400 flex items-center gap-1 mt-0.5">
                                      <Mail className="w-3 h-3 shrink-0" />
                                      <span className="truncate max-w-[180px]">
                                        {profile.playerEmail}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-zinc-300">
                              {p.role?.trim() || p.tier ? (
                                <>
                                  {p.role?.trim() && <div>{p.role}</div>}
                                  {p.tier && <div className="text-zinc-500">{p.tier}</div>}
                                </>
                              ) : (
                                <span className="text-zinc-600">—</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-white">
                              {editingPursePlayerId === p.id ? (
                                <div className="inline-flex items-center justify-end gap-1">
                                  <input
                                    type="number"
                                    min={0}
                                    max={10000000}
                                    step={50}
                                    value={editingPurseValue}
                                    onChange={(e) => setEditingPurseValue(e.target.value)}
                                    className="w-20 px-1.5 py-0.5 bg-[#09090B] border border-[#E11D2E] rounded font-mono text-xs text-white text-right tabular-nums outline-none"
                                    aria-label={`Modify purse for ${p.name}`}
                                  />
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleSaveInlinePlayerPurse(p)}
                                    className="p-0.5 text-emerald-400 hover:text-emerald-300"
                                    aria-label="Save purse"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingPursePlayerId('')}
                                    className="p-0.5 text-zinc-500 hover:text-zinc-300"
                                    aria-label="Cancel purse edit"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <div>
                                    <div
                                      className={
                                        p.status === 'sold'
                                          ? 'text-emerald-400 font-semibold'
                                          : 'text-white'
                                      }
                                    >
                                      {p.status === 'sold'
                                        ? `${p.soldPrice.toLocaleString()} vc`
                                        : p.basePrice > 0
                                          ? `${p.basePrice.toLocaleString()} vc`
                                          : '0 vc'}
                                    </div>
                                    {p.status === 'sold' && p.basePrice > 0 && (
                                      <div className="text-[10px] text-zinc-500">
                                        Base {p.basePrice.toLocaleString()}
                                      </div>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setEditingPursePlayerId(p.id);
                                      setEditingPurseValue(
                                        String(
                                          p.status === 'sold'
                                            ? p.soldPrice ?? 0
                                            : p.basePrice ?? 0,
                                        ),
                                      );
                                    }}
                                    title={
                                      p.status === 'sold'
                                        ? `Modify buying purse for ${p.name} (syncs ${p.soldToTeamName} purse)`
                                        : `Modify base purse for ${p.name}`
                                    }
                                    aria-label={`Modify purse for ${p.name}`}
                                    className="text-zinc-500 hover:text-white"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3">
                              <span
                                className={
                                  p.status === 'sold'
                                    ? 'text-emerald-400 font-medium'
                                    : p.status === 'live'
                                      ? 'text-[#E11D2E] font-semibold'
                                      : p.status === 'unsold'
                                        ? 'text-amber-400'
                                        : 'text-zinc-300'
                                }
                              >
                                {p.status === 'sold'
                                  ? `Sold (${p.soldToTeamName} · ${p.soldPrice})`
                                  : p.status.charAt(0).toUpperCase() + p.status.slice(1)}
                              </span>
                            </td>
                            <td className="py-3 pl-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => openEditPlayerModal(p)}
                                  title="Modify player details, division, base price, or team assignment"
                                  className="inline-flex items-center gap-1 px-2 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-medium rounded-md transition-colors whitespace-nowrap"
                                >
                                  <Pencil className="w-3 h-3 text-sky-400" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => openPlayerGrowthModal(p)}
                                  title="Edit Division (1-10), WhatsApp, Player Gmail & Growth"
                                  className="inline-flex items-center gap-1 px-2 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium rounded-md transition-colors whitespace-nowrap"
                                >
                                  <TrendingUp className="w-3 h-3 text-emerald-400" />
                                  Div / WhatsApp
                                </button>
                              <label
                                title={`Add or change image for ${p.name}`}
                                className="inline-flex items-center gap-1 px-2 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium rounded-md cursor-pointer transition-colors whitespace-nowrap"
                              >
                                <Camera className="w-3 h-3 text-[#E11D2E]" />
                                {p.photoUrl ? 'Image' : 'Add Image'}
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  disabled={busy}
                                  onChange={(e) => void handleUpdateExistingPlayerPhoto(p, e)}
                                  className="hidden"
                                />
                              </label>
                              {p.status === 'sold' && (
                                <>
                                  {confirmRemoveFromRosterId === p.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          void handleRemovePlayerFromRosterToUnsold(p)
                                        }
                                        className="px-2 py-1 text-[11px] font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded whitespace-nowrap"
                                      >
                                        Confirm Unsold
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmRemoveFromRosterId('')}
                                        className="px-1.5 py-1 text-[11px] bg-zinc-800 text-zinc-300 rounded"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => setConfirmRemoveFromRosterId(p.id)}
                                      title={`Remove ${p.name} from ${p.soldToTeamName} roster -> Unsold & refund ${p.soldPrice.toLocaleString()} vc`}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-red-950/60 hover:bg-red-900/70 border border-red-800/60 text-red-200 font-medium rounded-md transition-colors whitespace-nowrap"
                                    >
                                      <UserX className="w-3 h-3" />
                                      To Unsold (Refund)
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleCancelSoldPlayerAndRebid(p)}
                                    title={`Cancel winning bid (${p.soldPrice} vc refunded to ${p.soldToTeamName}) & re-bid live`}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-950/60 hover:bg-amber-900/70 border border-amber-700/60 text-amber-200 font-medium rounded-md transition-colors whitespace-nowrap"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    Cancel &amp; Re-Bid
                                  </button>
                                </>
                              )}
                              {p.status === 'unsold' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleRequeueUnsoldPlayer(p)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-amber-300 font-medium rounded-md transition-colors whitespace-nowrap"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  Re-Queue
                                </button>
                              )}
                              {(p.status === 'available' || p.status === 'unsold') && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleLaunchPlayer(p)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#E11D2E] hover:bg-[#c81827] text-white font-medium rounded-md transition-colors whitespace-nowrap"
                                >
                                  <Play className="w-3 h-3" />
                                  {p.status === 'unsold' ? 'Re-Bid Live' : 'On Block'}
                                </button>
                              )}
                              {selectedTournament && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleDeletePlayer(p)}
                                  title={
                                    p.status === 'sold'
                                      ? `Remove ${p.name} and refund ${p.soldPrice} vc to ${p.soldToTeamName}`
                                      : `Delete ${p.name}`
                                  }
                                  aria-label={`Delete ${p.name}`}
                                  className="p-1.5 text-zinc-500 hover:text-red-400 disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          </div>
        </div>
      )}

      {/* TAB 3B: SUPER ADMIN MANUAL PASSWORD GENERATOR & CONTROL CENTER */}
      {subTab === 'passwords' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Manual Password Generator Studio */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2 border-b border-zinc-800 pb-3">
                <SlidersHorizontal className="w-4 h-4 text-[#E11D2E]" />
                <h2 className="font-display text-lg font-semibold text-white">
                  Manual Password Generator
                </h2>
              </div>

              {!selectedTournament || teams.length === 0 ? (
                <p className="text-xs text-zinc-400 py-4">
                  Select a tournament and create teams first to assign or lock passwords.
                </p>
              ) : (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Target Team &amp; Captain
                    </label>
                    <select
                      value={studioTargetTeamId}
                      onChange={(e) => setStudioTargetTeamId(e.target.value)}
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm text-white outline-none"
                    >
                      {teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.shortCode}) — {t.captainName}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Custom Generator Controls */}
                  <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-3.5 space-y-3">
                    <div className="text-[11px] font-medium text-zinc-300">
                      Generator Format Options
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-zinc-500 mb-1">Prefix</label>
                        <input
                          type="text"
                          maxLength={8}
                          value={studioPrefix}
                          onChange={(e) =>
                            setStudioPrefix(
                              e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''),
                            )
                          }
                          placeholder="GZ"
                          className="w-full px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded text-xs font-mono text-white outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-500 mb-1">
                          Length ({studioLength})
                        </label>
                        <select
                          value={studioLength}
                          onChange={(e) => setStudioLength(Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 bg-[#121216] border border-zinc-800 rounded text-xs font-mono text-white outline-none"
                        >
                          <option value={8}>8 chars</option>
                          <option value={10}>10 chars</option>
                          <option value={12}>12 chars</option>
                          <option value={16}>16 chars</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={studioIncludeSymbols}
                          onChange={(e) => setStudioIncludeSymbols(e.target.checked)}
                          className="accent-[#E11D2E]"
                        />
                        Include symbols (!@#$%&amp;*)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setStudioManualPassword(
                            generateCustomAdminPassword({
                              prefix: studioPrefix,
                              length: studioLength,
                              includeSymbols: studioIncludeSymbols,
                            }),
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded"
                      >
                        <RefreshCw className="w-3 h-3 text-[#E11D2E]" />
                        Generate Draft
                      </button>
                    </div>
                  </div>

                  {/* Manual Editable Password Input */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs text-zinc-400">
                        Manual Password (Editable by Super Admin)
                      </label>
                      <span
                        className={`text-[10px] font-mono ${
                          studioManualPassword.trim().length >= 10
                            ? 'text-emerald-400'
                            : studioManualPassword.trim().length >= 6
                              ? 'text-amber-400'
                              : 'text-red-400'
                        }`}
                      >
                        {studioManualPassword.trim().length >= 10
                          ? 'High Entropy'
                          : studioManualPassword.trim().length >= 6
                            ? 'Medium'
                            : 'Min 4 chars'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          type={studioShowPassword ? 'text' : 'password'}
                          minLength={4}
                          maxLength={64}
                          value={studioManualPassword}
                          onChange={(e) => setStudioManualPassword(e.target.value)}
                          placeholder="Type any manual password..."
                          className="w-full pl-3 pr-9 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-amber-300 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setStudioShowPassword((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                          aria-label="Toggle studio password visibility"
                        >
                          {studioShowPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyText(studioManualPassword, 'studio-draft')}
                        className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg text-xs inline-flex items-center gap-1"
                      >
                        {copiedKey === 'studio-draft' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        Copy
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={studioRevokeSession}
                      onChange={(e) => setStudioRevokeSession(e.target.checked)}
                      className="accent-[#E11D2E]"
                    />
                    Force captain re-login with new password &amp; Email OTP
                  </label>

                  <button
                    type="button"
                    disabled={busy || studioManualPassword.trim().length < 4}
                    onClick={() => {
                      const target = teams.find((t) => t.id === studioTargetTeamId);
                      if (target) {
                        void handleApplyTeamPassword(
                          target,
                          studioManualPassword,
                          studioRevokeSession,
                        );
                      }
                    }}
                    className="w-full py-2.5 px-4 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
                  >
                    Apply Manual Password to Selected Team
                  </button>
                </div>
              )}
            </div>

            {/* Bulk Tournament Password Controls */}
            {selectedTournament && teams.length > 0 && (
              <div className="bg-[#121216] border border-zinc-800 rounded-xl p-5 space-y-3">
                <div className="text-xs font-semibold text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#E11D2E]" />
                  Bulk Tournament Password Control ({teams.length} Teams)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleBulkLockPasswords(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-red-950/60 hover:bg-red-900/70 border border-red-800/70 text-red-200 rounded-lg"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Lock All
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleBulkLockPasswords(false)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-800/70 text-emerald-200 rounded-lg"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    Unlock All
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleBulkRotatePasswords()}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Rotate All
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Live Access & Lock Matrix */}
          <div className="lg:col-span-7 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-white">
                  Captain Password &amp; Access Control Matrix ({teams.length})
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Quickly locate any captain or team credentials, lock status, and session controls.
                </p>
              </div>
              <span className="text-xs font-mono text-zinc-400 shrink-0">
                Showing {filteredPasswordTeams.length} of {teams.length}
              </span>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={passwordTeamSearch}
                onChange={(e) => setPasswordTeamSearch(e.target.value)}
                placeholder="Search captain name, team, tag, email, WhatsApp, pool group..."
                className="w-full bg-[#09090B] border border-zinc-700/80 focus:border-[#E11D2E] rounded-lg pl-9 pr-9 py-2 text-xs text-white placeholder-zinc-500 outline-none transition-colors"
              />
              {passwordTeamSearch && (
                <button
                  type="button"
                  onClick={() => setPasswordTeamSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {teams.length === 0 ? (
              <div className="py-12 text-center text-sm text-zinc-500">
                No teams registered in this tournament yet.
              </div>
            ) : filteredPasswordTeams.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <p className="text-sm text-zinc-400">
                  No captains or teams match &quot;{passwordTeamSearch}&quot;.
                </p>
                <button
                  type="button"
                  onClick={() => setPasswordTeamSearch('')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg transition-colors"
                >
                  Clear Search
                </button>
              </div>
            ) : (
              <div className="divide-y divide-zinc-800/80">
                {filteredPasswordTeams.map((team) => {
                  const sec = teamSecrets.find((s) => s.teamId === team.id);
                  const isLocked = Boolean(sec?.passwordLocked);
                  const updatedStr = sec?.passwordUpdatedAt
                    ? new Date(sec.passwordUpdatedAt).toLocaleString()
                    : 'Initial setup';

                  return (
                    <div
                      key={team.id}
                      className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{backgroundColor: team.accentColor}}
                          />
                          <span className="text-sm font-semibold text-white">{team.name}</span>
                          <span className="font-mono text-xs text-zinc-400">
                            ({team.shortCode})
                          </span>
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                              isLocked
                                ? 'bg-red-950/60 border-red-800 text-red-300'
                                : 'bg-emerald-950/50 border-emerald-800/70 text-emerald-300'
                            }`}
                          >
                            {isLocked ? 'LOCKED' : 'ACTIVE'}
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400">
                            {sec?.passwordMode === 'manual' ? 'Manual' : 'Auto'}
                          </span>
                        </div>
                        <div className="text-xs text-zinc-400 break-words leading-snug">
                          Captain:{' '}
                          <span className="font-medium text-zinc-200">{team.captainName}</span> ·{' '}
                          <span className="font-mono text-zinc-200 break-all">
                            {sec?.captainEmail || 'No email'}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-zinc-500">
                          {sec?.otpVerifiedAt ? 'Session: Unlocked' : 'Session: Awaiting Login'} ·{' '}
                          Updated: {updatedStr}
                        </div>
                        {sec?.savedPassword ? (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="text-[11px] text-zinc-400">Saved:</span>
                            <span className="font-mono text-xs font-semibold text-amber-300 bg-[#09090B] border border-zinc-800 px-2 py-0.5 rounded">
                              {revealedPasswordTeamIds[team.id]
                                ? sec.savedPassword
                                : '••••••••••••'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedPasswordTeamIds((prev) => ({
                                  ...prev,
                                  [team.id]: !prev[team.id],
                                }))
                              }
                              className="p-1 text-zinc-400 hover:text-white rounded"
                              aria-label={
                                revealedPasswordTeamIds[team.id]
                                  ? 'Hide saved password'
                                  : 'Show saved password'
                              }
                            >
                              {revealedPasswordTeamIds[team.id] ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void copyText(sec.savedPassword!, `matrix-pw-${team.id}`)
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded"
                            >
                              {copiedKey === `matrix-pw-${team.id}` ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  Copy
                                </>
                              )}
                            </button>
                            {(() => {
                              const matrixWa = buildWhatsAppUrl(sec.captainWhatsapp);
                              if (!matrixWa) return null;
                              const shareText = encodeURIComponent(
                                `GENERATION Z ESPORTS AUCTION\nTeam: ${team.name}\nCaptain Gmail: ${sec.captainEmail}\nPassword: ${sec.savedPassword}`,
                              );
                              return (
                                <a
                                  href={`${matrixWa}?text=${shareText}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 rounded"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  Send
                                </a>
                              );
                            })()}
                          </div>
                        ) : (
                          <div className="text-[11px] text-zinc-500">
                            Legacy password set before save support — set/rotate once to save permanently.
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTogglePasswordLock(team, !isLocked)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border ${
                            isLocked
                              ? 'bg-emerald-950/60 hover:bg-emerald-900/70 border-emerald-700 text-emerald-200'
                              : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
                          }`}
                        >
                          {isLocked ? (
                            <>
                              <Unlock className="w-3 h-3" />
                              Unlock
                            </>
                          ) : (
                            <>
                              <Lock className="w-3 h-3 text-amber-400" />
                              Lock
                            </>
                          )}
                        </button>

                        {sec?.otpVerifiedAt ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRevokeCaptainSession(team)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-amber-950/50 hover:bg-amber-900/60 border border-amber-700/60 text-amber-200 rounded"
                            title="Force captain logout"
                          >
                            <LogOut className="w-3 h-3" />
                            Revoke
                          </button>
                        ) : null}

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleApplyTeamPassword(team, undefined, true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded"
                        >
                          <RefreshCw className="w-3 h-3 text-[#E11D2E]" />
                          Auto-Rotate
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setStudioTargetTeamId(team.id);
                            if (sec?.savedPassword) {
                              setStudioManualPassword(sec.savedPassword);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#E11D2E]/15 hover:bg-[#E11D2E]/25 border border-[#E11D2E]/40 text-red-200 rounded"
                        >
                          <KeyRound className="w-3 h-3" />
                          Select
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
      {/* TAB 4: ADMINS MANAGEMENT */}
      {subTab === 'admins' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-zinc-800 pb-3">
              <ShieldCheck className="w-4 h-4 text-[#E11D2E]" />
              <h2 className="font-display text-lg font-semibold text-white">
                Add Delegated Admin
              </h2>
            </div>

            {isPrimarySuperAdmin ? (
              <form onSubmit={handleAddAdmin} className="space-y-4">
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Admins you add here get full Super Admin control over tournaments, teams, captain
                  passwords, players, live bidding stage, simulation mode, and points tables as soon
                  as they sign in with Google.
                </p>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Admin Full Name</label>
                  <input
                    type="text"
                    required
                    minLength={1}
                    maxLength={100}
                    value={newAdminName}
                    onChange={(e) => setNewAdminName(e.target.value)}
                    placeholder="e.g. Rohan Das"
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Admin Gmail Address (Google Sign-In)
                  </label>
                  <input
                    type="email"
                    required
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    placeholder="admin.partner@gmail.com"
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Access Level Label</label>
                  <select
                    value={newAdminRole}
                    onChange={(e) => setNewAdminRole(e.target.value as 'admin' | 'super_admin')}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm text-white outline-none"
                  >
                    <option value="admin">Co-Admin (Full Auction &amp; Tournament Control)</option>
                    <option value="super_admin">
                      Co-Super Admin (Full Auction &amp; Tournament Control)
                    </option>
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
                >
                  Grant Full Admin Access
                </button>
              </form>
            ) : (
              <div className="py-6 space-y-2 text-xs text-zinc-400 leading-relaxed">
                <p className="text-sm font-medium text-white">Delegated Admin Account</p>
                <p>
                  You have full control over tournaments, teams, players, live auctions, and points
                  tables. Only the Primary Super Admin ({SUPER_ADMIN_EMAIL}) can add, suspend, or
                  remove admin accounts.
                </p>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">
              Authorized Admins ({admins.length + 1})
            </h2>

            <div className="divide-y divide-zinc-800/80">
              {/* Primary Super Admin Row */}
              <div className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-white">
                    Primary Super Admin (Owner)
                  </div>
                  <div className="text-xs font-mono text-zinc-400">{SUPER_ADMIN_EMAIL}</div>
                </div>
                <span className="text-xs font-medium text-emerald-400 whitespace-nowrap">
                  Master Control · Active
                </span>
              </div>

              {admins.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-500">
                  No additional admins added yet. Use the form on the left to add co-admins.
                </div>
              ) : (
                admins.map((adm) => (
                  <div
                    key={adm.id}
                    className="py-3.5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="space-y-0.5">
                      <div className="text-sm font-semibold text-white">
                        {adm.displayName}{' '}
                        <span className="text-xs font-normal text-zinc-400">
                          · {adm.role === 'super_admin' ? 'Co-Super Admin' : 'Co-Admin'}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-zinc-400">{adm.email}</div>
                      <div className="text-[11px] text-zinc-500">
                        Status:{' '}
                        <span
                          className={
                            adm.status === 'active'
                              ? 'text-emerald-400 font-medium'
                              : 'text-amber-400 font-medium'
                          }
                        >
                          {adm.status === 'active' ? 'Active (Full Control)' : 'Suspended'}
                        </span>
                      </div>
                    </div>

                    {isPrimarySuperAdmin && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleAdmin(adm)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-md transition-colors whitespace-nowrap"
                        >
                          {adm.status === 'active' ? (
                            <>
                              <UserX className="w-3.5 h-3.5 text-amber-400" />
                              Suspend
                            </>
                          ) : (
                            <>
                              <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                              Reactivate
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemoveAdmin(adm)}
                          aria-label={`Remove admin ${adm.email}`}
                          className="p-1.5 text-zinc-500 hover:text-red-400 rounded-md transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: ANDROID APK & UNIVERSAL APP DISTRIBUTION */}
      {subTab === 'apk' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveApkDistribution}
            className="lg:col-span-7 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2 border-b border-zinc-800 pb-3">
              <Smartphone className="w-4 h-4 text-[#E11D2E]" />
              <h2 className="font-display text-lg font-semibold text-white">
                Publish Signed Android APK Release
              </h2>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Paste your signed <span className="font-mono text-zinc-200">.apk</span> release link
              (from GitHub Releases, PWABuilder, or Firebase Hosting). Once saved, the{' '}
              <strong>Download Signed Android APK (.apk)</strong> button activates instantly for all
              captains and players on every device.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Signed Android APK Direct HTTPS URL
                </label>
                <input
                  type="url"
                  value={apkUrl}
                  onChange={(e) => setApkUrl(e.target.value)}
                  placeholder="https://github.com/your-org/genz-auction/releases/download/v1.0.0/generation-z-esports-auction.apk"
                  className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">APK Version</label>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={apkVersion}
                    onChange={(e) => setApkVersion(e.target.value)}
                    placeholder="1.0.0"
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Signing Cert SHA-256 (Optional TWA)
                  </label>
                  <input
                    type="text"
                    maxLength={128}
                    value={apkSha256}
                    onChange={(e) => setApkSha256(e.target.value)}
                    placeholder="AA:BB:CC:..."
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs font-mono text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Release Notes</label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={apkNotes}
                  onChange={(e) => setApkNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              Publish APK Download for All Devices
            </button>
          </form>

          <div className="lg:col-span-5 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">
              How to Build Your Signed .APK (1 Min)
            </h2>
            <ol className="text-xs text-zinc-300 space-y-3 list-decimal list-inside leading-relaxed">
              <li>
                <strong>Fastest (Browser):</strong> Open{' '}
                <a
                  href={`https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(
                    typeof window !== 'undefined' ? window.location.origin : '',
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#E11D2E] hover:underline font-medium"
                >
                  PWABuilder
                </a>{' '}
                with your published app URL, click <strong>Package For Stores → Android</strong>,
                and download the signed <span className="font-mono">.apk</span>.
              </li>
              <li>
                <strong>Automated CI (GitHub Actions):</strong> Run the included workflow{' '}
                <span className="font-mono text-zinc-200">
                  .github/workflows/build-android-apk.yml
                </span>{' '}
                to compile &amp; sign <span className="font-mono">app-release-signed.apk</span>{' '}
                automatically with JDK 17 + Android SDK + Google Bubblewrap.
              </li>
              <li>
                <strong>Host &amp; Publish:</strong> Upload the signed{' '}
                <span className="font-mono">.apk</span> to a GitHub Release (or set{' '}
                <span className="font-mono">ANDROID_APK_URL</span> in Secrets) and paste the HTTPS
                link on the left.
              </li>
            </ol>
            <div className="pt-2 border-t border-zinc-800 flex items-center justify-between text-xs text-zinc-400">
              <span>Package ID</span>
              <span className="font-mono text-zinc-200">com.generationzesports.auction</span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: 10-DAY RECYCLE BIN (MAIN SUPER ADMIN ONLY) */}
      {subTab === 'recycle-bin' && isPrimarySuperAdmin && (
        <RecycleBinPanel
          items={recycleBinItems}
          isPrimarySuperAdmin={isPrimarySuperAdmin}
          onRestoredItem={(item) => {
            if (item.entityType === 'tournament') {
              onSelectTournament(item.sourceId);
            }
          }}
        />
      )}

      {/* TAB 7: OWNER WEB RESET CENTER (PRIMARY OWNER ONLY) */}
      {subTab === 'owner-reset' && isPrimarySuperAdmin && (
        <div className="space-y-6">
          <div className="rounded-xl bg-[#121216] border border-red-900/50 p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#E11D2E] shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  Main Owner Full Reset Center
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5 max-w-2xl">
                  Primary Owner ({SUPER_ADMIN_EMAIL}) can remove or reset any part of the live
                  platform anytime—individual modules, full tournament data, or a complete Web
                  Factory Reset.
                </p>
              </div>
            </div>
            {selectedTournament && (
              <div className="text-xs font-mono text-zinc-300 bg-[#09090B] border border-zinc-800 px-3 py-1.5 rounded-lg">
                Target: <span className="text-[#E11D2E] font-semibold">{selectedTournament.name}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Selected Tournament Granular Resets */}
            <div className="bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-4">
              <div className="border-b border-zinc-800 pb-3">
                <h3 className="font-display text-lg font-semibold text-white">
                  Selected Tournament Controls
                </h3>
                <p className="text-xs text-zinc-400">
                  {selectedTournament
                    ? `Reset specific modules inside ${selectedTournament.name}`
                    : 'Select a tournament from the top bar to target tournament resets.'}
                </p>
              </div>

              {selectedTournament ? (
                <div className="space-y-2.5">
                  {(
                    [
                      {
                        key: 'live-block',
                        title: 'Reset Live Auction Block',
                        desc: 'Clears the active player & countdown timer back to Available.',
                        btn: 'Reset Block',
                      },
                      {
                        key: 'bids-ledger',
                        title: 'Clear Live Bids Ticker',
                        desc: 'Removes all recorded bid events in the selected tournament.',
                        btn: 'Clear Bids',
                      },
                      {
                        key: 'draft-history',
                        title: 'Clear Draft History Ledger',
                        desc: 'Deletes finalized pick rows from the Draft History report.',
                        btn: 'Clear History',
                      },
                      {
                        key: 'reset-all-rosters',
                        title: 'Reset All Team Rosters (Sold -> Unsold & Refund)',
                        desc: 'Moves all drafted players back to Unsold and refunds 100% of spent VC to every team purse.',
                        btn: 'Reset Rosters',
                      },
                      {
                        key: 'full-auction',
                        title: 'Reset Entire Auction & Draft',
                        desc: 'Refunds all team purses to total, resets rosters to 0, puts all players Available, clears bids & draft history.',
                        btn: 'Reset Auction',
                      },
                      {
                        key: 'standings',
                        title: 'Reset Points Table & Standings',
                        desc: 'Zeros W/D/L, Points, GF/GA across all competing teams.',
                        btn: 'Reset Points',
                      },
                      {
                        key: 'player-stats',
                        title: 'Reset Player Match Stats',
                        desc: 'Resets matches, wins, goals, assists & MVPs to 0.',
                        btn: 'Reset Stats',
                      },
                      {
                        key: 'fixtures',
                        title: 'Clear All Fixtures & Knockouts',
                        desc: 'Deletes every Matchday and Knockout fixture.',
                        btn: 'Clear Fixtures',
                      },
                      {
                        key: 'chat',
                        title: 'Clear Live Chat Room',
                        desc: 'Deletes all messages in live auction chat.',
                        btn: 'Clear Chat',
                      },
                      {
                        key: 'voice',
                        title: 'Clear Voice Call Room',
                        desc: 'Disconnects all peers and wipes WebRTC voice call state.',
                        btn: 'Reset Voice',
                      },
                      {
                        key: 'trn-music',
                        title: 'Clear Tournament Music Playlist',
                        desc: 'Removes all tournament music tracks and active playback.',
                        btn: 'Clear Music',
                      },
                    ] as const
                  ).map((row) => (
                    <div
                      key={row.key}
                      className="flex flex-wrap items-center justify-between gap-3 bg-[#09090B] border border-zinc-800/90 rounded-lg px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-white">{row.title}</div>
                        <div className="text-[11px] text-zinc-400">{row.desc}</div>
                      </div>
                      {confirmResetAction === row.key ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRunOwnerResetAction(row.key)}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmResetAction('')}
                            className="px-2 py-1 text-[11px] bg-zinc-800 text-zinc-300 rounded"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmResetAction(row.key)}
                          className="px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          {row.btn}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-10 text-center text-xs text-zinc-500">
                  No tournament selected.
                </div>
              )}
            </div>

            {/* Global Web Resets & Factory Reset */}
            <div className="space-y-6">
              {selectedTournament && (
                <div className="bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-3">
                  <h3 className="font-display text-lg font-semibold text-white">
                    Full Wipe / Delete Selected Tournament
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Remove all teams, players, fixtures, chat, and bids inside{' '}
                    <strong className="text-white">{selectedTournament.name}</strong> or remove the
                    entire tournament.
                  </p>
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    {confirmResetAction === 'wipe-tournament' ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRunOwnerResetAction('wipe-tournament')}
                          className="px-3 py-2 text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white rounded-lg"
                        >
                          Confirm Wipe All Data
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmResetAction('')}
                          className="px-3 py-2 text-xs bg-zinc-800 text-zinc-300 rounded-lg"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmResetAction('wipe-tournament')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-amber-950/60 hover:bg-amber-900/70 border border-amber-700/60 text-amber-200 rounded-lg"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Wipe All Tournament Data
                      </button>
                    )}

                    {confirmResetAction === 'delete-tournament' ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRunOwnerResetAction('delete-tournament')}
                          className="px-3 py-2 text-xs font-semibold bg-red-600 hover:bg-red-500 text-white rounded-lg"
                        >
                          Confirm Delete Tournament
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmResetAction('')}
                          className="px-3 py-2 text-xs bg-zinc-800 text-zinc-300 rounded-lg"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmResetAction('delete-tournament')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-red-950/60 hover:bg-red-900/70 border border-red-800/70 text-red-200 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Tournament
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-3">
                <h3 className="font-display text-lg font-semibold text-white">
                  Global Web App Controls
                </h3>
                <div className="space-y-2.5">
                  {(
                    [
                      {
                        key: 'global-music',
                        title: 'Reset Global Web Music Playlist',
                        desc: 'Deletes all global music tracks & playback config.',
                        btn: 'Reset Music',
                      },
                      {
                        key: 'apk-config',
                        title: 'Reset Android APK Distribution Config',
                        desc: 'Clears the published signed APK download link & release notes.',
                        btn: 'Reset APK',
                      },
                      {
                        key: 'remove-admins',
                        title: `Remove All Co-Admins (${admins.length})`,
                        desc: 'Revokes every delegated admin (keeps Primary Owner intact).',
                        btn: 'Remove Co-Admins',
                      },
                      {
                        key: 'empty-recycle',
                        title: `Empty 10-Day Recycle Bin (${recycleBinItems.length})`,
                        desc: 'Permanently purges all deleted snapshots in Recycle Bin.',
                        btn: 'Empty Bin',
                      },
                    ] as const
                  ).map((row) => (
                    <div
                      key={row.key}
                      className="flex flex-wrap items-center justify-between gap-3 bg-[#09090B] border border-zinc-800 rounded-lg px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-white">{row.title}</div>
                        <div className="text-[11px] text-zinc-400">{row.desc}</div>
                      </div>
                      {confirmResetAction === row.key ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRunOwnerResetAction(row.key)}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmResetAction('')}
                            className="px-2 py-1 text-[11px] bg-zinc-800 text-zinc-300 rounded"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmResetAction(row.key)}
                          className="px-3 py-1.5 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-md whitespace-nowrap"
                        >
                          {row.btn}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-red-950/20 border border-red-900/60 rounded-xl p-6 space-y-3">
                <div className="flex items-center gap-2 text-[#E11D2E]">
                  <AlertTriangle className="w-5 h-5" />
                  <h3 className="font-display text-lg font-bold text-white">
                    Factory Reset Entire Web App
                  </h3>
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Permanently deletes every tournament, team, player, bid, fixture, chat message,
                  music track, APK release config, co-admin, and Recycle Bin snapshot across the
                  entire web app. Type <span className="font-mono font-bold text-white">RESET WEB</span>{' '}
                  below to enable Factory Reset.
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="text"
                    value={factoryResetText}
                    onChange={(e) => setFactoryResetText(e.target.value)}
                    placeholder="Type RESET WEB to unlock"
                    className="flex-1 min-w-[200px] px-3 py-2 bg-[#09090B] border border-red-900/70 focus:border-[#E11D2E] rounded-lg text-xs font-mono text-white outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy || factoryResetText.trim().toUpperCase() !== 'RESET WEB'}
                    onClick={() => void handleRunOwnerResetAction('factory-reset')}
                    className="px-4 py-2 text-xs font-bold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-40 text-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    Factory Reset Web
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full Edit Tournament Modal */}
      {editTrnModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-tournament-modal-title"
        >
          <form
            onSubmit={handleSaveEditTournament}
            className="w-full max-w-lg rounded-xl bg-[#121216] border border-zinc-800 overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-[#E11D2E]" />
                <h2
                  id="edit-tournament-modal-title"
                  className="font-display text-lg font-semibold text-white"
                >
                  Edit Tournament Details
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditTrnModal(null)}
                className="p-1.5 text-zinc-400 hover:text-white rounded-md"
                aria-label="Close edit tournament modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Tournament Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={editTrnName}
                  onChange={(e) => setEditTrnName(e.target.value)}
                  className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Game Title</label>
                  <input
                    type="text"
                    required
                    value={editTrnGame}
                    onChange={(e) => setEditTrnGame(e.target.value)}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Season</label>
                  <input
                    type="text"
                    required
                    value={editTrnSeason}
                    onChange={(e) => setEditTrnSeason(e.target.value)}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Default Budget</label>
                  <input
                    type="number"
                    min={100}
                    max={10000000}
                    required
                    value={editTrnBudget}
                    onChange={(e) => setEditTrnBudget(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm font-mono text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Max Players</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={editTrnRosterLimit}
                    onChange={(e) => setEditTrnRosterLimit(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm font-mono text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Timer (s)</label>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    required
                    value={editTrnTimer}
                    onChange={(e) => setEditTrnTimer(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm font-mono text-white outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Playing Lineup (Starters)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    required
                    value={editTrnPlayingLineup}
                    onChange={(e) => setEditTrnPlayingLineup(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Substitutes Allowed (Subs)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    required
                    value={editTrnSubLimit}
                    onChange={(e) => setEditTrnSubLimit(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Visibility</label>
                  <select
                    value={editTrnVisibility}
                    onChange={(e) => setEditTrnVisibility(e.target.value as TournamentVisibility)}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm text-white outline-none"
                  >
                    <option value="public">Public (Visible to Visitors)</option>
                    <option value="private">Private (Admins &amp; Captains Only)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Status</label>
                  <select
                    value={editTrnStatus}
                    onChange={(e) => setEditTrnStatus(e.target.value as TournamentStatus)}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm text-white outline-none"
                  >
                    <option value="setup">Setup</option>
                    <option value="live">Live</option>
                    <option value="paused">Paused</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
              </div>
              {(editTrnModal.logoUrl || editTrnModal.imageUrl) && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {editTrnModal.logoUrl && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        void updateTournamentSettings(editTrnModal.id, {logoUrl: ''});
                        setEditTrnModal({...editTrnModal, logoUrl: ''});
                      }}
                      className="px-2.5 py-1 text-xs bg-red-950/50 hover:bg-red-900/60 border border-red-800/60 text-red-200 rounded"
                    >
                      Remove Logo
                    </button>
                  )}
                  {editTrnModal.imageUrl && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        void updateTournamentSettings(editTrnModal.id, {imageUrl: ''});
                        setEditTrnModal({...editTrnModal, imageUrl: ''});
                      }}
                      className="px-2.5 py-1 text-xs bg-red-950/50 hover:bg-red-900/60 border border-red-800/60 text-red-200 rounded"
                    >
                      Remove Banner
                    </button>
                  )}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTrnModal(null)}
                  className="px-4 py-2 text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white rounded-lg"
                >
                  {busy ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Full Edit Player & Team Assignment Modal */}
      {editPlayerModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-player-modal-title"
        >
          <form
            onSubmit={handleSaveEditPlayer}
            className="w-full max-w-lg rounded-xl bg-[#121216] border border-zinc-800 overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-[#E11D2E]" />
                <h2
                  id="edit-player-modal-title"
                  className="font-display text-lg font-semibold text-white"
                >
                  Modify Player Details &amp; Assignment
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditPlayerModal(null)}
                className="p-1.5 text-zinc-400 hover:text-white rounded-md"
                aria-label="Close edit player modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Player Full Name</label>
                  <input
                    type="text"
                    required
                    value={editPlrName}
                    onChange={(e) => setEditPlrName(e.target.value)}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">In-Game Name (IGN)</label>
                  <input
                    type="text"
                    value={editPlrIgn}
                    onChange={(e) => setEditPlrIgn(e.target.value)}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Designation / Role</label>
                  <input
                    type="text"
                    value={editPlrRole}
                    onChange={(e) => setEditPlrRole(e.target.value)}
                    placeholder="CF / AMF / GK / IGL"
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Tier</label>
                  <select
                    value={editPlrTier}
                    onChange={(e) => setEditPlrTier(e.target.value as PlayerTier)}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm text-white outline-none"
                  >
                    <option value="">None</option>
                    <option value="Marquee">Marquee</option>
                    <option value="Elite">Elite</option>
                    <option value="Pro">Pro</option>
                    <option value="Rising">Rising</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Division (1–10)</label>
                  <select
                    value={editPlrDivision ?? ''}
                    onChange={(e) => {
                      const nextDiv = parseOptionalDivision(e.target.value);
                      setEditPlrDivision(nextDiv);
                      setEditPlrBasePriceStr(
                        hasPlayerDivision(nextDiv)
                          ? String(getDivisionDefaultBasePrice(nextDiv))
                          : '0',
                      );
                    }}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm font-mono text-white outline-none"
                  >
                    <option value="">Blank</option>
                    {DIVISIONS.map((d) => (
                      <option key={d} value={d}>
                        Division {d} ({getDivisionDefaultBasePrice(d)} vc)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Base Value (vc)</label>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={editPlrBasePriceStr}
                    onChange={(e) => setEditPlrBasePriceStr(e.target.value)}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-sm font-mono text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">Bio / Stats Summary</label>
                <input
                  type="text"
                  maxLength={180}
                  value={editPlrStats}
                  onChange={(e) => setEditPlrStats(e.target.value)}
                  className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-xs text-white outline-none"
                />
              </div>

              <div className="pt-2 border-t border-zinc-800 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">Auction Status</label>
                    <select
                      value={editPlrStatus}
                      onChange={(e) =>
                        setEditPlrStatus(e.target.value as 'available' | 'unsold' | 'sold')
                      }
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-xs text-white outline-none"
                    >
                      <option value="available">Available (Refunds VC if sold)</option>
                      <option value="unsold">Unsold (Refunds VC if sold)</option>
                      <option value="sold">Sold / Assigned to Team</option>
                    </select>
                  </div>
                  {editPlrStatus === 'sold' && (
                    <>
                      <div>
                        <label className="block text-xs text-zinc-400 mb-1">Assigned Team</label>
                        <select
                          value={editPlrTeamId}
                          onChange={(e) => setEditPlrTeamId(e.target.value)}
                          className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-xs text-white outline-none"
                        >
                          {teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-zinc-400 mb-1">Sold VC</label>
                        <input
                          type="number"
                          min={0}
                          step={50}
                          value={editPlrSoldPriceStr}
                          onChange={(e) => setEditPlrSoldPriceStr(e.target.value)}
                          className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 rounded-lg text-xs font-mono text-white outline-none"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditPlayerModal(null)}
                  className="px-4 py-2 text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white rounded-lg"
                >
                  {busy ? 'Saving...' : 'Save Player Changes'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Player Gmail Login & Overall Growth Editor Modal */}
      {growthModalPlayer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="player-growth-modal-title"
        >
          <form
            onSubmit={handleSavePlayerGrowth}
            className="w-full max-w-lg rounded-xl bg-[#121216] border border-zinc-800 overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <TrendingUp className="w-4 h-4 text-[#E11D2E]" />
                <div>
                  <h2
                    id="player-growth-modal-title"
                    className="font-display text-lg font-semibold text-white"
                  >
                    Division, WhatsApp, Mail &amp; Growth
                  </h2>
                  <p className="text-xs text-zinc-400">
                    {growthModalPlayer.name}
                    {growthModalPlayer.ign ? ` (${growthModalPlayer.ign})` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGrowthModalPlayer(null)}
                className="p-1.5 text-zinc-400 hover:text-white rounded-md"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Bidding Division (1–10)
                  </label>
                  <select
                    value={growthDivision ?? ''}
                    onChange={(e) => {
                      const nextDiv = parseOptionalDivision(e.target.value);
                      setGrowthDivision(nextDiv);
                      setGrowthBasePriceStr(
                        hasPlayerDivision(nextDiv)
                          ? String(getDivisionDefaultBasePrice(nextDiv))
                          : '0',
                      );
                    }}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                  >
                    <option value="">Blank (Hidden on Card)</option>
                    {DIVISIONS.map((div) => (
                      <option key={div} value={div}>
                        Division {div} ({getDivisionDefaultBasePrice(div)} vc)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Base Value (vc · Auto)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={growthBasePriceStr}
                    onChange={(e) => setGrowthBasePriceStr(e.target.value)}
                    placeholder="200 / 100 / 50"
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Player WhatsApp Number
                  </label>
                  <input
                    type="tel"
                    maxLength={25}
                    value={growthWhatsapp}
                    onChange={(e) => setGrowthWhatsapp(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Player Gmail Address (Optional — Enables Player Portal Login)
                </label>
                <input
                  type="email"
                  maxLength={120}
                  value={growthEmail}
                  onChange={(e) => setGrowthEmail(e.target.value)}
                  placeholder="player@gmail.com"
                  className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono text-white outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Starting / Base Rating (0000)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={growthBaseRatingStr}
                    onChange={(e) =>
                      setGrowthBaseRatingStr(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    onBlur={() =>
                      setGrowthBaseRatingStr(formatRating(parseRatingInput(growthBaseRatingStr)))
                    }
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Current Rating (0000, Blank = Hide)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={growthCurrRatingStr}
                    placeholder="Blank to hide"
                    onChange={(e) =>
                      setGrowthCurrRatingStr(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    onBlur={() => {
                      if (growthCurrRatingStr.trim() !== '') {
                        setGrowthCurrRatingStr(formatRating(parseRatingInput(growthCurrRatingStr)));
                      }
                    }}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Matches Played</label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    required
                    value={growthMatches}
                    onChange={(e) => setGrowthMatches(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Wins</label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    required
                    value={growthWins}
                    onChange={(e) => setGrowthWins(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-400 mb-1">MVP Awards</label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    required
                    value={growthMvps}
                    onChange={(e) => setGrowthMvps(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-sm font-mono tabular-nums text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  Coach &amp; Admin Growth Notes
                </label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={growthFeedback}
                  onChange={(e) => setGrowthFeedback(e.target.value)}
                  placeholder="Strong finishing growth this split, +120 rating progression, clutch tournament form..."
                  className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setGrowthModalPlayer(null)}
                  className="px-4 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white rounded-lg transition-colors"
                >
                  {busy ? 'Saving...' : 'Save Player Access & Growth'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {soundStudioTournament && (
        <OutcomeSoundStudioModal
          isOpen={Boolean(soundStudioTournament)}
          tournament={
            tournaments.find((t) => t.id === soundStudioTournament.id) || soundStudioTournament
          }
          onClose={() => setSoundStudioTournament(null)}
          onPreviewCelebration={(outcome) => onPreviewCelebration?.(outcome)}
        />
      )}
    </div>
  );
};
