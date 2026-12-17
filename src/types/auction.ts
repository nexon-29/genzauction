import type {Timestamp} from 'firebase/firestore';

export type TournamentStatus = 'setup' | 'live' | 'paused' | 'completed';
export type TournamentVisibility = 'public' | 'private';
export type PlayerTier = '' | 'Marquee' | 'Elite' | 'Pro' | 'Rising';
export type PlayerStatus = 'available' | 'live' | 'sold' | 'unsold';
export type PlayerAvatarKey = 'one' | 'two' | 'crest' | 'monogram';

export interface AdminRecord {
  id: string;
  email: string;
  displayName: string;
  role: 'super_admin' | 'admin';
  status: 'active' | 'suspended';
  addedBy: string;
  addedByEmail: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AppDistributionConfig {
  apkDownloadUrl: string;
  apkVersion: string;
  releaseNotes: string;
  packageId: string;
  sha256Fingerprint: string;
  updatedBy: string;
  updatedAt: Timestamp | null;
}

export interface WebMusicConfig {
  activeTrackId: string;
  startedAtMs?: number;
  positionSec?: number;
  isStopped?: boolean;
  stationVolume?: number;
  updatedBy: string;
  updatedAt: Timestamp | null;
}

export type OutcomeSoundPreset =
  | 'stadium_fanfare'
  | 'gavel_slam'
  | 'victory_horn'
  | 'low_buzzer'
  | 'descending_chime'
  | 'none';

export interface Tournament {
  id: string;
  name: string;
  gameTitle: string;
  season: string;
  status: TournamentStatus;
  visibility: TournamentVisibility;
  defaultBudget: number;
  rosterLimit: number;
  pickTimerSeconds: number;
  activePlayerId: string;
  activeBidAmount: number;
  activeBidderTeamId: string;
  activeBidderTeamName: string;
  activeBidderCaptainName: string;
  timerEndsAt: number;
  simulationMode: boolean;
  playingLineupCount?: number;
  subLimitCount?: number;
  logoUrl?: string;
  imageUrl?: string;
  musicTracks?: AuctionMusicTrack[];
  musicAutoplay?: boolean;
  activeMusicTrackId?: string;
  soldSoundUrl?: string;
  soldSoundName?: string;
  soldSoundPreset?: OutcomeSoundPreset;
  unsoldSoundUrl?: string;
  unsoldSoundName?: string;
  unsoldSoundPreset?: OutcomeSoundPreset;
  outcomeSoundVolume?: number;
  speakOutcomeAnnouncement?: boolean;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AuctionMusicTrack {
  id: string;
  scope?: 'global';
  tournamentId?: string;
  title: string;
  url: string;
  orderIndex?: number;
  durationSec?: number;
  createdBy?: string;
  createdAt?: Timestamp | null;
}

export interface Team {
  id: string;
  tournamentId: string;
  name: string;
  shortCode: string;
  accentColor: string;
  poolGroup?: string;
  logoUrl?: string;
  captainName: string;
  captainPhotoUrl?: string;
  captainUid: string;
  budgetTotal: number;
  budgetSpent: number;
  budgetRemaining: number;
  rosterCount: number;
  rosterLimit: number;
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  points: number;
  goalsFor?: number;
  goalsAgainst?: number;
  netRating: number;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface TeamSecret {
  id: string;
  tournamentId: string;
  teamId: string;
  captainEmail: string;
  captainWhatsapp?: string;
  captainUid: string;
  passwordHash: string;
  passwordSalt: string;
  passwordIterations: number;
  passwordLocked?: boolean;
  passwordMode?: 'auto' | 'manual';
  passwordUpdatedAt?: number;
  passwordUpdatedBy?: string;
  savedPassword?: string;
  encryptedVaultCiphertext: string;
  encryptedVaultIv: string;
  otpVerifiedAt: number;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface DecryptedTeamVault {
  scoutingNotes: string;
  targetPlayers: string;
  maxBidCapNote: string;
  confidentialContracts: {
    playerName: string;
    privateTag: string;
    valuation: number;
  }[];
  lastEncryptedAt: string;
}

export interface Player {
  id: string;
  tournamentId: string;
  name: string;
  ign: string;
  role: string;
  tier: PlayerTier;
  division?: number | null;
  rating?: number | null;
  basePrice: number;
  soldPrice: number;
  status: PlayerStatus;
  soldToTeamId: string;
  soldToTeamName: string;
  avatarKey: PlayerAvatarKey;
  photoUrl?: string;
  statsSummary: string;
  matchesPlayed?: number;
  matchWins?: number;
  matchDraws?: number;
  matchLosses?: number;
  startsCount?: number;
  subsCount?: number;
  matchScoreTotal?: number;
  goals?: number;
  assists?: number;
  mvpAwards?: number;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PlayerProfile {
  id: string;
  tournamentId: string;
  playerId: string;
  playerEmail: string;
  whatsappNumber?: string;
  playerUid: string;
  baseRating: number;
  matchesPlayed: number;
  wins: number;
  mvpAwards: number;
  winRate: number;
  coachFeedback: string;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface BidEvent {
  id: string;
  tournamentId: string;
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  captainName: string;
  bidderUid: string;
  increment: 0 | 50 | 100;
  amount: number;
  createdAt: Timestamp | null;
}

export interface DraftHistoryRecord {
  id: string;
  tournamentId: string;
  pickNumber: number;
  playerId: string;
  playerName: string;
  playerIgn: string;
  playerRole: string;
  basePrice: number;
  finalPrice: number;
  outcome: 'sold' | 'unsold';
  teamId: string;
  teamName: string;
  captainName: string;
  recordedBy: string;
  createdAt: Timestamp | null;
}

export type FixtureStage = 'league' | 'knockout';
export type FixtureStatus = 'scheduled' | 'completed';
export type FixturePlayerRole = 'starter' | 'sub';

export interface FixturePlayerEntry {
  playerId: string;
  teamId: string;
  role: FixturePlayerRole;
  replacedPlayerId?: string;
  goals: number;
  assists: number;
  matchScore?: number;
  mvp: boolean;
}

export interface TournamentFixture {
  id: string;
  tournamentId: string;
  stage: FixtureStage;
  poolGroup?: string;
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
  homeTeamPoints?: number | null;
  awayTeamPoints?: number | null;
  playerStats?: FixturePlayerEntry[];
  status: FixtureStatus;
  winnerTeamId: string;
  nextFixtureId: string;
  nextFixtureSlot: '' | 'home' | 'away';
  notes: string;
  createdBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type ChatSenderRole = 'super_admin' | 'admin' | 'captain' | 'player' | 'member' | 'viewer';
export type ChatMessageType = 'text' | 'voice';

export interface ChatMessage {
  id: string;
  tournamentId: string;
  senderUid: string;
  senderName: string;
  senderRole: ChatSenderRole;
  teamId: string;
  teamTag: string;
  accentColor: string;
  text: string;
  messageType?: ChatMessageType;
  audioDataUrl?: string;
  audioDurationSec?: number;
  createdAt: Timestamp | null;
}

export type AppSection =
  | 'auction'
  | 'admin'
  | 'players'
  | 'standings'
  | 'my-profile'
  | 'vault'
  | 'history';

export type VoiceCallRole = 'super_admin' | 'admin' | 'captain' | 'player' | 'member' | 'viewer';
export type VoiceSignalType = 'offer' | 'answer' | 'ice';

export interface VoiceCallPeer {
  id: string;
  peerId?: string;
  tournamentId: string;
  uid: string;
  sessionId?: string;
  targetUid?: string;
  displayName: string;
  role: VoiceCallRole;
  teamId: string;
  teamName: string;
  teamTag: string;
  accentColor: string;
  muted: boolean;
  deafened: boolean;
  ringRequestedAt: number;
  joinedAt: Timestamp | null;
  lastSeenAt: Timestamp | null;
}

export interface VoiceCallSignal {
  id: string;
  tournamentId: string;
  fromUid: string;
  toUid: string;
  fromPeerId?: string;
  toPeerId?: string;
  senderTeamId: string;
  type: VoiceSignalType;
  payload: string;
  createdAt: Timestamp | null;
}

export interface UnlockedCaptainSession {
  tournamentId: string;
  teamId: string;
  captainEmail: string;
  teamName: string;
  captainName: string;
  verifiedAt: number;
  sessionProof: string;
  passphraseInMemory: string;
  passwordHashSnapshot?: string;
  passwordUpdatedAt?: number;
}

export type RecycleBinEntityType =
  | 'tournament'
  | 'team'
  | 'player'
  | 'admin'
  | 'music_track'
  | 'fixture_batch'
  | 'chat_message';

export interface RecycleBinItem {
  id: string;
  entityType: RecycleBinEntityType;
  title: string;
  subtitle: string;
  tournamentId: string;
  tournamentName: string;
  sourcePath: string;
  sourceId: string;
  payload: Record<string, unknown>;
  deletedByUid: string;
  deletedByEmail: string;
  deletedAt: Timestamp | null;
  deletedAtMs: number;
  expiresAtMs: number;
}

