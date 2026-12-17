import React, {useEffect, useState} from 'react';
import {Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck, X} from 'lucide-react';
import {verifyTeamPassword} from '../lib/crypto';
import {linkCaptainAfterOtp, lookupCaptainTeamSecrets} from '../services/auctionService';
import type {Team, TeamSecret, Tournament, UnlockedCaptainSession} from '../types/auction';

interface CaptainAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail: string;
  tournament: Tournament | null;
  teams: Team[];
  onUnlocked: (session: UnlockedCaptainSession, secret: TeamSecret) => void;
}

type Step = 'select-team' | 'password' | 'otp';

export const CaptainAuthModal: React.FC<CaptainAuthModalProps> = ({
  isOpen,
  onClose,
  userEmail,
  tournament,
  teams,
  onUnlocked,
}) => {
  const [step, setStep] = useState<Step>('select-team');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [matchedSecrets, setMatchedSecrets] = useState<TeamSecret[]>([]);
  const [selectedSecret, setSelectedSecret] = useState<TeamSecret | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [otpMaskedEmail, setOtpMaskedEmail] = useState('');
  const [otpDeliveryMode, setOtpDeliveryMode] = useState<'email' | 'preview' | null>(null);
  const [previewOtpCode, setPreviewOtpCode] = useState('');
  const [previewNotice, setPreviewNotice] = useState('');

  useEffect(() => {
    if (!isOpen || !tournament || !userEmail) return;
    setError('');
    setStep('select-team');
    setPasswordInput('');
    setShowPassword(false);
    setOtpInput('');
    setPreviewOtpCode('');
    setPreviewNotice('');
    setOtpDeliveryMode(null);

    let active = true;
    setLoading(true);
    lookupCaptainTeamSecrets(tournament.id, userEmail)
      .then((secrets) => {
        if (!active) return;
        setMatchedSecrets(secrets);
        if (secrets.length === 1) {
          setSelectedSecret(secrets[0]);
          setStep('password');
        } else {
          setSelectedSecret(null);
          setStep('select-team');
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load assigned team credentials.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, tournament, userEmail]);

  if (!isOpen || !tournament) return null;

  const selectedTeam = selectedSecret
    ? teams.find((t) => t.id === selectedSecret.teamId) || null
    : null;

  const handleVerifyPasswordAndSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSecret || !selectedTeam) return;
    if (selectedSecret.passwordLocked) {
      setError('This team password is locked by the Super Admin. Ask the Super Admin to unlock access.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const valid = await verifyTeamPassword(
        passwordInput.trim(),
        selectedSecret.passwordHash,
        selectedSecret.passwordSalt,
        selectedSecret.passwordIterations,
      );
      if (!valid) {
        setError('Incorrect Super Admin password. Check the password issued by Super Admin.');
        return;
      }

      const resp = await fetch('/api/otp/send', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          email: userEmail,
          teamId: selectedTeam.id,
          tournamentId: tournament.id,
          teamName: selectedTeam.name,
          captainName: selectedTeam.captainName,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        deliveryMode?: 'email' | 'preview';
        maskedEmail?: string;
        previewOtp?: string;
        notice?: string;
      };
      if (!resp.ok || !data.ok) {
        setError(data.error || 'Failed to send Email OTP.');
        return;
      }

      setOtpDeliveryMode(data.deliveryMode || 'preview');
      setOtpMaskedEmail(data.maskedEmail || userEmail);
      setPreviewOtpCode(data.previewOtp || '');
      setPreviewNotice(data.notice || '');
      setStep('otp');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification error occurred.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSecret || !selectedTeam) return;
    setError('');
    setLoading(true);
    try {
      const resp = await fetch('/api/otp/verify', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          email: userEmail,
          teamId: selectedTeam.id,
          tournamentId: tournament.id,
          otp: otpInput.trim(),
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        verified?: boolean;
        verifiedAt?: number;
        sessionProof?: string;
        error?: string;
      };
      if (!resp.ok || !data.verified || !data.verifiedAt || !data.sessionProof) {
        setError(data.error || 'Invalid Email OTP code.');
        return;
      }

      await linkCaptainAfterOtp(tournament.id, selectedTeam.id, data.verifiedAt);

      onUnlocked(
        {
          tournamentId: tournament.id,
          teamId: selectedTeam.id,
          captainEmail: userEmail.toLowerCase(),
          teamName: selectedTeam.name,
          captainName: selectedTeam.captainName,
          verifiedAt: data.verifiedAt,
          sessionProof: data.sessionProof,
          passphraseInMemory: passwordInput.trim(),
          passwordHashSnapshot: selectedSecret.passwordHash,
          passwordUpdatedAt: selectedSecret.passwordUpdatedAt || 0,
        },
        selectedSecret,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!selectedTeam) return;
    setError('');
    setLoading(true);
    try {
      const resp = await fetch('/api/otp/send', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          email: userEmail,
          teamId: selectedTeam.id,
          tournamentId: tournament.id,
          teamName: selectedTeam.name,
          captainName: selectedTeam.captainName,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        deliveryMode?: 'email' | 'preview';
        previewOtp?: string;
        notice?: string;
      };
      if (!resp.ok || !data.ok) {
        setError(data.error || 'Could not resend OTP.');
        return;
      }
      setOtpDeliveryMode(data.deliveryMode || 'preview');
      setPreviewOtpCode(data.previewOtp || '');
      setPreviewNotice(data.notice || '');
    } catch {
      setError('Unable to reach OTP service.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="captain-auth-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[#121216] border border-zinc-800 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#E11D2E]" />
            <h2
              id="captain-auth-title"
              className="font-display text-lg font-semibold tracking-wide text-white"
            >
              Captain Desk Verification
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-white rounded-md"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* 3-Step progress line */}
          <div className="flex items-center justify-between text-xs text-zinc-400 border-b border-zinc-800/80 pb-3">
            <span className="text-emerald-400 font-medium">1. Gmail Signed In</span>
            <span aria-hidden="true">/</span>
            <span className={step === 'password' || step === 'otp' ? 'text-white font-medium' : ''}>
              2. Admin Password
            </span>
            <span aria-hidden="true">/</span>
            <span className={step === 'otp' ? 'text-[#E11D2E] font-medium' : ''}>
              3. Email OTP
            </span>
          </div>

          <div className="text-xs text-zinc-400 flex items-center justify-between bg-[#09090B] border border-zinc-800/80 rounded-lg px-3.5 py-2.5">
            <span>Authenticated Gmail</span>
            <span className="font-mono text-zinc-200 truncate max-w-[220px]">{userEmail}</span>
          </div>

          {error && (
            <div className="rounded-lg bg-red-950/50 border border-red-900/70 px-3.5 py-2.5 text-xs text-red-200">
              {error}
            </div>
          )}

          {loading && step === 'select-team' && (
            <div className="py-6 text-center text-sm text-zinc-400">
              Checking assigned captain seats in {tournament.name}...
            </div>
          )}

          {!loading && step === 'select-team' && matchedSecrets.length === 0 && (
            <div className="space-y-3 py-2">
              <p className="text-sm text-zinc-300">
                No captain team seat is currently assigned to{' '}
                <span className="font-mono text-white">{userEmail}</span> in{' '}
                <span className="text-white font-medium">{tournament.name}</span>.
              </p>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Ask the Super Admin to assign your Gmail address to a team under Super Admin
                Dashboard and share your generated password.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 text-sm font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors"
              >
                Close
              </button>
            </div>
          )}

          {!loading && step === 'select-team' && matchedSecrets.length > 1 && (
            <div className="space-y-3">
              <p className="text-sm text-zinc-300">Select the team desk to unlock:</p>
              <div className="space-y-2">
                {matchedSecrets.map((sec) => {
                  const tm = teams.find((t) => t.id === sec.teamId);
                  if (!tm) return null;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => {
                        setSelectedSecret(sec);
                        setStep('password');
                      }}
                      className="w-full flex items-center justify-between px-4 py-3 rounded-lg bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 transition-colors text-left"
                    >
                      <div>
                        <div className="text-sm font-semibold text-white">{tm.name}</div>
                        <div className="text-xs text-zinc-400">
                          Captain: {tm.captainName} · Budget: {tm.budgetRemaining.toLocaleString()}
                        </div>
                      </div>
                      <span className="font-mono text-xs text-[#E11D2E] font-semibold">
                        {tm.shortCode}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 'password' && selectedTeam && (
            <form onSubmit={handleVerifyPasswordAndSendOtp} className="space-y-4">
              <input
                type="email"
                name="username"
                autoComplete="username"
                value={userEmail}
                readOnly
                tabIndex={-1}
                aria-hidden="true"
                className="sr-only"
              />
              <div className="space-y-1">
                <div className="text-xs text-zinc-400">Assigned Team</div>
                <div className="text-base font-semibold text-white break-words">
                  {selectedTeam.name}{' '}
                  <span className="font-mono text-xs text-zinc-400">({selectedTeam.shortCode})</span>
                </div>
                <div className="text-xs text-zinc-400 flex items-center gap-1.5">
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
                </div>
              </div>

              {selectedSecret?.passwordLocked && (
                <div className="rounded-lg bg-red-950/60 border border-red-800 px-3.5 py-2.5 text-xs text-red-200 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-red-400 shrink-0" />
                  <span>
                    Password access is currently locked by the Super Admin. Contact the Super Admin
                    to unlock this Captain Desk.
                  </span>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="captain-admin-password"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Super Admin Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="captain-admin-password"
                    name="captainPassword"
                    autoComplete="current-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    disabled={Boolean(selectedSecret?.passwordLocked)}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Enter Super Admin password"
                    className="w-full pl-9 pr-9 py-2.5 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] disabled:opacity-50 rounded-lg text-sm font-mono text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-xs text-zinc-500">
                  Verified against your team&apos;s salted PBKDF2-SHA256 hash. Once verified, your
                  Captain Desk stays saved and unlocked until changed by an Admin.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading || !passwordInput.trim() || Boolean(selectedSecret?.passwordLocked)}
                className="w-full py-2.5 px-4 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
              >
                {loading ? 'Verifying & Sending Email OTP...' : 'Verify Password & Send Email OTP'}
              </button>
            </form>
          )}

          {step === 'otp' && selectedTeam && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-3.5 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                  <Mail className="w-4 h-4 text-[#E11D2E]" />
                  <span>
                    {otpDeliveryMode === 'email'
                      ? `Email OTP sent to ${otpMaskedEmail}`
                      : `Email OTP generated for ${otpMaskedEmail}`}
                  </span>
                </div>
                {otpDeliveryMode === 'preview' && previewOtpCode && (
                  <div className="pt-1.5 space-y-1">
                    <div className="text-xs text-amber-300/90">{previewNotice}</div>
                    <div className="flex items-center justify-between bg-zinc-900 border border-zinc-700 rounded px-3 py-2">
                      <span className="text-xs text-zinc-400">Preview Verification OTP</span>
                      <span className="font-mono text-base font-bold tracking-[0.25em] text-white tabular-nums">
                        {previewOtpCode}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="captain-otp-code" className="block text-xs font-medium text-zinc-300">
                  Enter 6-Digit Email OTP
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="captain-otp-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full pl-9 pr-3.5 py-2.5 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-base font-mono tracking-[0.35em] text-white tabular-nums outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={loading || otpInput.length !== 6}
                  className="flex-1 py-2.5 px-4 bg-[#E11D2E] hover:bg-[#c81827] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
                >
                  {loading ? 'Confirming OTP...' : 'Confirm OTP & Unlock Desk'}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleResendOtp()}
                  className="py-2.5 px-3.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
                >
                  Resend
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
