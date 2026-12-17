import {getPlayerMonogram} from './media';
import type {Player, Team, Tournament} from '../types/auction';

export interface TeamPhotoMemberCard {
  id: string;
  name: string;
  ign?: string;
  designation: string;
  subMeta?: string;
  photoUrl?: string;
  monogram: string;
  isCaptain?: boolean;
}

export interface TeamPhotoRenderOptions {
  tournament: Tournament;
  team: Team;
  roster: Player[];
  tournamentLogoUrl?: string;
  includeCaptainCard?: boolean;
  customSubtitle?: string;
  showSoldPrice?: boolean;
}

function loadImageSafe(src?: string): Promise<HTMLImageElement | null> {
  if (!src || !src.trim()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    const isSameOriginOrData =
      src.startsWith('data:') ||
      src.startsWith('/') ||
      (typeof window !== 'undefined' && src.startsWith(window.location.origin));
    if (!isSameOriginOrData) {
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

function fitTextSize(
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

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];

  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
        if (lines.length === maxLines - 1) {
          // Put remaining words on final line (or shrink if needed)
          const rest = words.slice(i).join(' ');
          lines.push(rest);
          return lines;
        }
      } else {
        lines.push(word);
        current = '';
        if (lines.length >= maxLines) return lines;
      }
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `rgba(225, 29, 46, ${alpha})`;
  }
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function buildTeamPhotoMemberCards({
  team,
  roster,
  includeCaptainCard = true,
  showSoldPrice = false,
}: Pick<
  TeamPhotoRenderOptions,
  'team' | 'roster' | 'includeCaptainCard' | 'showSoldPrice'
>): TeamPhotoMemberCard[] {
  const cards: TeamPhotoMemberCard[] = [];
  const capNameNorm = team.captainName.trim().toLowerCase();

  // Check if the captain is already in the drafted player list so we can label them properly
  const captainInRoster = roster.find(
    (p) => p.name.trim().toLowerCase() === capNameNorm,
  );

  if (includeCaptainCard && !captainInRoster && team.captainName.trim()) {
    cards.push({
      id: `captain-${team.id}`,
      name: team.captainName.trim(),
      designation: 'TEAM CAPTAIN',
      subMeta: team.shortCode,
      photoUrl: team.captainPhotoUrl,
      monogram: team.captainName.trim().slice(0, 2).toUpperCase() || 'CP',
      isCaptain: true,
    });
  }

  for (const player of roster) {
    const isAlsoCaptain = player.name.trim().toLowerCase() === capNameNorm;
    const roleText = player.role?.trim() || '';
    const designation = isAlsoCaptain
      ? roleText
        ? `CAPTAIN · ${roleText}`
        : 'TEAM CAPTAIN'
      : roleText || 'SQUAD PLAYER';

    const metaParts: string[] = [];
    if (player.ign?.trim()) metaParts.push(player.ign.trim());
    if (player.division) metaParts.push(`DIV ${player.division}`);
    if (showSoldPrice && player.soldPrice > 0) {
      metaParts.push(`${player.soldPrice.toLocaleString()} VC`);
    }

    cards.push({
      id: player.id,
      name: player.name.trim(),
      ign: player.ign?.trim(),
      designation,
      subMeta: metaParts.join(' · '),
      photoUrl: player.photoUrl || (isAlsoCaptain ? team.captainPhotoUrl : undefined),
      monogram: getPlayerMonogram(player.name, player.ign, 3),
      isCaptain: isAlsoCaptain,
    });
  }

  return cards;
}

export async function renderTeamPhotoToCanvas(
  canvas: HTMLCanvasElement,
  options: TeamPhotoRenderOptions,
): Promise<void> {
  const {
    tournament,
    team,
    roster,
    tournamentLogoUrl,
    includeCaptainCard = true,
    customSubtitle,
    showSoldPrice = false,
  } = options;

  const accent = team.accentColor || '#E11D2E';
  const cards = buildTeamPhotoMemberCards({
    team,
    roster,
    includeCaptainCard,
    showSoldPrice,
  });

  const width = 1600;
  const sidePad = 64;
  const contentWidth = width - sidePad * 2;
  const headerHeight = 290;
  const footerHeight = 92;

  const cols = cards.length <= 4 ? Math.max(1, Math.min(4, cards.length || 1)) : cards.length <= 8 ? 4 : 5;
  const gapX = 24;
  const gapY = 26;
  const cardWidth =
    cols <= 3
      ? Math.min(340, Math.floor((contentWidth - gapX * (cols - 1)) / cols))
      : Math.floor((contentWidth - gapX * (cols - 1)) / cols);
  const cardHeight = cols === 5 ? 320 : 346;

  const rows = cards.length === 0 ? 1 : Math.ceil(cards.length / cols);
  const gridTop = headerHeight + 28;
  const gridHeight =
    cards.length === 0 ? 220 : rows * cardHeight + Math.max(0, rows - 1) * gapY;
  const height = gridTop + gridHeight + 40 + footerHeight;

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Continue safely
    }
  }

  // Preload all images cleanly in parallel
  const [trnLogoImg, teamLogoImg, captainImg, ...memberImgs] = await Promise.all([
    loadImageSafe(tournamentLogoUrl),
    loadImageSafe(team.logoUrl),
    loadImageSafe(team.captainPhotoUrl),
    ...cards.map((c) => loadImageSafe(c.photoUrl)),
  ]);

  const displayFont = '"Chakra Petch", "Plus Jakarta Sans", system-ui, sans-serif';
  const bodyFont = '"Plus Jakarta Sans", system-ui, sans-serif';
  const monoFont = '"JetBrains Mono", monospace';

  // 1. Background Canvas & Ambient Team Accent Glow
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#07070A');
  bgGrad.addColorStop(0.45, '#0C0D12');
  bgGrad.addColorStop(1, '#070709');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  const radialGlow = ctx.createRadialGradient(width * 0.18, 120, 20, width * 0.18, 120, 620);
  radialGlow.addColorStop(0, hexToRgba(accent, 0.24));
  radialGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = radialGlow;
  ctx.fillRect(0, 0, width, height);

  // Subtle broadcast grid lines
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx < width; gx += 80) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let gy = 0; gy < height; gy += 80) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }
  ctx.restore();

  // Outer Poster Border Frame
  ctx.save();
  drawRoundedRectPath(ctx, 20, 20, width - 40, height - 40, 22);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Top Accent Stripe
  ctx.save();
  drawRoundedRectPath(ctx, 20, 20, width - 40, 8, 4);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.restore();

  // 2. Top Tournament & Status Strip
  const topY = 54;
  if (trnLogoImg) {
    ctx.save();
    drawRoundedRectPath(ctx, sidePad, topY, 44, 44, 10);
    ctx.clip();
    drawCoverImage(ctx, trnLogoImg, sidePad, topY, 44, 44);
    ctx.restore();
  }
  const trnTextX = trnLogoImg ? sidePad + 58 : sidePad;
  ctx.font = `700 17px ${monoFont}`;
  ctx.fillStyle = '#A1A1AA';
  ctx.textBaseline = 'top';
  ctx.fillText(
    `${tournament.name.toUpperCase()}  ·  ${tournament.gameTitle.toUpperCase()}  ·  ${tournament.season.toUpperCase()}`,
    trnTextX,
    topY + 4,
  );

  ctx.font = `600 13px ${monoFont}`;
  ctx.fillStyle = accent;
  const isComplete =
    roster.length >= tournament.rosterLimit || tournament.status === 'completed';
  ctx.fillText(
    isComplete ? 'OFFICIAL COMPLETED TEAM LINEUP' : 'OFFICIAL TEAM SQUAD LINEUP',
    trnTextX,
    topY + 26,
  );

  // Right status pill on header
  const statusLabel = `${roster.length}/${tournament.rosterLimit} PLAYERS DRAFTED`;
  ctx.font = `700 14px ${monoFont}`;
  const pillW = ctx.measureText(statusLabel).width + 32;
  const pillX = width - sidePad - pillW;
  ctx.save();
  drawRoundedRectPath(ctx, pillX, topY + 4, pillW, 34, 8);
  ctx.fillStyle = hexToRgba(accent, 0.16);
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accent, 0.55);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#F4F4F5';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(statusLabel, pillX + pillW / 2, topY + 21);
  ctx.textAlign = 'left';

  // 3. Team Identity Block (Team Logo + Team Name + Full Captain Name & Photo)
  const heroY = 124;
  const logoSize = 136;

  ctx.save();
  drawRoundedRectPath(ctx, sidePad, heroY, logoSize, logoSize, 22);
  ctx.fillStyle = '#111116';
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = accent;
  ctx.stroke();
  ctx.restore();

  if (teamLogoImg) {
    ctx.save();
    drawRoundedRectPath(ctx, sidePad + 4, heroY + 4, logoSize - 8, logoSize - 8, 18);
    ctx.clip();
    drawCoverImage(ctx, teamLogoImg, sidePad + 4, heroY + 4, logoSize - 8, logoSize - 8);
    ctx.restore();
  } else {
    ctx.font = `700 42px ${monoFont}`;
    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      team.shortCode.slice(0, 4).toUpperCase(),
      sidePad + logoSize / 2,
      heroY + logoSize / 2,
    );
    ctx.textAlign = 'left';
  }

  const infoX = sidePad + logoSize + 28;
  const infoMaxW = width - sidePad - infoX;

  const teamTitle = `${team.name.toUpperCase()} (${team.shortCode.toUpperCase()})`;
  const titleSize = fitTextSize(ctx, teamTitle, infoMaxW, '700', 52, 28, displayFont);
  ctx.font = `700 ${titleSize}px ${displayFont}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'top';
  ctx.fillText(teamTitle, infoX, heroY + 4);

  // Captain Badge + Photo + Full Written Name
  const capY = heroY + 74;
  let capTextX = infoX;
  if (captainImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(capTextX + 20, capY + 20, 20, 0, Math.PI * 2);
    ctx.clip();
    drawCoverImage(ctx, captainImg, capTextX, capY, 40, 40);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(capTextX + 20, capY + 20, 20, 0, Math.PI * 2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    capTextX += 52;
  }

  const capLine = `CAPTAIN: ${team.captainName}`;
  const capSize = fitTextSize(ctx, capLine, width - sidePad - capTextX, '700', 22, 15, bodyFont);
  ctx.font = `700 ${capSize}px ${bodyFont}`;
  ctx.fillStyle = '#E4E4E7';
  ctx.textBaseline = 'middle';
  ctx.fillText(capLine, capTextX, capY + 14);

  const subLine =
    customSubtitle?.trim() ||
    `RECORD: ${team.wins}W-${team.draws}D-${team.losses}L  ·  POINTS: ${team.points}  ·  SQUAD MEMBERS: ${cards.length}`;
  ctx.font = `600 14px ${monoFont}`;
  ctx.fillStyle = '#A1A1AA';
  ctx.fillText(subLine, capTextX, capY + 40);

  // Hairline divider under team header
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(sidePad, headerHeight);
  ctx.lineTo(width - sidePad, headerHeight);
  ctx.stroke();

  // 4. Player Photo Grid (Player Photo + Written Player Name + Designation)
  if (cards.length === 0) {
    ctx.font = `600 22px ${bodyFont}`;
    ctx.fillStyle = '#71717A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      'Draft players in the Live Auction to populate this team photo.',
      width / 2,
      gridTop + 100,
    );
    ctx.textAlign = 'left';
  } else {
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const img = memberImgs[i];
      const row = Math.floor(i / cols);
      const col = i % cols;

      // Center items cleanly on the final row if partially filled
      const itemsInRow =
        row === rows - 1 && cards.length % cols !== 0 ? cards.length % cols : cols;
      const rowTotalW = itemsInRow * cardWidth + Math.max(0, itemsInRow - 1) * gapX;
      const rowStartX = sidePad + Math.floor((contentWidth - rowTotalW) / 2);

      const cx = rowStartX + col * (cardWidth + gapX);
      const cy = gridTop + row * (cardHeight + gapY);

      // Card Surface
      ctx.save();
      drawRoundedRectPath(ctx, cx, cy, cardWidth, cardHeight, 16);
      ctx.fillStyle = card.isCaptain ? '#14161E' : '#121218';
      ctx.fill();
      ctx.lineWidth = card.isCaptain ? 2.5 : 1.5;
      ctx.strokeStyle = card.isCaptain ? accent : 'rgba(255, 255, 255, 0.12)';
      ctx.stroke();
      ctx.restore();

      // Player Portrait Frame
      const photoPad = 12;
      const photoW = cardWidth - photoPad * 2;
      const photoH = cardHeight - 134;
      const photoX = cx + photoPad;
      const photoY = cy + photoPad;

      ctx.save();
      drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, 12);
      ctx.fillStyle = '#09090D';
      ctx.fill();
      ctx.clip();

      if (img) {
        drawCoverImage(ctx, img, photoX, photoY, photoW, photoH);
        // Subtle bottom gradient scrim on photo for polished blend
        const scrim = ctx.createLinearGradient(0, photoY + photoH - 44, 0, photoY + photoH);
        scrim.addColorStop(0, 'rgba(9,9,13,0)');
        scrim.addColorStop(1, 'rgba(9,9,13,0.75)');
        ctx.fillStyle = scrim;
        ctx.fillRect(photoX, photoY + photoH - 44, photoW, 44);
      } else {
        // High-contrast Monogram Portrait Fallback
        const monoBg = ctx.createLinearGradient(photoX, photoY, photoX + photoW, photoY + photoH);
        monoBg.addColorStop(0, '#181820');
        monoBg.addColorStop(1, '#0B0B0F');
        ctx.fillStyle = monoBg;
        ctx.fillRect(photoX, photoY, photoW, photoH);

        ctx.font = `700 54px ${displayFont}`;
        ctx.fillStyle = card.isCaptain ? accent : '#E4E4E7';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(card.monogram, photoX + photoW / 2, photoY + photoH / 2);
      }
      ctx.restore();

      // Index Tag (Top-left inside portrait)
      const numTag = `#${String(i + 1).padStart(2, '0')}`;
      ctx.save();
      drawRoundedRectPath(ctx, photoX + 8, photoY + 8, 42, 22, 6);
      ctx.fillStyle = 'rgba(9, 9, 11, 0.84)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      ctx.font = `700 11px ${monoFont}`;
      ctx.fillStyle = '#E4E4E7';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(numTag, photoX + 29, photoY + 19);

      // Designation Badge Strip right below photo
      const desigY = photoY + photoH + 10;
      const desigLabel = card.designation.toUpperCase();
      ctx.font = `700 12px ${monoFont}`;
      const maxDesigW = cardWidth - 24;
      const fittedDesigSize = fitTextSize(ctx, desigLabel, maxDesigW - 18, '700', 12, 9, monoFont);
      ctx.font = `700 ${fittedDesigSize}px ${monoFont}`;
      const badgeW = Math.min(maxDesigW, ctx.measureText(desigLabel).width + 22);
      const badgeX = cx + (cardWidth - badgeW) / 2;

      ctx.save();
      drawRoundedRectPath(ctx, badgeX, desigY, badgeW, 24, 6);
      ctx.fillStyle = card.isCaptain ? accent : hexToRgba(accent, 0.18);
      ctx.fill();
      if (!card.isCaptain) {
        ctx.strokeStyle = hexToRgba(accent, 0.5);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();

      ctx.fillStyle = card.isCaptain ? '#FFFFFF' : '#F4F4F5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(desigLabel, cx + cardWidth / 2, desigY + 12);

      // Full Written Player Name (wrapped up to 2 lines cleanly — never truncated!)
      const nameTopY = desigY + 32;
      const maxNameW = cardWidth - 22;
      let nameFontSize = 18;
      ctx.font = `700 ${nameFontSize}px ${displayFont}`;
      let lines = wrapLines(ctx, card.name, maxNameW, 2);

      // Shrink slightly if any wrapped line still exceeds maxNameW
      while (
        nameFontSize > 12 &&
        lines.some((l) => ctx.measureText(l).width > maxNameW)
      ) {
        nameFontSize -= 1;
        ctx.font = `700 ${nameFontSize}px ${displayFont}`;
        lines = wrapLines(ctx, card.name, maxNameW, 2);
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const lineStep = nameFontSize + 3;
      lines.forEach((line, lIdx) => {
        ctx.fillText(line, cx + cardWidth / 2, nameTopY + lIdx * lineStep);
      });

      // Sub-meta (IGN / Division / Price)
      if (card.subMeta) {
        const metaY = cy + cardHeight - 24;
        const metaSize = fitTextSize(ctx, card.subMeta, maxNameW, '500', 12, 9, monoFont);
        ctx.font = `500 ${metaSize}px ${monoFont}`;
        ctx.fillStyle = '#A1A1AA';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(card.subMeta, cx + cardWidth / 2, metaY);
      }
      ctx.textAlign = 'left';
    }
  }

  // 5. Footer Bar
  const footerY = height - footerHeight;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(sidePad, footerY);
  ctx.lineTo(width - sidePad, footerY);
  ctx.stroke();

  ctx.font = `700 13px ${monoFont}`;
  ctx.fillStyle = '#A1A1AA';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    'GENERATION Z ESPORTS AUCTION  ·  OFFICIAL TEAM SQUAD PHOTO',
    sidePad,
    footerY + 40,
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#E4E4E7';
  ctx.fillText(
    `PURSE SPENT: ${team.budgetSpent.toLocaleString()} VC  ·  REMAINING: ${team.budgetRemaining.toLocaleString()} VC`,
    width - sidePad,
    footerY + 40,
  );
  ctx.textAlign = 'left';
}

export function downloadTeamPhotoCanvasAsPng(
  canvas: HTMLCanvasElement,
  filename: string,
): void {
  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
