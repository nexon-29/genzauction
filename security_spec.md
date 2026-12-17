# Security Specification — GENERATION Z ESPORTS AUCTION

## 1. Data Invariants
1. **Super Admin Authority**: Only verified Super Admins (`rahulbiswas0986@gmail.com` or `admins/{uid}`) may create/delete tournaments, create/delete teams, add/modify players, finalize sold/unsold picks, or update league points tables.
2. **Strict +50 / +100 Bid Increment Invariant**: During live bidding, a Captain may ONLY update the tournament's active bid by `+50` or `+100` (or place the opening bid at base price when `activeBidderTeamId == ''`), strictly for their own verified team, within `budgetRemaining`, and strictly below `rosterLimit`.
3. **PII & Password Isolation (Split Collection)**: `teams/{teamId}` stores zero emails, password hashes, or private notes. Captain Gmail addresses, PBKDF2-SHA256 password hashes, and AES-256-GCM encrypted team data vaults live exclusively in `teamSecrets/{teamId}`, readable only by Super Admin or the verified matching Captain.
4. **Master Gate Relational Sync**: Every subcollection (`teams`, `teamSecrets`, `players`, `bids`, `draftHistory`) validates parent `tournaments/{tournamentId}` existence via `exists()` and enforces `data.tournamentId == tournamentId`.
5. **Immutable Audit Fields & Server Timestamps**: `createdAt` must equal `request.time` on creation and remain immutable; `updatedAt` must equal `request.time` on updates; `createdBy` and `tournamentId` are immutable.
6. **Terminal State Locking**: Once a tournament reaches `status == 'completed'`, non-admin bids and state mutations are strictly blocked.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unverified Admin Email Spoof**: Request with `email: 'rahulbiswas0986@gmail.com'` and `email_verified: false` attempts to create a tournament.
2. **Self-Assigned Super Admin Escalation**: Standard authenticated user attempts to write `/admins/{uid}` with `role: 'super_admin'`.
3. **Shadow Field Injection on Tournament Create**: Super Admin or Captain includes unknown ghost field `isVerified: true` on tournament create.
4. **Invalid Bid Increment (+75 / +500)**: Captain attempts to update tournament `activeBidAmount` by `+75` instead of `+50` or `+100`.
5. **Cross-Team Bid Hijack**: Captain A attempts to place a bid using Captain B's `activeBidderTeamId`.
6. **Over-Budget Bid Attempt**: Captain places a `+100` bid exceeding their team's `budgetRemaining`.
7. **Roster Limit Overflow Bid**: Captain whose `rosterCount >= rosterLimit` attempts to place a bid.
8. **Cross-Team Secret Vault Read (PII Leak)**: Captain A attempts `get` or `list` on Captain B's `teamSecrets/{teamB}` document.
9. **Password Hash Tampering by Captain**: Captain attempts to overwrite `passwordHash` or `captainEmail` inside `teamSecrets/{teamId}` instead of only updating `encryptedVaultCiphertext`, `encryptedVaultIv`, `captainUid`, `otpVerifiedAt`, `updatedAt`.
10. **ID Poisoning Attack**: Attacker attempts to create a document with a 500-character or invalid-symbol `tournamentId` (`../etc/passwd`).
11. **Client Timestamp Forgery**: Client submits backdated `createdAt` not equal to `request.time`.
12. **Terminal Tournament Bid Bypass**: Captain attempts to bid on a tournament whose `status` is `'completed'`.
13. **Delegated Admin / Non-Owner Recycle Bin Access**: A delegated Co-Admin or Captain attempts `get`, `list`, or `delete` on `/recycleBin/{binId}` (strictly restricted to `isPrimarySuperAdmin()`).
14. **Recycle Bin Retention Window Tampering**: Caller attempts to create a `/recycleBin/{binId}` document with `expiresAtMs` exceeding the 10-day (`864000000` ms) policy or `deletedByUid != request.auth.uid`.

