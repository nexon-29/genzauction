import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import nodemailer from 'nodemailer';
import {createServer as createViteServer} from 'vite';
import {WebSocket, WebSocketServer} from 'ws';
import {requireAuth, type AuthRequest} from './src/middleware/auth.ts';
import {getOrCreateUser} from './src/db/users.ts';
import {db} from './src/db/index.ts';
import {tournaments, teams, players, syncLogs} from './src/db/schema.ts';
import {sql} from 'drizzle-orm';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Ephemeral server-only HMAC signing key for OTP hashes & session tokens
const OTP_SIGNING_SECRET =
  process.env.OTP_SIGNING_SECRET && process.env.OTP_SIGNING_SECRET.length >= 32
    ? process.env.OTP_SIGNING_SECRET
    : crypto.randomBytes(32).toString('hex');

interface OtpRecord {
  email: string;
  teamId: string;
  tournamentId: string;
  hash: string;
  salt: string;
  expiresAt: number;
  createdAt: number;
  attempts: number;
}

const otpStore = new Map<string, OtpRecord>();
const sendRateLimit = new Map<string, number[]>();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const OTP_RE = /^\d{6}$/;

function isSmtpConfigured(): boolean {
  const hasGmail = Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
  const hasCustom = Boolean(
    process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS,
  );
  return hasGmail || hasCustom;
}

function createMailer() {
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    return nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_APP_PASSWORD,
      },
    });
  }
  return null;
}

function hashOtp(otp: string, salt: string): string {
  return crypto
    .createHmac('sha256', OTP_SIGNING_SECRET)
    .update(`${salt}:${otp}`)
    .digest('hex');
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[<>&"'`]/g, '').trim().slice(0, maxLen);
}

// Periodic cleanup of expired OTPs
setInterval(() => {
  const now = Date.now();
  for (const [key, rec] of otpStore.entries()) {
    if (rec.expiresAt < now) {
      otpStore.delete(key);
    }
  }
}, 60_000).unref();

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit: '2mb'}));

  // Cloud SQL Status & Health
  app.get('/api/cloudsql/status', (_req, res) => {
    res.json({
      configured: Boolean(process.env.SQL_HOST && process.env.SQL_DB_NAME),
      dialect: 'postgresql',
      region: 'asia-southeast1',
      project: 'blissful-watch-101dl',
    });
  });

  // Cloud SQL Authenticated User Upsert
  app.get('/api/user/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || '';
      const name = typeof req.user!.name === 'string' ? req.user!.name : '';
      const user = await getOrCreateUser(uid, email, name);
      res.json({ user });
    } catch (error: unknown) {
      console.error('Failed to get/create user in Cloud SQL:', error);
      res.status(500).json({ error: 'Failed to synchronize user account' });
    }
  });

  // Cloud SQL Tournament Sync API (Sync tournaments, teams, players into PostgreSQL)
  app.post('/api/cloudsql/sync-tournament', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { tournament, teams: teamList, players: playerList } = req.body || {};
      if (!tournament || !tournament.id || !tournament.name) {
        res.status(400).json({ error: 'Tournament data with valid ID and name is required.' });
        return;
      }

      // 1. Upsert tournament
      await db
        .insert(tournaments)
        .values({
          id: String(tournament.id),
          name: String(tournament.name),
          gameTitle: String(tournament.gameTitle || 'eFootball'),
          season: String(tournament.season || 'Season 1'),
          defaultBudget: Number(tournament.defaultBudget) || 10000,
          rosterLimit: Number(tournament.rosterLimit) || 15,
          pickTimerSeconds: Number(tournament.pickTimerSeconds) || 30,
          status: String(tournament.status || 'upcoming'),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: tournaments.id,
          set: {
            name: String(tournament.name),
            gameTitle: String(tournament.gameTitle || 'eFootball'),
            season: String(tournament.season || 'Season 1'),
            defaultBudget: Number(tournament.defaultBudget) || 10000,
            rosterLimit: Number(tournament.rosterLimit) || 15,
            pickTimerSeconds: Number(tournament.pickTimerSeconds) || 30,
            status: String(tournament.status || 'upcoming'),
            updatedAt: new Date(),
          },
        });

      let syncedTeamsCount = 0;
      if (Array.isArray(teamList) && teamList.length > 0) {
        for (const tm of teamList) {
          if (!tm.id || !tm.name) continue;
          await db
            .insert(teams)
            .values({
              id: String(tm.id),
              tournamentId: String(tournament.id),
              name: String(tm.name),
              shortCode: String(tm.shortCode || 'TM'),
              captainName: String(tm.captainName || 'Captain'),
              budget: Number(tm.budget) || 10000,
              budgetSpent: Number(tm.budgetSpent) || 0,
              accentColor: String(tm.accentColor || '#E11D2E'),
              poolGroup: tm.poolGroup ? String(tm.poolGroup) : null,
              points: Number(tm.points) || 0,
            })
            .onConflictDoUpdate({
              target: teams.id,
              set: {
                name: String(tm.name),
                shortCode: String(tm.shortCode || 'TM'),
                captainName: String(tm.captainName || 'Captain'),
                budget: Number(tm.budget) || 10000,
                budgetSpent: Number(tm.budgetSpent) || 0,
                accentColor: String(tm.accentColor || '#E11D2E'),
                poolGroup: tm.poolGroup ? String(tm.poolGroup) : null,
                points: Number(tm.points) || 0,
              },
            });
          syncedTeamsCount++;
        }
      }

      let syncedPlayersCount = 0;
      if (Array.isArray(playerList) && playerList.length > 0) {
        for (const pl of playerList) {
          if (!pl.id || !pl.name) continue;
          await db
            .insert(players)
            .values({
              id: String(pl.id),
              tournamentId: String(tournament.id),
              name: String(pl.name),
              ign: String(pl.ign || pl.name),
              role: String(pl.role || 'All-Rounder'),
              tier: String(pl.tier || 'Pro'),
              division: typeof pl.division === 'number' ? pl.division : null,
              rating: typeof pl.rating === 'number' ? pl.rating : null,
              basePrice: Number(pl.basePrice) || 100,
              soldPrice: Number(pl.soldPrice) || 0,
              status: String(pl.status || 'available'),
              soldToTeamId: pl.soldToTeamId ? String(pl.soldToTeamId) : null,
              soldToTeamName: pl.soldToTeamName ? String(pl.soldToTeamName) : null,
            })
            .onConflictDoUpdate({
              target: players.id,
              set: {
                name: String(pl.name),
                ign: String(pl.ign || pl.name),
                role: String(pl.role || 'All-Rounder'),
                tier: String(pl.tier || 'Pro'),
                division: typeof pl.division === 'number' ? pl.division : null,
                rating: typeof pl.rating === 'number' ? pl.rating : null,
                basePrice: Number(pl.basePrice) || 100,
                soldPrice: Number(pl.soldPrice) || 0,
                status: String(pl.status || 'available'),
                soldToTeamId: pl.soldToTeamId ? String(pl.soldToTeamId) : null,
                soldToTeamName: pl.soldToTeamName ? String(pl.soldToTeamName) : null,
              },
            });
          syncedPlayersCount++;
        }
      }

      // Record sync log
      await db.insert(syncLogs).values({
        syncType: 'tournament_full_sync',
        status: 'success',
        documentsSynced: 1 + syncedTeamsCount + syncedPlayersCount,
        details: `Tournament: ${tournament.name} (${syncedTeamsCount} teams, ${syncedPlayersCount} players)`,
        performedBy: req.user?.email || 'admin',
      });

      res.json({
        ok: true,
        message: 'Synchronized with Cloud SQL PostgreSQL successfully.',
        tournamentId: tournament.id,
        syncedTeams: syncedTeamsCount,
        syncedPlayers: syncedPlayersCount,
      });
    } catch (error: unknown) {
      console.error('Cloud SQL sync failure:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Database sync failed.' });
    }
  });

  // Cloud SQL Stats
  app.get('/api/cloudsql/stats', requireAuth, async (_req, res) => {
    try {
      const [tournamentsCount] = await db.select({ count: sql<number>`count(*)::int` }).from(tournaments);
      const [teamsCount] = await db.select({ count: sql<number>`count(*)::int` }).from(teams);
      const [playersCount] = await db.select({ count: sql<number>`count(*)::int` }).from(players);
      const recentLogs = await db.select().from(syncLogs).orderBy(sql`${syncLogs.createdAt} desc`).limit(5);

      res.json({
        tournamentsCount: tournamentsCount?.count ?? 0,
        teamsCount: teamsCount?.count ?? 0,
        playersCount: playersCount?.count ?? 0,
        recentLogs,
      });
    } catch (error: unknown) {
      console.error('Failed to query Cloud SQL stats:', error);
      res.status(500).json({ error: 'Failed to query database statistics' });
    }
  });

  app.get('/api/apk/status', (_req, res) => {
    const localApkPath = path.resolve(
      __dirname,
      'public',
      'downloads',
      'generation-z-esports-auction.apk',
    );
    const hasLocalApk = fs.existsSync(localApkPath);
    const envApkUrl =
      typeof process.env.ANDROID_APK_URL === 'string' &&
      /^https:\/\/[^\s]+$/.test(process.env.ANDROID_APK_URL.trim())
        ? process.env.ANDROID_APK_URL.trim()
        : '';
    res.json({
      hasLocalApk,
      envApkUrl,
      packageId: 'com.generationzesports.auction',
      localSizeBytes: hasLocalApk ? fs.statSync(localApkPath).size : 0,
    });
  });

  app.get('/api/apk/download', (_req, res) => {
    const localApkPath = path.resolve(
      __dirname,
      'public',
      'downloads',
      'generation-z-esports-auction.apk',
    );
    if (fs.existsSync(localApkPath)) {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="generation-z-esports-auction.apk"',
      );
      res.sendFile(localApkPath);
      return;
    }
    const envApkUrl =
      typeof process.env.ANDROID_APK_URL === 'string' &&
      /^https:\/\/[^\s]+$/.test(process.env.ANDROID_APK_URL.trim())
        ? process.env.ANDROID_APK_URL.trim()
        : '';
    if (envApkUrl) {
      res.redirect(302, envApkUrl);
      return;
    }
    res.status(404).json({
      error:
        'Signed APK binary not published yet. Build via PWABuilder or GitHub Actions and publish the APK URL in Super Admin -> App & APK.',
    });
  });

  app.get('/api/apk/twa-manifest', (_req, res) => {
    const twaPath = path.resolve(__dirname, 'android-twa', 'twa-manifest.json');
    if (!fs.existsSync(twaPath)) {
      res.status(404).json({error: 'TWA manifest not found.'});
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="twa-manifest.json"');
    res.sendFile(twaPath);
  });

  app.get('/api/otp/status', (_req, res) => {
    res.json({
      smtpConfigured: isSmtpConfigured(),
    });
  });

  app.get('/api/voice/ice-servers', (_req, res) => {
    const iceServers: Array<{urls: string | string[]; username?: string; credential?: string}> = [
      {
        urls: [
          'stun:stun.l.google.com:19302',
          'stun:stun1.l.google.com:19302',
          'stun:stun.cloudflare.com:3478',
          'stun:stun.relay.metered.ca:80',
        ],
      },
      {
        urls: [
          'turn:a.relay.metered.ca:80',
          'turn:a.relay.metered.ca:443',
          'turns:a.relay.metered.ca:443?transport=tcp',
          'turn:standard.relay.metered.ca:80',
          'turn:standard.relay.metered.ca:443',
        ],
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
    ];
    if (process.env.TURN_URL && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
      iceServers.unshift({
        urls: process.env.TURN_URL.split(',').map((u) => u.trim()).filter(Boolean),
        username: process.env.TURN_USERNAME,
        credential: process.env.TURN_CREDENTIAL,
      });
    }
    res.json({iceServers});
  });

  app.post('/api/otp/send', async (req, res) => {
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const teamId = typeof req.body?.teamId === 'string' ? req.body.teamId.trim() : '';
      const tournamentId =
        typeof req.body?.tournamentId === 'string' ? req.body.tournamentId.trim() : '';
      const teamName = sanitizeText(req.body?.teamName, 80) || 'Assigned Team';
      const captainName = sanitizeText(req.body?.captainName, 80) || 'Team Captain';

      if (!EMAIL_RE.test(rawEmail) || rawEmail.length > 120) {
        res.status(400).json({error: 'Valid captain Gmail address is required.'});
        return;
      }
      if (!ID_RE.test(teamId) || !ID_RE.test(tournamentId)) {
        res.status(400).json({error: 'Invalid team or tournament identifier.'});
        return;
      }

      // Rate-limit OTP requests: max 5 per 10 minutes per email+team
      const storeKey = `${rawEmail}::${tournamentId}::${teamId}`;
      const now = Date.now();
      const recent = (sendRateLimit.get(storeKey) || []).filter((ts) => now - ts < 10 * 60_000);
      if (recent.length > 0 && now - recent[recent.length - 1] < 10_000) {
        res.status(429).json({error: 'Please wait 10 seconds before requesting a new OTP.'});
        return;
      }
      if (recent.length >= 6) {
        res.status(429).json({error: 'Too many OTP requests. Try again in a few minutes.'});
        return;
      }
      recent.push(now);
      sendRateLimit.set(storeKey, recent);

      const otpCode = String(crypto.randomInt(100000, 1000000));
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = hashOtp(otpCode, salt);
      const expiresAt = now + 5 * 60_000;

      otpStore.set(storeKey, {
        email: rawEmail,
        teamId,
        tournamentId,
        hash,
        salt,
        expiresAt,
        createdAt: now,
        attempts: 0,
      });

      const mailer = createMailer();
      if (mailer) {
        const fromAddress =
          process.env.SMTP_FROM || process.env.GMAIL_USER || process.env.SMTP_USER;
        await mailer.sendMail({
          from: `"GENERATION Z ESPORTS AUCTION" <${fromAddress}>`,
          to: rawEmail,
          subject: `Your Captain Login OTP: ${otpCode} — GENERATION Z ESPORTS AUCTION`,
          text: `Hello ${captainName},\n\nYour 6-digit Email OTP to unlock ${teamName} on GENERATION Z ESPORTS AUCTION is: ${otpCode}\n\nThis code expires in 5 minutes. Do not share this code.\n\n© DEVELOPER RAHUL BISWAS (NEXON) , GENARATION Z ESPORTS`,
          html: `
            <div style="font-family: Arial, sans-serif; background:#09090B; color:#F8FAFC; padding:32px; border-radius:12px; max-width:520px;">
              <div style="border-bottom:2px solid #E11D2E; padding-bottom:14px; margin-bottom:20px;">
                <strong style="font-size:18px; letter-spacing:1px; color:#FFFFFF;">GENERATION Z ESPORTS AUCTION</strong>
              </div>
              <p style="color:#D4D4D8; font-size:14px;">Hello ${captainName},</p>
              <p style="color:#D4D4D8; font-size:14px;">Use this one-time verification code to unlock your Captain Bidding Desk and encrypted vault for <strong>${teamName}</strong>:</p>
              <div style="background:#18181B; border:1px solid #27272A; padding:18px; text-align:center; border-radius:8px; margin:20px 0;">
                <span style="font-family:monospace; font-size:32px; font-weight:700; letter-spacing:8px; color:#E11D2E;">${otpCode}</span>
              </div>
              <p style="color:#A1A1AA; font-size:12px;">Valid for 5 minutes. Never share this OTP.</p>
              <p style="color:#71717A; font-size:11px; margin-top:24px;">Copyright reserved for DEVELOPER RAHUL BISWAS (NEXON) , GENARATION Z ESPORTS ©️</p>
            </div>
          `,
        });

        res.json({
          ok: true,
          deliveryMode: 'email',
          expiresInSeconds: 300,
          maskedEmail: maskEmail(rawEmail),
        });
        return;
      }

      // Preview fallback when SMTP Secrets are not configured yet
      res.json({
        ok: true,
        deliveryMode: 'preview',
        expiresInSeconds: 300,
        maskedEmail: maskEmail(rawEmail),
        previewOtp: otpCode,
        notice:
          'SMTP credentials (GMAIL_USER & GMAIL_APP_PASSWORD) are not set in Secrets yet. Use this preview OTP to verify, or configure Gmail SMTP for live inbox delivery.',
      });
    } catch (err) {
      console.error('OTP send error:', err instanceof Error ? err.message : 'Unknown error');
      res.status(500).json({error: 'Failed to dispatch Email OTP. Please check SMTP configuration.'});
    }
  });

  app.post('/api/otp/verify', (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const teamId = typeof req.body?.teamId === 'string' ? req.body.teamId.trim() : '';
    const tournamentId =
      typeof req.body?.tournamentId === 'string' ? req.body.tournamentId.trim() : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';

    if (!EMAIL_RE.test(rawEmail) || !ID_RE.test(teamId) || !ID_RE.test(tournamentId)) {
      res.status(400).json({error: 'Invalid verification request.'});
      return;
    }
    if (!OTP_RE.test(otp)) {
      res.status(400).json({error: 'Enter the 6-digit Email OTP.'});
      return;
    }

    const storeKey = `${rawEmail}::${tournamentId}::${teamId}`;
    const record = otpStore.get(storeKey);
    if (!record) {
      res.status(400).json({error: 'No active OTP found. Please request a new code.'});
      return;
    }
    if (Date.now() > record.expiresAt) {
      otpStore.delete(storeKey);
      res.status(400).json({error: 'OTP expired. Request a fresh verification code.'});
      return;
    }
    if (record.attempts >= 5) {
      otpStore.delete(storeKey);
      res.status(429).json({error: 'Maximum OTP attempts exceeded. Request a new code.'});
      return;
    }

    record.attempts += 1;
    const candidateHash = hashOtp(otp, record.salt);
    const match = crypto.timingSafeEqual(
      Buffer.from(candidateHash, 'hex'),
      Buffer.from(record.hash, 'hex'),
    );

    if (!match) {
      res.status(401).json({
        error: `Invalid OTP code. ${Math.max(0, 5 - record.attempts)} attempts remaining.`,
      });
      return;
    }

    otpStore.delete(storeKey);
    const verifiedAt = Date.now();
    const tokenPayload = `${rawEmail}|${tournamentId}|${teamId}|${verifiedAt}`;
    const signature = crypto
      .createHmac('sha256', OTP_SIGNING_SECRET)
      .update(tokenPayload)
      .digest('hex');

    res.json({
      ok: true,
      verified: true,
      verifiedAt,
      sessionProof: `${verifiedAt}.${signature}`,
    });
  });

  const httpServer = http.createServer(app);

  // Real-time multi-device WebSocket voice signaling & symmetric-NAT audio relay (/api/voice-ws)
  interface VoiceWsClient {
    ws: WebSocket;
    tournamentId: string;
    peerId: string;
    uid: string;
    displayName: string;
    alive: boolean;
  }
  const voiceRooms = new Map<string, Map<string, VoiceWsClient>>();
  const wss = new WebSocketServer({noServer: true, maxPayload: 64 * 1024});

  const removeWsClient = (client: VoiceWsClient | null) => {
    if (!client) return;
    const room = voiceRooms.get(client.tournamentId);
    if (!room) return;
    const existing = room.get(client.peerId);
    if (existing === client) {
      room.delete(client.peerId);
      const leaveMsg = JSON.stringify({
        type: 'peer-left',
        peerId: client.peerId,
        uid: client.uid,
      });
      room.forEach((other) => {
        if (other.ws.readyState === WebSocket.OPEN) {
          other.ws.send(leaveMsg);
        }
      });
      if (room.size === 0) {
        voiceRooms.delete(client.tournamentId);
      }
    }
  };

  setInterval(() => {
    voiceRooms.forEach((room) => {
      room.forEach((client) => {
        if (!client.alive) {
          try {
            client.ws.terminate();
          } catch {
            // ignore
          }
          removeWsClient(client);
          return;
        }
        client.alive = false;
        try {
          client.ws.ping();
        } catch {
          // ignore
        }
      });
    });
  }, 25_000).unref();

  wss.on('connection', (ws) => {
    let activeClient: VoiceWsClient | null = null;

    ws.on('pong', () => {
      if (activeClient) activeClient.alive = true;
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          action?: string;
          tournamentId?: string;
          peerId?: string;
          uid?: string;
          displayName?: string;
          toPeerId?: string;
          fromPeerId?: string;
          fromUid?: string;
          senderTeamId?: string;
          signalType?: string;
          payload?: string;
          toPeerIds?: string[];
          sampleRate?: number;
          pcmB64?: string;
        };

        if (msg.action === 'join') {
          const tid = typeof msg.tournamentId === 'string' ? msg.tournamentId.trim() : '';
          const peerId = typeof msg.peerId === 'string' ? msg.peerId.trim() : '';
          const uid = typeof msg.uid === 'string' ? msg.uid.trim() : '';
          if (!ID_RE.test(tid) || !ID_RE.test(peerId) || !ID_RE.test(uid)) return;

          if (activeClient) removeWsClient(activeClient);
          let room = voiceRooms.get(tid);
          if (!room) {
            room = new Map();
            voiceRooms.set(tid, room);
          }

          activeClient = {
            ws,
            tournamentId: tid,
            peerId,
            uid,
            displayName: sanitizeText(msg.displayName, 80) || 'Caller',
            alive: true,
          };
          room.set(peerId, activeClient);

          const peerIds = Array.from(room.keys());
          ws.send(JSON.stringify({type: 'room-joined', tournamentId: tid, peerIds}));

          const joinBroadcast = JSON.stringify({
            type: 'peer-joined',
            peerId,
            uid,
            displayName: activeClient.displayName,
          });
          room.forEach((other) => {
            if (other.peerId !== peerId && other.ws.readyState === WebSocket.OPEN) {
              other.ws.send(joinBroadcast);
            }
          });
          return;
        }

        if (!activeClient) return;
        const room = voiceRooms.get(activeClient.tournamentId);
        if (!room) return;

        if (msg.action === 'signal') {
          const toPeerId = typeof msg.toPeerId === 'string' ? msg.toPeerId.trim() : '';
          const signalType = msg.signalType;
          const payload = typeof msg.payload === 'string' ? msg.payload.slice(0, 20000) : '';
          if (!toPeerId || !payload || !['offer', 'answer', 'ice'].includes(String(signalType))) {
            return;
          }
          const target = room.get(toPeerId);
          if (target && target.ws.readyState === WebSocket.OPEN) {
            target.ws.send(
              JSON.stringify({
                type: 'signal',
                fromPeerId: activeClient.peerId,
                fromUid: activeClient.uid,
                toPeerId,
                senderTeamId: sanitizeText(msg.senderTeamId, 128),
                signalType,
                payload,
              }),
            );
          }
          return;
        }

        if (msg.action === 'audio') {
          const pcmB64 = typeof msg.pcmB64 === 'string' ? msg.pcmB64 : '';
          const sampleRate = Number(msg.sampleRate) || 16000;
          if (!pcmB64 || pcmB64.length > 28000 || sampleRate < 8000 || sampleRate > 48000) {
            return;
          }
          const out = JSON.stringify({
            type: 'audio',
            fromPeerId: activeClient.peerId,
            sampleRate,
            pcmB64,
          });
          if (Array.isArray(msg.toPeerIds) && msg.toPeerIds.length > 0) {
            for (const destId of msg.toPeerIds.slice(0, 40)) {
              const target = room.get(destId);
              if (target && target.peerId !== activeClient.peerId && target.ws.readyState === WebSocket.OPEN) {
                target.ws.send(out);
              }
            }
          } else {
            room.forEach((other) => {
              if (other.peerId !== activeClient!.peerId && other.ws.readyState === WebSocket.OPEN) {
                other.ws.send(out);
              }
            });
          }
        }
      } catch {
        // ignore malformed frame
      }
    });

    ws.on('close', () => {
      removeWsClient(activeClient);
      activeClient = null;
    });
  });

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url || '';
    if (reqUrl.startsWith('/api/voice-ws')) {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : {server: httpServer},
        ws: {server: httpServer},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      }),
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({error: 'Not found'});
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(503).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`GENERATION Z ESPORTS AUCTION server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot failure:', err);
  process.exit(1);
});
