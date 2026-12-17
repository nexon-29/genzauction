import type {DecryptedTeamVault} from '../types/auction';

const PBKDF2_ITERATIONS = 100_000;
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Generates a high-entropy, human-readable Captain password created by Super Admin.
 * Example: GZ-9K4M-7P2X-V8Q3
 */
export function generateAdminTeamPassword(): string {
  const randomBytes = new Uint8Array(12);
  crypto.getRandomValues(randomBytes);
  const chars = Array.from(randomBytes).map(
    (b) => PASSWORD_ALPHABET[b % PASSWORD_ALPHABET.length],
  );
  return `GZ-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

export function generateCustomAdminPassword(options?: {
  prefix?: string;
  length?: number;
  includeSymbols?: boolean;
}): string {
  const safePrefix = (options?.prefix || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 8);
  const len = Math.max(6, Math.min(32, Math.round(options?.length ?? 10)));
  const alphabet = options?.includeSymbols
    ? `${PASSWORD_ALPHABET}abcdefghijkmnpqrstuvwxyz!@#$%&*`
    : `${PASSWORD_ALPHABET}abcdefghijkmnpqrstuvwxyz`;
  const randomBytes = new Uint8Array(len);
  crypto.getRandomValues(randomBytes);
  const body = Array.from(randomBytes)
    .map((b) => alphabet[b % alphabet.length])
    .join('');
  return safePrefix ? `${safePrefix}-${body}` : body;
}

export function generateSaltHex(lengthBytes = 16): string {
  const bytes = new Uint8Array(lengthBytes);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/**
 * Derives a PBKDF2-SHA256 salted password hash (hex) for zero-plaintext credential verification.
 */
export async function hashTeamPassword(
  password: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<string> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex) as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256,
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

/**
 * Constant-time string comparison to prevent timing side-channels.
 */
function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyTeamPassword(
  candidatePassword: string,
  storedHash: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<boolean> {
  const computed = await hashTeamPassword(candidatePassword, saltHex, iterations);
  return timingSafeEqualString(computed, storedHash);
}

/**
 * Derives an AES-256-GCM CryptoKey from the Captain's password + team salt.
 */
async function deriveAesKey(
  password: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(`vault::${password}`),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex) as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    {name: 'AES-GCM', length: 256},
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptTeamVault(
  vault: DecryptedTeamVault,
  password: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<{ciphertext: string; iv: string}> {
  const key = await deriveAesKey(password, saltHex, iterations);
  const ivBytes = new Uint8Array(12);
  crypto.getRandomValues(ivBytes);
  const payloadBytes = new TextEncoder().encode(JSON.stringify(vault));
  const encryptedBuffer = await crypto.subtle.encrypt(
    {name: 'AES-GCM', iv: ivBytes as BufferSource},
    key,
    payloadBytes,
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
    iv: bytesToBase64(ivBytes),
  };
}

export async function decryptTeamVault(
  ciphertext: string,
  iv: string,
  password: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<DecryptedTeamVault> {
  if (!ciphertext || !iv) {
    return createDefaultVault();
  }
  const key = await deriveAesKey(password, saltHex, iterations);
  const decryptedBuffer = await crypto.subtle.decrypt(
    {name: 'AES-GCM', iv: base64ToBytes(iv) as BufferSource},
    key,
    base64ToBytes(ciphertext) as BufferSource,
  );
  const decoded = new TextDecoder().decode(decryptedBuffer);
  return JSON.parse(decoded) as DecryptedTeamVault;
}

export function createDefaultVault(): DecryptedTeamVault {
  return {
    scoutingNotes:
      'Confidential roster scouting plan encrypted with AES-256-GCM. Only visible after Gmail + Password + Email OTP verification.',
    targetPlayers: '',
    maxBidCapNote: 'Reserve at least 30% of budget for late-round squad fillers.',
    confidentialContracts: [],
    lastEncryptedAt: new Date().toISOString(),
  };
}

export {PBKDF2_ITERATIONS};
