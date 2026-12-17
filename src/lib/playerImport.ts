import * as mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import {
  getDivisionDefaultBasePrice,
  isValidMediaUrl,
  parseOptionalDivision,
  parseOptionalRatingInput,
  sanitizeWhatsAppNumber,
} from './media';
import type {CreatePlayerInput} from '../services/auctionService';
import type {PlayerAvatarKey, PlayerTier} from '../types/auction';

export interface ParsedPlayerRow {
  rowNumber: number;
  name: string;
  ign: string;
  role: string;
  tier: PlayerTier;
  division: number | null;
  rating: number | null;
  basePrice: number;
  whatsappNumber: string;
  playerEmail: string;
  statsSummary: string;
  photoUrl: string;
  avatarKey: PlayerAvatarKey;
  warnings: string[];
}

export interface PlayerFileParseResult {
  fileName: string;
  sourceType: 'excel' | 'word' | 'csv';
  players: ParsedPlayerRow[];
  skippedRows: number;
  warnings: string[];
}

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_IMPORT_ROWS = 150;

type FieldKey =
  | 'name'
  | 'ign'
  | 'role'
  | 'tier'
  | 'division'
  | 'rating'
  | 'basePrice'
  | 'whatsappNumber'
  | 'playerEmail'
  | 'statsSummary'
  | 'photoUrl';

function normalizeHeader(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[_/\\-]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchHeaderToField(rawHeader: string): FieldKey | null {
  const h = normalizeHeader(rawHeader);
  if (!h) return null;

  if (
    ['name', 'player', 'player name', 'full name', 'athlete', 'athlete name', 'member'].includes(h) ||
    (h.includes('player') && h.includes('name'))
  ) {
    return 'name';
  }
  if (
    ['ign', 'in game name', 'ingame name', 'gamertag', 'gamer tag', 'tag', 'username', 'handle', 'game id', 'player id', 'uid'].includes(h) ||
    h.includes('ign')
  ) {
    return 'ign';
  }
  if (['division', 'div', 'div 1 10', 'division 1 10', 'bracket', 'league'].includes(h) || h.startsWith('div')) {
    return 'division';
  }
  if (['role', 'position', 'pos', 'playstyle', 'play style', 'primary role'].includes(h)) {
    return 'role';
  }
  if (['tier', 'category', 'grade', 'class', 'pool'].includes(h)) {
    return 'tier';
  }
  if (
    ['rating', 'ovr', 'overall', 'rating 0000', 'ovr rating', 'score', 'skill', 'power'].includes(h) ||
    h.includes('rating') ||
    h === 'ovr'
  ) {
    return 'rating';
  }
  if (
    ['base price', 'base', 'price', 'opening price', 'min bid', 'starting price', 'credits', 'bid'].includes(h) ||
    (h.includes('base') && h.includes('price'))
  ) {
    return 'basePrice';
  }
  if (
    ['whatsapp', 'whatsapp number', 'whatsapp no', 'wa', 'phone', 'phone number', 'mobile', 'mobile number', 'contact', 'contact number'].includes(h) ||
    h.includes('whatsapp') ||
    h.includes('phone') ||
    h.includes('mobile')
  ) {
    return 'whatsappNumber';
  }
  if (
    ['email', 'gmail', 'mail', 'e mail', 'player email', 'player gmail', 'email address', 'gmail address'].includes(h) ||
    h.includes('mail')
  ) {
    return 'playerEmail';
  }
  if (
    ['stats', 'stats summary', 'summary', 'notes', 'bio', 'details', 'description', 'highlights', 'record'].includes(h) ||
    h.includes('stat')
  ) {
    return 'statsSummary';
  }
  if (
    ['photo', 'photo url', 'image', 'image url', 'avatar', 'picture', 'pic'].includes(h) ||
    h.includes('photo') ||
    h.includes('image')
  ) {
    return 'photoUrl';
  }
  return null;
}

function normalizeTier(raw: string): PlayerTier {
  const v = raw.trim().toLowerCase();
  if (!v) return '';
  if (v.startsWith('marq') || v === 's' || v === 's+') return 'Marquee';
  if (v.startsWith('elit') || v === 'a' || v === 'a+') return 'Elite';
  if (v.startsWith('pro') || v === 'b') return 'Pro';
  if (v.startsWith('ris') || v.startsWith('rook') || v === 'c') return 'Rising';
  return '';
}

function parsePrice(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.max(0, Math.min(1_000_000, Math.round(num)));
}

function normalizeRowCells(
  record: Partial<Record<FieldKey, string>>,
  rowNumber: number,
  index: number,
): ParsedPlayerRow | null {
  const warnings: string[] = [];
  const rawName = (record.name || '').trim().slice(0, 100);
  const rawIgn = (record.ign || '').trim().slice(0, 60);

  const finalName = rawName || rawIgn;
  if (!finalName) return null;

  const finalIgn = rawName ? rawIgn : '';
  const role = (record.role || '').trim().slice(0, 60);
  const tier = normalizeTier(record.tier || '');
  const division = parseOptionalDivision(record.division || '');
  const rating = parseOptionalRatingInput(record.rating || '');
  const parsedPrice = parsePrice(record.basePrice || '');
  const basePrice = parsedPrice > 0 ? parsedPrice : getDivisionDefaultBasePrice(division);
  const statsSummary = (record.statsSummary || '').trim().slice(0, 180);

  let whatsappNumber = '';
  const rawWa = (record.whatsappNumber || '').trim();
  if (rawWa) {
    try {
      whatsappNumber = sanitizeWhatsAppNumber(rawWa);
    } catch {
      warnings.push(`Row ${rowNumber}: skipped invalid WhatsApp "${rawWa}"`);
    }
  }

  let playerEmail = '';
  const rawEmail = (record.playerEmail || '').trim().toLowerCase().slice(0, 120);
  if (rawEmail) {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      playerEmail = rawEmail;
    } else {
      warnings.push(`Row ${rowNumber}: skipped invalid email "${rawEmail}"`);
    }
  }

  let photoUrl = '';
  const rawPhoto = (record.photoUrl || '').trim();
  if (rawPhoto && /^https:\/\/[^\s]+$/.test(rawPhoto) && isValidMediaUrl(rawPhoto)) {
    photoUrl = rawPhoto;
  }

  const avatarCycle: PlayerAvatarKey[] = ['one', 'two', 'crest', 'monogram'];
  const avatarKey = avatarCycle[index % avatarCycle.length];

  return {
    rowNumber,
    name: finalName,
    ign: finalIgn,
    role,
    tier,
    division,
    rating,
    basePrice,
    whatsappNumber,
    playerEmail,
    statsSummary,
    photoUrl,
    avatarKey,
    warnings,
  };
}

function parseMatrixToPlayers(matrix: string[][]): {
  players: ParsedPlayerRow[];
  skippedRows: number;
  warnings: string[];
} {
  const nonEmptyRows = matrix
    .map((row) => row.map((cell) => String(cell ?? '').trim()))
    .filter((row) => row.some((c) => c.length > 0));

  if (nonEmptyRows.length === 0) {
    return {players: [], skippedRows: 0, warnings: ['No readable rows were found in the file.']};
  }

  // Find the header row within the first 5 rows
  let headerRowIdx = -1;
  let colMap: (FieldKey | null)[] = [];
  let bestMatches = 0;

  for (let r = 0; r < Math.min(5, nonEmptyRows.length); r++) {
    const mapped = nonEmptyRows[r].map((cell) => matchHeaderToField(cell));
    const matchCount = mapped.filter(Boolean).length;
    if (matchCount > bestMatches) {
      bestMatches = matchCount;
      headerRowIdx = r;
      colMap = mapped;
    }
  }

  const dataRows =
    bestMatches >= 1 ? nonEmptyRows.slice(headerRowIdx + 1) : nonEmptyRows;

  // Positional fallback if no header row matched (Name, IGN, Division, Role, Tier, Rating, Base Price, WhatsApp, Email, Stats)
  const fallbackOrder: FieldKey[] = [
    'name',
    'ign',
    'division',
    'role',
    'tier',
    'rating',
    'basePrice',
    'whatsappNumber',
    'playerEmail',
    'statsSummary',
  ];

  const players: ParsedPlayerRow[] = [];
  const warnings: string[] = [];
  let skippedRows = 0;

  for (let i = 0; i < dataRows.length; i++) {
    if (players.length >= MAX_IMPORT_ROWS) {
      warnings.push(`Reached maximum ${MAX_IMPORT_ROWS} players per upload. Remaining rows were skipped.`);
      skippedRows += dataRows.length - i;
      break;
    }
    const row = dataRows[i];
    const record: Partial<Record<FieldKey, string>> = {};

    if (bestMatches >= 1) {
      for (let c = 0; c < row.length; c++) {
        const field = colMap[c];
        if (field && row[c]) {
          record[field] = row[c];
        }
      }
    } else {
      for (let c = 0; c < Math.min(row.length, fallbackOrder.length); c++) {
        if (row[c]) {
          record[fallbackOrder[c]] = row[c];
        }
      }
    }

    const rowNumber = (bestMatches >= 1 ? headerRowIdx + 2 : 1) + i;
    const parsed = normalizeRowCells(record, rowNumber, players.length);
    if (parsed) {
      players.push(parsed);
      warnings.push(...parsed.warnings);
    } else {
      skippedRows++;
    }
  }

  return {players, skippedRows, warnings};
}

function parseUnstructuredTextToPlayers(rawText: string): {
  players: ParsedPlayerRow[];
  skippedRows: number;
  warnings: string[];
} {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {players: [], skippedRows: 0, warnings: ['Word document contains no readable text.']};
  }

  // Case 1: Check for delimiter-based tabular text (tab, pipe |, or comma)
  const delimitedCount = lines.filter((l) => /[\t|,]/.test(l)).length;
  const keyValCount = lines.filter((l) => /^[a-zA-Z0-9\s/()-]{2,28}\s*[:=-]\s*.+$/.test(l)).length;

  if (keyValCount >= Math.max(2, delimitedCount)) {
    // Parse Key: Value blocks (each new Name/Player starts a new record, or blank lines separate records)
    const rawBlocks = rawText.split(/\r?\n\s*\r?\n/);
    const players: ParsedPlayerRow[] = [];
    const warnings: string[] = [];
    let skippedRows = 0;

    let currentRecord: Partial<Record<FieldKey, string>> = {};
    let blockIdx = 0;

    const flushCurrent = () => {
      if (Object.keys(currentRecord).length === 0) return;
      blockIdx++;
      const parsed = normalizeRowCells(currentRecord, blockIdx, players.length);
      if (parsed) {
        players.push(parsed);
        warnings.push(...parsed.warnings);
      } else {
        skippedRows++;
      }
      currentRecord = {};
    };

    for (const block of rawBlocks) {
      const blockLines = block
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (const line of blockLines) {
        const match = line.match(/^([^:=]+)\s*[:=]\s*(.+)$/);
        if (!match) continue;
        const field = matchHeaderToField(match[1]);
        const value = match[2].trim();
        if (!field || !value) continue;
        if (field === 'name' && currentRecord.name) {
          flushCurrent();
        }
        currentRecord[field] = value;
      }
      flushCurrent();
      if (players.length >= MAX_IMPORT_ROWS) break;
    }

    if (players.length > 0) {
      return {players, skippedRows, warnings};
    }
  }

  if (delimitedCount >= 1) {
    const firstDelimited = lines.find((l) => /[\t|,]/.test(l)) || '';
    const delimiter = firstDelimited.includes('\t')
      ? '\t'
      : firstDelimited.includes('|')
        ? '|'
        : ',';
    const matrix = lines.map((line) => line.split(delimiter).map((c) => c.trim()));
    return parseMatrixToPlayers(matrix);
  }

  // Case 3: Plain list of player names (one per line)
  const matrix = [['Name'], ...lines.map((l) => [l.replace(/^\d+[.)]\s*/, '').trim()])];
  return parseMatrixToPlayers(matrix);
}

export async function parsePlayersFromFile(file: File): Promise<PlayerFileParseResult> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error('File is too large. Please upload an Excel or Word file under 10 MB.');
  }

  const lowerName = file.name.toLowerCase();
  const arrayBuffer = await file.arrayBuffer();

  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls') || lowerName.endsWith('.csv')) {
    const workbook = XLSX.read(arrayBuffer, {type: 'array'});
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('The uploaded spreadsheet does not contain any worksheets.');
    }
    const sheet = workbook.Sheets[firstSheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
    }) as string[][];

    const result = parseMatrixToPlayers(matrix);
    return {
      fileName: file.name,
      sourceType: lowerName.endsWith('.csv') ? 'csv' : 'excel',
      ...result,
    };
  }

  if (lowerName.endsWith('.docx')) {
    const htmlRes = await mammoth.convertToHtml({arrayBuffer});
    const doc = new DOMParser().parseFromString(htmlRes.value || '', 'text/html');
    const tables = Array.from(doc.querySelectorAll('table'));

    if (tables.length > 0) {
      const combinedPlayers: ParsedPlayerRow[] = [];
      const combinedWarnings: string[] = [];
      let totalSkipped = 0;

      for (const table of tables) {
        const rows = Array.from(table.querySelectorAll('tr')).map((tr) =>
          Array.from(tr.querySelectorAll('th, td')).map((cell) =>
            (cell.textContent || '').replace(/\s+/g, ' ').trim(),
          ),
        );
        const parsed = parseMatrixToPlayers(rows);
        for (const p of parsed.players) {
          if (combinedPlayers.length < MAX_IMPORT_ROWS) {
            combinedPlayers.push(p);
          }
        }
        totalSkipped += parsed.skippedRows;
        combinedWarnings.push(...parsed.warnings);
      }

      if (combinedPlayers.length > 0) {
        return {
          fileName: file.name,
          sourceType: 'word',
          players: combinedPlayers,
          skippedRows: totalSkipped,
          warnings: combinedWarnings,
        };
      }
    }

    const rawTextRes = await mammoth.extractRawText({arrayBuffer});
    const parsedText = parseUnstructuredTextToPlayers(rawTextRes.value || '');
    return {
      fileName: file.name,
      sourceType: 'word',
      ...parsedText,
    };
  }

  throw new Error(
    'Unsupported file format. Please upload an Excel (.xlsx, .xls), CSV (.csv), or Word (.docx) file.',
  );
}

export function toCreatePlayerInputs(
  tournamentId: string,
  rows: ParsedPlayerRow[],
): CreatePlayerInput[] {
  return rows.map((row) => ({
    tournamentId,
    name: row.name,
    ign: row.ign,
    role: row.role,
    tier: row.tier,
    division: row.division,
    rating: row.rating,
    basePrice: row.basePrice,
    avatarKey: row.avatarKey,
    photoUrl: row.photoUrl,
    playerEmail: row.playerEmail,
    whatsappNumber: row.whatsappNumber,
    statsSummary: row.statsSummary,
  }));
}

export function downloadPlayerImportTemplateXlsx(tournamentName?: string) {
  const sampleRows = [
    {
      'Player Name': 'Aarav Chatterjee',
      IGN: 'GZ_VORTEX',
      'Division (1-10)': 1,
      Role: 'Center Forward',
      Tier: 'Marquee',
      'Rating (0000)': '3185',
      'Base Price': 200,
      'WhatsApp Number': '+91 98765 43210',
      'Player Gmail': 'aarav.player@gmail.com',
      'Stats Summary': '84% Win Rate · Div 1 Top 50',
    },
    {
      'Player Name': 'Riya Deshmukh',
      IGN: 'NOVA_KAI',
      'Division (1-10)': 2,
      Role: 'Attacking Midfielder',
      Tier: 'Elite',
      'Rating (0000)': '3110',
      'Base Price': 100,
      'WhatsApp Number': '+91 98765 11122',
      'Player Gmail': '',
      'Stats Summary': '',
    },
    {
      'Player Name': 'Rohan Malhotra',
      IGN: 'BLITZ_RM',
      'Division (1-10)': 4,
      Role: 'Midfielder',
      Tier: 'Pro',
      'Rating (0000)': '2980',
      'Base Price': 50,
      'WhatsApp Number': '',
      'Player Gmail': '',
      'Stats Summary': 'Div 4+ auto base value 50 vc',
    },
    {
      'Player Name': 'Minimal Entry Example',
      IGN: '',
      'Division (1-10)': '',
      Role: '',
      Tier: '',
      'Rating (0000)': '',
      'Base Price': '',
      'WhatsApp Number': '',
      'Player Gmail': '',
      'Stats Summary': '',
    },
  ];

  const worksheet = XLSX.utils.json_to_sheet(sampleRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Players');
  const slug = (tournamentName || 'genz-tournament')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  XLSX.writeFile(workbook, `genz-player-import-template-${slug || 'auction'}.xlsx`);
}
