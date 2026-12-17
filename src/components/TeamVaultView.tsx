import React, {useEffect, useMemo, useState} from 'react';
import {
  Check,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Unlock,
  UserX,
  X,
} from 'lucide-react';
import {createDefaultVault, decryptTeamVault} from '../lib/crypto';
import {formatRating, getPlayerMonogram, hasPlayerRating} from '../lib/media';
import {
  removePlayerFromRosterToUnsold,
  resetTeamRoster,
  saveEncryptedTeamVault,
  updatePlayerPurse,
} from '../services/auctionService';
import {TeamPhotoStudioCard} from './TeamPhotoStudioCard';
import type {
  DecryptedTeamVault,
  Player,
  Team,
  TeamSecret,
  Tournament,
  UnlockedCaptainSession,
} from '../types/auction';

interface TeamVaultViewProps {
  tournament: Tournament | null;
  teams: Team[];
  players: Player[];
  isAdmin?: boolean;
  unlockedCaptain: UnlockedCaptainSession | null;
  unlockedSecret: TeamSecret | null;
  onOpenCaptainAuth: () => void;
  onLockVault: () => void;
}

export const TeamVaultView: React.FC<TeamVaultViewProps> = ({
  tournament,
  teams,
  players,
  isAdmin = false,
  unlockedCaptain,
  unlockedSecret,
  onOpenCaptainAuth,
  onLockVault,
}) => {
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [vaultData, setVaultData] = useState<DecryptedTeamVault | null>(null);
  const [decryptError, setDecryptError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  // Super Admin Roster & Purse Management State
  const [rosterBusy, setRosterBusy] = useState(false);
  const [rosterNotice, setRosterNotice] = useState<{type: 'ok' | 'err'; text: string} | null>(null);
  const [editingPursePlayerId, setEditingPursePlayerId] = useState('');
  const [editingPurseValue, setEditingPurseValue] = useState('');
  const [confirmResetRoster, setConfirmResetRoster] = useState(false);
  const [confirmRemovePlayerId, setConfirmRemovePlayerId] = useState('');

  // New confidential contract entry
  const [newContractPlayer, setNewContractPlayer] = useState('');
  const [newContractTag, setNewContractTag] = useState('');
  const [newContractVal, setNewContractVal] = useState(250);

  useEffect(() => {
    setConfirmResetRoster(false);
    setConfirmRemovePlayerId('');
    setEditingPursePlayerId('');
    setRosterNotice(null);
  }, [selectedTeamId, tournament?.id]);

  useEffect(() => {
    if (unlockedCaptain && unlockedCaptain.tournamentId === tournament?.id) {
      setSelectedTeamId(unlockedCaptain.teamId);
    } else if (teams.length > 0 && !teams.some((t) => t.id === selectedTeamId)) {
      setSelectedTeamId(teams[0].id);
    }
  }, [teams, selectedTeamId, unlockedCaptain, tournament?.id]);

  const isViewingUnlockedTeam = Boolean(
    unlockedCaptain &&
      unlockedSecret &&
      tournament &&
      unlockedCaptain.tournamentId === tournament.id &&
      unlockedCaptain.teamId === selectedTeamId,
  );

  // Decrypt AES-256-GCM ciphertext strictly in memory when verified
  useEffect(() => {
    if (!isViewingUnlockedTeam || !unlockedCaptain || !unlockedSecret) {
      setVaultData(null);
      setDecryptError('');
      return;
    }

    let active = true;
    decryptTeamVault(
      unlockedSecret.encryptedVaultCiphertext,
      unlockedSecret.encryptedVaultIv,
      unlockedCaptain.passphraseInMemory,
      unlockedSecret.passwordSalt,
      unlockedSecret.passwordIterations,
    )
      .then((decrypted) => {
        if (!active) return;
        setVaultData(decrypted);
        setDecryptError('');
      })
      .catch(() => {
        if (!active) return;
        setVaultData(createDefaultVault());
        setDecryptError(
          'Previous ciphertext could not be decrypted with the current key; initialized a fresh vault draft.',
        );
      });

    return () => {
      active = false;
    };
  }, [isViewingUnlockedTeam, unlockedCaptain, unlockedSecret]);

  const selectedTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId) || null,
    [teams, selectedTeamId],
  );

  const teamRoster = useMemo(
    () => players.filter((p) => p.status === 'sold' && p.soldToTeamId === selectedTeamId),
    [players, selectedTeamId],
  );

  const handleSaveVault = async () => {
    if (!tournament || !unlockedCaptain || !unlockedSecret || !vaultData) return;
    setSaving(true);
    setSaveMessage('');
    try {
      await saveEncryptedTeamVault(
        tournament.id,
        unlockedCaptain.teamId,
        vaultData,
        unlockedCaptain.passphraseInMemory,
        unlockedSecret,
      );
      setSaveMessage('Team vault re-encrypted with fresh AES-256-GCM IV and saved to Firestore.');
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Failed to save encrypted vault.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddContractNote = () => {
    if (!vaultData || !newContractPlayer.trim()) return;
    setVaultData({
      ...vaultData,
      confidentialContracts: [
        ...vaultData.confidentialContracts,
        {
          playerName: newContractPlayer.trim().slice(0, 60),
          privateTag: newContractTag.trim().slice(0, 60) || 'Priority Target',
          valuation: Math.max(50, Math.round(newContractVal)),
        },
      ],
    });
    setNewContractPlayer('');
    setNewContractTag('');
  };

  if (!tournament) {
    return (
      <div className="rounded-xl bg-[#121216] border border-zinc-800 p-10 text-center text-sm text-zinc-400">
        Select a tournament to inspect team rosters and encrypted vaults.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl lg:text-3xl font-bold tracking-wide text-white">
            Team Rosters &amp; Encrypted Data Vault
          </h1>
          <p className="text-xs text-zinc-400">
            Zero-plaintext PBKDF2-SHA256 captain credentials with client-side AES-256-GCM team data
            encryption
          </p>
        </div>

        <div className="flex items-center gap-3">
          {unlockedCaptain && unlockedCaptain.tournamentId === tournament.id ? (
            <button
              type="button"
              onClick={onLockVault}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5 text-[#E11D2E]" />
              Lock Captain Vault
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCaptainAuth}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Captain Login (Gmail + Password + Email OTP)
            </button>
          )}
        </div>
      </div>

      {/* Team Selector Strip */}
      {teams.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {teams.map((t) => {
            const active = t.id === selectedTeamId;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTeamId(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#E11D2E] border-[#E11D2E] text-white'
                    : 'bg-[#121216] border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-700'
                }`}
              >
                {t.logoUrl && (
                  <img
                    src={t.logoUrl}
                    alt={t.name}
                    referrerPolicy="no-referrer"
                    className="w-4 h-4 rounded-sm object-cover shrink-0"
                  />
                )}
                <span>
                  {t.name} ({t.rosterCount}/{tournament.rosterLimit})
                </span>
              </button>
            );
          })}
        </div>
      )}

      {selectedTeam ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 6 Columns: Acquired Squad Roster & Purse Breakdown */}
          <div className="lg:col-span-6 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-4">
              <div className="flex items-center gap-3">
                {selectedTeam.logoUrl ? (
                  <img
                    src={selectedTeam.logoUrl}
                    alt={selectedTeam.name}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-lg object-cover border-2 shrink-0 bg-[#09090B]"
                    style={{borderColor: selectedTeam.accentColor}}
                  />
                ) : (
                  <span
                    className="w-2.5 h-10 rounded-sm shrink-0"
                    style={{backgroundColor: selectedTeam.accentColor}}
                  />
                )}
                <div className="min-w-0">
                  <h2 className="font-display text-xl font-bold text-white break-words">
                    {selectedTeam.name}{' '}
                    <span className="font-mono text-xs text-zinc-400">
                      ({selectedTeam.shortCode})
                    </span>
                  </h2>
                  <p className="text-xs text-zinc-400 flex items-center gap-1.5 mt-0.5 flex-wrap">
                    {selectedTeam.captainPhotoUrl && (
                      <img
                        src={selectedTeam.captainPhotoUrl}
                        alt={selectedTeam.captainName}
                        referrerPolicy="no-referrer"
                        className="w-4 h-4 rounded-full object-cover border border-zinc-600 shrink-0"
                      />
                    )}
                    <span className="break-words">
                      Captain:{' '}
                      <span className="text-zinc-200 font-medium">{selectedTeam.captainName}</span>
                    </span>
                  </p>
                </div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-xs text-zinc-400">Purse Remaining</div>
                <div className="text-lg font-bold text-white">
                  {selectedTeam.budgetRemaining.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs bg-[#09090B] border border-zinc-800/80 rounded-lg p-3.5 font-mono tabular-nums">
              <div>
                <div className="text-zinc-500">Total Purse</div>
                <div className="text-sm font-semibold text-white">
                  {selectedTeam.budgetTotal.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-zinc-500">Spent</div>
                <div className="text-sm font-semibold text-zinc-300">
                  {selectedTeam.budgetSpent.toLocaleString()}
                </div>
              </div>
              <div className="text-right">
                <div className="text-zinc-500">Roster Slots</div>
                <div className="text-sm font-semibold text-emerald-400">
                  {selectedTeam.rosterCount} / {tournament.rosterLimit}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-zinc-400">
                  Acquired Players ({teamRoster.length})
                </h3>
                {isAdmin && (teamRoster.length > 0 || selectedTeam.budgetSpent > 0) && (
                  confirmResetRoster ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={rosterBusy}
                        onClick={async () => {
                          setRosterBusy(true);
                          setRosterNotice(null);
                          try {
                            const res = await resetTeamRoster(tournament.id, selectedTeam.id);
                            setConfirmResetRoster(false);
                            setRosterNotice({
                              type: 'ok',
                              text: `Reset ${res.teamName} roster: ${res.releasedCount} player(s) returned to Unsold & ${res.refundedAmount.toLocaleString()} vc refunded.`,
                            });
                          } catch (err) {
                            setRosterNotice({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Could not reset roster.',
                            });
                          } finally {
                            setRosterBusy(false);
                          }
                        }}
                        className="px-2.5 py-1 text-[11px] font-semibold bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white rounded"
                      >
                        {rosterBusy ? 'Resetting...' : 'Confirm Reset → Unsold'}
                      </button>
                      <button
                        type="button"
                        disabled={rosterBusy}
                        onClick={() => setConfirmResetRoster(false)}
                        className="px-2 py-1 text-[11px] bg-zinc-800 text-zinc-300 rounded"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={rosterBusy}
                      onClick={() => setConfirmResetRoster(true)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-amber-950/60 hover:bg-amber-900/70 border border-amber-700/60 text-amber-200 rounded transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset Roster (Unsold &amp; Refund)
                    </button>
                  )
                )}
              </div>

              {rosterNotice && (
                <div
                  className={`rounded-lg px-3 py-2 text-xs border ${
                    rosterNotice.type === 'ok'
                      ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
                      : 'bg-red-950/50 border-red-800/60 text-red-200'
                  }`}
                >
                  {rosterNotice.text}
                </div>
              )}

              {teamRoster.length === 0 ? (
                <div className="py-10 text-center text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-lg">
                  No players drafted by {selectedTeam.name} yet.
                </div>
              ) : (
                <div className="divide-y divide-zinc-800/70">
                  {teamRoster.map((p) => {
                    const details = [
                      p.ign?.trim() || '',
                      p.role?.trim() || '',
                      hasPlayerRating(p.rating) ? `Rating ${formatRating(p.rating)}` : '',
                    ].filter(Boolean);
                    const isEditingPurse = isAdmin && editingPursePlayerId === p.id;
                    const isConfirmingRemove = isAdmin && confirmRemovePlayerId === p.id;
                    return (
                      <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {p.photoUrl ? (
                            <img
                              src={p.photoUrl}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-lg object-cover border border-zinc-700 shrink-0 bg-zinc-900"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg border border-zinc-800 bg-zinc-900 flex items-center justify-center font-mono text-[11px] font-bold text-[#E11D2E] shrink-0">
                              {getPlayerMonogram(p.name, p.ign, 2)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">{p.name}</div>
                            {details.length > 0 && (
                              <div className="text-xs text-zinc-400 font-mono truncate">
                                {details.join(' · ')}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 ml-auto">
                          {isEditingPurse ? (
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={10000000}
                                step={50}
                                value={editingPurseValue}
                                onChange={(e) => setEditingPurseValue(e.target.value)}
                                className="w-24 px-2 py-1 bg-[#09090B] border border-[#E11D2E] rounded font-mono text-xs text-white text-right tabular-nums outline-none"
                                aria-label={`New purse for ${p.name}`}
                              />
                              <button
                                type="button"
                                disabled={rosterBusy}
                                onClick={async () => {
                                  const nextVal = Math.max(0, Math.round(Number(editingPurseValue) || 0));
                                  setRosterBusy(true);
                                  setRosterNotice(null);
                                  try {
                                    const res = await updatePlayerPurse(tournament.id, p.id, nextVal);
                                    setEditingPursePlayerId('');
                                    setRosterNotice({
                                      type: 'ok',
                                      text: `Updated ${res.playerName} purse from ${res.oldPurse.toLocaleString()} vc to ${res.newPurse.toLocaleString()} vc (${res.teamName} purse synced).`,
                                    });
                                  } catch (err) {
                                    setRosterNotice({
                                      type: 'err',
                                      text: err instanceof Error ? err.message : 'Could not update player purse.',
                                    });
                                  } finally {
                                    setRosterBusy(false);
                                  }
                                }}
                                className="p-1 text-emerald-400 hover:text-emerald-300"
                                title="Save purse"
                                aria-label="Save player purse"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPursePlayerId('')}
                                className="p-1 text-zinc-500 hover:text-zinc-300"
                                aria-label="Cancel purse edit"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <div className="text-right font-mono tabular-nums">
                                <div className="text-sm font-bold text-emerald-400">
                                  {p.soldPrice.toLocaleString()} vc
                                </div>
                                {p.basePrice > 0 && (
                                  <div className="text-[11px] text-zinc-500">Base {p.basePrice}</div>
                                )}
                              </div>
                              {isAdmin && (
                                <>
                                  <button
                                    type="button"
                                    disabled={rosterBusy}
                                    onClick={() => {
                                      setEditingPursePlayerId(p.id);
                                      setEditingPurseValue(String(p.soldPrice ?? 0));
                                    }}
                                    title={`Modify purse for ${p.name}`}
                                    aria-label={`Modify purse for ${p.name}`}
                                    className="p-1.5 text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded"
                                  >
                                    <Pencil className="w-3.5 h-3.5 text-sky-400" />
                                  </button>
                                  {isConfirmingRemove ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={rosterBusy}
                                        onClick={async () => {
                                          setRosterBusy(true);
                                          setRosterNotice(null);
                                          try {
                                            const res = await removePlayerFromRosterToUnsold(
                                              tournament.id,
                                              p.id,
                                            );
                                            setConfirmRemovePlayerId('');
                                            setRosterNotice({
                                              type: 'ok',
                                              text: `Removed ${res.playerName} back to Unsold & refunded ${res.refundedAmount.toLocaleString()} vc to ${res.teamName}.`,
                                            });
                                          } catch (err) {
                                            setRosterNotice({
                                              type: 'err',
                                              text:
                                                err instanceof Error
                                                  ? err.message
                                                  : 'Could not remove player from roster.',
                                            });
                                          } finally {
                                            setRosterBusy(false);
                                          }
                                        }}
                                        className="px-2 py-1 text-[11px] font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded"
                                      >
                                        Unsold
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmRemovePlayerId('')}
                                        className="px-1.5 py-1 text-[11px] bg-zinc-800 text-zinc-300 rounded"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={rosterBusy}
                                      onClick={() => setConfirmRemovePlayerId(p.id)}
                                      title={`Remove ${p.name} from roster (back to Unsold & refund ${p.soldPrice.toLocaleString()} vc)`}
                                      aria-label={`Remove ${p.name} from roster`}
                                      className="p-1.5 text-zinc-400 hover:text-amber-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded"
                                    >
                                      <UserX className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right 6 Columns: AES-256-GCM Encrypted Team Data Vault */}
          <div className="lg:col-span-6 bg-[#121216] border border-zinc-800 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
              <div className="flex items-center gap-2.5">
                {isViewingUnlockedTeam ? (
                  <Unlock className="w-5 h-5 text-emerald-400" />
                ) : (
                  <Lock className="w-5 h-5 text-[#E11D2E]" />
                )}
                <div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    Encrypted Team Player Data Vault
                  </h2>
                  <p className="text-xs text-zinc-400">
                    AES-256-GCM ciphertext · PBKDF2-SHA256 key derivation
                  </p>
                </div>
              </div>
              {isViewingUnlockedTeam && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                  <ShieldCheck className="w-4 h-4" />
                  Decrypted In Memory
                </span>
              )}
            </div>

            {!isViewingUnlockedTeam || !vaultData ? (
              <div className="py-10 px-4 text-center space-y-4 bg-[#09090B] border border-zinc-800 rounded-lg">
                <Lock className="w-8 h-8 text-zinc-500 mx-auto" />
                <div className="space-y-1.5">
                  <h3 className="text-sm font-semibold text-white">
                    Vault Locked for {selectedTeam.name}
                  </h3>
                  <p className="text-xs text-zinc-400 max-w-sm mx-auto leading-relaxed">
                    Private scouting notes, target valuations, and confidential team player data are
                    encrypted with AES-256-GCM. Only {selectedTeam.captainName} can decrypt this
                    vault after Gmail sign-in, Super Admin password verification, and 6-digit Email
                    OTP confirmation.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenCaptainAuth}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#E11D2E] hover:bg-[#c81827] text-white text-xs font-semibold rounded-lg transition-colors"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Unlock with Password + Email OTP
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {decryptError && (
                  <div className="rounded-lg bg-amber-950/40 border border-amber-800/60 px-3.5 py-2 text-xs text-amber-200">
                    {decryptError}
                  </div>
                )}
                {saveMessage && (
                  <div className="rounded-lg bg-emerald-950/40 border border-emerald-800/60 px-3.5 py-2 text-xs text-emerald-200">
                    {saveMessage}
                  </div>
                )}

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">
                    Confidential Scouting &amp; Auction Strategy Notes
                  </label>
                  <textarea
                    rows={3}
                    value={vaultData.scoutingNotes}
                    onChange={(e) => setVaultData({...vaultData, scoutingNotes: e.target.value})}
                    className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Priority Target Players
                    </label>
                    <input
                      type="text"
                      value={vaultData.targetPlayers}
                      onChange={(e) => setVaultData({...vaultData, targetPlayers: e.target.value})}
                      placeholder="GZ_VORTEX, NOVA_KAI..."
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1">
                      Internal Max Bid Cap Rule
                    </label>
                    <input
                      type="text"
                      value={vaultData.maxBidCapNote}
                      onChange={(e) => setVaultData({...vaultData, maxBidCapNote: e.target.value})}
                      className="w-full px-3 py-2 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white outline-none"
                    />
                  </div>
                </div>

                {/* Confidential Player Valuation Table */}
                <div className="space-y-2 pt-2 border-t border-zinc-800/80">
                  <div className="text-xs font-medium text-zinc-300">
                    Encrypted Player Valuations &amp; Private Tags
                  </div>
                  <div className="grid grid-cols-12 gap-2">
                    <input
                      type="text"
                      value={newContractPlayer}
                      onChange={(e) => setNewContractPlayer(e.target.value)}
                      placeholder="Player / IGN"
                      className="col-span-5 px-2.5 py-1.5 bg-[#09090B] border border-zinc-800 rounded text-xs text-white outline-none"
                    />
                    <input
                      type="text"
                      value={newContractTag}
                      onChange={(e) => setNewContractTag(e.target.value)}
                      placeholder="Private note"
                      className="col-span-4 px-2.5 py-1.5 bg-[#09090B] border border-zinc-800 rounded text-xs text-white outline-none"
                    />
                    <input
                      type="number"
                      step={50}
                      min={50}
                      value={newContractVal}
                      onChange={(e) => setNewContractVal(Number(e.target.value))}
                      className="col-span-2 px-2 py-1.5 bg-[#09090B] border border-zinc-800 rounded text-xs font-mono text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddContractNote}
                      aria-label="Add confidential valuation"
                      className="col-span-1 flex items-center justify-center bg-zinc-800 hover:bg-zinc-700 text-white rounded"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {vaultData.confidentialContracts.length > 0 && (
                    <div className="divide-y divide-zinc-800/70 text-xs pt-1">
                      {vaultData.confidentialContracts.map((item, idx) => (
                        <div
                          key={`${item.playerName}-${idx}`}
                          className="py-2 flex items-center justify-between gap-2"
                        >
                          <div>
                            <span className="font-semibold text-white">{item.playerName}</span>{' '}
                            <span className="text-zinc-400">· {item.privateTag}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-zinc-200 tabular-nums">
                              Cap {item.valuation}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setVaultData({
                                  ...vaultData,
                                  confidentialContracts: vaultData.confidentialContracts.filter(
                                    (_, i) => i !== idx,
                                  ),
                                })
                              }
                              className="text-zinc-500 hover:text-red-400"
                              aria-label="Remove entry"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <span className="text-[11px] font-mono text-zinc-500">
                    Last encrypted: {new Date(vaultData.lastEncryptedAt).toLocaleTimeString()}
                  </span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveVault()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? 'Encrypting...' : 'Encrypt & Save Vault'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

          {/* Official Team Photo & Lineup Poster for Selected Team */}
          <TeamPhotoStudioCard
            tournament={tournament}
            team={selectedTeam}
            roster={teamRoster}
          />
        </div>
      ) : (
        <div className="rounded-xl bg-[#121216] border border-zinc-800 py-12 text-center text-sm text-zinc-500">
          No teams added to this tournament yet.
        </div>
      )}
    </div>
  );
};
