export type CertificateKind =
  | 'champions'
  | 'runner_up'
  | 'best_captain'
  | 'player_of_tournament'
  | 'dark_horse'
  | 'golden_boot';

export interface CertificateRenderData {
  kind: CertificateKind;
  certificateId: string;
  tournamentName: string;
  gameTitle: string;
  season: string;
  tournamentLogoUrl?: string;
  recipientName: string;
  recipientSubtitle: string;
  achievementLine: string;
  secondaryDetail?: string;
  recipientPhotoUrl?: string;
  rosterPhotoUrls?: string[];
  recipientMonogram: string;
  accentColor: string;
  issuedDateTime: string;
  signatoryName: string;
  signatoryTitle: string;
}

interface PaletteSpec {
  badgeLabel: string;
  headline: string;
  primary: string;
  secondary: string;
  glow: string;
  bgTint: string;
}

const PALETTES: Record<CertificateKind, PaletteSpec> = {
  champions: {
    badgeLabel: 'OFFICIAL TOURNAMENT HONORS',
    headline: 'CHAMPIONS',
    primary: '#F59E0B',
    secondary: '#FDE68A',
    glow: 'rgba(245, 158, 11, 0.22)',
    bgTint: '#16120A',
  },
  runner_up: {
    badgeLabel: 'OFFICIAL TOURNAMENT HONORS',
    headline: 'RUNNER-UP',
    primary: '#CBD5E1',
    secondary: '#F8FAFC',
    glow: 'rgba(203, 213, 225, 0.18)',
    bgTint: '#111318',
  },
  best_captain: {
    badgeLabel: 'FINALIST CAPTAIN LEADERSHIP & GROWTH AWARD',
    headline: 'BEST CAPTAIN',
    primary: '#38BDF8',
    secondary: '#BAE6FD',
    glow: 'rgba(56, 189, 248, 0.22)',
    bgTint: '#091319',
  },
  player_of_tournament: {
    badgeLabel: 'INDIVIDUAL EXCELLENCE AWARD · TOP 4 TEAMS',
    headline: 'PLAYER OF THE TOURNAMENT',
    primary: '#FBBF24',
    secondary: '#FEF3C7',
    glow: 'rgba(251, 191, 36, 0.22)',
    bgTint: '#15120A',
  },
  dark_horse: {
    badgeLabel: 'BREAKOUT VALUE PERFORMANCE AWARD',
    headline: 'DARK HORSE AWARD',
    primary: '#10B981',
    secondary: '#A7F3D0',
    glow: 'rgba(16, 185, 129, 0.20)',
    bgTint: '#0A1512',
  },
  golden_boot: {
    badgeLabel: 'TOP GOAL SCORER AWARD',
    headline: 'GOLDEN BOOT',
    primary: '#E11D2E',
    secondary: '#FDE047',
    glow: 'rgba(225, 29, 46, 0.22)',
    bgTint: '#170B0D',
  },
};

function loadImageSafe(src?: string): Promise<HTMLImageElement | null> {
  if (!src || !src.trim()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  const imgRatio = img.width / Math.max(1, img.height);
  const boxRatio = dw / Math.max(1, dh);
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (imgRatio > boxRatio) {
    sw = img.height * boxRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontWeight: string,
  startSize: number,
  minSize: number,
  fontFamily: string,
): number {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 2;
  }
  return minSize;
}

function drawCornerBrackets(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  len: number,
  color: string,
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.lineCap = 'square';

  // Top-left
  ctx.beginPath();
  ctx.moveTo(x, y + len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);
  ctx.stroke();

  // Top-right
  ctx.beginPath();
  ctx.moveTo(x + w - len, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + len);
  ctx.stroke();

  // Bottom-left
  ctx.beginPath();
  ctx.moveTo(x, y + h - len);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x + len, y + h);
  ctx.stroke();

  // Bottom-right
  ctx.beginPath();
  ctx.moveTo(x + w - len, y + h);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w, y + h - len);
  ctx.stroke();

  ctx.restore();
}

function drawDefaultTournamentEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  primary: string,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#09090B';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = primary;
  ctx.stroke();

  // Inner hexagon shield
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    const px = cx + Math.cos(angle) * (radius * 0.72);
    const py = cy + Math.sin(angle) * (radius * 0.72);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#18181B';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#E11D2E';
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 38px "Oswald", "Rajdhani", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GZ', cx, cy + 2);
  ctx.restore();
}

export function formatCertificateDateTime(date: Date = new Date()): string {
  const dateStr = date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const timeStr = date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${dateStr} · ${timeStr}`;
}

export const CERT_WIDTH = 2400;
export const CERT_HEIGHT = 1600;

/**
 * Renders a print-resolution (2400x1600) official tournament certificate onto a Canvas.
 */
export async function renderCertificateToCanvas(
  canvas: HTMLCanvasElement,
  data: CertificateRenderData,
): Promise<void> {
  canvas.width = CERT_WIDTH;
  canvas.height = CERT_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const palette = PALETTES[data.kind];

  // Preload tournament logo, recipient photo, and optional team roster thumbnails in parallel
  const [logoImg, recipientImg, ...rosterImgsRaw] = await Promise.all([
    loadImageSafe(data.tournamentLogoUrl),
    loadImageSafe(data.recipientPhotoUrl),
    ...(data.rosterPhotoUrls || []).slice(0, 5).map((url) => loadImageSafe(url)),
  ]);
  const rosterImgs = rosterImgsRaw.filter((img): img is HTMLImageElement => Boolean(img));

  // 1. Rich obsidian background with subtle radial spotlight
  const bgGrad = ctx.createLinearGradient(0, 0, CERT_WIDTH, CERT_HEIGHT);
  bgGrad.addColorStop(0, '#09090B');
  bgGrad.addColorStop(0.5, palette.bgTint);
  bgGrad.addColorStop(1, '#09090B');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, CERT_WIDTH, CERT_HEIGHT);

  const radial = ctx.createRadialGradient(
    CERT_WIDTH / 2,
    CERT_HEIGHT * 0.42,
    60,
    CERT_WIDTH / 2,
    CERT_HEIGHT * 0.42,
    1100,
  );
  radial.addColorStop(0, palette.glow);
  radial.addColorStop(1, 'rgba(9, 9, 11, 0)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, CERT_WIDTH, CERT_HEIGHT);

  // Subtle architectural geometric diagonal lines
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.lineWidth = 2;
  for (let i = -CERT_HEIGHT; i < CERT_WIDTH + CERT_HEIGHT; i += 90) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 420, CERT_HEIGHT);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Outer metallic double frame + corner architectural brackets
  const frameGrad = ctx.createLinearGradient(80, 80, CERT_WIDTH - 80, CERT_HEIGHT - 80);
  frameGrad.addColorStop(0, palette.secondary);
  frameGrad.addColorStop(0.5, palette.primary);
  frameGrad.addColorStop(1, palette.secondary);

  ctx.save();
  drawRoundedRectPath(ctx, 56, 56, CERT_WIDTH - 112, CERT_HEIGHT - 112, 24);
  ctx.strokeStyle = frameGrad;
  ctx.lineWidth = 6;
  ctx.stroke();

  drawRoundedRectPath(ctx, 84, 84, CERT_WIDTH - 168, CERT_HEIGHT - 168, 16);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  drawCornerBrackets(ctx, 108, 108, CERT_WIDTH - 216, CERT_HEIGHT - 216, 68, palette.primary);

  // 3. Top Header Bar: Tournament Logo + Tournament Name + Season
  const logoCx = 250;
  const logoCy = 225;
  const logoRadius = 76;

  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(logoCx, logoCy, logoRadius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    drawCoverImage(
      ctx,
      logoImg,
      logoCx - logoRadius,
      logoCy - logoRadius,
      logoRadius * 2,
      logoRadius * 2,
    );
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(logoCx, logoCy, logoRadius, 0, Math.PI * 2);
    ctx.lineWidth = 5;
    ctx.strokeStyle = palette.primary;
    ctx.stroke();
    ctx.restore();
  } else {
    drawDefaultTournamentEmblem(ctx, logoCx, logoCy, logoRadius, palette.primary);
  }

  // Tournament Branding (Top Center-Left next to Logo)
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '600 24px "Plus Jakarta Sans", "DM Sans", sans-serif';
  ctx.fillText('GENERATION Z ESPORTS OFFICIAL CERTIFICATE', 356, 185);

  const trnFontSize = fitText(
    ctx,
    data.tournamentName.toUpperCase(),
    1320,
    '700',
    52,
    30,
    '"Oswald", "Rajdhani", sans-serif',
  );
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${trnFontSize}px "Oswald", "Rajdhani", sans-serif`;
  ctx.fillText(data.tournamentName.toUpperCase(), 356, 236);

  ctx.fillStyle = '#D4D4D8';
  ctx.font = '500 24px "JetBrains Mono", monospace';
  ctx.fillText(`${data.gameTitle}  ·  ${data.season}`, 356, 282);
  ctx.restore();

  // Certificate Serial & Date/Time Box (Top Right)
  ctx.save();
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.secondary;
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText(`CERT ID: ${data.certificateId}`, CERT_WIDTH - 150, 195);

  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 22px "JetBrains Mono", monospace';
  ctx.fillText('ISSUED DATE & TIME', CERT_WIDTH - 150, 235);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 26px "JetBrains Mono", monospace';
  ctx.fillText(data.issuedDateTime, CERT_WIDTH - 150, 272);
  ctx.restore();

  // Horizontal Hairline Divider under Header
  ctx.save();
  const divGrad = ctx.createLinearGradient(150, 336, CERT_WIDTH - 150, 336);
  divGrad.addColorStop(0, 'rgba(255,255,255,0)');
  divGrad.addColorStop(0.2, palette.primary);
  divGrad.addColorStop(0.8, palette.primary);
  divGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.strokeStyle = divGrad;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(150, 336);
  ctx.lineTo(CERT_WIDTH - 150, 336);
  ctx.stroke();
  ctx.restore();

  // 4. Main Content Layout: Left Portrait Photo Frame + Right Certificate Citation
  const photoBoxX = 180;
  const photoBoxY = 430;
  const photoBoxW = 540;
  const photoBoxH = 660;

  // Metallic Photo Frame Outer
  ctx.save();
  drawRoundedRectPath(ctx, photoBoxX - 10, photoBoxY - 10, photoBoxW + 20, photoBoxH + 20, 28);
  ctx.fillStyle = '#121216';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = palette.primary;
  ctx.stroke();
  ctx.restore();

  if (recipientImg) {
    ctx.save();
    drawRoundedRectPath(ctx, photoBoxX, photoBoxY, photoBoxW, photoBoxH, 20);
    ctx.clip();
    drawCoverImage(ctx, recipientImg, photoBoxX, photoBoxY, photoBoxW, photoBoxH);

    // Subtle bottom scrim inside photo for polish
    const photoScrim = ctx.createLinearGradient(
      0,
      photoBoxY + photoBoxH - 140,
      0,
      photoBoxY + photoBoxH,
    );
    photoScrim.addColorStop(0, 'rgba(9,9,11,0)');
    photoScrim.addColorStop(1, 'rgba(9,9,11,0.75)');
    ctx.fillStyle = photoScrim;
    ctx.fillRect(photoBoxX, photoBoxY + photoBoxH - 140, photoBoxW, 140);
    ctx.restore();
  } else {
    // Crisp Championship Crest / Team Monogram Card (with optional squad mini-portraits)
    ctx.save();
    drawRoundedRectPath(ctx, photoBoxX, photoBoxY, photoBoxW, photoBoxH, 20);
    const cardGrad = ctx.createLinearGradient(
      photoBoxX,
      photoBoxY,
      photoBoxX + photoBoxW,
      photoBoxY + photoBoxH,
    );
    cardGrad.addColorStop(0, '#18181B');
    cardGrad.addColorStop(1, '#09090B');
    ctx.fillStyle = cardGrad;
    ctx.fill();

    // Accent bar at top of monogram frame
    ctx.fillStyle = data.accentColor || palette.primary;
    ctx.fillRect(photoBoxX, photoBoxY, photoBoxW, 14);

    // Center shield circle
    const mCx = photoBoxX + photoBoxW / 2;
    const mCy = photoBoxY + (rosterImgs.length > 0 ? 250 : photoBoxH / 2 - 20);
    ctx.beginPath();
    ctx.arc(mCx, mCy, 145, 0, Math.PI * 2);
    ctx.fillStyle = '#09090B';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = data.accentColor || palette.primary;
    ctx.stroke();

    ctx.fillStyle = palette.secondary;
    ctx.font = '800 112px "Oswald", "Rajdhani", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(data.recipientMonogram.slice(0, 4).toUpperCase(), mCx, mCy + 6);

    // If team has player photos, display a crisp squad portrait row at bottom of card
    if (rosterImgs.length > 0) {
      const count = rosterImgs.length;
      const thumbSize = 84;
      const gap = 14;
      const totalW = count * thumbSize + (count - 1) * gap;
      const startX = mCx - totalW / 2;
      const thumbY = photoBoxY + photoBoxH - 140;

      ctx.fillStyle = '#A1A1AA';
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.fillText('CHAMPIONSHIP SQUAD', mCx, thumbY - 26);

      rosterImgs.forEach((rImg, idx) => {
        const tx = startX + idx * (thumbSize + gap);
        ctx.save();
        ctx.beginPath();
        ctx.arc(tx + thumbSize / 2, thumbY + thumbSize / 2, thumbSize / 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        drawCoverImage(ctx, rImg, tx, thumbY, thumbSize, thumbSize);
        ctx.restore();

        ctx.beginPath();
        ctx.arc(tx + thumbSize / 2, thumbY + thumbSize / 2, thumbSize / 2, 0, Math.PI * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = palette.primary;
        ctx.stroke();
      });
    }
    ctx.restore();
  }

  // Right-Side Citation Column
  const textX = 810;
  const textMaxW = CERT_WIDTH - textX - 160;

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // Award Kicker
  ctx.fillStyle = palette.primary;
  ctx.font = '700 26px "JetBrains Mono", monospace';
  ctx.fillText(palette.badgeLabel, textX, 435);

  // Main Award Headline
  const headlineSize = fitText(
    ctx,
    palette.headline,
    textMaxW,
    '800',
    92,
    56,
    '"Oswald", "Rajdhani", sans-serif',
  );
  const headGrad = ctx.createLinearGradient(textX, 480, textX + 900, 560);
  headGrad.addColorStop(0, palette.secondary);
  headGrad.addColorStop(0.6, palette.primary);
  headGrad.addColorStop(1, palette.secondary);
  ctx.fillStyle = headGrad;
  ctx.font = `800 ${headlineSize}px "Oswald", "Rajdhani", sans-serif`;
  ctx.fillText(palette.headline, textX, 485);

  // "PROUDLY PRESENTED TO"
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '600 26px "Plus Jakarta Sans", "DM Sans", sans-serif';
  ctx.fillText('THIS CERTIFICATE OF ACHIEVEMENT IS PROUDLY PRESENTED TO', textX, 622);

  // Recipient Name (Focal Anchor)
  const nameText = data.recipientName.toUpperCase();
  const nameSize = fitText(
    ctx,
    nameText,
    textMaxW,
    '800',
    88,
    46,
    '"Oswald", "Rajdhani", sans-serif',
  );
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${nameSize}px "Oswald", "Rajdhani", sans-serif`;
  ctx.fillText(nameText, textX, 676);

  // Underline accent bar beneath recipient name
  ctx.fillStyle = palette.primary;
  ctx.fillRect(textX, 676 + nameSize + 16, Math.min(textMaxW, 460), 6);

  // Subtitle (Team / Captain / IGN)
  const subY = 676 + nameSize + 44;
  ctx.fillStyle = '#E4E4E7';
  const subSize = fitText(
    ctx,
    data.recipientSubtitle,
    textMaxW,
    '600',
    34,
    24,
    '"Plus Jakarta Sans", "DM Sans", sans-serif',
  );
  ctx.font = `600 ${subSize}px "Plus Jakarta Sans", "DM Sans", sans-serif`;
  ctx.fillText(data.recipientSubtitle, textX, subY);

  // Achievement Performance Box
  const achY = subY + 66;
  drawRoundedRectPath(ctx, textX, achY, textMaxW, 146, 16);
  ctx.fillStyle = 'rgba(24, 24, 27, 0.85)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.stroke();

  ctx.fillStyle = palette.secondary;
  const achSize = fitText(
    ctx,
    data.achievementLine,
    textMaxW - 56,
    '700',
    30,
    20,
    '"JetBrains Mono", monospace',
  );
  ctx.font = `700 ${achSize}px "JetBrains Mono", monospace`;
  ctx.fillText(data.achievementLine, textX + 28, achY + 34);

  if (data.secondaryDetail) {
    ctx.fillStyle = '#A1A1AA';
    const secSize = fitText(
      ctx,
      data.secondaryDetail,
      textMaxW - 56,
      '500',
      24,
      18,
      '"Plus Jakarta Sans", "DM Sans", sans-serif',
    );
    ctx.font = `500 ${secSize}px "Plus Jakarta Sans", "DM Sans", sans-serif`;
    ctx.fillText(data.secondaryDetail, textX + 28, achY + 86);
  }
  ctx.restore();

  // 5. Bottom Footer Row: Official Seal + Date/Time + Authorized Signature
  const footerY = 1265;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(180, footerY - 35);
  ctx.lineTo(CERT_WIDTH - 180, footerY - 35);
  ctx.stroke();

  // Left: Date & Time Stamp
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#71717A';
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText('DATE & TIME OF AWARD', 180, footerY);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillText(data.issuedDateTime, 180, footerY + 36);

  // Center: Verified Official Seal Emblem
  const sealCx = CERT_WIDTH / 2;
  const sealCy = footerY + 46;
  ctx.beginPath();
  ctx.arc(sealCx, sealCy, 66, 0, Math.PI * 2);
  ctx.fillStyle = '#09090B';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = palette.primary;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(sealCx, sealCy, 54, 0, Math.PI * 2);
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.secondary;
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = palette.secondary;
  ctx.font = '800 22px "Oswald", sans-serif';
  ctx.fillText('OFFICIAL', sealCx, sealCy - 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText('GEN Z', sealCx, sealCy + 14);

  // Right: Authorized Signatory
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#71717A';
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText('AUTHORIZED SIGNATURE', CERT_WIDTH - 180, footerY);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 30px "Oswald", "Rajdhani", sans-serif';
  ctx.fillText(data.signatoryName.toUpperCase(), CERT_WIDTH - 180, footerY + 32);

  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(data.signatoryTitle, CERT_WIDTH - 180, footerY + 74);

  // Bottom Copyright Line
  ctx.textAlign = 'center';
  ctx.fillStyle = '#71717A';
  ctx.font = '500 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    'GENERATION Z ESPORTS AUCTION  ·  DEVELOPER RAHUL BISWAS (NEXON) , GENARATION Z ESPORTS ©',
    CERT_WIDTH / 2,
    CERT_HEIGHT - 122,
  );
  ctx.restore();
}

export function downloadCanvasAsPng(canvas: HTMLCanvasElement, filename: string): void {
  const safeName = filename.replace(/[^a-zA-Z0-9_\-.]/g, '_');
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = safeName.endsWith('.png') ? safeName : `${safeName}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
