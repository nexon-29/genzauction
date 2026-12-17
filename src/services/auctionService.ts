import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {auth, db, handleFirestoreError, OperationType, SUPER_ADMIN_EMAIL} from '../firebase';
import {
  createDefaultVault,
  encryptTeamVault,
  generateAdminTeamPassword,
  generateSaltHex,
  hashTeamPassword,
  PBKDF2_ITERATIONS,
} from '../lib/crypto';
import {
  calculateTeamBidAllowance,
  getDivisionDefaultBasePrice,
  hasPlayerDivision,
  hasPlayerRating,
  parseOptionalDivision,
  sanitizeMediaUrl,
  sanitizeWhatsAppNumber,
} from '../lib/media';
import {
  computePlayerStatsFromFixtures,
  computeStandingsFromLeagueFixtures,
  generateKnockoutBracketFixtures,
  generateTwoLegLeagueFixtures,
} from '../lib/fixturesGenerator';
import type {
  AuctionMusicTrack,
  ChatMessage,
  ChatSenderRole,
  DecryptedTeamVault,
  FixturePlayerEntry,
  OutcomeSoundPreset,
  Player,
  PlayerAvatarKey,
  PlayerProfile,
  PlayerTier,
  RecycleBinEntityType,
  RecycleBinItem,
  Team,
  TeamSecret,
  Tournament,
  TournamentFixture,
  TournamentStatus,
  VoiceCallRole,
  VoiceCallSignal,
  VoiceSignalType,
} from '../types/auction';

export const RECYCLE_BIN_RETENTION_DAYS = 10;
export const RECYCLE_BIN_RETENTION_MS = RECYCLE_BIN_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const MAX_RECYCLE_PAYLOAD_BYTES = 820_000;

function makeSafeId(prefix: string): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes)
    .map((b) => b.toString(36))
    .join('')
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 6);
  return `${prefix}_${Date.now().toString(36)}_${rand || 'x9a1'}`;
}

function sanitizeForRecyclePayload(value: unknown, stripLargeDataUrls = false): unknown {
  if (value === null || value === undefined) return null;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toMillis' in value &&
    typeof (value as {toMillis?: () => number}).toMillis === 'function'
  ) {
    return (value as {toMillis: () => number}).toMillis();
  }
  if (typeof value === 'string') {
    if (stripLargeDataUrls && value.startsWith('data:') && value.length > 8000) {
      return '';
    }
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForRecyclePayload(item, stripLargeDataUrls));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      if (k === 'createdAt' || k === 'updatedAt') continue;
      out[k] = sanitizeForRecyclePayload(v, stripLargeDataUrls);
    }
    return out;
  }
  return String(value);
}

function fitRecyclePayload(rawPayload: Record<string, unknown>): Record<string, unknown> {
  const clean = sanitizeForRecyclePayload(rawPayload, false) as Record<string, unknown>;
  try {
    if (JSON.stringify(clean).length <= MAX_RECYCLE_PAYLOAD_BYTES) {
      return clean;
    }
  } catch {
    // fallback below
  }
  const compact = sanitizeForRecyclePayload(rawPayload, true) as Record<string, unknown>;
  return compact;
}

async function saveToRecycleBin(input: {
  entityType: RecycleBinEntityType;
  title: string;
  subtitle: string;
  tournamentId?: string;
  tournamentName?: string;
  sourcePath: string;
  sourceId: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in as Admin first.');

  const deletedAtMs = Date.now();
  const expiresAtMs = deletedAtMs + RECYCLE_BIN_RETENTION_MS;
  const binId = makeSafeId('bin');
  const safePayload = fitRecyclePayload(input.payload);
  const path = `recycleBin/${binId}`;

  try {
    await setDoc(doc(db, 'recycleBin', binId), {
      entityType: input.entityType,
      title: (input.title || 'Deleted Item').trim().slice(0, 140) || 'Deleted Item',
      subtitle: (input.subtitle || '').trim().slice(0, 240),
      tournamentId: (input.tournamentId || '').trim().slice(0, 128),
      tournamentName: (input.tournamentName || '').trim().slice(0, 120),
      sourcePath: input.sourcePath.trim().slice(0, 260),
      sourceId: input.sourceId.trim().slice(0, 140),
      payload: safePayload,
      deletedByUid: user.uid,
      deletedByEmail: (user.email || '').trim().toLowerCase().slice(0, 120),
      deletedAt: serverTimestamp(),
      deletedAtMs,
      expiresAtMs,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addDelegatedAdmin(input: {
  email: string;
  displayName: string;
  role?: 'admin' | 'super_admin';
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error('Sign in as Primary Super Admin first.');

  const normalizedEmail = input.email.trim().toLowerCase().slice(0, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('Enter a valid Gmail address for the new admin.');
  }

  const path = `admins/${normalizedEmail}`;
  try {
    await setDoc(doc(db, 'admins', normalizedEmail), {
      email: normalizedEmail,
      displayName: input.displayName.trim().slice(0, 100),
      role: input.role || 'admin',
      status: 'active',
      addedBy: user.uid,
      addedByEmail: user.email.toLowerCase(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleDelegatedAdminStatus(
  adminEmail: string,
  nextStatus: 'active' | 'suspended',
): Promise<void> {
  const normalizedEmail = adminEmail.trim().toLowerCase();
  const path = `admins/${normalizedEmail}`;
  try {
    await updateDoc(doc(db, 'admins', normalizedEmail), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeDelegatedAdmin(adminEmail: string): Promise<void> {
  const normalizedEmail = adminEmail.trim().toLowerCase();
  const path = `admins/${normalizedEmail}`;
  try {
    const adminRef = doc(db, 'admins', normalizedEmail);
    const snap = await getDoc(adminRef);
    if (snap.exists()) {
      const data = snap.data();
      await saveToRecycleBin({
        entityType: 'admin',
        title: String(data.displayName || normalizedEmail),
        subtitle: `${data.role === 'super_admin' ? 'Co-Super Admin' : 'Co-Admin'} · ${normalizedEmail}`,
        tournamentId: '',
        tournamentName: 'Global Admin Registry',
        sourcePath: path,
        sourceId: normalizedEmail,
        payload: {
          admin: data,
        },
      });
    }
    await deleteDoc(adminRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAppDistributionConfig(input: {
  apkDownloadUrl: string;
  apkVersion: string;
  releaseNotes: string;
  packageId: string;
  sha256Fingerprint: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Admin first.');

  const cleanUrl = input.apkDownloadUrl.trim().slice(0, 500);
  if (cleanUrl && !/^https:\/\/[^\s]+$/.test(cleanUrl)) {
    throw new Error('APK download URL must start with https://');
  }

  const path = 'appConfig/distribution';
  try {
    await setDoc(doc(db, 'appConfig', 'distribution'), {
      apkDownloadUrl: cleanUrl,
      apkVersion: input.apkVersion.trim().slice(0, 32) || '1.0.0',
      releaseNotes: input.releaseNotes.trim().slice(0, 400),
      packageId: input.packageId.trim().slice(0, 120) || 'com.generationzesports.auction',
      sha256Fingerprint: input.sha256Fingerprint.trim().slice(0, 128),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface CreateTournamentInput {
  name: string;
  gameTitle: string;
  season: string;
  defaultBudget: number;
  rosterLimit: number;
  pickTimerSeconds: number;
  playingLineupCount?: number;
  subLimitCount?: number;
  logoUrl?: string;
  imageUrl?: string;
}

export async function createTournament(input: CreateTournamentInput): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Super Admin first.');

  const tournamentId = makeSafeId('trn');
  const path = `tournaments/${tournamentId}`;
  const cleanLogoUrl = sanitizeMediaUrl(input.logoUrl);
  const cleanImageUrl = sanitizeMediaUrl(input.imageUrl);
  const rosterLimit = Math.max(1, Math.min(50, Math.round(input.rosterLimit)));
  const playingLineupCount =
    typeof input.playingLineupCount === 'number' && Number.isFinite(input.playingLineupCount)
      ? Math.max(1, Math.min(50, Math.round(input.playingLineupCount)))
      : Math.min(11, rosterLimit);
  const subLimitCount =
    typeof input.subLimitCount === 'number' && Number.isFinite(input.subLimitCount)
      ? Math.max(0, Math.min(30, Math.round(input.subLimitCount)))
      : Math.max(0, rosterLimit - playingLineupCount);
  try {
    await setDoc(doc(db, 'tournaments', tournamentId), {
      name: input.name.trim().slice(0, 120),
      gameTitle: input.gameTitle.trim().slice(0, 80),
      season: input.season.trim().slice(0, 40),
      status: 'setup' as TournamentStatus,
      visibility: 'public',
      defaultBudget: Math.max(100, Math.min(10_000_000, Math.round(input.defaultBudget))),
      rosterLimit,
      pickTimerSeconds: Math.max(5, Math.min(120, Math.round(input.pickTimerSeconds))),
      playingLineupCount,
      subLimitCount,
      activePlayerId: '',
      activeBidAmount: 0,
      activeBidderTeamId: '',
      activeBidderTeamName: '',
      activeBidderCaptainName: '',
      timerEndsAt: 0,
      simulationMode: false,
      logoUrl: cleanLogoUrl,
      imageUrl: cleanImageUrl,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return tournamentId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTournamentSettings(
  tournamentId: string,
  patch: Partial<
    Pick<
      Tournament,
      | 'name'
      | 'gameTitle'
      | 'season'
      | 'status'
      | 'visibility'
      | 'defaultBudget'
      | 'rosterLimit'
      | 'pickTimerSeconds'
      | 'playingLineupCount'
      | 'subLimitCount'
      | 'simulationMode'
      | 'timerEndsAt'
      | 'logoUrl'
      | 'imageUrl'
      | 'musicTracks'
      | 'musicAutoplay'
      | 'activeMusicTrackId'
      | 'soldSoundUrl'
      | 'soldSoundName'
      | 'soldSoundPreset'
      | 'unsoldSoundUrl'
      | 'unsoldSoundName'
      | 'unsoldSoundPreset'
      | 'outcomeSoundVolume'
      | 'speakOutcomeAnnouncement'
    >
  >,
): Promise<void> {
  const path = `tournaments/${tournamentId}`;
  const sanitizeSoundUrl = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/^https:\/\/[^\s]+$/i.test(trimmed)) {
      return trimmed.slice(0, 1000);
    }
    if (/^data:audio\/[a-zA-Z0-9.+\-;=_]+;base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
      if (trimmed.length > 380000) {
        throw new Error(
          'Uploaded audio clip is too large for live sync. Please use a shorter clip (under 270 KB) or paste an HTTPS audio link.',
        );
      }
      return trimmed;
    }
    throw new Error('Sound URL must be an HTTPS audio link or an uploaded audio file.');
  };
  const allowedPresets = new Set<OutcomeSoundPreset>([
    'stadium_fanfare',
    'gavel_slam',
    'victory_horn',
    'low_buzzer',
    'descending_chime',
    'none',
  ]);
  const nextPatch = {...patch};
  if (typeof nextPatch.name === 'string') {
    nextPatch.name = nextPatch.name.trim().slice(0, 120) || 'Tournament';
  }
  if (typeof nextPatch.gameTitle === 'string') {
    nextPatch.gameTitle = nextPatch.gameTitle.trim().slice(0, 80) || 'Esports';
  }
  if (typeof nextPatch.season === 'string') {
    nextPatch.season = nextPatch.season.trim().slice(0, 40) || 'Season 1';
  }
  if (typeof nextPatch.defaultBudget === 'number' && Number.isFinite(nextPatch.defaultBudget)) {
    nextPatch.defaultBudget = Math.max(100, Math.min(10_000_000, Math.round(nextPatch.defaultBudget)));
  }
  if (typeof nextPatch.rosterLimit === 'number') {
    nextPatch.rosterLimit = Math.max(1, Math.min(50, Math.round(nextPatch.rosterLimit)));
  }
  if (typeof nextPatch.pickTimerSeconds === 'number' && Number.isFinite(nextPatch.pickTimerSeconds)) {
    nextPatch.pickTimerSeconds = Math.max(5, Math.min(120, Math.round(nextPatch.pickTimerSeconds)));
  }
  if (
    typeof nextPatch.playingLineupCount === 'number' &&
    Number.isFinite(nextPatch.playingLineupCount)
  ) {
    nextPatch.playingLineupCount = Math.max(1, Math.min(50, Math.round(nextPatch.playingLineupCount)));
  }
  if (typeof nextPatch.subLimitCount === 'number' && Number.isFinite(nextPatch.subLimitCount)) {
    nextPatch.subLimitCount = Math.max(0, Math.min(30, Math.round(nextPatch.subLimitCount)));
  }
  if (typeof nextPatch.logoUrl === 'string') {
    nextPatch.logoUrl = sanitizeMediaUrl(nextPatch.logoUrl);
  }
  if (typeof nextPatch.imageUrl === 'string') {
    nextPatch.imageUrl = sanitizeMediaUrl(nextPatch.imageUrl);
  }
  if (typeof nextPatch.activeMusicTrackId === 'string') {
    nextPatch.activeMusicTrackId = nextPatch.activeMusicTrackId.trim().slice(0, 64);
  }
  if (typeof nextPatch.soldSoundUrl === 'string') {
    nextPatch.soldSoundUrl = sanitizeSoundUrl(nextPatch.soldSoundUrl);
  }
  if (typeof nextPatch.soldSoundName === 'string') {
    nextPatch.soldSoundName = nextPatch.soldSoundName.trim().slice(0, 120);
  }
  if (typeof nextPatch.soldSoundPreset === 'string') {
    nextPatch.soldSoundPreset = allowedPresets.has(nextPatch.soldSoundPreset as OutcomeSoundPreset)
      ? (nextPatch.soldSoundPreset as OutcomeSoundPreset)
      : 'stadium_fanfare';
  }
  if (typeof nextPatch.unsoldSoundUrl === 'string') {
    nextPatch.unsoldSoundUrl = sanitizeSoundUrl(nextPatch.unsoldSoundUrl);
  }
  if (typeof nextPatch.unsoldSoundName === 'string') {
    nextPatch.unsoldSoundName = nextPatch.unsoldSoundName.trim().slice(0, 120);
  }
  if (typeof nextPatch.unsoldSoundPreset === 'string') {
    nextPatch.unsoldSoundPreset = allowedPresets.has(nextPatch.unsoldSoundPreset as OutcomeSoundPreset)
      ? (nextPatch.unsoldSoundPreset as OutcomeSoundPreset)
      : 'low_buzzer';
  }
  if (
    typeof nextPatch.outcomeSoundVolume === 'number' &&
    Number.isFinite(nextPatch.outcomeSoundVolume)
  ) {
    nextPatch.outcomeSoundVolume = Math.max(0, Math.min(100, Math.round(nextPatch.outcomeSoundVolume)));
  }
  if (Array.isArray(nextPatch.musicTracks)) {
    const cleaned: AuctionMusicTrack[] = [];
    for (const item of nextPatch.musicTracks.slice(0, 25)) {
      const rawUrl = (item?.url || '').trim();
      if (!/^https:\/\/[^\s]+$/i.test(rawUrl)) continue;
      cleaned.push({
        id: (item?.id || makeSafeId('trk')).trim().slice(0, 64),
        title: (item?.title || 'Auction Track').trim().slice(0, 120) || 'Auction Track',
        url: rawUrl.slice(0, 500),
      });
    }
    nextPatch.musicTracks = cleaned;
  }
  try {
    await updateDoc(doc(db, 'tournaments', tournamentId), {
      ...nextPatch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Super Admin helper: updates max number of players per team (`rosterLimit`) on a tournament
 * (ongoing, setup, paused, or completed) AND synchronizes all teams in that tournament.
 */
export async function updateTournamentRosterLimit(
  tournamentId: string,
  nextRosterLimit: number,
): Promise<{rosterLimit: number; updatedTeamsCount: number}> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Super Admin first.');
  if (!Number.isFinite(nextRosterLimit)) {
    throw new Error('Enter a valid max players number between 1 and 50.');
  }

  const safeRosterLimit = Math.max(1, Math.min(50, Math.round(nextRosterLimit)));
  const path = `tournaments/${tournamentId}`;

  try {
    const teamsSnap = await getDocs(
      query(
        collection(db, 'tournaments', tournamentId, 'teams'),
        where('tournamentId', '==', tournamentId),
        limit(200),
      ),
    );

    const trnRef = doc(db, 'tournaments', tournamentId);
    const teamRefs = teamsSnap.docs.map((d) => d.ref);

    // Commit tournament + up to 400 team updates per batch
    const chunkSize = 400;
    if (teamRefs.length === 0) {
      await updateDoc(trnRef, {
        rosterLimit: safeRosterLimit,
        updatedAt: serverTimestamp(),
      });
    } else {
      for (let i = 0; i < teamRefs.length; i += chunkSize) {
        const batch = writeBatch(db);
        if (i === 0) {
          batch.update(trnRef, {
            rosterLimit: safeRosterLimit,
            updatedAt: serverTimestamp(),
          });
        }
        for (const tRef of teamRefs.slice(i, i + chunkSize)) {
          batch.update(tRef, {
            rosterLimit: safeRosterLimit,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    }

    return {
      rosterLimit: safeRosterLimit,
      updatedTeamsCount: teamRefs.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTournament(tournamentId: string): Promise<void> {
  const path = `tournaments/${tournamentId}`;
  try {
    const trnRef = doc(db, 'tournaments', tournamentId);
    const [
      trnSnap,
      teamsSnap,
      secretsSnap,
      playersSnap,
      profilesSnap,
      fixturesSnap,
      musicSnap,
      bidsSnap,
      historySnap,
      chatSnap,
      peersSnap,
      signalsSnap,
    ] = await Promise.all([
      getDoc(trnRef),
      getDocs(query(collection(db, 'tournaments', tournamentId, 'teams'), where('tournamentId', '==', tournamentId), limit(60))),
      getDocs(query(collection(db, 'tournaments', tournamentId, 'teamSecrets'), where('tournamentId', '==', tournamentId), limit(60))),
      getDocs(query(collection(db, 'tournaments', tournamentId, 'players'), where('tournamentId', '==', tournamentId), limit(250))),
      getDocs(query(collection(db, 'tournaments', tournamentId, 'playerProfiles'), where('tournamentId', '==', tournamentId), limit(250))),
      getDocs(query(collection(db, 'tournaments', tournamentId, 'fixtures'), where('tournamentId', '==', tournamentId), limit(300))),
      getDocs(query(collection(db, 'tournaments', tournamentId, 'musicTracks'), where('tournamentId', '==', tournamentId), limit(100))),
      getDocs(query(collection(db, 'tournaments', tournamentId, 'bids'), where('tournamentId', '==', tournamentId), limit(500))),
      getDocs(query(collection(db, 'tournaments', tournamentId, 'draftHistory'), where('tournamentId', '==', tournamentId), limit(300))),
      getDocs(query(collection(db, 'tournaments', tournamentId, 'chatMessages'), where('tournamentId', '==', tournamentId), limit(400))),
      getDocs(query(collection(db, 'tournaments', tournamentId, 'voiceCallPeers'), where('tournamentId', '==', tournamentId), limit(100))),
      getDocs(query(collection(db, 'tournaments', tournamentId, 'voiceSignals'), where('tournamentId', '==', tournamentId), limit(300))),
    ]);

    if (trnSnap.exists()) {
      const trnData = trnSnap.data();
      const trnName = String(trnData.name || 'Tournament');
      await saveToRecycleBin({
        entityType: 'tournament',
        title: trnName,
        subtitle: `${String(trnData.gameTitle || '')} · ${String(trnData.season || '')} · ${teamsSnap.size} teams, ${playersSnap.size} players`,
        tournamentId,
        tournamentName: trnName,
        sourcePath: path,
        sourceId: tournamentId,
        payload: {
          tournament: trnData,
          teams: teamsSnap.docs.map((d) => ({id: d.id, ...d.data()})),
          teamSecrets: secretsSnap.docs.map((d) => ({id: d.id, ...d.data()})),
          players: playersSnap.docs.map((d) => ({id: d.id, ...d.data()})),
          playerProfiles: profilesSnap.docs.map((d) => ({id: d.id, ...d.data()})),
          fixtures: fixturesSnap.docs.map((d) => ({id: d.id, ...d.data()})),
          musicTracks: musicSnap.docs.map((d) => ({id: d.id, ...d.data()})),
        },
      });
    }

    const subDocRefs = [
      ...teamsSnap.docs.map((d) => d.ref),
      ...secretsSnap.docs.map((d) => d.ref),
      ...playersSnap.docs.map((d) => d.ref),
      ...profilesSnap.docs.map((d) => d.ref),
      ...fixturesSnap.docs.map((d) => d.ref),
      ...musicSnap.docs.map((d) => d.ref),
      ...bidsSnap.docs.map((d) => d.ref),
      ...historySnap.docs.map((d) => d.ref),
      ...chatSnap.docs.map((d) => d.ref),
      ...peersSnap.docs.map((d) => d.ref),
      ...signalsSnap.docs.map((d) => d.ref),
    ];

    const CHUNK = 200;
    for (let i = 0; i < subDocRefs.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const ref of subDocRefs.slice(i, i + CHUNK)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    await deleteDoc(trnRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface CreateTeamInput {
  tournamentId: string;
  name: string;
  shortCode: string;
  accentColor: string;
  logoUrl?: string;
  captainName: string;
  captainPhotoUrl?: string;
  captainEmail: string;
  captainWhatsapp?: string;
  budgetTotal: number;
  rosterLimit: number;
  customPassword?: string;
  passwordMode?: 'auto' | 'manual';
}

export async function createTeamWithCaptain(
  input: CreateTeamInput,
): Promise<{teamId: string; generatedPassword: string}> {
  const uid = auth.currentUser?.uid;
  const adminEmail = auth.currentUser?.email || '';
  if (!uid) throw new Error('Sign in as Super Admin first.');

  const teamId = makeSafeId('team');
  const trimmedCustom = input.customPassword?.trim() || '';
  if (trimmedCustom && (trimmedCustom.length < 4 || trimmedCustom.length > 64)) {
    throw new Error('Captain password must be between 4 and 64 characters.');
  }
  const password = trimmedCustom || generateAdminTeamPassword();
  const passwordMode: 'auto' | 'manual' =
    input.passwordMode || (trimmedCustom ? 'manual' : 'auto');
  const salt = generateSaltHex(16);
  const passwordHash = await hashTeamPassword(password, salt, PBKDF2_ITERATIONS);
  const initialVault = createDefaultVault();
  initialVault.scoutingNotes = `Team ${input.name.trim()} encrypted scouting vault initialized by Super Admin.`;
  const encrypted = await encryptTeamVault(initialVault, password, salt, PBKDF2_ITERATIONS);

  const normalizedCode = input.shortCode
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  const safeCode = normalizedCode.length >= 2 ? normalizedCode : 'GZT';
  const safeBudget = Math.max(100, Math.min(10_000_000, Math.round(input.budgetTotal)));
  const safeRosterLimit = Math.max(1, Math.min(50, Math.round(input.rosterLimit)));
  const safeEmail = input.captainEmail.trim().toLowerCase().slice(0, 120);
  const safeWhatsapp = sanitizeWhatsAppNumber(input.captainWhatsapp);
  const cleanLogoUrl = sanitizeMediaUrl(input.logoUrl);
  const cleanCaptainPhotoUrl = sanitizeMediaUrl(input.captainPhotoUrl);

  const path = `tournaments/${input.tournamentId}/teams/${teamId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'tournaments', input.tournamentId, 'teams', teamId), {
      tournamentId: input.tournamentId,
      name: input.name.trim().slice(0, 80),
      shortCode: safeCode,
      accentColor: /^#[0-9A-Fa-f]{6}$/.test(input.accentColor) ? input.accentColor : '#E11D2E',
      poolGroup: '',
      logoUrl: cleanLogoUrl,
      captainName: input.captainName.trim().slice(0, 80),
      captainPhotoUrl: cleanCaptainPhotoUrl,
      captainUid: '',
      budgetTotal: safeBudget,
      budgetSpent: 0,
      budgetRemaining: safeBudget,
      rosterCount: 0,
      rosterLimit: safeRosterLimit,
      matchesPlayed: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      netRating: 0,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'tournaments', input.tournamentId, 'teamSecrets', teamId), {
      tournamentId: input.tournamentId,
      teamId,
      captainEmail: safeEmail,
      captainWhatsapp: safeWhatsapp,
      captainUid: '',
      passwordHash,
      passwordSalt: salt,
      passwordIterations: PBKDF2_ITERATIONS,
      passwordLocked: false,
      passwordMode,
      passwordUpdatedAt: Date.now(),
      passwordUpdatedBy: adminEmail.slice(0, 120),
      savedPassword: password,
      encryptedVaultCiphertext: encrypted.ciphertext,
      encryptedVaultIv: encrypted.iv,
      otpVerifiedAt: 0,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return {teamId, generatedPassword: password};
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCaptainContact(
  tournamentId: string,
  teamId: string,
  captainWhatsapp: string,
): Promise<void> {
  const safeWhatsapp = sanitizeWhatsAppNumber(captainWhatsapp);
  const path = `tournaments/${tournamentId}/teamSecrets/${teamId}`;
  try {
    await updateDoc(doc(db, 'tournaments', tournamentId, 'teamSecrets', teamId), {
      captainWhatsapp: safeWhatsapp,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rotateTeamPassword(
  tournamentId: string,
  teamId: string,
  teamName: string,
  customPassword?: string,
  revokeActiveSession = true,
): Promise<string> {
  const adminEmail = auth.currentUser?.email || '';
  const trimmedCustom = customPassword?.trim() || '';
  if (trimmedCustom && (trimmedCustom.length < 4 || trimmedCustom.length > 64)) {
    throw new Error('Manual password must be between 4 and 64 characters.');
  }

  const password = trimmedCustom || generateAdminTeamPassword();
  const passwordMode: 'auto' | 'manual' = trimmedCustom ? 'manual' : 'auto';
  const salt = generateSaltHex(16);
  const passwordHash = await hashTeamPassword(password, salt, PBKDF2_ITERATIONS);
  const freshVault = createDefaultVault();
  freshVault.scoutingNotes = `${
    passwordMode === 'manual' ? 'Manual password set' : 'Password rotated'
  } by Super Admin for ${teamName}. Re-encrypted with fresh AES-256-GCM key.`;
  const encrypted = await encryptTeamVault(freshVault, password, salt, PBKDF2_ITERATIONS);

  const path = `tournaments/${tournamentId}/teamSecrets/${teamId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tournaments', tournamentId, 'teamSecrets', teamId), {
      passwordHash,
      passwordSalt: salt,
      passwordIterations: PBKDF2_ITERATIONS,
      passwordLocked: false,
      passwordMode,
      passwordUpdatedAt: Date.now(),
      passwordUpdatedBy: adminEmail.slice(0, 120),
      savedPassword: password,
      encryptedVaultCiphertext: encrypted.ciphertext,
      encryptedVaultIv: encrypted.iv,
      ...(revokeActiveSession ? {otpVerifiedAt: 0, captainUid: ''} : {}),
      updatedAt: serverTimestamp(),
    });
    if (revokeActiveSession) {
      batch.update(doc(db, 'tournaments', tournamentId, 'teams', teamId), {
        captainUid: '',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return password;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setTeamPasswordLock(
  tournamentId: string,
  teamId: string,
  locked: boolean,
): Promise<void> {
  const adminEmail = auth.currentUser?.email || '';
  const path = `tournaments/${tournamentId}/teamSecrets/${teamId}`;
  try {
    await updateDoc(doc(db, 'tournaments', tournamentId, 'teamSecrets', teamId), {
      passwordLocked: locked,
      passwordUpdatedAt: Date.now(),
      passwordUpdatedBy: adminEmail.slice(0, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function revokeCaptainSession(
  tournamentId: string,
  teamId: string,
): Promise<void> {
  const path = `tournaments/${tournamentId}/teamSecrets/${teamId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tournaments', tournamentId, 'teamSecrets', teamId), {
      captainUid: '',
      otpVerifiedAt: 0,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'tournaments', tournamentId, 'teams', teamId), {
      captainUid: '',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCaptainAssignment(
  tournamentId: string,
  teamId: string,
  input: {
    captainName: string;
    captainEmail: string;
    captainWhatsapp?: string;
    resetSession?: boolean;
  },
): Promise<void> {
  const safeName = input.captainName.trim().slice(0, 80);
  const safeEmail = input.captainEmail.trim().toLowerCase().slice(0, 120);
  const safeWhatsapp = sanitizeWhatsAppNumber(input.captainWhatsapp);
  if (!safeName) throw new Error('Captain name is required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail)) {
    throw new Error('Enter a valid Captain Gmail address.');
  }

  const path = `tournaments/${tournamentId}/teamSecrets/${teamId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tournaments', tournamentId, 'teamSecrets', teamId), {
      captainEmail: safeEmail,
      captainWhatsapp: safeWhatsapp,
      ...(input.resetSession !== false ? {captainUid: '', otpVerifiedAt: 0} : {}),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'tournaments', tournamentId, 'teams', teamId), {
      captainName: safeName,
      ...(input.resetSession !== false ? {captainUid: ''} : {}),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTeamAccentColor(
  tournamentId: string,
  teamId: string,
  accentColor: string,
): Promise<void> {
  const safeHex = accentColor.trim().toUpperCase();
  if (!/^#[0-9A-F]{6}$/.test(safeHex)) {
    throw new Error('Select a valid 6-digit hex team accent color.');
  }
  const path = `tournaments/${tournamentId}/teams/${teamId}`;
  try {
    await updateDoc(doc(db, 'tournaments', tournamentId, 'teams', teamId), {
      accentColor: safeHex,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTeamMedia(
  tournamentId: string,
  teamId: string,
  patch: {logoUrl?: string; captainPhotoUrl?: string},
): Promise<void> {
  const cleanPatch: {logoUrl?: string; captainPhotoUrl?: string} = {};
  if (patch.logoUrl !== undefined) {
    cleanPatch.logoUrl = sanitizeMediaUrl(patch.logoUrl);
  }
  if (patch.captainPhotoUrl !== undefined) {
    cleanPatch.captainPhotoUrl = sanitizeMediaUrl(patch.captainPhotoUrl);
  }
  if (Object.keys(cleanPatch).length === 0) return;

  const path = `tournaments/${tournamentId}/teams/${teamId}`;
  try {
    await updateDoc(doc(db, 'tournaments', tournamentId, 'teams', teamId), {
      ...cleanPatch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTeamDetails(
  tournamentId: string,
  teamId: string,
  input: {
    name: string;
    shortCode: string;
    budgetTotal: number;
    rosterLimit: number;
  },
): Promise<void> {
  const cleanName = input.name.trim().slice(0, 80);
  const cleanCode = input.shortCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  if (cleanName.length < 2) throw new Error('Team name must be at least 2 characters.');
  if (cleanCode.length < 2) throw new Error('Short code must be 2–6 letters or digits.');

  const path = `tournaments/${tournamentId}/teams/${teamId}`;
  try {
    const teamRef = doc(db, 'tournaments', tournamentId, 'teams', teamId);
    const snap = await getDoc(teamRef);
    if (!snap.exists()) throw new Error('Team not found.');
    const cur = snap.data() as Omit<Team, 'id'>;
    const spent = Number(cur.budgetSpent || 0);
    const targetTotal = Math.max(100, Math.min(10_000_000, Math.round(input.budgetTotal)));
    if (targetTotal < spent) {
      throw new Error(
        `Total purse (${targetTotal.toLocaleString()}) cannot be less than already spent (${spent.toLocaleString()}).`,
      );
    }
    const targetLimit = Math.max(1, Math.min(50, Math.round(input.rosterLimit)));
    const nextRemaining = targetTotal - spent;

    const batch = writeBatch(db);
    batch.update(teamRef, {
      name: cleanName,
      shortCode: cleanCode,
      budgetTotal: targetTotal,
      budgetRemaining: nextRemaining,
      rosterLimit: targetLimit,
      updatedAt: serverTimestamp(),
    });

    if (cleanName !== cur.name) {
      const soldSnap = await getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'players'),
          where('tournamentId', '==', tournamentId),
          where('soldToTeamId', '==', teamId),
          limit(100),
        ),
      );
      for (const pDoc of soldSnap.docs) {
        batch.update(pDoc.ref, {
          soldToTeamName: cleanName,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTeam(
  tournamentId: string,
  teamId: string,
  tournamentName = '',
): Promise<void> {
  const path = `tournaments/${tournamentId}/teams/${teamId}`;
  try {
    const trnRef = doc(db, 'tournaments', tournamentId);
    const teamRef = doc(db, 'tournaments', tournamentId, 'teams', teamId);
    const secRef = doc(db, 'tournaments', tournamentId, 'teamSecrets', teamId);
    const [trnSnap, teamSnap, secSnap, playersSnap] = await Promise.all([
      getDoc(trnRef),
      getDoc(teamRef),
      getDoc(secRef).catch(() => null),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'players'),
          where('tournamentId', '==', tournamentId),
          where('soldToTeamId', '==', teamId),
          limit(200),
        ),
      ),
    ]);

    if (teamSnap.exists()) {
      const tData = teamSnap.data();
      await saveToRecycleBin({
        entityType: 'team',
        title: `${String(tData.name || 'Team')} (${String(tData.shortCode || '')})`,
        subtitle: `Captain: ${String(tData.captainName || '—')} · ${playersSnap.size} drafted player(s) released`,
        tournamentId,
        tournamentName: tournamentName || String(trnSnap.data()?.name || 'Tournament'),
        sourcePath: path,
        sourceId: teamId,
        payload: {
          team: tData,
          teamSecret: secSnap?.exists() ? secSnap.data() : null,
        },
      });
    }

    const batch = writeBatch(db);
    for (const pDoc of playersSnap.docs) {
      batch.update(pDoc.ref, {
        status: 'unsold',
        soldPrice: 0,
        soldToTeamId: '',
        soldToTeamName: '',
        updatedAt: serverTimestamp(),
      });
    }
    if (trnSnap.exists() && trnSnap.data()?.activeBidderTeamId === teamId) {
      batch.update(trnRef, {
        activeBidderTeamId: '',
        activeBidderTeamName: '',
        activeBidderCaptainName: '',
        updatedAt: serverTimestamp(),
      });
    }
    batch.delete(teamRef);
    batch.delete(secRef);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function linkCaptainAfterOtp(
  tournamentId: string,
  teamId: string,
  verifiedAt: number,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in with Google first.');

  const path = `tournaments/${tournamentId}/teamSecrets/${teamId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tournaments', tournamentId, 'teamSecrets', teamId), {
      captainUid: uid,
      otpVerifiedAt: verifiedAt,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'tournaments', tournamentId, 'teams', teamId), {
      captainUid: uid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveEncryptedTeamVault(
  tournamentId: string,
  teamId: string,
  vault: DecryptedTeamVault,
  passphrase: string,
  secret: TeamSecret,
): Promise<void> {
  const updatedVault: DecryptedTeamVault = {
    ...vault,
    lastEncryptedAt: new Date().toISOString(),
  };
  const encrypted = await encryptTeamVault(
    updatedVault,
    passphrase,
    secret.passwordSalt,
    secret.passwordIterations,
  );
  const path = `tournaments/${tournamentId}/teamSecrets/${teamId}`;
  try {
    await updateDoc(doc(db, 'tournaments', tournamentId, 'teamSecrets', teamId), {
      encryptedVaultCiphertext: encrypted.ciphertext,
      encryptedVaultIv: encrypted.iv,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTeamStandings(
  tournamentId: string,
  teamId: string,
  stats: {
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
  },
): Promise<void> {
  const wins = Math.max(0, Math.min(500, Math.round(stats.wins)));
  const draws = Math.max(0, Math.min(500, Math.round(stats.draws)));
  const losses = Math.max(0, Math.min(500, Math.round(stats.losses)));
  const goalsFor = Math.max(0, Math.min(5000, Math.round(stats.goalsFor)));
  const goalsAgainst = Math.max(0, Math.min(5000, Math.round(stats.goalsAgainst)));
  const matchesPlayed = wins + draws + losses;
  const points = wins * 3 + draws;
  const netRating = Math.max(-5000, Math.min(5000, goalsFor - goalsAgainst));

  const path = `tournaments/${tournamentId}/teams/${teamId}`;
  try {
    await updateDoc(doc(db, 'tournaments', tournamentId, 'teams', teamId), {
      matchesPlayed,
      wins,
      draws,
      losses,
      points,
      goalsFor,
      goalsAgainst,
      netRating,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface CreatePlayerInput {
  tournamentId: string;
  name: string;
  ign?: string;
  role?: string;
  tier?: PlayerTier;
  division?: number | null;
  rating?: number | null;
  basePrice?: number;
  avatarKey?: PlayerAvatarKey;
  photoUrl?: string;
  playerEmail?: string;
  whatsappNumber?: string;
  statsSummary?: string;
}

function buildPlayerPayload(input: CreatePlayerInput, uid: string) {
  const cleanName = (input.name || input.ign || '').trim().slice(0, 100);
  if (!cleanName) {
    throw new Error('Player Name is required.');
  }
  const cleanIgn = (input.ign || '').trim().slice(0, 60);
  const cleanRole = (input.role || '').trim().slice(0, 60);
  const cleanTier: PlayerTier =
    input.tier === 'Marquee' ||
    input.tier === 'Elite' ||
    input.tier === 'Pro' ||
    input.tier === 'Rising'
      ? input.tier
      : '';
  const cleanPhotoUrl = sanitizeMediaUrl(input.photoUrl);
  const safeRating = hasPlayerRating(input.rating)
    ? Math.max(0, Math.min(9999, Math.round(input.rating)))
    : null;
  const safeDivision = parseOptionalDivision(input.division);
  const explicitBasePrice =
    typeof input.basePrice === 'number' && Number.isFinite(input.basePrice) && input.basePrice > 0
      ? Math.max(0, Math.min(1_000_000, Math.round(input.basePrice)))
      : 0;
  const safeBasePrice =
    explicitBasePrice > 0 ? explicitBasePrice : getDivisionDefaultBasePrice(safeDivision);
  const normalizedEmail = (input.playerEmail || '').trim().toLowerCase().slice(0, 120);
  if (normalizedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error(`Invalid player Gmail address: ${normalizedEmail}`);
  }
  const safeWhatsapp = sanitizeWhatsAppNumber(input.whatsappNumber);
  const cleanAvatar: PlayerAvatarKey = input.avatarKey || 'monogram';

  return {
    playerDoc: {
      tournamentId: input.tournamentId,
      name: cleanName,
      ign: cleanIgn,
      role: cleanRole,
      tier: cleanTier,
      division: safeDivision,
      rating: safeRating,
      basePrice: safeBasePrice,
      soldPrice: 0,
      status: 'available' as const,
      soldToTeamId: '',
      soldToTeamName: '',
      avatarKey: cleanAvatar,
      photoUrl: cleanPhotoUrl,
      statsSummary: (input.statsSummary || '').trim().slice(0, 180),
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    profileDoc:
      normalizedEmail || safeWhatsapp
        ? {
            tournamentId: input.tournamentId,
            playerEmail: normalizedEmail,
            whatsappNumber: safeWhatsapp,
            playerUid: '',
            baseRating: safeRating ?? 0,
            matchesPlayed: 0,
            wins: 0,
            mvpAwards: 0,
            winRate: 0,
            coachFeedback: '',
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }
        : null,
  };
}

export async function createPlayer(input: CreatePlayerInput): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Super Admin first.');

  const playerId = makeSafeId('plr');
  const path = `tournaments/${input.tournamentId}/players/${playerId}`;
  const {playerDoc, profileDoc} = buildPlayerPayload(input, uid);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'tournaments', input.tournamentId, 'players', playerId), playerDoc);

    if (profileDoc) {
      batch.set(doc(db, 'tournaments', input.tournamentId, 'playerProfiles', playerId), {
        ...profileDoc,
        playerId,
      });
    }

    await batch.commit();
    return playerId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function bulkCreatePlayers(
  tournamentId: string,
  inputs: CreatePlayerInput[],
): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Admin first.');
  if (inputs.length === 0) return 0;

  const prepared = inputs.map((item) => ({
    playerId: makeSafeId('plr'),
    ...buildPlayerPayload({...item, tournamentId}, uid),
  }));

  const path = `tournaments/${tournamentId}/players`;
  const CHUNK_SIZE = 100; // max 200 writes per batch (< 500 Firestore limit)
  try {
    for (let i = 0; i < prepared.length; i += CHUNK_SIZE) {
      const chunk = prepared.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const row of chunk) {
        batch.set(
          doc(db, 'tournaments', tournamentId, 'players', row.playerId),
          row.playerDoc,
        );
        if (row.profileDoc) {
          batch.set(
            doc(db, 'tournaments', tournamentId, 'playerProfiles', row.playerId),
            {
              ...row.profileDoc,
              playerId: row.playerId,
            },
          );
        }
      }
      await batch.commit();
    }
    return prepared.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface UpsertPlayerProfileInput {
  playerEmail: string;
  whatsappNumber?: string;
  division?: number | null;
  basePrice?: number;
  baseRating: number;
  currentRating?: number | null;
  matchesPlayed: number;
  wins: number;
  mvpAwards: number;
  coachFeedback: string;
}

export async function upsertPlayerProfile(
  tournamentId: string,
  playerId: string,
  input: UpsertPlayerProfileInput,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Admin first.');

  const normalizedEmail = (input.playerEmail || '').trim().toLowerCase().slice(0, 120);
  if (normalizedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('Enter a valid Gmail address for the player or leave it blank.');
  }
  const safeWhatsapp = sanitizeWhatsAppNumber(input.whatsappNumber);

  const safeBaseRating = Math.max(0, Math.min(9999, Math.round(input.baseRating)));
  const safeMatches = Math.max(0, Math.min(1000, Math.round(input.matchesPlayed)));
  const safeWins = Math.max(0, Math.min(safeMatches, Math.round(input.wins)));
  const safeMvps = Math.max(0, Math.min(500, Math.round(input.mvpAwards)));
  const safeWinRate = safeMatches > 0 ? Math.min(100, Math.round((safeWins / safeMatches) * 100)) : 0;
  const safeFeedback = input.coachFeedback.trim().slice(0, 400);

  const profileRef = doc(db, 'tournaments', tournamentId, 'playerProfiles', playerId);
  const playerRef = doc(db, 'tournaments', tournamentId, 'players', playerId);
  const path = `tournaments/${tournamentId}/playerProfiles/${playerId}`;

  try {
    const existingSnap = await getDoc(profileRef);
    const batch = writeBatch(db);

    if (existingSnap.exists()) {
      const prevEmail = String(existingSnap.data().playerEmail || '');
      const prevUid = String(existingSnap.data().playerUid || '');
      batch.update(profileRef, {
        playerEmail: normalizedEmail,
        whatsappNumber: safeWhatsapp,
        playerUid: normalizedEmail && prevEmail === normalizedEmail ? prevUid : '',
        baseRating: safeBaseRating,
        matchesPlayed: safeMatches,
        wins: safeWins,
        mvpAwards: safeMvps,
        winRate: safeWinRate,
        coachFeedback: safeFeedback,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(profileRef, {
        tournamentId,
        playerId,
        playerEmail: normalizedEmail,
        whatsappNumber: safeWhatsapp,
        playerUid: '',
        baseRating: safeBaseRating,
        matchesPlayed: safeMatches,
        wins: safeWins,
        mvpAwards: safeMvps,
        winRate: safeWinRate,
        coachFeedback: safeFeedback,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const playerPatch: Record<string, unknown> = {};
    if (input.currentRating === null) {
      playerPatch.rating = null;
    } else if (typeof input.currentRating === 'number' && Number.isFinite(input.currentRating)) {
      playerPatch.rating = Math.max(0, Math.min(9999, Math.round(input.currentRating)));
    }
    if (input.division === null) {
      playerPatch.division = null;
    } else if (typeof input.division === 'number' && Number.isFinite(input.division)) {
      playerPatch.division = parseOptionalDivision(input.division);
    }
    if (typeof input.basePrice === 'number' && Number.isFinite(input.basePrice)) {
      playerPatch.basePrice = Math.max(0, Math.min(1_000_000, Math.round(input.basePrice)));
    }
    if (Object.keys(playerPatch).length > 0) {
      batch.update(playerRef, {
        ...playerPatch,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function linkPlayerUidToProfile(
  tournamentId: string,
  playerId: string,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const path = `tournaments/${tournamentId}/playerProfiles/${playerId}`;
  try {
    await updateDoc(doc(db, 'tournaments', tournamentId, 'playerProfiles', playerId), {
      playerUid: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePlayerDetails(
  tournamentId: string,
  playerId: string,
  patch: Partial<
    Pick<
      Player,
      'photoUrl' | 'rating' | 'division' | 'basePrice' | 'name' | 'ign' | 'role' | 'tier' | 'statsSummary'
    >
  >,
): Promise<void> {
  const path = `tournaments/${tournamentId}/players/${playerId}`;
  const cleanPatch: Record<string, unknown> = {};
  if (typeof patch.photoUrl === 'string') {
    cleanPatch.photoUrl = sanitizeMediaUrl(patch.photoUrl);
  }
  if (patch.rating === null) {
    cleanPatch.rating = null;
  } else if (typeof patch.rating === 'number' && Number.isFinite(patch.rating)) {
    cleanPatch.rating = Math.max(0, Math.min(9999, Math.round(patch.rating)));
  }
  if (patch.division === null) {
    cleanPatch.division = null;
  } else if (typeof patch.division === 'number' && Number.isFinite(patch.division)) {
    cleanPatch.division = parseOptionalDivision(patch.division);
  }
  if (typeof patch.basePrice === 'number' && Number.isFinite(patch.basePrice)) {
    cleanPatch.basePrice = Math.max(0, Math.min(1_000_000, Math.round(patch.basePrice)));
  }
  if (typeof patch.name === 'string') cleanPatch.name = patch.name.trim().slice(0, 100);
  if (typeof patch.ign === 'string') cleanPatch.ign = patch.ign.trim().slice(0, 60);
  if (typeof patch.role === 'string') cleanPatch.role = patch.role.trim().slice(0, 60);
  if (typeof patch.tier === 'string') cleanPatch.tier = patch.tier;
  if (typeof patch.statsSummary === 'string') {
    cleanPatch.statsSummary = patch.statsSummary.trim().slice(0, 180);
  }

  try {
    await updateDoc(doc(db, 'tournaments', tournamentId, 'players', playerId), {
      ...cleanPatch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Recalculates basePrice for all available & unsold players in a tournament
 * based on their assigned Division (Div 1 = 200, Div 2-3 = 100, Div 4-10 = 50 vc).
 */
export async function recalculateTournamentBasePricesByDivision(
  tournamentId: string,
): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Super Admin first.');

  const path = `tournaments/${tournamentId}/players`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'tournaments', tournamentId, 'players'),
        where('tournamentId', '==', tournamentId),
        limit(300),
      ),
    );

    const updates: {ref: ReturnType<typeof doc>; basePrice: number}[] = [];
    for (const d of snap.docs) {
      const data = d.data() as Omit<Player, 'id'>;
      if (data.status !== 'available' && data.status !== 'unsold') continue;
      if (!hasPlayerDivision(data.division)) continue;
      const targetPrice = getDivisionDefaultBasePrice(data.division);
      if (data.basePrice !== targetPrice) {
        updates.push({ref: d.ref, basePrice: targetPrice});
      }
    }

    if (updates.length === 0) return 0;

    const chunkSize = 400;
    for (let i = 0; i < updates.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const item of updates.slice(i, i + chunkSize)) {
        batch.update(item.ref, {
          basePrice: item.basePrice,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    return updates.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePlayer(
  tournamentId: string,
  playerId: string,
  tournamentName = '',
): Promise<{refundedAmount: number; refundedTeamName: string}> {
  const path = `tournaments/${tournamentId}/players/${playerId}`;
  let refundedAmount = 0;
  let refundedTeamName = '';
  try {
    const trnRef = doc(db, 'tournaments', tournamentId);
    const playerRef = doc(db, 'tournaments', tournamentId, 'players', playerId);
    const profileRef = doc(db, 'tournaments', tournamentId, 'playerProfiles', playerId);
    const [trnSnap, playerSnap, profileSnap] = await Promise.all([
      getDoc(trnRef),
      getDoc(playerRef),
      getDoc(profileRef).catch(() => null),
    ]);

    if (playerSnap.exists()) {
      const pData = playerSnap.data();
      const ignPart = pData.ign ? ` (${String(pData.ign)})` : '';
      const rolePart = pData.role ? ` · ${String(pData.role)}` : '';
      await saveToRecycleBin({
        entityType: 'player',
        title: `${String(pData.name || 'Player')}${ignPart}`,
        subtitle: `Player${rolePart}${pData.status ? ` · Status: ${String(pData.status)}` : ''}`,
        tournamentId,
        tournamentName: tournamentName || String(trnSnap.data()?.name || 'Tournament Player'),
        sourcePath: path,
        sourceId: playerId,
        payload: {
          player: pData,
          playerProfile: profileSnap?.exists() ? profileSnap.data() : null,
        },
      });
    }

    const batch = writeBatch(db);
    if (playerSnap.exists()) {
      const pData = playerSnap.data() as Omit<Player, 'id'>;
      // Refund team budget & roster slot if this player was sold
      if (pData.status === 'sold' && pData.soldToTeamId) {
        const teamRef = doc(db, 'tournaments', tournamentId, 'teams', pData.soldToTeamId);
        const teamSnap = await getDoc(teamRef);
        if (teamSnap.exists()) {
          const tData = teamSnap.data() as Omit<Team, 'id'>;
          const refund = Number(pData.soldPrice || 0);
          refundedAmount = refund;
          refundedTeamName = tData.name;
          const nextSpent = Math.max(0, Number(tData.budgetSpent || 0) - refund);
          const nextRemaining = Math.max(0, Number(tData.budgetTotal || 0) - nextSpent);
          batch.update(teamRef, {
            budgetSpent: nextSpent,
            budgetRemaining: nextRemaining,
            rosterCount: Math.max(0, Number(tData.rosterCount || 0) - 1),
            updatedAt: serverTimestamp(),
          });
        }
      }
      // Clear active block if this player is currently live
      if (trnSnap.exists() && trnSnap.data()?.activePlayerId === playerId) {
        batch.update(trnRef, {
          activePlayerId: '',
          activeBidAmount: 0,
          activeBidderTeamId: '',
          activeBidderTeamName: '',
          activeBidderCaptainName: '',
          timerEndsAt: 0,
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.delete(playerRef);
    batch.delete(profileRef);
    await batch.commit();
    return {refundedAmount, refundedTeamName};
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function reassignOrReleasePlayer(
  tournamentId: string,
  playerId: string,
  input: {
    status: 'available' | 'unsold' | 'sold';
    soldToTeamId?: string;
    soldPrice?: number;
  },
): Promise<void> {
  const path = `tournaments/${tournamentId}/players/${playerId}`;
  try {
    await runTransaction(db, async (tx) => {
      const trnRef = doc(db, 'tournaments', tournamentId);
      const pRef = doc(db, 'tournaments', tournamentId, 'players', playerId);
      const [trnSnap, pSnap] = await Promise.all([tx.get(trnRef), tx.get(pRef)]);
      if (!pSnap.exists()) throw new Error('Player not found.');
      const playerData = pSnap.data() as Omit<Player, 'id'>;

      const oldTeamId = playerData.status === 'sold' ? playerData.soldToTeamId : '';
      const oldPrice = playerData.status === 'sold' ? Number(playerData.soldPrice || 0) : 0;

      const oldTeamRef = oldTeamId
        ? doc(db, 'tournaments', tournamentId, 'teams', oldTeamId)
        : null;
      const oldTeamSnap = oldTeamRef ? await tx.get(oldTeamRef) : null;

      const newTeamId = input.status === 'sold' ? (input.soldToTeamId || '').trim() : '';
      const newTeamRef = newTeamId
        ? doc(db, 'tournaments', tournamentId, 'teams', newTeamId)
        : null;
      const newTeamSnap =
        newTeamRef && newTeamId !== oldTeamId
          ? await tx.get(newTeamRef)
          : newTeamId === oldTeamId
            ? oldTeamSnap
            : null;

      if (input.status === 'sold' && (!newTeamSnap || !newTeamSnap.exists())) {
        throw new Error('Select a valid team when marking player as Sold.');
      }

      const targetPrice =
        input.status === 'sold'
          ? Math.max(0, Math.min(10_000_000, Math.round(input.soldPrice ?? playerData.basePrice ?? 0)))
          : 0;

      if (oldTeamRef && oldTeamSnap?.exists() && oldTeamId === newTeamId && newTeamId !== '') {
        const curTeam = oldTeamSnap.data() as Omit<Team, 'id'>;
        const delta = targetPrice - oldPrice;
        const nextSpent = Math.max(0, curTeam.budgetSpent + delta);
        if (nextSpent > curTeam.budgetTotal) {
          throw new Error('Selected team does not have enough remaining purse for that price.');
        }
        tx.update(oldTeamRef, {
          budgetSpent: nextSpent,
          budgetRemaining: curTeam.budgetTotal - nextSpent,
          updatedAt: serverTimestamp(),
        });
      } else {
        if (oldTeamRef && oldTeamSnap?.exists()) {
          const prevTeam = oldTeamSnap.data() as Omit<Team, 'id'>;
          const nextSpent = Math.max(0, prevTeam.budgetSpent - oldPrice);
          tx.update(oldTeamRef, {
            budgetSpent: nextSpent,
            budgetRemaining: Math.max(0, prevTeam.budgetTotal - nextSpent),
            rosterCount: Math.max(0, prevTeam.rosterCount - 1),
            updatedAt: serverTimestamp(),
          });
        }
        if (newTeamRef && newTeamSnap?.exists()) {
          const nextTeam = newTeamSnap.data() as Omit<Team, 'id'>;
          const nextSpent = nextTeam.budgetSpent + targetPrice;
          if (nextSpent > nextTeam.budgetTotal) {
            throw new Error(
              `${nextTeam.name} does not have enough purse (${nextTeam.budgetRemaining.toLocaleString()} left).`,
            );
          }
          tx.update(newTeamRef, {
            budgetSpent: nextSpent,
            budgetRemaining: nextTeam.budgetTotal - nextSpent,
            rosterCount: nextTeam.rosterCount + 1,
            updatedAt: serverTimestamp(),
          });
        }
      }

      const nextTeamName =
        input.status === 'sold' && newTeamSnap?.exists()
          ? String((newTeamSnap.data() as Omit<Team, 'id'>).name || '')
          : '';

      tx.update(pRef, {
        status: input.status,
        soldToTeamId: newTeamId,
        soldToTeamName: nextTeamName,
        soldPrice: targetPrice,
        updatedAt: serverTimestamp(),
      });

      if (trnSnap.exists() && trnSnap.data()?.activePlayerId === playerId) {
        tx.update(trnRef, {
          activePlayerId: '',
          activeBidAmount: 0,
          activeBidderTeamId: '',
          activeBidderTeamName: '',
          activeBidderCaptainName: '',
          timerEndsAt: 0,
          updatedAt: serverTimestamp(),
        });
      }
    });

    // Keep draftHistory consistent when a player is released or re-priced
    try {
      const historySnap = await getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'draftHistory'),
          where('tournamentId', '==', tournamentId),
          where('playerId', '==', playerId),
          limit(25),
        ),
      );
      if (!historySnap.empty) {
        const hBatch = writeBatch(db);
        for (const hDoc of historySnap.docs) {
          if (input.status !== 'sold') {
            hBatch.delete(hDoc.ref);
          } else if (typeof input.soldPrice === 'number') {
            hBatch.update(hDoc.ref, {
              finalPrice: Math.max(0, Math.min(10_000_000, Math.round(input.soldPrice))),
            });
          }
        }
        await hBatch.commit();
      }
    } catch {
      // non-fatal if no matching draftHistory exists
    }
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePlayerPurse(
  tournamentId: string,
  playerId: string,
  newPurseAmount: number,
): Promise<{
  mode: 'sold' | 'base';
  playerName: string;
  oldPurse: number;
  newPurse: number;
  teamName: string;
}> {
  const path = `tournaments/${tournamentId}/players/${playerId}`;
  const cleanPurse = Math.max(0, Math.min(10_000_000, Math.round(Number(newPurseAmount) || 0)));

  try {
    const result = await runTransaction(db, async (tx) => {
      const trnRef = doc(db, 'tournaments', tournamentId);
      const pRef = doc(db, 'tournaments', tournamentId, 'players', playerId);
      const [trnSnap, pSnap] = await Promise.all([tx.get(trnRef), tx.get(pRef)]);
      if (!pSnap.exists()) throw new Error('Player not found.');
      const playerData = pSnap.data() as Omit<Player, 'id'>;

      if (playerData.status === 'sold' && playerData.soldToTeamId) {
        const teamRef = doc(db, 'tournaments', tournamentId, 'teams', playerData.soldToTeamId);
        const teamSnap = await tx.get(teamRef);
        if (!teamSnap.exists()) throw new Error('Assigned team not found.');
        const curTeam = teamSnap.data() as Omit<Team, 'id'>;
        const oldPrice = Number(playerData.soldPrice || 0);
        const delta = cleanPurse - oldPrice;
        const nextSpent = Math.max(0, Number(curTeam.budgetSpent || 0) + delta);
        if (nextSpent > curTeam.budgetTotal) {
          throw new Error(
            `${curTeam.name} only has ${curTeam.budgetRemaining.toLocaleString()} vc remaining (cannot set purse to ${cleanPurse.toLocaleString()} vc).`,
          );
        }
        tx.update(teamRef, {
          budgetSpent: nextSpent,
          budgetRemaining: Math.max(0, Number(curTeam.budgetTotal || 0) - nextSpent),
          updatedAt: serverTimestamp(),
        });
        tx.update(pRef, {
          soldPrice: cleanPurse,
          updatedAt: serverTimestamp(),
        });
        return {
          mode: 'sold' as const,
          playerName: playerData.name,
          oldPurse: oldPrice,
          newPurse: cleanPurse,
          teamName: curTeam.name,
        };
      }

      const oldBase = Number(playerData.basePrice || 0);
      tx.update(pRef, {
        basePrice: cleanPurse,
        updatedAt: serverTimestamp(),
      });
      if (
        trnSnap.exists() &&
        trnSnap.data()?.activePlayerId === playerId &&
        !trnSnap.data()?.activeBidderTeamId
      ) {
        tx.update(trnRef, {
          activeBidAmount: cleanPurse,
          updatedAt: serverTimestamp(),
        });
      }
      return {
        mode: 'base' as const,
        playerName: playerData.name,
        oldPurse: oldBase,
        newPurse: cleanPurse,
        teamName: '',
      };
    });

    if (result.mode === 'sold') {
      try {
        const historySnap = await getDocs(
          query(
            collection(db, 'tournaments', tournamentId, 'draftHistory'),
            where('tournamentId', '==', tournamentId),
            where('playerId', '==', playerId),
            limit(20),
          ),
        );
        if (!historySnap.empty) {
          const hBatch = writeBatch(db);
          for (const hDoc of historySnap.docs) {
            if (hDoc.data()?.outcome === 'sold') {
              hBatch.update(hDoc.ref, {finalPrice: cleanPurse});
            }
          }
          await hBatch.commit();
        }
      } catch {
        // non-fatal sync
      }
    }

    return result;
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removePlayerFromRosterToUnsold(
  tournamentId: string,
  playerId: string,
): Promise<{playerName: string; refundedAmount: number; teamName: string}> {
  const path = `tournaments/${tournamentId}/players/${playerId}`;
  try {
    const res = await runTransaction(db, async (tx) => {
      const trnRef = doc(db, 'tournaments', tournamentId);
      const pRef = doc(db, 'tournaments', tournamentId, 'players', playerId);
      const [trnSnap, pSnap] = await Promise.all([tx.get(trnRef), tx.get(pRef)]);
      if (!pSnap.exists()) throw new Error('Player not found.');
      const pData = pSnap.data() as Omit<Player, 'id'>;

      const refundedAmount = pData.status === 'sold' ? Number(pData.soldPrice || 0) : 0;
      let teamName = pData.soldToTeamName || '';

      if (pData.status === 'sold' && pData.soldToTeamId) {
        const teamRef = doc(db, 'tournaments', tournamentId, 'teams', pData.soldToTeamId);
        const teamSnap = await tx.get(teamRef);
        if (teamSnap.exists()) {
          const tData = teamSnap.data() as Omit<Team, 'id'>;
          teamName = tData.name;
          const nextSpent = Math.max(0, Number(tData.budgetSpent || 0) - refundedAmount);
          const nextRemaining = Math.max(0, Number(tData.budgetTotal || 0) - nextSpent);
          tx.update(teamRef, {
            budgetSpent: nextSpent,
            budgetRemaining: nextRemaining,
            rosterCount: Math.max(0, Number(tData.rosterCount || 0) - 1),
            updatedAt: serverTimestamp(),
          });
        }
      }

      tx.update(pRef, {
        status: 'unsold',
        soldPrice: 0,
        soldToTeamId: '',
        soldToTeamName: '',
        updatedAt: serverTimestamp(),
      });

      if (trnSnap.exists() && trnSnap.data()?.activePlayerId === playerId) {
        tx.update(trnRef, {
          activePlayerId: '',
          activeBidAmount: 0,
          activeBidderTeamId: '',
          activeBidderTeamName: '',
          activeBidderCaptainName: '',
          timerEndsAt: 0,
          updatedAt: serverTimestamp(),
        });
      }

      return {
        playerName: pData.name,
        refundedAmount,
        teamName,
      };
    });

    try {
      const historySnap = await getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'draftHistory'),
          where('tournamentId', '==', tournamentId),
          where('playerId', '==', playerId),
          limit(25),
        ),
      );
      if (!historySnap.empty) {
        const hBatch = writeBatch(db);
        for (const d of historySnap.docs) {
          hBatch.delete(d.ref);
        }
        await hBatch.commit();
      }
    } catch {
      // non-fatal cleanup
    }

    return res;
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resetTeamRoster(
  tournamentId: string,
  teamId: string,
): Promise<{teamName: string; releasedCount: number; refundedAmount: number}> {
  const path = `tournaments/${tournamentId}/teams/${teamId}`;
  try {
    const teamRef = doc(db, 'tournaments', tournamentId, 'teams', teamId);
    const [teamSnap, teamPlayersSnap, teamHistorySnap] = await Promise.all([
      getDoc(teamRef),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'players'),
          where('tournamentId', '==', tournamentId),
          where('soldToTeamId', '==', teamId),
          limit(200),
        ),
      ),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'draftHistory'),
          where('tournamentId', '==', tournamentId),
          where('teamId', '==', teamId),
          limit(200),
        ),
      ),
    ]);

    if (!teamSnap.exists()) throw new Error('Team not found.');
    const tData = teamSnap.data() as Omit<Team, 'id'>;
    const playerPurseSum = teamPlayersSnap.docs.reduce(
      (sum, d) => sum + Number((d.data() as Omit<Player, 'id'>).soldPrice || 0),
      0,
    );
    const refundedAmount = Math.max(Number(tData.budgetSpent || 0), playerPurseSum);
    const releasedCount = teamPlayersSnap.docs.length;

    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    ops.push((b) =>
      b.update(teamRef, {
        budgetSpent: 0,
        budgetRemaining: Math.max(0, Number(tData.budgetTotal || 0)),
        rosterCount: 0,
        updatedAt: serverTimestamp(),
      }),
    );

    for (const pDoc of teamPlayersSnap.docs) {
      ops.push((b) =>
        b.update(pDoc.ref, {
          status: 'unsold',
          soldPrice: 0,
          soldToTeamId: '',
          soldToTeamName: '',
          updatedAt: serverTimestamp(),
        }),
      );
    }
    for (const hDoc of teamHistorySnap.docs) {
      ops.push((b) => b.delete(hDoc.ref));
    }

    const CHUNK = 200;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const apply of ops.slice(i, i + CHUNK)) {
        apply(batch);
      }
      await batch.commit();
    }

    return {
      teamName: tData.name,
      releasedCount,
      refundedAmount,
    };
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resetAllTournamentRosters(
  tournamentId: string,
): Promise<{releasedCount: number; refundedTotal: number}> {
  const path = `tournaments/${tournamentId}`;
  try {
    const [teamsSnap, soldPlayersSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'teams'),
          where('tournamentId', '==', tournamentId),
          limit(100),
        ),
      ),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'players'),
          where('tournamentId', '==', tournamentId),
          where('status', '==', 'sold'),
          limit(300),
        ),
      ),
    ]);

    const refundedTotal = teamsSnap.docs.reduce(
      (sum, d) => sum + Number((d.data() as Omit<Team, 'id'>).budgetSpent || 0),
      0,
    );

    await deleteSubcollectionDocs(tournamentId, 'draftHistory', 400);

    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    for (const tDoc of teamsSnap.docs) {
      const tData = tDoc.data() as Omit<Team, 'id'>;
      ops.push((b) =>
        b.update(tDoc.ref, {
          budgetSpent: 0,
          budgetRemaining: Math.max(0, Number(tData.budgetTotal || 0)),
          rosterCount: 0,
          updatedAt: serverTimestamp(),
        }),
      );
    }
    for (const pDoc of soldPlayersSnap.docs) {
      ops.push((b) =>
        b.update(pDoc.ref, {
          status: 'unsold',
          soldPrice: 0,
          soldToTeamId: '',
          soldToTeamName: '',
          updatedAt: serverTimestamp(),
        }),
      );
    }

    const CHUNK = 200;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const apply of ops.slice(i, i + CHUNK)) {
        apply(batch);
      }
      await batch.commit();
    }

    return {
      releasedCount: soldPlayersSnap.docs.length,
      refundedTotal,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function putPlayerOnBlock(
  tournament: Tournament,
  player: Player,
  previousLivePlayerId?: string,
  overrideBasePrice?: number,
): Promise<void> {
  const path = `tournaments/${tournament.id}`;
  const effectiveBasePrice =
    typeof overrideBasePrice === 'number' && Number.isFinite(overrideBasePrice)
      ? Math.max(0, Math.min(1_000_000, Math.round(overrideBasePrice)))
      : Math.max(0, Math.round(player.basePrice || 0));

  try {
    const batch = writeBatch(db);
    if (previousLivePlayerId && previousLivePlayerId !== player.id) {
      batch.update(doc(db, 'tournaments', tournament.id, 'players', previousLivePlayerId), {
        status: 'available',
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(doc(db, 'tournaments', tournament.id, 'players', player.id), {
      status: 'live',
      basePrice: effectiveBasePrice,
      soldPrice: 0,
      soldToTeamId: '',
      soldToTeamName: '',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'tournaments', tournament.id), {
      status: 'live',
      activePlayerId: player.id,
      activeBidAmount: effectiveBasePrice,
      activeBidderTeamId: '',
      activeBidderTeamName: '',
      activeBidderCaptainName: '',
      timerEndsAt: Date.now() + tournament.pickTimerSeconds * 1000,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reopenUnsoldPlayer(
  tournamentId: string,
  player: Player,
  newBasePrice?: number,
): Promise<void> {
  const path = `tournaments/${tournamentId}/players/${player.id}`;
  const effectiveBasePrice =
    typeof newBasePrice === 'number' && Number.isFinite(newBasePrice)
      ? Math.max(0, Math.min(1_000_000, Math.round(newBasePrice)))
      : Math.max(0, Math.round(player.basePrice || 0));

  try {
    await updateDoc(doc(db, 'tournaments', tournamentId, 'players', player.id), {
      status: 'available',
      basePrice: effectiveBasePrice,
      soldPrice: 0,
      soldToTeamId: '',
      soldToTeamName: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reopenAllUnsoldPlayers(
  tournamentId: string,
  unsoldPlayers: Player[],
): Promise<number> {
  if (unsoldPlayers.length === 0) return 0;
  const path = `tournaments/${tournamentId}/players`;
  try {
    const batch = writeBatch(db);
    for (const plr of unsoldPlayers) {
      batch.update(doc(db, 'tournaments', tournamentId, 'players', plr.id), {
        status: 'available',
        soldPrice: 0,
        soldToTeamId: '',
        soldToTeamName: '',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return unsoldPlayers.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function isFirestoreContentionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as {code?: unknown}).code || '').toLowerCase() : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    code === 'aborted' ||
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('aborted') ||
    msg.includes('too much contention') ||
    msg.includes('cross-transaction contention')
  );
}

/**
 * Atomic +50 or +100 bid transaction. Optimized for high-concurrency rapid multi-captain bidding
 * with zero pre-read lag when live upcoming pool is passed and jittered transaction retries.
 */
export async function placeBidIncrement(
  tournamentId: string,
  team: Team,
  activePlayerName: string,
  incrementAmount: 50 | 100,
  preloadedUpcomingPlayers?: Player[],
): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Please sign in first.');

  const tournamentRef = doc(db, 'tournaments', tournamentId);
  const teamRef = doc(db, 'tournaments', tournamentId, 'teams', team.id);

  try {
    let upcomingPlayers = preloadedUpcomingPlayers;
    if (!upcomingPlayers) {
      const playersSnap = await getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'players'),
          where('tournamentId', '==', tournamentId),
          limit(300),
        ),
      );
      upcomingPlayers = playersSnap.docs
        .map((d) => ({id: d.id, ...(d.data() as Omit<Player, 'id'>)}))
        .filter((p) => p.status === 'available' || p.status === 'unsold');
    }

    const bidId = makeSafeId('bid');
    const bidRef = doc(db, 'tournaments', tournamentId, 'bids', bidId);

    const runSingleBidTx = () =>
      runTransaction(
        db,
        async (tx) => {
          const [trnSnap, teamSnap] = await Promise.all([tx.get(tournamentRef), tx.get(teamRef)]);
          if (!trnSnap.exists()) throw new Error('Tournament not found.');
          if (!teamSnap.exists()) throw new Error('Team record not found.');

          const trn = trnSnap.data() as Omit<Tournament, 'id'>;
          const liveTeam = teamSnap.data() as Omit<Team, 'id'>;

          if (trn.status !== 'live' || !trn.activePlayerId) {
            throw new Error('Auction is not currently accepting bids.');
          }
          if (trn.activeBidderTeamId === team.id) {
            throw new Error(`${liveTeam.name} already holds the highest bid.`);
          }
          if (liveTeam.rosterCount >= trn.rosterLimit) {
            throw new Error(`${liveTeam.name} has reached its roster limit (${trn.rosterLimit}).`);
          }

          const nextAmount = trn.activeBidAmount + incrementAmount;
          if (liveTeam.budgetRemaining < nextAmount) {
            throw new Error(
              `Insufficient budget. Remaining: ${liveTeam.budgetRemaining.toLocaleString()} vc, required: ${nextAmount.toLocaleString()} vc.`,
            );
          }

          const allowance = calculateTeamBidAllowance({
            budgetRemaining: liveTeam.budgetRemaining,
            rosterCount: liveTeam.rosterCount,
            teamRosterLimit: liveTeam.rosterLimit,
            tournamentRosterLimit: trn.rosterLimit,
            upcomingPlayers,
            activePlayerId: trn.activePlayerId,
          });

          if (nextAmount > allowance.maxAllowedBid) {
            throw new Error(
              `Max bid limit for ${liveTeam.name} is ${allowance.maxAllowedBid.toLocaleString()} vc (${allowance.reservedForUpcoming.toLocaleString()} vc reserved for ${allowance.futureSlotsNeeded} upcoming roster ${allowance.futureSlotsNeeded === 1 ? 'slot' : 'slots'}).`,
            );
          }

          const nextTimerEndsAt = Math.max(
            trn.timerEndsAt || 0,
            Date.now() + trn.pickTimerSeconds * 1000,
          );

          tx.update(tournamentRef, {
            activeBidAmount: nextAmount,
            activeBidderTeamId: team.id,
            activeBidderTeamName: liveTeam.name,
            activeBidderCaptainName: liveTeam.captainName,
            timerEndsAt: nextTimerEndsAt,
            updatedAt: serverTimestamp(),
          });

          tx.set(bidRef, {
            tournamentId,
            playerId: trn.activePlayerId,
            playerName: activePlayerName.slice(0, 100),
            teamId: team.id,
            teamName: liveTeam.name,
            captainName: liveTeam.captainName,
            bidderUid: uid,
            increment: incrementAmount,
            amount: nextAmount,
            createdAt: serverTimestamp(),
          });

          return nextAmount;
        },
        {maxAttempts: 15},
      );

    let lastContentionErr: unknown;
    for (let pass = 0; pass < 3; pass++) {
      try {
        return await runSingleBidTx();
      } catch (txErr) {
        if (!isFirestoreContentionError(txErr) || pass === 2) {
          throw txErr;
        }
        lastContentionErr = txErr;
        await new Promise((resolve) =>
          window.setTimeout(resolve, 18 + Math.floor(Math.random() * 55)),
        );
      }
    }
    throw lastContentionErr;
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tournaments/${tournamentId}`);
  }
}

export async function finalizeCurrentPick(
  tournament: Tournament,
  activePlayer: Player,
  nextPickNumber: number,
  options?: {requireExpiredTimer?: boolean},
): Promise<{outcome: 'sold' | 'unsold'; winningTeamName: string; finalPrice: number}> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Super Admin first.');

  const tournamentRef = doc(db, 'tournaments', tournament.id);
  const playerRef = doc(db, 'tournaments', tournament.id, 'players', activePlayer.id);
  const pickId = makeSafeId('pick');
  const historyRef = doc(db, 'tournaments', tournament.id, 'draftHistory', pickId);

  try {
    return await runTransaction(
      db,
      async (tx) => {
        const trnSnap = await tx.get(tournamentRef);
        if (!trnSnap.exists()) throw new Error('Tournament missing.');
        const trn = trnSnap.data() as Omit<Tournament, 'id'>;

        if (!trn.activePlayerId || trn.activePlayerId !== activePlayer.id) {
          throw new Error('No matching player currently on the auction block.');
        }

        if (options?.requireExpiredTimer && trn.timerEndsAt > Date.now() + 100) {
          throw new Error('New rapid bid extended the countdown timer.');
        }

      const hasWinner = Boolean(trn.activeBidderTeamId);
      let winningTeamName = '';
      let winningCaptainName = '';
      let winningTeamId = '';
      let finalPrice = 0;

      if (hasWinner) {
        const teamRef = doc(db, 'tournaments', tournament.id, 'teams', trn.activeBidderTeamId);
        const teamSnap = await tx.get(teamRef);
        if (!teamSnap.exists()) throw new Error('Winning team no longer exists.');
        const teamData = teamSnap.data() as Omit<Team, 'id'>;

        const newSpent = teamData.budgetSpent + trn.activeBidAmount;
        const newRemaining = Math.max(0, teamData.budgetTotal - newSpent);

        tx.update(teamRef, {
          budgetSpent: newSpent,
          budgetRemaining: newRemaining,
          rosterCount: teamData.rosterCount + 1,
          updatedAt: serverTimestamp(),
        });

        tx.update(playerRef, {
          status: 'sold',
          soldPrice: trn.activeBidAmount,
          soldToTeamId: trn.activeBidderTeamId,
          soldToTeamName: teamData.name,
          updatedAt: serverTimestamp(),
        });

        winningTeamId = trn.activeBidderTeamId;
        winningTeamName = teamData.name;
        winningCaptainName = teamData.captainName;
        finalPrice = trn.activeBidAmount;
      } else {
        tx.update(playerRef, {
          status: 'unsold',
          soldPrice: 0,
          soldToTeamId: '',
          soldToTeamName: '',
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(historyRef, {
        tournamentId: tournament.id,
        pickNumber: Math.max(1, nextPickNumber),
        playerId: activePlayer.id,
        playerName: activePlayer.name,
        playerIgn: activePlayer.ign,
        playerRole: activePlayer.role,
        basePrice: activePlayer.basePrice,
        finalPrice,
        outcome: hasWinner ? 'sold' : 'unsold',
        teamId: winningTeamId,
        teamName: winningTeamName,
        captainName: winningCaptainName,
        recordedBy: uid,
        createdAt: serverTimestamp(),
      });

      tx.update(tournamentRef, {
        activePlayerId: '',
        activeBidAmount: 0,
        activeBidderTeamId: '',
        activeBidderTeamName: '',
        activeBidderCaptainName: '',
        timerEndsAt: 0,
        updatedAt: serverTimestamp(),
      });

        return {
          outcome: hasWinner ? 'sold' : 'unsold',
          winningTeamName,
          finalPrice,
        };
      },
      {maxAttempts: 10},
    );
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tournaments/${tournament.id}`);
  }
}

export async function lookupCaptainTeamSecrets(
  tournamentId: string,
  email: string,
): Promise<TeamSecret[]> {
  const path = `tournaments/${tournamentId}/teamSecrets`;
  try {
    const q = query(
      collection(db, 'tournaments', tournamentId, 'teamSecrets'),
      where('tournamentId', '==', tournamentId),
      where('captainEmail', '==', email.trim().toLowerCase()),
      limit(10),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TeamSecret, 'id'>)}));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface SeededCredential {
  teamName: string;
  captainName: string;
  captainEmail: string;
  password: string;
}

export async function seedSampleTournament(
  adminEmail: string,
): Promise<{tournamentId: string; credentials: SeededCredential[]}> {
  const tournamentId = await createTournament({
    name: 'GEN Z eFootball Premier Cup',
    gameTitle: 'eFootball 2026 Esports',
    season: 'Season 24/26',
    defaultBudget: 2500,
    rosterLimit: 6,
    pickTimerSeconds: 20,
  });

  const sampleTeams = [
    {
      name: 'Nexon Vanguards',
      shortCode: 'NXN',
      accentColor: '#E11D2E',
      captainName: 'Rahul Biswas (Nexon)',
      captainEmail: adminEmail.toLowerCase(),
      wins: 4,
      draws: 1,
      losses: 0,
      goalsFor: 16,
      goalsAgainst: 5,
    },
    {
      name: 'Crimson Phantoms',
      shortCode: 'CRP',
      accentColor: '#F59E0B',
      captainName: 'Arjun Verma',
      captainEmail: 'arjun.captain@gmail.com',
      wins: 3,
      draws: 1,
      losses: 1,
      goalsFor: 12,
      goalsAgainst: 6,
    },
    {
      name: 'Obsidian Titans',
      shortCode: 'OBT',
      accentColor: '#10B981',
      captainName: 'Meera Nair',
      captainEmail: 'meera.captain@gmail.com',
      wins: 2,
      draws: 2,
      losses: 1,
      goalsFor: 9,
      goalsAgainst: 6,
    },
    {
      name: 'Shadow Strikers',
      shortCode: 'SHS',
      accentColor: '#3B82F6',
      captainName: 'Kabir Sen',
      captainEmail: 'kabir.captain@gmail.com',
      wins: 1,
      draws: 1,
      losses: 3,
      goalsFor: 5,
      goalsAgainst: 10,
    },
  ];

  const credentials: SeededCredential[] = [];
  for (const t of sampleTeams) {
    const res = await createTeamWithCaptain({
      tournamentId,
      name: t.name,
      shortCode: t.shortCode,
      accentColor: t.accentColor,
      captainName: t.captainName,
      captainEmail: t.captainEmail,
      budgetTotal: 2500,
      rosterLimit: 6,
    });
    await updateTeamStandings(tournamentId, res.teamId, {
      wins: t.wins,
      draws: t.draws,
      losses: t.losses,
      goalsFor: t.goalsFor,
      goalsAgainst: t.goalsAgainst,
    });
    credentials.push({
      teamName: t.name,
      captainName: t.captainName,
      captainEmail: t.captainEmail,
      password: res.generatedPassword,
    });
  }

  const samplePlayers: Omit<CreatePlayerInput, 'tournamentId'>[] = [
    {
      name: 'Aarav Chatterjee',
      ign: 'GZ_VORTEX',
      role: 'Center Forward / IGL',
      tier: 'Marquee',
      division: 1,
      rating: 3185,
      basePrice: 200,
      avatarKey: 'one',
      statsSummary: '84% Win Rate · 3.1 Goals/Match · Div 1 Top 50',
    },
    {
      name: 'Riya Deshmukh',
      ign: 'NOVA_KAI',
      role: 'Attacking Midfielder',
      tier: 'Marquee',
      division: 1,
      rating: 3140,
      basePrice: 200,
      avatarKey: 'two',
      statsSummary: '79% Pass Accuracy · 2.4 Assists/Match · Clutch MVP',
    },
    {
      name: 'Devansh Kulkarni',
      ign: 'REAPER_99',
      role: 'Right Winger',
      tier: 'Elite',
      division: 2,
      rating: 3090,
      basePrice: 100,
      avatarKey: 'one',
      statsSummary: '91 Pace Index · 2.2 Goals/Match · Cup Finalist',
    },
    {
      name: 'Zoya Siddiqui',
      ign: 'VALKYRIE_Z',
      role: 'Defensive Anchor',
      tier: 'Elite',
      division: 3,
      rating: 3045,
      basePrice: 100,
      avatarKey: 'two',
      statsSummary: '4.8 Interceptions/Match · 76% Clean Sheets',
    },
    {
      name: 'Rohan Malhotra',
      ign: 'BLITZ_RM',
      role: 'Box-to-Box Midfielder',
      tier: 'Pro',
      division: 4,
      rating: 2980,
      basePrice: 50,
      avatarKey: 'crest',
      statsSummary: 'High Pressing · 88% Tackle Success',
    },
    {
      name: 'Ishaan Roy',
      ign: 'IRONWALL_7',
      role: 'Goalkeeper',
      tier: 'Pro',
      division: 5,
      rating: 2940,
      basePrice: 50,
      avatarKey: 'monogram',
      statsSummary: '81% Save Percentage · Penalty Specialist',
    },
    {
      name: 'Tanvi Menon',
      ign: 'STRIKE_TM',
      role: 'Second Striker',
      tier: 'Rising',
      division: 6,
      rating: 2875,
      basePrice: 50,
      avatarKey: 'two',
      statsSummary: 'Breakout Prospect · 1.8 Goals/Match',
    },
    {
      name: 'Karanjit Gill',
      ign: 'KG_SNIPER',
      role: 'Wing Back',
      tier: 'Rising',
      division: 8,
      rating: 2820,
      basePrice: 50,
      avatarKey: 'monogram',
      statsSummary: 'Counter-Attack Engine · 92 Stamina',
    },
  ];

  for (const p of samplePlayers) {
    await createPlayer({tournamentId, ...p});
  }

  return {tournamentId, credentials};
}

export async function batchUpdateTeamPools(
  tournamentId: string,
  assignments: {teamId: string; poolGroup: string}[],
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Admin first.');
  if (assignments.length === 0) return;

  const path = `tournaments/${tournamentId}/teams`;
  try {
    const CHUNK = 200;
    for (let i = 0; i < assignments.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const item of assignments.slice(i, i + CHUNK)) {
        const cleanPool = String(item.poolGroup || '')
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '')
          .slice(0, 16);
        batch.update(doc(db, 'tournaments', tournamentId, 'teams', item.teamId), {
          poolGroup: cleanPool,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function generateAndSaveLeagueFixtures(
  tournamentId: string,
  teams: Team[],
  existingLeagueFixtures: TournamentFixture[],
): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Admin first.');
  if (teams.length < 2) throw new Error('Add at least 2 teams before generating 2-leg fixtures.');

  const drafts = generateTwoLegLeagueFixtures(tournamentId, teams);
  if (drafts.length === 0) {
    throw new Error(
      'Each Pool Group must contain at least 2 teams before fixtures can be generated.',
    );
  }
  const path = `tournaments/${tournamentId}/fixtures`;

  try {
    // Delete previous league fixtures in safe batches
    const DEL_CHUNK = 250;
    for (let i = 0; i < existingLeagueFixtures.length; i += DEL_CHUNK) {
      const batch = writeBatch(db);
      for (const fx of existingLeagueFixtures.slice(i, i + DEL_CHUNK)) {
        batch.delete(doc(db, 'tournaments', tournamentId, 'fixtures', fx.id));
      }
      await batch.commit();
    }

    // Write newly generated 2-leg fixtures in safe batches
    const WRITE_CHUNK = 250;
    for (let i = 0; i < drafts.length; i += WRITE_CHUNK) {
      const batch = writeBatch(db);
      for (const d of drafts.slice(i, i + WRITE_CHUNK)) {
        const {id, ...payload} = d;
        batch.set(doc(db, 'tournaments', tournamentId, 'fixtures', id), {
          ...payload,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    return drafts.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function generateAndSaveKnockoutBracket(
  tournamentId: string,
  seededTeams: Team[],
  qualifierCount: number,
  existingKnockoutFixtures: TournamentFixture[],
): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Admin first.');
  if (seededTeams.length < 2) {
    throw new Error('Add at least 2 teams before generating a knockout bracket.');
  }

  const drafts = generateKnockoutBracketFixtures(tournamentId, seededTeams, qualifierCount);
  const path = `tournaments/${tournamentId}/fixtures`;

  try {
    const DEL_CHUNK = 250;
    for (let i = 0; i < existingKnockoutFixtures.length; i += DEL_CHUNK) {
      const batch = writeBatch(db);
      for (const fx of existingKnockoutFixtures.slice(i, i + DEL_CHUNK)) {
        batch.delete(doc(db, 'tournaments', tournamentId, 'fixtures', fx.id));
      }
      await batch.commit();
    }

    const WRITE_CHUNK = 250;
    for (let i = 0; i < drafts.length; i += WRITE_CHUNK) {
      const batch = writeBatch(db);
      for (const d of drafts.slice(i, i + WRITE_CHUNK)) {
        const {id, ...payload} = d;
        batch.set(doc(db, 'tournaments', tournamentId, 'fixtures', id), {
          ...payload,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    return drafts.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function clearStageFixtures(
  tournamentId: string,
  stageFixtures: TournamentFixture[],
  tournamentName = '',
): Promise<void> {
  if (stageFixtures.length === 0) return;
  const path = `tournaments/${tournamentId}/fixtures`;
  const stage = stageFixtures[0]?.stage === 'knockout' ? 'knockout' : 'league';
  try {
    await saveToRecycleBin({
      entityType: 'fixture_batch',
      title: `${stage === 'knockout' ? 'Knockout Bracket' : 'League Fixtures'} (${stageFixtures.length} matches)`,
      subtitle: `Cleared ${stageFixtures.length} ${stage} fixture(s)`,
      tournamentId,
      tournamentName: tournamentName || 'Tournament Fixtures',
      sourcePath: path,
      sourceId: `${tournamentId}_${stage}`,
      payload: {
        stage,
        fixtures: stageFixtures.map((fx) => ({...fx})),
      },
    });

    const CHUNK = 250;
    for (let i = 0; i < stageFixtures.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const fx of stageFixtures.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'tournaments', tournamentId, 'fixtures', fx.id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function sanitizeFixturePlayerStats(entries?: FixturePlayerEntry[]): FixturePlayerEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const safeIdRe = /^[a-zA-Z0-9_-]{1,128}$/;
  const out: FixturePlayerEntry[] = [];
  const seen = new Set<string>();
  for (const item of entries) {
    if (!item) continue;
    const playerId = String(item.playerId || '').trim();
    const teamId = String(item.teamId || '').trim();
    if (!safeIdRe.test(playerId) || !safeIdRe.test(teamId)) continue;
    if (seen.has(playerId)) continue;
    seen.add(playerId);

    const role: 'starter' | 'sub' = item.role === 'sub' ? 'sub' : 'starter';
    const replacedRaw = String(item.replacedPlayerId || '').trim();
    const replacedPlayerId =
      role === 'sub' && replacedRaw && safeIdRe.test(replacedRaw) ? replacedRaw : '';
    const goals = Math.max(0, Math.min(500, Math.round(Number(item.goals) || 0)));
    const assists = Math.max(0, Math.min(500, Math.round(Number(item.assists) || 0)));
    const matchScore = Math.max(0, Math.min(10000, Math.round(Number(item.matchScore) || 0)));
    const mvp = Boolean(item.mvp);

    out.push({
      playerId,
      teamId,
      role,
      replacedPlayerId,
      goals,
      assists,
      matchScore,
      mvp,
    });
    if (out.length >= 60) break;
  }
  return out;
}

export async function syncPlayersAndProfilesFromFixtures(
  tournamentId: string,
  allFixtures: TournamentFixture[],
  playersHint?: Player[],
): Promise<number> {
  const path = `tournaments/${tournamentId}/players`;
  try {
    const [playersList, profilesSnap] = await Promise.all([
      playersHint && playersHint.length > 0
        ? Promise.resolve(playersHint)
        : getDocs(
            query(
              collection(db, 'tournaments', tournamentId, 'players'),
              where('tournamentId', '==', tournamentId),
              limit(300),
            ),
          ).then((snap) =>
            snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Player, 'id'>)})),
          ),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'playerProfiles'),
          where('tournamentId', '==', tournamentId),
          limit(300),
        ),
      ),
    ]);

    if (playersList.length === 0) return 0;

    const aggregated = computePlayerStatsFromFixtures(
      playersList.map((p) => p.id),
      allFixtures,
    );
    const aggMap = new Map(aggregated.map((a) => [a.playerId, a]));

    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    for (const p of playersList) {
      const stats = aggMap.get(p.id);
      if (!stats) continue;
      ops.push((b) =>
        b.update(doc(db, 'tournaments', tournamentId, 'players', p.id), {
          matchesPlayed: stats.matchesPlayed,
          matchWins: stats.matchWins,
          matchDraws: stats.matchDraws,
          matchLosses: stats.matchLosses,
          startsCount: stats.startsCount,
          subsCount: stats.subsCount,
          matchScoreTotal: stats.matchScoreTotal,
          goals: stats.goals,
          assists: stats.assists,
          mvpAwards: stats.mvpAwards,
          updatedAt: serverTimestamp(),
        }),
      );
    }

    for (const profDoc of profilesSnap.docs) {
      const prof = profDoc.data() as Omit<PlayerProfile, 'id'>;
      const stats = aggMap.get(prof.playerId || profDoc.id);
      if (!stats) continue;
      ops.push((b) =>
        b.update(profDoc.ref, {
          matchesPlayed: stats.matchesPlayed,
          wins: stats.matchWins,
          mvpAwards: stats.mvpAwards,
          winRate: stats.winRate,
          updatedAt: serverTimestamp(),
        }),
      );
    }

    const CHUNK = 200;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const apply of ops.slice(i, i + CHUNK)) {
        apply(batch);
      }
      await batch.commit();
    }

    return playersList.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface LeagueScoreUpdateInput {
  fixtureId: string;
  homeScore: number | null;
  awayScore: number | null;
  homeTeamPoints?: number | null;
  awayTeamPoints?: number | null;
  playerStats?: FixturePlayerEntry[];
  notes?: string;
}

/**
 * Updates one or more League Matchday fixture results (scores, team points, lineups, subs, and
 * per-player match stats) and automatically recalculates the tournament Points Table & Player
 * Growth / Awards totals across all completed matches.
 */
export async function saveLeagueMatchdayResults(
  tournamentId: string,
  updates: LeagueScoreUpdateInput[],
  allTeams: Team[],
  allFixtures: TournamentFixture[],
  syncStandings = true,
  options?: {players?: Player[]; syncPlayerStats?: boolean},
): Promise<void> {
  if (updates.length === 0) return;
  const path = `tournaments/${tournamentId}/fixtures`;

  const updateMap = new Map<string, LeagueScoreUpdateInput>();
  for (const u of updates) {
    updateMap.set(u.fixtureId, u);
  }

  let touchedPlayerStats = Boolean(options?.syncPlayerStats);

  // Merge pending updates onto in-memory fixtures to compute exact new standings & player stats
  const mergedFixtures: TournamentFixture[] = allFixtures.map((fx) => {
    const patch = updateMap.get(fx.id);
    if (!patch) return fx;
    const isComplete = patch.homeScore !== null && patch.awayScore !== null;
    const h = isComplete ? Math.max(0, Math.min(999, Math.round(patch.homeScore!))) : null;
    const a = isComplete ? Math.max(0, Math.min(999, Math.round(patch.awayScore!))) : null;
    const winnerTeamId =
      isComplete && h !== null && a !== null
        ? h > a
          ? fx.homeTeamId
          : a > h
            ? fx.awayTeamId
            : ''
        : '';

    const defaultHomePts =
      isComplete && h !== null && a !== null ? (h > a ? 3 : h === a ? 1 : 0) : null;
    const defaultAwayPts =
      isComplete && h !== null && a !== null ? (a > h ? 3 : a === h ? 1 : 0) : null;

    const cleanHomePts = !isComplete
      ? null
      : typeof patch.homeTeamPoints === 'number' && Number.isFinite(patch.homeTeamPoints)
        ? Math.max(0, Math.min(100, Math.round(patch.homeTeamPoints)))
        : patch.homeTeamPoints === undefined &&
            typeof fx.homeTeamPoints === 'number' &&
            Number.isFinite(fx.homeTeamPoints) &&
            fx.homeScore === h &&
            fx.awayScore === a
          ? Math.max(0, Math.min(100, Math.round(fx.homeTeamPoints)))
          : defaultHomePts;

    const cleanAwayPts = !isComplete
      ? null
      : typeof patch.awayTeamPoints === 'number' && Number.isFinite(patch.awayTeamPoints)
        ? Math.max(0, Math.min(100, Math.round(patch.awayTeamPoints)))
        : patch.awayTeamPoints === undefined &&
            typeof fx.awayTeamPoints === 'number' &&
            Number.isFinite(fx.awayTeamPoints) &&
            fx.homeScore === h &&
            fx.awayScore === a
          ? Math.max(0, Math.min(100, Math.round(fx.awayTeamPoints)))
          : defaultAwayPts;

    let nextPlayerStats = fx.playerStats || [];
    if (patch.playerStats !== undefined) {
      nextPlayerStats = sanitizeFixturePlayerStats(patch.playerStats);
      touchedPlayerStats = true;
    } else if (!isComplete && nextPlayerStats.length > 0) {
      // If resetting a completed match back to scheduled while it previously recorded lineups, resync player totals
      touchedPlayerStats = true;
    }

    return {
      ...fx,
      homeScore: h,
      awayScore: a,
      homeTeamPoints: cleanHomePts,
      awayTeamPoints: cleanAwayPts,
      playerStats: nextPlayerStats,
      status: isComplete ? 'completed' : 'scheduled',
      winnerTeamId,
      notes: typeof patch.notes === 'string' ? patch.notes.trim().slice(0, 160) : fx.notes,
    };
  });

  try {
    const batch = writeBatch(db);

    for (const u of updates) {
      const fx = mergedFixtures.find((f) => f.id === u.fixtureId);
      if (!fx) continue;
      const fxPatch: Record<string, unknown> = {
        homeScore: fx.homeScore,
        awayScore: fx.awayScore,
        homeTeamPoints: fx.homeTeamPoints ?? null,
        awayTeamPoints: fx.awayTeamPoints ?? null,
        status: fx.status,
        winnerTeamId: fx.winnerTeamId,
        notes: fx.notes,
        updatedAt: serverTimestamp(),
      };
      if (u.playerStats !== undefined) {
        fxPatch.playerStats = fx.playerStats ?? [];
      }
      batch.update(doc(db, 'tournaments', tournamentId, 'fixtures', fx.id), fxPatch);
    }

    if (syncStandings && allTeams.length > 0) {
      const computed = computeStandingsFromLeagueFixtures(allTeams, mergedFixtures);
      for (const row of computed) {
        batch.update(doc(db, 'tournaments', tournamentId, 'teams', row.teamId), {
          matchesPlayed: row.matchesPlayed,
          wins: row.wins,
          draws: row.draws,
          losses: row.losses,
          points: row.points,
          goalsFor: row.goalsFor,
          goalsAgainst: row.goalsAgainst,
          netRating: row.netRating,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();

    if (touchedPlayerStats) {
      await syncPlayersAndProfilesFromFixtures(tournamentId, mergedFixtures, options?.players);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recalculateStandingsFromFixtures(
  tournamentId: string,
  allTeams: Team[],
  allFixtures: TournamentFixture[],
): Promise<void> {
  if (allTeams.length === 0) return;
  const path = `tournaments/${tournamentId}/teams`;
  try {
    const computed = computeStandingsFromLeagueFixtures(allTeams, allFixtures);
    const batch = writeBatch(db);
    for (const row of computed) {
      batch.update(doc(db, 'tournaments', tournamentId, 'teams', row.teamId), {
        matchesPlayed: row.matchesPlayed,
        wins: row.wins,
        draws: row.draws,
        losses: row.losses,
        points: row.points,
        goalsFor: row.goalsFor,
        goalsAgainst: row.goalsAgainst,
        netRating: row.netRating,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function batchUpdateTeamStandings(
  tournamentId: string,
  rows: {
    teamId: string;
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
  }[],
): Promise<void> {
  if (rows.length === 0) return;
  const path = `tournaments/${tournamentId}/teams`;
  try {
    const batch = writeBatch(db);
    for (const row of rows) {
      const wins = Math.max(0, Math.min(500, Math.round(row.wins)));
      const draws = Math.max(0, Math.min(500, Math.round(row.draws)));
      const losses = Math.max(0, Math.min(500, Math.round(row.losses)));
      const goalsFor = Math.max(0, Math.min(5000, Math.round(row.goalsFor)));
      const goalsAgainst = Math.max(0, Math.min(5000, Math.round(row.goalsAgainst)));
      const matchesPlayed = wins + draws + losses;
      const points = wins * 3 + draws;
      const netRating = Math.max(-5000, Math.min(5000, goalsFor - goalsAgainst));
      batch.update(doc(db, 'tournaments', tournamentId, 'teams', row.teamId), {
        matchesPlayed,
        wins,
        draws,
        losses,
        points,
        goalsFor,
        goalsAgainst,
        netRating,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Saves a Knockout match score, winner, and optional player match stats (lineup/subs/goals/assists/MVP),
 * advances the winner into the next round slot, and syncs player growth & awards totals.
 */
export async function saveKnockoutMatchResult(
  tournamentId: string,
  fixture: TournamentFixture,
  input: {
    homeScore: number | null;
    awayScore: number | null;
    tiebreakerWinnerId?: string;
    playerStats?: FixturePlayerEntry[];
    notes?: string;
  },
  options?: {allFixtures?: TournamentFixture[]; players?: Player[]},
): Promise<void> {
  const path = `tournaments/${tournamentId}/fixtures/${fixture.id}`;
  const hasScores = input.homeScore !== null && input.awayScore !== null;
  const h = hasScores ? Math.max(0, Math.min(999, Math.round(input.homeScore!))) : null;
  const a = hasScores ? Math.max(0, Math.min(999, Math.round(input.awayScore!))) : null;

  let winnerTeamId = '';
  let winnerName = 'TBD';
  let winnerCode = 'TBD';

  if (hasScores && h !== null && a !== null) {
    if (h > a) {
      winnerTeamId = fixture.homeTeamId;
      winnerName = fixture.homeTeamName;
      winnerCode = fixture.homeTeamCode;
    } else if (a > h) {
      winnerTeamId = fixture.awayTeamId;
      winnerName = fixture.awayTeamName;
      winnerCode = fixture.awayTeamCode;
    } else if (
      input.tiebreakerWinnerId &&
      (input.tiebreakerWinnerId === fixture.homeTeamId ||
        input.tiebreakerWinnerId === fixture.awayTeamId)
    ) {
      winnerTeamId = input.tiebreakerWinnerId;
      const isHome = input.tiebreakerWinnerId === fixture.homeTeamId;
      winnerName = isHome ? fixture.homeTeamName : fixture.awayTeamName;
      winnerCode = isHome ? fixture.homeTeamCode : fixture.awayTeamCode;
    }
  }

  const isCompleted = hasScores && Boolean(winnerTeamId);
  const cleanNotes =
    typeof input.notes === 'string' ? input.notes.trim().slice(0, 160) : fixture.notes;
  const sanitizedStats =
    input.playerStats !== undefined ? sanitizeFixturePlayerStats(input.playerStats) : undefined;

  try {
    const batch = writeBatch(db);
    const fxPatch: Record<string, unknown> = {
      homeScore: h,
      awayScore: a,
      status: isCompleted ? 'completed' : 'scheduled',
      winnerTeamId: isCompleted ? winnerTeamId : '',
      notes: cleanNotes,
      updatedAt: serverTimestamp(),
    };
    if (sanitizedStats !== undefined) {
      fxPatch.playerStats = sanitizedStats;
    }
    batch.update(doc(db, 'tournaments', tournamentId, 'fixtures', fixture.id), fxPatch);

    if (fixture.nextFixtureId && (fixture.nextFixtureSlot === 'home' || fixture.nextFixtureSlot === 'away')) {
      const nextRef = doc(db, 'tournaments', tournamentId, 'fixtures', fixture.nextFixtureId);
      const slotPatch =
        fixture.nextFixtureSlot === 'home'
          ? {
              homeTeamId: isCompleted ? winnerTeamId : '',
              homeTeamName: isCompleted ? winnerName : 'TBD',
              homeTeamCode: isCompleted ? winnerCode : 'TBD',
              updatedAt: serverTimestamp(),
            }
          : {
              awayTeamId: isCompleted ? winnerTeamId : '',
              awayTeamName: isCompleted ? winnerName : 'TBD',
              awayTeamCode: isCompleted ? winnerCode : 'TBD',
              updatedAt: serverTimestamp(),
            };
      batch.update(nextRef, slotPatch);
    }

    await batch.commit();

    const shouldSyncPlayers =
      sanitizedStats !== undefined ||
      (!isCompleted && Array.isArray(fixture.playerStats) && fixture.playerStats.length > 0);
    if (shouldSyncPlayers) {
      const baseFixtures =
        options?.allFixtures && options.allFixtures.length > 0
          ? options.allFixtures
          : await getDocs(
              query(
                collection(db, 'tournaments', tournamentId, 'fixtures'),
                where('tournamentId', '==', tournamentId),
                limit(300),
              ),
            ).then((snap) =>
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TournamentFixture, 'id'>)})),
            );
      const mergedFixtures = baseFixtures.map((f) =>
        f.id === fixture.id
          ? {
              ...f,
              homeScore: h,
              awayScore: a,
              status: isCompleted ? ('completed' as const) : ('scheduled' as const),
              winnerTeamId: isCompleted ? winnerTeamId : '',
              playerStats: sanitizedStats !== undefined ? sanitizedStats : f.playerStats,
            }
          : f,
      );
      await syncPlayersAndProfilesFromFixtures(tournamentId, mergedFixtures, options?.players);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface PlayerMatchStatsInput {
  playerId: string;
  matchWins: number;
  matchDraws: number;
  matchLosses: number;
  goals: number;
  assists: number;
  mvpAwards: number;
  startsCount?: number;
  subsCount?: number;
  matchScoreTotal?: number;
}

export async function updatePlayerMatchStats(
  tournamentId: string,
  input: PlayerMatchStatsInput,
): Promise<void> {
  const matchWins = Math.max(0, Math.min(1000, Math.round(input.matchWins)));
  const matchDraws = Math.max(0, Math.min(1000, Math.round(input.matchDraws)));
  const matchLosses = Math.max(0, Math.min(1000, Math.round(input.matchLosses)));
  const matchesPlayed = Math.min(1000, matchWins + matchDraws + matchLosses);
  const goals = Math.max(0, Math.min(2000, Math.round(input.goals)));
  const assists = Math.max(0, Math.min(2000, Math.round(input.assists)));
  const mvpAwards = Math.max(0, Math.min(500, Math.round(input.mvpAwards)));

  const patch: Record<string, unknown> = {
    matchesPlayed,
    matchWins,
    matchDraws,
    matchLosses,
    goals,
    assists,
    mvpAwards,
    updatedAt: serverTimestamp(),
  };
  if (typeof input.startsCount === 'number' && Number.isFinite(input.startsCount)) {
    patch.startsCount = Math.max(0, Math.min(1000, Math.round(input.startsCount)));
  }
  if (typeof input.subsCount === 'number' && Number.isFinite(input.subsCount)) {
    patch.subsCount = Math.max(0, Math.min(1000, Math.round(input.subsCount)));
  }
  if (typeof input.matchScoreTotal === 'number' && Number.isFinite(input.matchScoreTotal)) {
    patch.matchScoreTotal = Math.max(0, Math.min(1_000_000, Math.round(input.matchScoreTotal)));
  }

  const path = `tournaments/${tournamentId}/players/${input.playerId}`;
  try {
    await updateDoc(doc(db, 'tournaments', tournamentId, 'players', input.playerId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function batchUpdatePlayerMatchStats(
  tournamentId: string,
  rows: PlayerMatchStatsInput[],
): Promise<void> {
  if (rows.length === 0) return;
  const path = `tournaments/${tournamentId}/players`;
  try {
    const CHUNK = 200;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const row of rows.slice(i, i + CHUNK)) {
        const matchWins = Math.max(0, Math.min(1000, Math.round(row.matchWins)));
        const matchDraws = Math.max(0, Math.min(1000, Math.round(row.matchDraws)));
        const matchLosses = Math.max(0, Math.min(1000, Math.round(row.matchLosses)));
        const matchesPlayed = Math.min(1000, matchWins + matchDraws + matchLosses);
        const goals = Math.max(0, Math.min(2000, Math.round(row.goals)));
        const assists = Math.max(0, Math.min(2000, Math.round(row.assists)));
        const mvpAwards = Math.max(0, Math.min(500, Math.round(row.mvpAwards)));

        const patch: Record<string, unknown> = {
          matchesPlayed,
          matchWins,
          matchDraws,
          matchLosses,
          goals,
          assists,
          mvpAwards,
          updatedAt: serverTimestamp(),
        };
        if (typeof row.startsCount === 'number' && Number.isFinite(row.startsCount)) {
          patch.startsCount = Math.max(0, Math.min(1000, Math.round(row.startsCount)));
        }
        if (typeof row.subsCount === 'number' && Number.isFinite(row.subsCount)) {
          patch.subsCount = Math.max(0, Math.min(1000, Math.round(row.subsCount)));
        }
        if (typeof row.matchScoreTotal === 'number' && Number.isFinite(row.matchScoreTotal)) {
          patch.matchScoreTotal = Math.max(0, Math.min(1_000_000, Math.round(row.matchScoreTotal)));
        }

        batch.update(doc(db, 'tournaments', tournamentId, 'players', row.playerId), patch);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface SendChatMessageInput {
  tournamentId: string;
  senderName: string;
  senderRole: ChatSenderRole;
  viewerUid?: string;
  teamId?: string;
  teamTag?: string;
  accentColor?: string;
  text: string;
}

function resolveChatSenderUid(role: ChatSenderRole, viewerUid?: string): string {
  const authUid = auth.currentUser?.uid;
  if (authUid) return authUid;
  if (role === 'viewer' && viewerUid && /^viewer_[a-zA-Z0-9_-]{6,40}$/.test(viewerUid)) {
    return viewerUid;
  }
  throw new Error('Unable to verify chat identity. Please refresh or sign in.');
}

export async function sendTournamentChatMessage(input: SendChatMessageInput): Promise<string> {
  const uid = resolveChatSenderUid(input.senderRole, input.viewerUid);

  const cleanText = input.text.replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!cleanText) throw new Error('Message cannot be empty.');

  const safeName = (input.senderName || 'Viewer').trim().slice(0, 80) || 'Viewer';
  const safeTeamId = input.senderRole === 'viewer' ? '' : (input.teamId || '').trim().slice(0, 128);
  const safeTeamTag =
    input.senderRole === 'viewer' ? '' : (input.teamTag || '').trim().toUpperCase().slice(0, 16);
  const safeColor = /^#[0-9A-Fa-f]{6}$/.test(input.accentColor || '')
    ? (input.accentColor as string)
    : '#E11D2E';

  const messageId = makeSafeId('msg');
  const path = `tournaments/${input.tournamentId}/chatMessages/${messageId}`;
  try {
    await setDoc(doc(db, 'tournaments', input.tournamentId, 'chatMessages', messageId), {
      tournamentId: input.tournamentId,
      senderUid: uid,
      senderName: safeName,
      senderRole: input.senderRole,
      teamId: safeTeamId,
      teamTag: safeTeamTag,
      accentColor: safeColor,
      text: cleanText,
      messageType: 'text',
      createdAt: serverTimestamp(),
    });
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface SendVoiceMessageInput {
  tournamentId: string;
  senderName: string;
  senderRole: ChatSenderRole;
  viewerUid?: string;
  teamId?: string;
  teamTag?: string;
  accentColor?: string;
  audioDataUrl: string;
  audioDurationSec: number;
  caption?: string;
}

export async function sendTournamentVoiceMessage(input: SendVoiceMessageInput): Promise<string> {
  const uid = resolveChatSenderUid(input.senderRole, input.viewerUid);

  // Normalize any spaces inside the data URL MIME header (e.g. "; codecs=opus") so rules regex matches cleanly
  const commaIdx = input.audioDataUrl.indexOf(',');
  if (commaIdx < 0) throw new Error('Invalid voice recording format.');
  const header = input.audioDataUrl.slice(0, commaIdx).replace(/\s+/g, '');
  const payload = input.audioDataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
  const normalizedDataUrl = `${header},${payload}`;

  if (
    normalizedDataUrl.length < 30 ||
    normalizedDataUrl.length > 380_000 ||
    !/^data:audio\/[a-zA-Z0-9.+\-;=_]+;base64,[A-Za-z0-9+/=]+$/.test(normalizedDataUrl)
  ) {
    throw new Error('Voice note is too large or unsupported. Keep recordings under 30 seconds.');
  }

  const safeName = (input.senderName || 'Viewer').trim().slice(0, 80) || 'Viewer';
  const safeTeamId = input.senderRole === 'viewer' ? '' : (input.teamId || '').trim().slice(0, 128);
  const safeTeamTag =
    input.senderRole === 'viewer' ? '' : (input.teamTag || '').trim().toUpperCase().slice(0, 16);
  const safeColor = /^#[0-9A-Fa-f]{6}$/.test(input.accentColor || '')
    ? (input.accentColor as string)
    : '#E11D2E';
  const safeDuration = Math.max(1, Math.min(60, Math.round(input.audioDurationSec || 1)));
  const cleanCaption = (input.caption || '').replace(/\s+/g, ' ').trim().slice(0, 400);

  const messageId = makeSafeId('vox');
  const path = `tournaments/${input.tournamentId}/chatMessages/${messageId}`;
  try {
    await setDoc(doc(db, 'tournaments', input.tournamentId, 'chatMessages', messageId), {
      tournamentId: input.tournamentId,
      senderUid: uid,
      senderName: safeName,
      senderRole: input.senderRole,
      teamId: safeTeamId,
      teamTag: safeTeamTag,
      accentColor: safeColor,
      text: cleanCaption,
      messageType: 'voice',
      audioDataUrl: normalizedDataUrl,
      audioDurationSec: safeDuration,
      createdAt: serverTimestamp(),
    });
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteTournamentChatMessage(
  tournamentId: string,
  messageId: string,
  archiveToRecycleBin = false,
  tournamentName = '',
): Promise<void> {
  const path = `tournaments/${tournamentId}/chatMessages/${messageId}`;
  try {
    const msgRef = doc(db, 'tournaments', tournamentId, 'chatMessages', messageId);
    if (archiveToRecycleBin) {
      const snap = await getDoc(msgRef);
      if (snap.exists()) {
        const data = snap.data();
        const preview =
          data.messageType === 'voice'
            ? `Voice note (${Number(data.audioDurationSec || 0)}s)`
            : String(data.text || 'Message').slice(0, 80);
        await saveToRecycleBin({
          entityType: 'chat_message',
          title: `Chat · ${String(data.senderName || 'User')}`,
          subtitle: preview,
          tournamentId,
          tournamentName: tournamentName || 'Live Chat',
          sourcePath: path,
          sourceId: messageId,
          payload: {
            messages: [{id: messageId, ...data}],
          },
        });
      }
    }
    await deleteDoc(msgRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearTournamentChat(
  tournamentId: string,
  messages: ChatMessage[],
  tournamentName = '',
): Promise<void> {
  if (messages.length === 0) return;
  const path = `tournaments/${tournamentId}/chatMessages`;
  try {
    if (auth.currentUser) {
      await saveToRecycleBin({
        entityType: 'chat_message',
        title: `Cleared Live Chat (${messages.length} messages)`,
        subtitle: `Full chat archive before clearing`,
        tournamentId,
        tournamentName: tournamentName || 'Live Chat',
        sourcePath: path,
        sourceId: `${tournamentId}_chat_${Date.now().toString(36)}`,
        payload: {
          messages: messages.map((m) => ({...m})),
        },
      });
    }

    const CHUNK = 200;
    for (let i = 0; i < messages.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const m of messages.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'tournaments', tournamentId, 'chatMessages', m.id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface AddMusicTrackInput {
  title: string;
  url: string;
}

/**
 * Adds one or unlimited music track links to the tournament's dedicated musicTracks subcollection.
 */
export async function addTournamentMusicTracks(
  tournamentId: string,
  items: AddMusicTrackInput[],
  startOrderIndex: number,
  autoActivateFirst = false,
): Promise<AuctionMusicTrack[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Admin to manage auction music.');

  const validItems: {id: string; title: string; url: string; orderIndex: number}[] = [];
  let cursor = Math.max(0, Math.round(startOrderIndex));

  for (const item of items) {
    const cleanUrl = (item.url || '').trim().slice(0, 500);
    if (!/^https:\/\/[^\s]+$/i.test(cleanUrl)) continue;
    const cleanTitle = (item.title || 'Auction Track').trim().slice(0, 120) || 'Auction Track';
    validItems.push({
      id: makeSafeId('trk'),
      title: cleanTitle,
      url: cleanUrl,
      orderIndex: Math.min(1_000_000, cursor),
    });
    cursor += 1;
  }

  if (validItems.length === 0) {
    throw new Error('Provide at least one valid https:// music link.');
  }

  const path = `tournaments/${tournamentId}/musicTracks`;
  const CHUNK = 200;
  try {
    for (let i = 0; i < validItems.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const trk of validItems.slice(i, i + CHUNK)) {
        batch.set(doc(db, 'tournaments', tournamentId, 'musicTracks', trk.id), {
          tournamentId,
          title: trk.title,
          url: trk.url,
          orderIndex: trk.orderIndex,
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
      }
      if (i === 0) {
        const trnPatch: Record<string, unknown> = {
          musicAutoplay: true,
          updatedAt: serverTimestamp(),
        };
        if (autoActivateFirst) {
          trnPatch.activeMusicTrackId = validItems[0].id;
        }
        batch.update(doc(db, 'tournaments', tournamentId), trnPatch);
      }
      await batch.commit();
    }

    return validItems.map((t) => ({
      id: t.id,
      tournamentId,
      title: t.title,
      url: t.url,
      orderIndex: t.orderIndex,
      createdBy: uid,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteTournamentMusicTrack(
  tournamentId: string,
  trackId: string,
  legacyTracks?: AuctionMusicTrack[],
  nextActiveTrackId?: string,
  trackSnapshot?: AuctionMusicTrack,
  tournamentName = '',
): Promise<void> {
  const path = `tournaments/${tournamentId}/musicTracks/${trackId}`;
  try {
    const trkRef = doc(db, 'tournaments', tournamentId, 'musicTracks', trackId);
    const snap = await getDoc(trkRef).catch(() => null);
    const trackObj = snap?.exists()
      ? {id: trackId, ...snap.data()}
      : trackSnapshot
        ? {...trackSnapshot}
        : legacyTracks?.find((t) => t.id === trackId) || null;

    if (trackObj) {
      await saveToRecycleBin({
        entityType: 'music_track',
        title: String((trackObj as {title?: string}).title || 'Music Track'),
        subtitle: `Tournament music · ${String((trackObj as {url?: string}).url || '').slice(0, 120)}`,
        tournamentId,
        tournamentName: tournamentName || 'Tournament Music',
        sourcePath: path,
        sourceId: trackId,
        payload: {
          scope: 'tournament',
          tracks: [trackObj],
        },
      });
    }

    const batch = writeBatch(db);
    batch.delete(trkRef);

    const trnPatch: Record<string, unknown> = {};
    if (Array.isArray(legacyTracks) && legacyTracks.some((t) => t.id === trackId)) {
      trnPatch.musicTracks = legacyTracks.filter((t) => t.id !== trackId);
    }
    if (typeof nextActiveTrackId === 'string') {
      trnPatch.activeMusicTrackId = nextActiveTrackId.trim().slice(0, 64);
    }
    if (Object.keys(trnPatch).length > 0) {
      trnPatch.updatedAt = serverTimestamp();
      batch.update(doc(db, 'tournaments', tournamentId), trnPatch);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllTournamentMusicTracks(
  tournamentId: string,
  subcollectionTracks: AuctionMusicTrack[],
  tournamentName = '',
): Promise<void> {
  const path = `tournaments/${tournamentId}/musicTracks`;
  try {
    if (subcollectionTracks.length > 0) {
      await saveToRecycleBin({
        entityType: 'music_track',
        title: `Cleared Tournament Music (${subcollectionTracks.length} tracks)`,
        subtitle: subcollectionTracks.map((t) => t.title).slice(0, 4).join(', '),
        tournamentId,
        tournamentName: tournamentName || 'Tournament Music',
        sourcePath: path,
        sourceId: `${tournamentId}_music_${Date.now().toString(36)}`,
        payload: {
          scope: 'tournament',
          tracks: subcollectionTracks.map((t) => ({...t})),
        },
      });
    }

    const CHUNK = 200;
    for (let i = 0; i < subcollectionTracks.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const trk of subcollectionTracks.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'tournaments', tournamentId, 'musicTracks', trk.id));
      }
      await batch.commit();
    }
    await updateDoc(doc(db, 'tournaments', tournamentId), {
      musicTracks: [],
      activeMusicTrackId: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Adds unlimited music tracks to the global /webMusicTracks collection so music plays anytime the web app is open.
 */
export async function addGlobalWebMusicTracks(
  items: AddMusicTrackInput[],
  startOrderIndex: number,
  autoActivateFirst = false,
): Promise<AuctionMusicTrack[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Admin to add web music.');

  const validItems: {id: string; title: string; url: string; orderIndex: number}[] = [];
  let cursor = Math.max(0, Math.round(startOrderIndex));

  for (const item of items) {
    const cleanUrl = (item.url || '').trim().slice(0, 500);
    if (!/^https:\/\/[^\s]+$/i.test(cleanUrl)) continue;
    const cleanTitle = (item.title || 'Web Music Track').trim().slice(0, 120) || 'Web Music Track';
    validItems.push({
      id: makeSafeId('wtrk'),
      title: cleanTitle,
      url: cleanUrl,
      orderIndex: Math.min(1_000_000, cursor),
    });
    cursor += 1;
  }

  if (validItems.length === 0) {
    throw new Error('Provide at least one valid https:// music link.');
  }

  const path = 'webMusicTracks';
  const CHUNK = 200;
  try {
    for (let i = 0; i < validItems.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const trk of validItems.slice(i, i + CHUNK)) {
        batch.set(doc(db, 'webMusicTracks', trk.id), {
          scope: 'global',
          title: trk.title,
          url: trk.url,
          orderIndex: trk.orderIndex,
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
      }
      if (i === 0 && autoActivateFirst) {
        batch.set(doc(db, 'appConfig', 'music'), {
          activeTrackId: validItems[0].id,
          startedAtMs: Date.now(),
          positionSec: 0,
          isStopped: false,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    return validItems.map((t) => ({
      id: t.id,
      scope: 'global',
      title: t.title,
      url: t.url,
      orderIndex: t.orderIndex,
      createdBy: uid,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function setGlobalActiveWebMusicTrack(
  trackId: string,
  positionSec = 0,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Super Admin to switch music.');

  const safePos = Math.max(0, Math.min(86400, Number.isFinite(positionSec) ? positionSec : 0));
  const path = 'appConfig/music';
  try {
    await setDoc(
      doc(db, 'appConfig', 'music'),
      {
        activeTrackId: trackId.trim().slice(0, 64),
        startedAtMs: Date.now(),
        positionSec: Math.round(safePos * 10) / 10,
        isStopped: false,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      },
      {merge: true},
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function setGlobalWebMusicStopped(
  trackId: string,
  stopped: boolean,
  positionSec = 0,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Super Admin to stop or resume music.');

  const safePos = Math.max(0, Math.min(86400, Number.isFinite(positionSec) ? positionSec : 0));
  const path = 'appConfig/music';
  try {
    await setDoc(
      doc(db, 'appConfig', 'music'),
      {
        activeTrackId: trackId.trim().slice(0, 64),
        startedAtMs: stopped ? 0 : Date.now(),
        positionSec: Math.round(safePos * 10) / 10,
        isStopped: stopped,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      },
      {merge: true},
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function setGlobalWebMusicVolume(
  stationVolume: number,
  activeTrackId = '',
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Super Admin to change station volume.');

  const safeVol = Math.max(0, Math.min(100, Math.round(stationVolume)));
  const path = 'appConfig/music';
  try {
    await setDoc(
      doc(db, 'appConfig', 'music'),
      {
        ...(activeTrackId ? {activeTrackId: activeTrackId.trim().slice(0, 64)} : {}),
        stationVolume: safeVol,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      },
      {merge: true},
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateGlobalWebMusicTrackDuration(
  trackId: string,
  durationSec: number,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !trackId) return;
  const safeDur = Math.round(durationSec);
  if (!Number.isFinite(safeDur) || safeDur < 5 || safeDur > 86400) return;

  const path = `webMusicTracks/${trackId}`;
  try {
    await updateDoc(doc(db, 'webMusicTracks', trackId), {
      durationSec: safeDur,
    });
  } catch {
    // Non-fatal metadata enrichment; ignore if deleted or tournament-scoped
    void path;
  }
}

export async function deleteGlobalWebMusicTrack(
  trackId: string,
  nextActiveTrackId?: string,
  trackSnapshot?: AuctionMusicTrack,
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Admin to remove music.');

  const path = `webMusicTracks/${trackId}`;
  try {
    const trkRef = doc(db, 'webMusicTracks', trackId);
    const snap = await getDoc(trkRef).catch(() => null);
    const trackObj = snap?.exists()
      ? {id: trackId, ...snap.data()}
      : trackSnapshot
        ? {...trackSnapshot}
        : null;

    if (trackObj) {
      await saveToRecycleBin({
        entityType: 'music_track',
        title: String((trackObj as {title?: string}).title || 'Global Web Track'),
        subtitle: `Global playlist · ${String((trackObj as {url?: string}).url || '').slice(0, 120)}`,
        tournamentId: '',
        tournamentName: 'Global Web Music',
        sourcePath: path,
        sourceId: trackId,
        payload: {
          scope: 'global',
          tracks: [trackObj],
        },
      });
    }

    const batch = writeBatch(db);
    batch.delete(trkRef);
    if (typeof nextActiveTrackId === 'string') {
      batch.set(doc(db, 'appConfig', 'music'), {
        activeTrackId: nextActiveTrackId.trim().slice(0, 64),
        startedAtMs: nextActiveTrackId ? Date.now() : 0,
        positionSec: 0,
        isStopped: !nextActiveTrackId,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllGlobalWebMusicTracks(
  globalTracks: AuctionMusicTrack[],
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in as Admin to remove music.');

  const path = 'webMusicTracks';
  try {
    if (globalTracks.length > 0) {
      await saveToRecycleBin({
        entityType: 'music_track',
        title: `Cleared Global Music (${globalTracks.length} tracks)`,
        subtitle: globalTracks.map((t) => t.title).slice(0, 4).join(', '),
        tournamentId: '',
        tournamentName: 'Global Web Music',
        sourcePath: path,
        sourceId: `global_music_${Date.now().toString(36)}`,
        payload: {
          scope: 'global',
          tracks: globalTracks.map((t) => ({...t})),
        },
      });
    }

    const CHUNK = 200;
    for (let i = 0; i < globalTracks.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const trk of globalTracks.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'webMusicTracks', trk.id));
      }
      await batch.commit();
    }
    await setDoc(doc(db, 'appConfig', 'music'), {
      activeTrackId: '',
      startedAtMs: 0,
      positionSec: 0,
      isStopped: false,
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface JoinVoiceCallInput {
  tournamentId: string;
  peerId: string;
  uid?: string;
  sessionId: string;
  targetUid?: string;
  displayName: string;
  role: VoiceCallRole;
  teamId?: string;
  teamName?: string;
  teamTag?: string;
  accentColor?: string;
  muted?: boolean;
  deafened?: boolean;
  ringRequestedAt?: number;
}

export async function joinVoiceCallRoom(input: JoinVoiceCallInput): Promise<void> {
  const uid = (input.uid || auth.currentUser?.uid || '').trim();
  if (!uid) throw new Error('Enter Visitor mode or sign in to join voice call.');

  const safePeerId = input.peerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || uid;
  const safeName = (input.displayName || 'Participant').trim().slice(0, 80) || 'Participant';
  const safeSessionId = input.sessionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || makeSafeId('vcs');
  const safeTargetUid = (input.targetUid || '').trim().slice(0, 128);
  const safeTeamId = (input.teamId || '').trim().slice(0, 128);
  const safeTeamName = (input.teamName || '').trim().slice(0, 100);
  const safeTeamTag = (input.teamTag || '').trim().toUpperCase().slice(0, 16);
  const safeColor = /^#[0-9A-Fa-f]{6}$/.test(input.accentColor || '')
    ? (input.accentColor as string)
    : '#E11D2E';

  const path = `tournaments/${input.tournamentId}/voiceCallPeers/${safePeerId}`;
  try {
    await setDoc(doc(db, 'tournaments', input.tournamentId, 'voiceCallPeers', safePeerId), {
      tournamentId: input.tournamentId,
      peerId: safePeerId,
      uid,
      sessionId: safeSessionId,
      targetUid: safeTargetUid,
      displayName: safeName,
      role: input.role,
      teamId: safeTeamId,
      teamName: safeTeamName,
      teamTag: safeTeamTag,
      accentColor: safeColor,
      muted: Boolean(input.muted),
      deafened: Boolean(input.deafened),
      ringRequestedAt: Math.max(0, Math.round(input.ringRequestedAt || 0)),
      joinedAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateVoiceCallPeerState(
  tournamentId: string,
  peerId: string,
  patch: {
    sessionId?: string;
    targetUid?: string;
    displayName?: string;
    muted?: boolean;
    deafened?: boolean;
    ringRequestedAt?: number;
  },
  callerUid?: string,
): Promise<void> {
  const uid = (callerUid || auth.currentUser?.uid || '').trim();
  if (!uid) return;
  const safePeerId = peerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || uid;
  const path = `tournaments/${tournamentId}/voiceCallPeers/${safePeerId}`;
  try {
    const cleanDisplayName =
      typeof patch.displayName === 'string' ? patch.displayName.trim().slice(0, 80) : '';
    await updateDoc(doc(db, 'tournaments', tournamentId, 'voiceCallPeers', safePeerId), {
      ...(typeof patch.sessionId === 'string' && patch.sessionId.length >= 4
        ? {sessionId: patch.sessionId.slice(0, 64)}
        : {}),
      ...(typeof patch.targetUid === 'string' ? {targetUid: patch.targetUid.slice(0, 128)} : {}),
      ...(cleanDisplayName ? {displayName: cleanDisplayName} : {}),
      ...(typeof patch.muted === 'boolean' ? {muted: patch.muted} : {}),
      ...(typeof patch.deafened === 'boolean' ? {deafened: patch.deafened} : {}),
      ...(typeof patch.ringRequestedAt === 'number'
        ? {ringRequestedAt: Math.max(0, Math.round(patch.ringRequestedAt))}
        : {}),
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function leaveVoiceCallRoom(
  tournamentId: string,
  targetPeerId?: string,
  callerUid?: string,
): Promise<void> {
  const uid = (callerUid || auth.currentUser?.uid || '').trim();
  const safePeerId = (targetPeerId || uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safePeerId) return;
  try {
    await deleteDoc(doc(db, 'tournaments', tournamentId, 'voiceCallPeers', safePeerId));
  } catch {
    // Ignore if already disconnected or deleted
  }
}

export async function clearMyVoiceSignals(
  tournamentId: string,
  peerId: string,
  callerUid?: string,
): Promise<void> {
  const uid = (callerUid || auth.currentUser?.uid || '').trim();
  if (!uid) return;
  try {
    const [incomingSnap, outgoingSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'voiceSignals'),
          where('toUid', '==', uid),
          limit(100),
        ),
      ),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'voiceSignals'),
          where('fromUid', '==', uid),
          limit(100),
        ),
      ),
    ]);
    const allDocs = [...incomingSnap.docs, ...outgoingSnap.docs].filter((d) => {
      const data = d.data() as Partial<VoiceCallSignal>;
      return (
        (!data.toPeerId && !data.fromPeerId) ||
        data.toPeerId === peerId ||
        data.fromPeerId === peerId
      );
    });
    if (allDocs.length === 0) return;
    const batch = writeBatch(db);
    allDocs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch {
    // Best-effort cleanup
  }
}

export async function sendVoiceSignal(input: {
  tournamentId: string;
  fromUid?: string;
  toUid: string;
  fromPeerId: string;
  toPeerId: string;
  senderTeamId?: string;
  type: VoiceSignalType;
  payload: string;
}): Promise<void> {
  const uid = (input.fromUid || auth.currentUser?.uid || '').trim();
  if (!uid || !input.toUid || !input.toPeerId || input.toPeerId === input.fromPeerId) return;

  const trimmedPayload = input.payload.slice(0, 20000);
  if (trimmedPayload.length < 2) return;

  const signalId = makeSafeId('sig');
  const path = `tournaments/${input.tournamentId}/voiceSignals/${signalId}`;
  try {
    await setDoc(doc(db, 'tournaments', input.tournamentId, 'voiceSignals', signalId), {
      tournamentId: input.tournamentId,
      fromUid: uid,
      toUid: input.toUid,
      fromPeerId: input.fromPeerId.slice(0, 128),
      toPeerId: input.toPeerId.slice(0, 128),
      senderTeamId: (input.senderTeamId || '').trim().slice(0, 128),
      type: input.type,
      payload: trimmedPayload,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteVoiceSignal(tournamentId: string, signalId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'tournaments', tournamentId, 'voiceSignals', signalId));
  } catch {
    // Best-effort cleanup
  }
}

function stripDocMeta(raw: Record<string, unknown>): Record<string, unknown> {
  const clone = {...raw};
  delete clone.id;
  delete clone.createdAt;
  delete clone.updatedAt;
  return clone;
}

export async function permanentlyDeleteRecycleBinItem(binId: string): Promise<void> {
  const path = `recycleBin/${binId}`;
  try {
    await deleteDoc(doc(db, 'recycleBin', binId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function emptyRecycleBin(items: RecycleBinItem[]): Promise<number> {
  if (items.length === 0) return 0;
  const path = 'recycleBin';
  try {
    const CHUNK = 200;
    for (let i = 0; i < items.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const item of items.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'recycleBin', item.id));
      }
      await batch.commit();
    }
    return items.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function purgeExpiredRecycleBinItems(items: RecycleBinItem[]): Promise<number> {
  const now = Date.now();
  const expired = items.filter((item) => Number.isFinite(item.expiresAtMs) && item.expiresAtMs <= now);
  if (expired.length === 0) return 0;
  try {
    const CHUNK = 200;
    for (let i = 0; i < expired.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const item of expired.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'recycleBin', item.id));
      }
      await batch.commit();
    }
    return expired.length;
  } catch {
    return 0;
  }
}

export async function restoreRecycleBinItem(item: RecycleBinItem): Promise<string> {
  const user = auth.currentUser;
  const uid = user?.uid;
  if (!uid || !user.email) {
    throw new Error('Sign in as Main Super Admin to restore items.');
  }

  if (Date.now() >= item.expiresAtMs) {
    await deleteDoc(doc(db, 'recycleBin', item.id)).catch(() => {});
    throw new Error('This item passed the 10-day retention window and was permanently deleted.');
  }

  const payload = item.payload || {};

  try {
    if (item.entityType === 'tournament') {
      const trnRaw = payload.tournament as Record<string, unknown> | undefined;
      if (!trnRaw) throw new Error('Corrupt tournament snapshot.');
      const tournamentId = item.sourceId || item.tournamentId;
      const cleanTrn = stripDocMeta(trnRaw);

      // Step 1: Create parent tournament document first so subcollection rules (tournamentExists) pass
      await setDoc(doc(db, 'tournaments', tournamentId), {
        ...cleanTrn,
        visibility: cleanTrn.visibility || 'public',
        activePlayerId: '',
        activeBidAmount: 0,
        activeBidderTeamId: '',
        activeBidderTeamName: '',
        activeBidderCaptainName: '',
        timerEndsAt: 0,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const writes: Array<{ref: ReturnType<typeof doc>; data: Record<string, unknown>}> = [];
      const addSubDocs = (
        subcollection: string,
        rows: unknown,
        options: {includeUpdatedAt: boolean; forceTournamentId: boolean},
      ) => {
        if (!Array.isArray(rows)) return;
        for (const r of rows) {
          if (!r || typeof r !== 'object') continue;
          const row = r as Record<string, unknown>;
          const docId = String(row.id || '').trim();
          if (!docId) continue;
          const clean = stripDocMeta(row);
          if (subcollection === 'players' && clean.status === 'live') {
            clean.status = 'available';
          }
          writes.push({
            ref: doc(db, 'tournaments', tournamentId, subcollection, docId),
            data: {
              ...clean,
              ...(options.forceTournamentId ? {tournamentId} : {}),
              createdBy: uid,
              createdAt: serverTimestamp(),
              ...(options.includeUpdatedAt ? {updatedAt: serverTimestamp()} : {}),
            },
          });
        }
      };

      addSubDocs('teams', payload.teams, {includeUpdatedAt: true, forceTournamentId: true});
      addSubDocs('teamSecrets', payload.teamSecrets, {includeUpdatedAt: true, forceTournamentId: true});
      addSubDocs('players', payload.players, {includeUpdatedAt: true, forceTournamentId: true});
      addSubDocs('playerProfiles', payload.playerProfiles, {includeUpdatedAt: true, forceTournamentId: true});
      addSubDocs('fixtures', payload.fixtures, {includeUpdatedAt: true, forceTournamentId: true});
      addSubDocs('musicTracks', payload.musicTracks, {includeUpdatedAt: false, forceTournamentId: true});

      const CHUNK = 200;
      for (let i = 0; i < writes.length; i += CHUNK) {
        const batch = writeBatch(db);
        for (const w of writes.slice(i, i + CHUNK)) {
          batch.set(w.ref, w.data);
        }
        await batch.commit();
      }

      await deleteDoc(doc(db, 'recycleBin', item.id));
      return `Restored tournament "${item.title}" with all teams, players, and fixtures.`;
    }

    if (item.entityType === 'player') {
      const tournamentId = item.tournamentId;
      const trnSnap = await getDoc(doc(db, 'tournaments', tournamentId));
      if (!trnSnap.exists()) {
        throw new Error('Parent tournament is also deleted. Restore the tournament first.');
      }
      const rawPlayer = payload.player as Record<string, unknown> | undefined;
      if (!rawPlayer) throw new Error('Corrupt player snapshot.');
      const cleanPlayer = stripDocMeta(rawPlayer);
      if (cleanPlayer.status === 'live') {
        cleanPlayer.status = 'available';
      }

      const batch = writeBatch(db);
      batch.set(doc(db, 'tournaments', tournamentId, 'players', item.sourceId), {
        ...cleanPlayer,
        tournamentId,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const rawProfile = payload.playerProfile as Record<string, unknown> | null | undefined;
      if (rawProfile && typeof rawProfile === 'object') {
        const cleanProfile = stripDocMeta(rawProfile);
        batch.set(doc(db, 'tournaments', tournamentId, 'playerProfiles', item.sourceId), {
          ...cleanProfile,
          tournamentId,
          playerId: item.sourceId,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.delete(doc(db, 'recycleBin', item.id));
      await batch.commit();
      return `Restored player "${item.title}".`;
    }

    if (item.entityType === 'admin') {
      const rawAdmin = payload.admin as Record<string, unknown> | undefined;
      if (!rawAdmin) throw new Error('Corrupt admin snapshot.');
      const cleanAdmin = stripDocMeta(rawAdmin);
      const email = String(cleanAdmin.email || item.sourceId).trim().toLowerCase();
      const batch = writeBatch(db);
      batch.set(doc(db, 'admins', email), {
        ...cleanAdmin,
        email,
        addedBy: uid,
        addedByEmail: user.email.toLowerCase(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.delete(doc(db, 'recycleBin', item.id));
      await batch.commit();
      return `Restored admin access for ${email}.`;
    }

    if (item.entityType === 'music_track') {
      const scope = payload.scope === 'global' ? 'global' : 'tournament';
      const tracks = Array.isArray(payload.tracks) ? payload.tracks : [];
      if (tracks.length === 0) throw new Error('No tracks found in backup snapshot.');

      if (scope === 'tournament') {
        const trnSnap = await getDoc(doc(db, 'tournaments', item.tournamentId));
        if (!trnSnap.exists()) {
          throw new Error('Parent tournament is deleted. Restore the tournament first.');
        }
      }

      const CHUNK = 200;
      for (let i = 0; i < tracks.length; i += CHUNK) {
        const batch = writeBatch(db);
        for (const r of tracks.slice(i, i + CHUNK)) {
          if (!r || typeof r !== 'object') continue;
          const row = r as Record<string, unknown>;
          const trkId = String(row.id || makeSafeId(scope === 'global' ? 'wtrk' : 'trk'));
          const cleanUrl = String(row.url || '').trim().slice(0, 500);
          const cleanTitle = String(row.title || 'Music Track').trim().slice(0, 120) || 'Music Track';
          const orderIndex = typeof row.orderIndex === 'number' ? row.orderIndex : 0;
          if (scope === 'global') {
            batch.set(doc(db, 'webMusicTracks', trkId), {
              scope: 'global',
              title: cleanTitle,
              url: cleanUrl,
              orderIndex,
              createdBy: uid,
              createdAt: serverTimestamp(),
            });
          } else {
            batch.set(doc(db, 'tournaments', item.tournamentId, 'musicTracks', trkId), {
              tournamentId: item.tournamentId,
              title: cleanTitle,
              url: cleanUrl,
              orderIndex,
              createdBy: uid,
              createdAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
      }
      await deleteDoc(doc(db, 'recycleBin', item.id));
      return `Restored ${tracks.length} music ${tracks.length === 1 ? 'track' : 'tracks'}.`;
    }

    if (item.entityType === 'fixture_batch') {
      const trnSnap = await getDoc(doc(db, 'tournaments', item.tournamentId));
      if (!trnSnap.exists()) {
        throw new Error('Parent tournament is deleted. Restore the tournament first.');
      }
      const fixtures = Array.isArray(payload.fixtures) ? payload.fixtures : [];
      const CHUNK = 200;
      for (let i = 0; i < fixtures.length; i += CHUNK) {
        const batch = writeBatch(db);
        for (const r of fixtures.slice(i, i + CHUNK)) {
          if (!r || typeof r !== 'object') continue;
          const row = r as Record<string, unknown>;
          const fxId = String(row.id || '').trim();
          if (!fxId) continue;
          const clean = stripDocMeta(row);
          batch.set(doc(db, 'tournaments', item.tournamentId, 'fixtures', fxId), {
            ...clean,
            tournamentId: item.tournamentId,
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      await deleteDoc(doc(db, 'recycleBin', item.id));
      return `Restored ${fixtures.length} fixture(s) to ${item.tournamentName}.`;
    }

    if (item.entityType === 'chat_message') {
      const trnSnap = await getDoc(doc(db, 'tournaments', item.tournamentId));
      if (!trnSnap.exists()) {
        throw new Error('Parent tournament is deleted. Restore the tournament first.');
      }
      const msgs = Array.isArray(payload.messages) ? payload.messages : [];
      const CHUNK = 200;
      for (let i = 0; i < msgs.length; i += CHUNK) {
        const batch = writeBatch(db);
        for (const r of msgs.slice(i, i + CHUNK)) {
          if (!r || typeof r !== 'object') continue;
          const row = r as Record<string, unknown>;
          const msgId = String(row.id || makeSafeId('msg')).trim();
          const clean = stripDocMeta(row);
          batch.set(doc(db, 'tournaments', item.tournamentId, 'chatMessages', msgId), {
            ...clean,
            tournamentId: item.tournamentId,
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      await deleteDoc(doc(db, 'recycleBin', item.id));
      return `Restored ${msgs.length} chat ${msgs.length === 1 ? 'message' : 'messages'}.`;
    }

    if (item.entityType === 'team') {
      const tournamentId = item.tournamentId;
      const trnSnap = await getDoc(doc(db, 'tournaments', tournamentId));
      if (!trnSnap.exists()) {
        throw new Error('Parent tournament is deleted. Restore the tournament first.');
      }
      const rawTeam = payload.team as Record<string, unknown> | undefined;
      if (!rawTeam) throw new Error('Corrupt team snapshot.');
      const cleanTeam = stripDocMeta(rawTeam);

      const batch = writeBatch(db);
      batch.set(doc(db, 'tournaments', tournamentId, 'teams', item.sourceId), {
        ...cleanTeam,
        tournamentId,
        budgetSpent: 0,
        budgetRemaining: Number(cleanTeam.budgetTotal || trnSnap.data()?.defaultBudget || 1000),
        rosterCount: 0,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const rawSecret = payload.teamSecret as Record<string, unknown> | null | undefined;
      if (rawSecret && typeof rawSecret === 'object') {
        const cleanSec = stripDocMeta(rawSecret);
        batch.set(doc(db, 'tournaments', tournamentId, 'teamSecrets', item.sourceId), {
          ...cleanSec,
          tournamentId,
          teamId: item.sourceId,
          createdBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.delete(doc(db, 'recycleBin', item.id));
      await batch.commit();
      return `Restored team "${item.title}".`;
    }

    throw new Error('Unsupported Recycle Bin item type.');
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `recycleBin/${item.id}`);
  }
}

// --- Main Owner Unrestricted Remove, Modify & Reset Utilities ---

async function deleteSubcollectionDocs(
  tournamentId: string,
  subcollection: string,
  maxDocs = 400,
): Promise<number> {
  const snap = await getDocs(
    query(
      collection(db, 'tournaments', tournamentId, subcollection),
      where('tournamentId', '==', tournamentId),
      limit(maxDocs),
    ),
  );
  if (snap.empty) return 0;
  const CHUNK = 200;
  for (let i = 0; i < snap.docs.length; i += CHUNK) {
    const batch = writeBatch(db);
    for (const d of snap.docs.slice(i, i + CHUNK)) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
  return snap.size;
}

export async function deleteBidEvent(tournamentId: string, bidId: string): Promise<void> {
  const path = `tournaments/${tournamentId}/bids/${bidId}`;
  try {
    const bidRef = doc(db, 'tournaments', tournamentId, 'bids', bidId);
    const trnRef = doc(db, 'tournaments', tournamentId);
    const [bidSnap, trnSnap] = await Promise.all([getDoc(bidRef), getDoc(trnRef)]);

    await deleteDoc(bidRef);

    // If the deleted bid belonged to the currently live player, roll back the stage price/leader to the previous remaining bid (or opening base price)
    if (bidSnap.exists() && trnSnap.exists()) {
      const bidData = bidSnap.data() as {playerId?: string};
      const trnData = trnSnap.data() as Omit<Tournament, 'id'>;
      if (trnData.activePlayerId && bidData.playerId === trnData.activePlayerId) {
        const [remainingBidsSnap, playerSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'tournaments', tournamentId, 'bids'),
              where('tournamentId', '==', tournamentId),
              where('playerId', '==', trnData.activePlayerId),
              limit(200),
            ),
          ),
          getDoc(doc(db, 'tournaments', tournamentId, 'players', trnData.activePlayerId)),
        ]);

        const remaining = remainingBidsSnap.docs
          .map((d) => d.data() as {
            amount: number;
            teamId: string;
            teamName: string;
            captainName: string;
            createdAt?: {toMillis?: () => number};
          })
          .sort((a, b) => (b.amount || 0) - (a.amount || 0));

        if (remaining.length > 0) {
          const top = remaining[0];
          await updateDoc(trnRef, {
            activeBidAmount: top.amount,
            activeBidderTeamId: top.teamId,
            activeBidderTeamName: top.teamName,
            activeBidderCaptainName: top.captainName,
            timerEndsAt: Date.now() + trnData.pickTimerSeconds * 1000,
            updatedAt: serverTimestamp(),
          });
        } else {
          const basePrice = playerSnap.exists()
            ? Math.max(0, Number(playerSnap.data()?.basePrice || 0))
            : 0;
          await updateDoc(trnRef, {
            activeBidAmount: basePrice,
            activeBidderTeamId: '',
            activeBidderTeamName: '',
            activeBidderCaptainName: '',
            timerEndsAt: Date.now() + trnData.pickTimerSeconds * 1000,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function cancelAllLiveBidsAndRebid(tournamentId: string): Promise<void> {
  const path = `tournaments/${tournamentId}`;
  try {
    const trnRef = doc(db, 'tournaments', tournamentId);
    const trnSnap = await getDoc(trnRef);
    if (!trnSnap.exists()) throw new Error('Tournament not found.');
    const trnData = trnSnap.data() as Omit<Tournament, 'id'>;
    if (!trnData.activePlayerId) {
      throw new Error('No player is currently live on the auction block.');
    }

    const [playerSnap, bidsSnap] = await Promise.all([
      getDoc(doc(db, 'tournaments', tournamentId, 'players', trnData.activePlayerId)),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'bids'),
          where('tournamentId', '==', tournamentId),
          where('playerId', '==', trnData.activePlayerId),
          limit(300),
        ),
      ),
    ]);

    const CHUNK = 200;
    for (let i = 0; i < bidsSnap.docs.length; i += CHUNK) {
      const b = writeBatch(db);
      for (const d of bidsSnap.docs.slice(i, i + CHUNK)) {
        b.delete(d.ref);
      }
      await b.commit();
    }

    const basePrice = playerSnap.exists()
      ? Math.max(0, Number(playerSnap.data()?.basePrice || 0))
      : 0;

    await updateDoc(trnRef, {
      status: 'live',
      activeBidAmount: basePrice,
      activeBidderTeamId: '',
      activeBidderTeamName: '',
      activeBidderCaptainName: '',
      timerEndsAt: Date.now() + trnData.pickTimerSeconds * 1000,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelSoldBidAndRebidPlayer(
  tournamentId: string,
  playerId: string,
  putLiveImmediately = true,
): Promise<{refundedAmount: number; refundedTeamName: string; playerName: string}> {
  const path = `tournaments/${tournamentId}/players/${playerId}`;
  try {
    const trnRef = doc(db, 'tournaments', tournamentId);
    const pRef = doc(db, 'tournaments', tournamentId, 'players', playerId);

    const [trnSnap, pSnap, bidsSnap, historySnap] = await Promise.all([
      getDoc(trnRef),
      getDoc(pRef),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'bids'),
          where('tournamentId', '==', tournamentId),
          where('playerId', '==', playerId),
          limit(300),
        ),
      ),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'draftHistory'),
          where('tournamentId', '==', tournamentId),
          where('playerId', '==', playerId),
          limit(50),
        ),
      ),
    ]);

    if (!trnSnap.exists()) throw new Error('Tournament not found.');
    if (!pSnap.exists()) throw new Error('Player not found.');

    const trnData = trnSnap.data() as Omit<Tournament, 'id'>;
    const pData = pSnap.data() as Omit<Player, 'id'>;
    const playerName = pData.name;
    let refundedAmount = 0;
    let refundedTeamName = '';

    const batch = writeBatch(db);

    if (pData.status === 'sold' && pData.soldToTeamId) {
      const teamRef = doc(db, 'tournaments', tournamentId, 'teams', pData.soldToTeamId);
      const teamSnap = await getDoc(teamRef);
      if (teamSnap.exists()) {
        const tData = teamSnap.data() as Omit<Team, 'id'>;
        refundedAmount = Number(pData.soldPrice || 0);
        refundedTeamName = tData.name;
        const nextSpent = Math.max(0, Number(tData.budgetSpent || 0) - refundedAmount);
        const nextRemaining = Math.max(0, Number(tData.budgetTotal || 0) - nextSpent);
        batch.update(teamRef, {
          budgetSpent: nextSpent,
          budgetRemaining: nextRemaining,
          rosterCount: Math.max(0, Number(tData.rosterCount || 0) - 1),
          updatedAt: serverTimestamp(),
        });
      }
    }

    for (const d of bidsSnap.docs) {
      batch.delete(d.ref);
    }
    for (const d of historySnap.docs) {
      batch.delete(d.ref);
    }

    if (putLiveImmediately) {
      if (trnData.activePlayerId && trnData.activePlayerId !== playerId) {
        batch.update(doc(db, 'tournaments', tournamentId, 'players', trnData.activePlayerId), {
          status: 'available',
          updatedAt: serverTimestamp(),
        });
      }
      const basePrice = Math.max(0, Number(pData.basePrice || 0));
      batch.update(pRef, {
        status: 'live',
        soldPrice: 0,
        soldToTeamId: '',
        soldToTeamName: '',
        updatedAt: serverTimestamp(),
      });
      batch.update(trnRef, {
        status: 'live',
        activePlayerId: playerId,
        activeBidAmount: basePrice,
        activeBidderTeamId: '',
        activeBidderTeamName: '',
        activeBidderCaptainName: '',
        timerEndsAt: Date.now() + trnData.pickTimerSeconds * 1000,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(pRef, {
        status: 'available',
        soldPrice: 0,
        soldToTeamId: '',
        soldToTeamName: '',
        updatedAt: serverTimestamp(),
      });
      if (trnData.activePlayerId === playerId) {
        batch.update(trnRef, {
          activePlayerId: '',
          activeBidAmount: 0,
          activeBidderTeamId: '',
          activeBidderTeamName: '',
          activeBidderCaptainName: '',
          timerEndsAt: 0,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return {refundedAmount, refundedTeamName, playerName};
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function clearTournamentBids(tournamentId: string): Promise<number> {
  const path = `tournaments/${tournamentId}/bids`;
  try {
    return await deleteSubcollectionDocs(tournamentId, 'bids', 500);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteDraftHistoryRecord(
  tournamentId: string,
  pickId: string,
): Promise<void> {
  const path = `tournaments/${tournamentId}/draftHistory/${pickId}`;
  try {
    await deleteDoc(doc(db, 'tournaments', tournamentId, 'draftHistory', pickId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearDraftHistory(tournamentId: string): Promise<number> {
  const path = `tournaments/${tournamentId}/draftHistory`;
  try {
    return await deleteSubcollectionDocs(tournamentId, 'draftHistory', 500);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteSingleFixture(
  tournamentId: string,
  fixtureId: string,
): Promise<void> {
  const path = `tournaments/${tournamentId}/fixtures/${fixtureId}`;
  try {
    await deleteDoc(doc(db, 'tournaments', tournamentId, 'fixtures', fixtureId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function kickVoiceCallPeer(
  tournamentId: string,
  peerDocId: string,
): Promise<void> {
  const path = `tournaments/${tournamentId}/voiceCallPeers/${peerDocId}`;
  try {
    await deleteDoc(doc(db, 'tournaments', tournamentId, 'voiceCallPeers', peerDocId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearTournamentVoiceRoom(tournamentId: string): Promise<void> {
  const path = `tournaments/${tournamentId}/voiceCallPeers`;
  try {
    await Promise.all([
      deleteSubcollectionDocs(tournamentId, 'voiceCallPeers', 200),
      deleteSubcollectionDocs(tournamentId, 'voiceSignals', 400),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetLiveAuctionBlock(tournamentId: string): Promise<void> {
  const path = `tournaments/${tournamentId}`;
  try {
    const trnRef = doc(db, 'tournaments', tournamentId);
    const [trnSnap, livePlayersSnap] = await Promise.all([
      getDoc(trnRef),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'players'),
          where('tournamentId', '==', tournamentId),
          where('status', '==', 'live'),
          limit(50),
        ),
      ),
    ]);
    const batch = writeBatch(db);
    if (trnSnap.exists()) {
      batch.update(trnRef, {
        activePlayerId: '',
        activeBidAmount: 0,
        activeBidderTeamId: '',
        activeBidderTeamName: '',
        activeBidderCaptainName: '',
        timerEndsAt: 0,
        updatedAt: serverTimestamp(),
      });
    }
    for (const pDoc of livePlayersSnap.docs) {
      batch.update(pDoc.ref, {
        status: 'available',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resetTournamentAuction(tournamentId: string): Promise<void> {
  const path = `tournaments/${tournamentId}`;
  try {
    const trnRef = doc(db, 'tournaments', tournamentId);
    const [teamsSnap, playersSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'teams'),
          where('tournamentId', '==', tournamentId),
          limit(100),
        ),
      ),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'players'),
          where('tournamentId', '==', tournamentId),
          limit(300),
        ),
      ),
    ]);

    await Promise.all([
      deleteSubcollectionDocs(tournamentId, 'bids', 500),
      deleteSubcollectionDocs(tournamentId, 'draftHistory', 400),
    ]);

    const updates: Array<() => void> = [];
    const batch1 = writeBatch(db);
    batch1.update(trnRef, {
      status: 'setup',
      activePlayerId: '',
      activeBidAmount: 0,
      activeBidderTeamId: '',
      activeBidderTeamName: '',
      activeBidderCaptainName: '',
      timerEndsAt: 0,
      updatedAt: serverTimestamp(),
    });
    for (const tDoc of teamsSnap.docs) {
      const tData = tDoc.data() as Omit<Team, 'id'>;
      batch1.update(tDoc.ref, {
        budgetSpent: 0,
        budgetRemaining: tData.budgetTotal,
        rosterCount: 0,
        updatedAt: serverTimestamp(),
      });
    }
    await batch1.commit();

    const CHUNK = 200;
    for (let i = 0; i < playersSnap.docs.length; i += CHUNK) {
      const pBatch = writeBatch(db);
      for (const pDoc of playersSnap.docs.slice(i, i + CHUNK)) {
        pBatch.update(pDoc.ref, {
          status: 'available',
          soldPrice: 0,
          soldToTeamId: '',
          soldToTeamName: '',
          updatedAt: serverTimestamp(),
        });
      }
      await pBatch.commit();
    }
    void updates;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resetTournamentStandings(tournamentId: string): Promise<number> {
  const path = `tournaments/${tournamentId}/teams`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'tournaments', tournamentId, 'teams'),
        where('tournamentId', '==', tournamentId),
        limit(100),
      ),
    );
    if (snap.empty) return 0;
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.update(d.ref, {
        matchesPlayed: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        points: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        netRating: 0,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return snap.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resetTournamentPlayerStats(tournamentId: string): Promise<number> {
  const path = `tournaments/${tournamentId}/players`;
  try {
    const [playersSnap, profilesSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'players'),
          where('tournamentId', '==', tournamentId),
          limit(300),
        ),
      ),
      getDocs(
        query(
          collection(db, 'tournaments', tournamentId, 'playerProfiles'),
          where('tournamentId', '==', tournamentId),
          limit(300),
        ),
      ),
    ]);

    const CHUNK = 200;
    for (let i = 0; i < playersSnap.docs.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const d of playersSnap.docs.slice(i, i + CHUNK)) {
        batch.update(d.ref, {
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
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    for (let i = 0; i < profilesSnap.docs.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const d of profilesSnap.docs.slice(i, i + CHUNK)) {
        batch.update(d.ref, {
          matchesPlayed: 0,
          wins: 0,
          mvpAwards: 0,
          winRate: 0,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    return playersSnap.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function clearAllTournamentFixtures(tournamentId: string): Promise<number> {
  const path = `tournaments/${tournamentId}/fixtures`;
  try {
    return await deleteSubcollectionDocs(tournamentId, 'fixtures', 400);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetAppDistributionConfig(): Promise<void> {
  const path = 'appConfig/distribution';
  try {
    await deleteDoc(doc(db, 'appConfig', 'distribution'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetGlobalMusicConfig(): Promise<number> {
  const path = 'webMusicTracks';
  try {
    const snap = await getDocs(
      query(collection(db, 'webMusicTracks'), where('scope', '==', 'global'), limit(150)),
    );
    const CHUNK = 200;
    for (let i = 0; i < snap.docs.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const d of snap.docs.slice(i, i + CHUNK)) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
    await deleteDoc(doc(db, 'appConfig', 'music')).catch(() => {});
    return snap.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function wipeTournamentAllData(tournamentId: string): Promise<void> {
  const path = `tournaments/${tournamentId}`;
  try {
    const subcollections = [
      'teams',
      'teamSecrets',
      'players',
      'playerProfiles',
      'bids',
      'draftHistory',
      'fixtures',
      'chatMessages',
      'musicTracks',
      'voiceCallPeers',
      'voiceSignals',
    ];
    for (const sub of subcollections) {
      await deleteSubcollectionDocs(tournamentId, sub, 400);
    }
    await updateDoc(doc(db, 'tournaments', tournamentId), {
      status: 'setup',
      activePlayerId: '',
      activeBidAmount: 0,
      activeBidderTeamId: '',
      activeBidderTeamName: '',
      activeBidderCaptainName: '',
      timerEndsAt: 0,
      simulationMode: false,
      musicTracks: [],
      activeMusicTrackId: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function factoryResetEntireWeb(
  tournaments: Tournament[],
  recycleBinItems: RecycleBinItem[],
): Promise<void> {
  const path = 'tournaments';
  try {
    // 1. Delete all tournaments & all their subcollections directly (no recycle bin spam)
    const subcollections = [
      'teams',
      'teamSecrets',
      'players',
      'playerProfiles',
      'bids',
      'draftHistory',
      'fixtures',
      'chatMessages',
      'musicTracks',
      'voiceCallPeers',
      'voiceSignals',
    ];
    for (const trn of tournaments) {
      for (const sub of subcollections) {
        await deleteSubcollectionDocs(trn.id, sub, 400);
      }
      await deleteDoc(doc(db, 'tournaments', trn.id));
    }

    // 2. Delete all global music & app configs
    await Promise.all([
      resetGlobalMusicConfig(),
      deleteDoc(doc(db, 'appConfig', 'distribution')).catch(() => {}),
    ]);

    // 3. Remove all delegated admins (Primary Super Admin email stays hardcoded as owner)
    const adminsSnap = await getDocs(
      query(
        collection(db, 'admins'),
        where('role', 'in', ['super_admin', 'admin']),
        limit(100),
      ),
    );
    if (!adminsSnap.empty) {
      const aBatch = writeBatch(db);
      for (const d of adminsSnap.docs) {
        if (d.id.toLowerCase() !== SUPER_ADMIN_EMAIL) {
          aBatch.delete(d.ref);
        }
      }
      await aBatch.commit();
    }

    // 4. Empty Recycle Bin
    if (recycleBinItems.length > 0) {
      await emptyRecycleBin(recycleBinItems);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetTournamentChatRoom(tournamentId: string): Promise<number> {
  const path = `tournaments/${tournamentId}/chatMessages`;
  try {
    return await deleteSubcollectionDocs(tournamentId, 'chatMessages', 400);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetTournamentMusicPlaylist(tournamentId: string): Promise<number> {
  const path = `tournaments/${tournamentId}/musicTracks`;
  try {
    const removed = await deleteSubcollectionDocs(tournamentId, 'musicTracks', 200);
    await updateDoc(doc(db, 'tournaments', tournamentId), {
      musicTracks: [],
      activeMusicTrackId: '',
      updatedAt: serverTimestamp(),
    });
    return removed;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeAllDelegatedAdmins(): Promise<number> {
  const path = 'admins';
  try {
    const adminsSnap = await getDocs(
      query(
        collection(db, 'admins'),
        where('role', 'in', ['super_admin', 'admin']),
        limit(100),
      ),
    );
    let count = 0;
    const batch = writeBatch(db);
    for (const d of adminsSnap.docs) {
      if (d.id.toLowerCase() !== SUPER_ADMIN_EMAIL) {
        batch.delete(d.ref);
        count++;
      }
    }
    if (count > 0) {
      await batch.commit();
    }
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}










