export function formatRating(rating: number | null | undefined): string {
  const num = typeof rating === 'number' && Number.isFinite(rating) ? Math.round(rating) : 0;
  const clamped = Math.max(0, Math.min(9999, num));
  return String(clamped).padStart(4, '0');
}

export function parseRatingInput(raw: string): number {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (!digits) return 0;
  return Math.max(0, Math.min(9999, Number.parseInt(digits, 10)));
}

export function parseOptionalRatingInput(raw: string): number | null {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (!digits) return null;
  return Math.max(0, Math.min(9999, Number.parseInt(digits, 10)));
}

export function hasPlayerRating(rating: number | null | undefined): rating is number {
  return typeof rating === 'number' && Number.isFinite(rating) && rating >= 0;
}

export const DIVISIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export function normalizeDivision(value?: number | string | null): number {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number.parseInt(value.replace(/[^\d]/g, ''), 10)
        : Number.NaN;
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.max(1, Math.min(10, Math.round(num)));
}

export function parseOptionalDivision(value?: number | string | null): number | null {
  if (value === null || value === undefined || value === '' || value === 0 || value === '0') {
    return null;
  }
  const num =
    typeof value === 'number'
      ? value
      : Number.parseInt(String(value).replace(/[^\d]/g, ''), 10);
  if (!Number.isFinite(num) || num < 1 || num > 10) return null;
  return Math.round(num);
}

export function hasPlayerDivision(division: number | null | undefined): division is number {
  return typeof division === 'number' && Number.isFinite(division) && division >= 1 && division <= 10;
}

/**
 * Automatic base value calculation by bidding division:
 * - Division 1: 200 vc
 * - Division 2 to 3: 100 vc
 * - Below Division 3 (Div 4–10): 50 vc
 * - Unassigned / Blank: 0 vc
 */
export function getDivisionDefaultBasePrice(division: number | null | undefined): number {
  if (!hasPlayerDivision(division)) return 0;
  if (division === 1) return 200;
  if (division <= 3) return 100;
  return 50;
}

export function getPlayerMonogram(name: string, ign?: string, length = 2): string {
  const source = (ign || '').trim() || name.trim() || 'GZ';
  return source.replace(/\s+/g, '').slice(0, length).toUpperCase();
}

export function sanitizeWhatsAppNumber(raw?: string): string {
  const trimmed = (raw || '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  if (trimmed.length < 6 || trimmed.length > 25 || !/^[+0-9\s\-()]+$/.test(trimmed)) {
    throw new Error(
      'Enter a valid WhatsApp number (6–25 digits, e.g. +91 98765 43210) or leave blank.',
    );
  }
  const digitCount = trimmed.replace(/\D/g, '').length;
  if (digitCount < 6) {
    throw new Error('WhatsApp number must include at least 6 digits.');
  }
  return trimmed;
}

export function buildWhatsAppUrl(phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 6) return '';
  return `https://wa.me/${digits}`;
}

export function isValidMediaUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length <= 1000 && /^https:\/\/[^\s]+$/.test(trimmed)) return true;
  if (
    trimmed.length <= 120_000 &&
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  ) {
    return true;
  }
  return false;
}

export function sanitizeMediaUrl(value?: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  if (!isValidMediaUrl(trimmed)) {
    throw new Error(
      'Image must be a valid https:// URL or an uploaded JPEG/PNG/WebP photo under 120 KB.',
    );
  }
  return trimmed;
}

export async function compressImageFileToDataUrl(
  file: File,
  options: {maxWidth: number; maxHeight: number; maxChars?: number},
): Promise<string> {
  if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Please choose a JPEG, PNG, or WebP image file.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Image file is too large (max 12 MB before compression).');
  }

  const maxChars = options.maxChars ?? 90_000;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image file.'));
      el.src = objectUrl;
    });

    const scale = Math.min(
      1,
      options.maxWidth / Math.max(1, img.width),
      options.maxHeight / Math.max(1, img.height),
    );
    let width = Math.max(1, Math.round(img.width * scale));
    let height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas is unavailable for image processing.');
    }

    let dataUrl = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = '#09090B';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const quality of [0.8, 0.7, 0.6, 0.5]) {
        dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length <= maxChars) {
          return dataUrl;
        }
      }

      // Shrink dimensions by 20% and retry if still over limit
      width = Math.max(80, Math.round(width * 0.8));
      height = Math.max(80, Math.round(height * 0.8));
    }

    if (dataUrl.length > 118_000) {
      throw new Error('Image could not be compressed enough. Try a smaller photo or HTTPS URL.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface TeamBidAllowance {
  rosterLimit: number;
  slotsRemaining: number;
  futureSlotsNeeded: number;
  upcomingPlayersCount: number;
  upcomingTotalValue: number;
  reservedForUpcoming: number;
  maxAllowedBid: number;
}

export function calculateTeamBidAllowance(input: {
  budgetRemaining: number;
  rosterCount: number;
  teamRosterLimit?: number;
  tournamentRosterLimit: number;
  upcomingPlayers: Array<{id: string; basePrice: number; division?: number | null}>;
  activePlayerId?: string;
}): TeamBidAllowance {
  const effectiveRosterLimit = Math.max(
    1,
    input.tournamentRosterLimit || input.teamRosterLimit || 1,
  );
  const slotsRemaining = Math.max(0, effectiveRosterLimit - Math.max(0, input.rosterCount));
  const upcomingPool = input.upcomingPlayers.filter((p) => p.id !== input.activePlayerId);
  const upcomingValues = upcomingPool
    .map((p) =>
      p.basePrice > 0 ? Math.round(p.basePrice) : getDivisionDefaultBasePrice(p.division),
    )
    .sort((a, b) => a - b);
  const upcomingTotalValue = upcomingValues.reduce((sum, v) => sum + v, 0);

  if (slotsRemaining <= 0) {
    return {
      rosterLimit: effectiveRosterLimit,
      slotsRemaining: 0,
      futureSlotsNeeded: 0,
      upcomingPlayersCount: upcomingPool.length,
      upcomingTotalValue,
      reservedForUpcoming: 0,
      maxAllowedBid: 0,
    };
  }

  const futureSlotsNeeded = Math.min(upcomingValues.length, Math.max(0, slotsRemaining - 1));
  const reservedForUpcoming = upcomingValues
    .slice(0, futureSlotsNeeded)
    .reduce((sum, v) => sum + v, 0);
  const maxAllowedBid = Math.max(0, Math.round(input.budgetRemaining) - reservedForUpcoming);

  return {
    rosterLimit: effectiveRosterLimit,
    slotsRemaining,
    futureSlotsNeeded,
    upcomingPlayersCount: upcomingPool.length,
    upcomingTotalValue,
    reservedForUpcoming,
    maxAllowedBid,
  };
}

