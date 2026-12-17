/**
 * Security Rule Test Matrix — GENERATION Z ESPORTS AUCTION
 * Documents the 12 adversarial "Dirty Dozen" assertions verified against firestore.rules.
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  rationale: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Unverified Admin Email Spoof',
    path: '/tournaments/tourney_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'isAdmin() requires request.auth.token.email_verified == true.',
  },
  {
    id: 'DD-02',
    name: 'Self-Assigned Super Admin Escalation',
    path: '/admins/attacker_uid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'Only existing verified admins may create /admins/{uid} documents.',
  },
  {
    id: 'DD-03',
    name: 'Shadow Field Injection on Tournament',
    path: '/tournaments/tourney_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'isValidTournament enforces data.keys().hasOnly([...]) rejecting ghost fields.',
  },
  {
    id: 'DD-04',
    name: 'Invalid Bid Increment (+75)',
    path: '/tournaments/tourney_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Captain live bid rule only permits +50 or +100 increments (or base opening bid).',
  },
  {
    id: 'DD-05',
    name: 'Cross-Team Bid Hijack',
    path: '/tournaments/tourney_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'isCaptainOfTeam verifies caller UID/email matches teamSecrets/{activeBidderTeamId}.',
  },
  {
    id: 'DD-06',
    name: 'Over-Budget Bid Attempt',
    path: '/tournaments/tourney_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Rule checks teams/{teamId}.data.budgetRemaining >= incoming().activeBidAmount.',
  },
  {
    id: 'DD-07',
    name: 'Roster Limit Overflow Bid',
    path: '/tournaments/tourney_1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Rule checks teams/{teamId}.data.rosterCount < existing().rosterLimit.',
  },
  {
    id: 'DD-08',
    name: 'Cross-Team Secret Vault PII Read',
    path: '/tournaments/tourney_1/teamSecrets/team_b',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    rationale: 'teamSecrets isolates captainEmail, passwordHash, and encryptedVaultCiphertext.',
  },
  {
    id: 'DD-09',
    name: 'Password Hash Tampering by Captain',
    path: '/tournaments/tourney_1/teamSecrets/team_a',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Captain update allowlist excludes passwordHash, passwordSalt, and captainEmail.',
  },
  {
    id: 'DD-10',
    name: 'Document ID Poisoning Attack',
    path: '/tournaments/invalid$id!../etc',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'isValidId enforces ^[a-zA-Z0-9_\\-]+$ and length <= 128.',
  },
  {
    id: 'DD-11',
    name: 'Client Timestamp Forgery',
    path: '/tournaments/tourney_1/bids/bid_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'isValidBid mandates createdAt == request.time.',
  },
  {
    id: 'DD-12',
    name: 'Terminal Completed Tournament Bid Bypass',
    path: '/tournaments/tourney_completed',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    rationale: 'Captain bid action gate requires existing().status == "live".',
  },
  {
    id: 'DD-13',
    name: 'Non-Primary-Super-Admin Recycle Bin Read/Delete',
    path: '/recycleBin/bin_1',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    rationale: 'Recycle Bin get, list, and delete are strictly restricted to isPrimarySuperAdmin().',
  },
  {
    id: 'DD-14',
    name: 'Recycle Bin Expiry & UID Forgery',
    path: '/recycleBin/bin_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    rationale: 'isValidRecycleBinItem enforces deletedByUid == request.auth.uid, deletedAt == request.time, and 10-day expiresAtMs cap.',
  },
];

