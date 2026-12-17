import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Camera, Download, Image as ImageIcon} from 'lucide-react';
import {
  buildTeamPhotoMemberCards,
  downloadTeamPhotoCanvasAsPng,
  renderTeamPhotoToCanvas,
} from '../lib/teamPhotoRenderer';
import type {Player, Team, Tournament} from '../types/auction';
import {OFFICIAL_APP_LOGO_URL} from './GenZLogo';

interface TeamPhotoStudioCardProps {
  tournament: Tournament;
  team: Team;
  roster: Player[];
  teams?: Team[];
  allPlayers?: Player[];
  onSelectTeamId?: (teamId: string) => void;
}

export const TeamPhotoStudioCard: React.FC<TeamPhotoStudioCardProps> = ({
  tournament,
  team,
  roster,
  teams,
  allPlayers,
  onSelectTeamId,
}) => {
  const [includeCaptainCard, setIncludeCaptainCard] = useState(true);
  const [showSoldPrice, setShowSoldPrice] = useState(false);
  const [customSubtitle, setCustomSubtitle] = useState('');
  const [rendering, setRendering] = useState(false);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const tournamentLogoUrl =
    tournament.logoUrl || tournament.imageUrl || OFFICIAL_APP_LOGO_URL;

  const memberCards = useMemo(
    () =>
      buildTeamPhotoMemberCards({
        team,
        roster,
        includeCaptainCard,
        showSoldPrice,
      }),
    [team, roster, includeCaptainCard, showSoldPrice],
  );

  const isCompleted =
    roster.length >= tournament.rosterLimit || tournament.status === 'completed';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    setRendering(true);
    void renderTeamPhotoToCanvas(canvas, {
      tournament,
      team,
      roster,
      tournamentLogoUrl,
      includeCaptainCard,
      customSubtitle,
      showSoldPrice,
    }).finally(() => {
      if (!cancelled) setRendering(false);
    });
    return () => {
      cancelled = true;
    };
  }, [
    tournament,
    team,
    roster,
    tournamentLogoUrl,
    includeCaptainCard,
    customSubtitle,
    showSoldPrice,
  ]);

  const handleDownloadSingle = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const slug = `${tournament.name}_${team.name}_team_photo`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 80);
      downloadTeamPhotoCanvasAsPng(canvas, `${slug}.png`);
      setStatusMsg(`Downloaded official team photo PNG for ${team.name}.`);
    } catch {
      setStatusMsg(
        'Could not export image because an external photo URL blocked cross-origin access. Upload images directly to fix.',
      );
    }
  };

  const handleDownloadAllTeams = async () => {
    if (!teams || teams.length === 0) return;
    setDownloadingAll(true);
    setStatusMsg('');
    let count = 0;
    try {
      const offscreen = document.createElement('canvas');
      for (const tm of teams) {
        const tmRoster = (allPlayers || roster).filter(
          (p) => p.status === 'sold' && p.soldToTeamId === tm.id,
        );
        await renderTeamPhotoToCanvas(offscreen, {
          tournament,
          team: tm,
          roster: tmRoster,
          tournamentLogoUrl,
          includeCaptainCard,
          customSubtitle,
          showSoldPrice,
        });
        const slug = `${tournament.name}_${tm.name}_team_photo`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .slice(0, 80);
        downloadTeamPhotoCanvasAsPng(offscreen, `${slug}.png`);
        count += 1;
        await new Promise((r) => window.setTimeout(r, 240));
      }
      setStatusMsg(`Downloaded ${count} official team squad photo PNGs.`);
    } catch {
      setStatusMsg('Some team photos could not be exported due to external image permissions.');
    } finally {
      setDownloadingAll(false);
    }
  };

  return (
    <section className="bg-[#121216] border border-zinc-800 rounded-xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-zinc-800 pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[#E11D2E] shrink-0" />
            <h2 className="font-display text-lg font-semibold text-white">
              Official Team Photo &amp; Squad Lineup Poster
            </h2>
          </div>
          <p className="text-xs text-zinc-400">
            {isCompleted
              ? `Squad completed (${roster.length}/${tournament.rosterLimit}) · Ready to download high-res lineup photo with team logo, team name, player photos, written names, and designations.`
              : `Live lineup preview (${roster.length}/${tournament.rosterLimit} drafted) · Automatically updates as players join ${team.name}.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {teams && teams.length > 1 && onSelectTeamId && (
            <select
              aria-label="Select team for team photo"
              value={team.id}
              onChange={(e) => onSelectTeamId(e.target.value)}
              className="px-3 py-2 text-xs bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-white outline-none"
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.shortCode}) — {t.captainName}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            disabled={rendering}
            onClick={handleDownloadSingle}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Download Team Photo (PNG)
          </button>

          {teams && teams.length > 1 && allPlayers && (
            <button
              type="button"
              disabled={downloadingAll}
              onClick={() => void handleDownloadAllTeams()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
              {downloadingAll ? 'Exporting...' : `Download All ${teams.length} Teams`}
            </button>
          )}
        </div>
      </div>

      {/* Quick Poster Customization Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeCaptainCard}
              onChange={(e) => setIncludeCaptainCard(e.target.checked)}
              className="accent-[#E11D2E]"
            />
            Include Captain Card in Grid
          </label>
          <label className="inline-flex items-center gap-2 text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showSoldPrice}
              onChange={(e) => setShowSoldPrice(e.target.checked)}
              className="accent-[#E11D2E]"
            />
            Show Auction Price on Cards
          </label>
        </div>

        <input
          type="text"
          maxLength={90}
          value={customSubtitle}
          onChange={(e) => setCustomSubtitle(e.target.value)}
          placeholder="Optional poster tagline (e.g. Official Grand Finals Lineup)"
          className="w-full sm:w-80 px-3 py-1.5 bg-[#09090B] border border-zinc-800 focus:border-[#E11D2E] rounded-lg text-xs text-white placeholder:text-zinc-600 outline-none"
        />
      </div>

      {statusMsg && (
        <div className="rounded-lg bg-emerald-950/40 border border-emerald-900/70 px-4 py-2 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg('')}
            className="text-emerald-300 hover:text-white text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* HD Rendered Team Photo Canvas */}
      <div className="rounded-xl overflow-hidden border border-zinc-800 bg-[#07070A] relative">
        {rendering && (
          <div className="px-4 py-1.5 bg-[#09090B]/90 border-b border-zinc-800 text-[11px] font-mono text-amber-300">
            Rendering HD Team Photo...
          </div>
        )}
        <canvas
          ref={canvasRef}
          className="w-full h-auto block"
          aria-label={`Official team photo for ${team.name} featuring ${memberCards.length} squad members`}
        />
      </div>

      {/* Text Roster Summary for Accessibility & Verification */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400 font-mono">
        <span>
          {team.name} ({team.shortCode}) · Captain: {team.captainName}
        </span>
        <span className="tabular-nums">
          {memberCards.length} Squad Cards Rendered (Photo + Written Name + Designation)
        </span>
      </div>
    </section>
  );
};
