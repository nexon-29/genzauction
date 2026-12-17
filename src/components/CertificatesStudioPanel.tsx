import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Award,
  Clock,
  Download,
  FileBadge2,
  ImagePlus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {computeTournamentAwards} from '../lib/awardsCalculator';
import {
  downloadCanvasAsPng,
  formatCertificateDateTime,
  renderCertificateToCanvas,
  type CertificateKind,
  type CertificateRenderData,
} from '../lib/certificateRenderer';
import {formatGoalDifference, sortTeamsByStandings} from '../lib/fixturesGenerator';
import {compressImageFileToDataUrl, getPlayerMonogram} from '../lib/media';
import type {Player, Team, Tournament, TournamentFixture} from '../types/auction';
import {OFFICIAL_APP_LOGO_URL} from './GenZLogo';
import {TeamPhotoStudioCard} from './TeamPhotoStudioCard';

interface CertificatesStudioPanelProps {
  tournament: Tournament;
  teams: Team[];
  players: Player[];
  knockoutFixtures: TournamentFixture[];
  isAdmin: boolean;
}

const CERTIFICATE_TABS: {
  id: CertificateKind;
  label: string;
  accentClass: string;
  description: string;
}[] = [
  {
    id: 'champions',
    label: 'Champions',
    accentClass: 'text-amber-400',
    description: '1st Place Tournament Champions',
  },
  {
    id: 'runner_up',
    label: 'Runner-Up',
    accentClass: 'text-zinc-200',
    description: '2nd Place Tournament Finalist',
  },
  {
    id: 'best_captain',
    label: 'Best Captain',
    accentClass: 'text-sky-400',
    description: 'Finalist Captain Leadership & Growth',
  },
  {
    id: 'player_of_tournament',
    label: 'Player of Tournament',
    accentClass: 'text-amber-300',
    description: 'Best Overall (Top 4 Teams)',
  },
  {
    id: 'dark_horse',
    label: 'Dark Horse',
    accentClass: 'text-emerald-400',
    description: 'Low-Price Breakout Performer',
  },
  {
    id: 'golden_boot',
    label: 'Golden Boot',
    accentClass: 'text-[#E11D2E]',
    description: 'Top Goal Scorer',
  },
];

export const CertificatesStudioPanel: React.FC<CertificatesStudioPanelProps> = ({
  tournament,
  teams,
  players,
  knockoutFixtures,
  isAdmin,
}) => {
  const [selectedKind, setSelectedKind] = useState<CertificateKind>('champions');
  const [issuedDateTime, setIssuedDateTime] = useState<string>(() =>
    formatCertificateDateTime(new Date()),
  );
  const [signatoryName, setSignatoryName] = useState('Rahul Biswas (Nexon)');
  const [signatoryTitle, setSignatoryTitle] = useState(
    'Tournament Director · Generation Z Esports',
  );
  const [overrideIds, setOverrideIds] = useState<Partial<Record<CertificateKind, string>>>({});
  const [customPhotos, setCustomPhotos] = useState<Partial<Record<CertificateKind, string>>>({});
  const [rendering, setRendering] = useState(false);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [selectedPhotoTeamId, setSelectedPhotoTeamId] = useState<string>('');

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const rankedTeams = useMemo(() => sortTeamsByStandings(teams), [teams]);
  const awards = useMemo(
    () => computeTournamentAwards(players, teams, knockoutFixtures),
    [players, teams, knockoutFixtures],
  );

  // Detect Knockout Grand Final winner & runner-up (falling back to #1 and #2 on Points Table)
  const {autoChampion, autoRunnerUp, fromKnockoutFinal} = useMemo(() => {
    const teamMap = new Map<string, Team>();
    for (const t of teams) teamMap.set(t.id, t);

    if (knockoutFixtures.length > 0) {
      const maxRound = Math.max(...knockoutFixtures.map((f) => f.matchday));
      const finalFx = knockoutFixtures.find((f) => f.matchday === maxRound);
      if (finalFx && finalFx.status === 'completed' && finalFx.winnerTeamId) {
        const winner = teamMap.get(finalFx.winnerTeamId) || null;
        const loserId =
          finalFx.winnerTeamId === finalFx.homeTeamId
            ? finalFx.awayTeamId
            : finalFx.homeTeamId;
        const runnerUp = loserId ? teamMap.get(loserId) || null : null;
        if (winner) {
          return {
            autoChampion: winner,
            autoRunnerUp: runnerUp || rankedTeams.find((t) => t.id !== winner.id) || null,
            fromKnockoutFinal: true,
          };
        }
      }
    }

    return {
      autoChampion: rankedTeams[0] || null,
      autoRunnerUp: rankedTeams[1] || null,
      fromKnockoutFinal: false,
    };
  }, [knockoutFixtures, teams, rankedTeams]);

  const buildCertificateData = (kind: CertificateKind): CertificateRenderData | null => {
    const trnCode = tournament.id.slice(-6).toUpperCase();
    const tournamentLogoUrl =
      tournament.logoUrl || tournament.imageUrl || OFFICIAL_APP_LOGO_URL;
    const customPhoto = customPhotos[kind] || '';

    if (kind === 'champions' || kind === 'runner_up') {
      const overrideTeamId = overrideIds[kind];
      const team = overrideTeamId
        ? teams.find((t) => t.id === overrideTeamId) || null
        : kind === 'champions'
          ? autoChampion
          : autoRunnerUp;

      if (!team) return null;

      const squad = players.filter((p) => p.status === 'sold' && p.soldToTeamId === team.id);
      const rosterPhotoUrls = squad.map((p) => p.photoUrl || '').filter(Boolean);
      const rosterNames = squad
        .slice(0, 6)
        .map((p) => p.name)
        .join(', ');

      return {
        kind,
        certificateId: `GZ-${trnCode}-${kind === 'champions' ? 'CHP' : 'RNP'}`,
        tournamentName: tournament.name,
        gameTitle: tournament.gameTitle,
        season: tournament.season,
        tournamentLogoUrl,
        recipientName: team.name,
        recipientSubtitle: `Team Code: ${team.shortCode}  ·  Captain: ${team.captainName}`,
        achievementLine:
          kind === 'champions'
            ? fromKnockoutFinal
              ? `GRAND FINAL CHAMPIONS · ${team.wins}W-${team.draws}D-${team.losses}L (${team.points} PTS)`
              : `TOURNAMENT CHAMPIONS · #1 STANDINGS · ${team.wins}W-${team.draws}D-${team.losses}L (${team.points} PTS)`
            : fromKnockoutFinal
              ? `GRAND FINAL RUNNER-UP · ${team.wins}W-${team.draws}D-${team.losses}L (${team.points} PTS)`
              : `TOURNAMENT RUNNER-UP · #2 STANDINGS · ${team.wins}W-${team.draws}D-${team.losses}L (${team.points} PTS)`,
        secondaryDetail: rosterNames
          ? `Squad: ${rosterNames}${squad.length > 6 ? ` +${squad.length - 6} more` : ''}`
          : `Official ${kind === 'champions' ? 'Championship' : 'Finalist'} Honors · Generation Z Esports`,
        recipientPhotoUrl: customPhoto || undefined,
        rosterPhotoUrls,
        recipientMonogram: team.shortCode || team.name.slice(0, 3),
        accentColor: team.accentColor || (kind === 'champions' ? '#F59E0B' : '#CBD5E1'),
        issuedDateTime,
        signatoryName,
        signatoryTitle,
      };
    }

    if (kind === 'best_captain') {
      const overrideTeamId = overrideIds.best_captain;
      const autoCaptain =
        awards.leaders.bestCaptain || awards.bestCaptainRace[0] || awards.allCaptainRows[0] || null;
      const capRow = overrideTeamId
        ? awards.allCaptainRows.find((r) => r.team.id === overrideTeamId) || autoCaptain
        : autoCaptain;

      if (!capRow) return null;

      const squadPhotoUrls = capRow.squadRows
        .map((r) => r.player.photoUrl || '')
        .filter(Boolean);
      const statusLabel =
        capRow.finalistStatus === 'champion'
          ? 'Grand Final Champion'
          : capRow.finalistStatus === 'runner_up'
            ? 'Grand Final Runner-Up'
            : capRow.finalistStatus === 'grand_finalist'
              ? 'Grand Finalist'
              : 'Top 2 Finalist Contender';

      return {
        kind: 'best_captain',
        certificateId: `GZ-${trnCode}-CAP`,
        tournamentName: tournament.name,
        gameTitle: tournament.gameTitle,
        season: tournament.season,
        tournamentLogoUrl,
        recipientName: capRow.captainName,
        recipientSubtitle: `Captain · ${capRow.team.name} (${capRow.team.shortCode}) · ${statusLabel}`,
        achievementLine: `CAPTAIN SCORE: ${capRow.captainPerformanceScore} PTS · GROWTH RATE ${capRow.growthRatePct}% (${capRow.wins}W-${capRow.draws}D-${capRow.losses}L)`,
        secondaryDetail: `League Pts: ${capRow.points} (${capRow.pointsPerMatch} PPM) · GD ${formatGoalDifference(capRow.goalDiff)} · Squad: ${capRow.squadGoals}G ${capRow.squadAssists}A · Match Growth ${capRow.matchGrowthPoints >= 0 ? `+${capRow.matchGrowthPoints}` : capRow.matchGrowthPoints}`,
        recipientPhotoUrl: customPhoto || undefined,
        rosterPhotoUrls: squadPhotoUrls,
        recipientMonogram: capRow.team.shortCode || capRow.captainName.slice(0, 3),
        accentColor: capRow.team.accentColor || '#38BDF8',
        issuedDateTime,
        signatoryName,
        signatoryTitle,
      };
    }

    // Individual Awards
    const overridePlayerId = overrideIds[kind];
    const autoRow =
      kind === 'player_of_tournament'
        ? awards.leaders.playerOfTournament || awards.playerOfTournamentRace[0] || null
        : kind === 'dark_horse'
          ? awards.leaders.darkHorse || awards.darkHorseRace[0] || null
          : awards.leaders.goldenBoot || awards.goldenBootRace[0] || null;

    const row = overridePlayerId
      ? awards.allPerformanceRows.find((r) => r.player.id === overridePlayerId) || autoRow
      : autoRow;

    if (!row) return null;

    const subtitleParts = [
      row.player.ign?.trim() ? `IGN: ${row.player.ign}` : '',
      row.team ? `${row.team.name} (#${row.teamRank})` : '',
      row.player.role?.trim() || '',
    ].filter(Boolean);

    let achievementLine = '';
    let secondaryDetail = '';
    let certSuffix = 'AWD';

    if (kind === 'player_of_tournament') {
      certSuffix = 'POTT';
      achievementLine = `OVERALL PERFORMANCE: ${row.performancePoints} PTS · ${row.wins}W-${row.draws}D-${row.losses}L · ${row.goals} GOALS`;
      secondaryDetail = `Top 4 Team Excellence · Growth ${row.matchGrowthPoints >= 0 ? `+${row.matchGrowthPoints}` : row.matchGrowthPoints} · ${row.assists} Assists · ${row.mvpAwards} MVP Awards`;
    } else if (kind === 'dark_horse') {
      certSuffix = 'DRK';
      achievementLine = `DARK HORSE VALUE INDEX: ${row.darkHorseScore.toFixed(1)} · SOLD FOR ${row.player.soldPrice.toLocaleString()} CR`;
      secondaryDetail = `${row.performancePoints} Performance Pts · ${row.wins}W-${row.draws}D-${row.losses}L · ${row.goals} Goals · Outstanding Return on Investment`;
    } else {
      certSuffix = 'GBT';
      achievementLine = `TOP GOAL SCORER · ${row.goals} ${row.goals === 1 ? 'GOAL' : 'GOALS'} (${row.goalsPerMatch.toFixed(2)} GOALS/MATCH)`;
      secondaryDetail = `${row.wins}W-${row.draws}D-${row.losses}L · ${row.assists} Assists · ${row.performancePoints} Overall Performance Points`;
    }

    return {
      kind,
      certificateId: `GZ-${trnCode}-${certSuffix}`,
      tournamentName: tournament.name,
      gameTitle: tournament.gameTitle,
      season: tournament.season,
      tournamentLogoUrl,
      recipientName: row.player.name,
      recipientSubtitle: subtitleParts.join('  ·  ') || 'Tournament Athlete',
      achievementLine,
      secondaryDetail,
      recipientPhotoUrl: customPhoto || row.player.photoUrl || undefined,
      recipientMonogram: getPlayerMonogram(row.player.name, row.player.ign, 3),
      accentColor: row.team?.accentColor || '#E11D2E',
      issuedDateTime,
      signatoryName,
      signatoryTitle,
    };
  };

  const activeData = useMemo(
    () => buildCertificateData(selectedKind),
    [
      selectedKind,
      tournament,
      teams,
      players,
      autoChampion,
      autoRunnerUp,
      fromKnockoutFinal,
      awards,
      overrideIds,
      customPhotos,
      issuedDateTime,
      signatoryName,
      signatoryTitle,
    ],
  );

  // Re-render live HD preview canvas whenever certificate data changes
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !activeData) return;
    let cancelled = false;
    setRendering(true);
    void renderCertificateToCanvas(canvas, activeData).finally(() => {
      if (!cancelled) setRendering(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activeData]);

  const handleDownloadActive = () => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !activeData) return;
    const slug = `${tournament.name}_${selectedKind}_${activeData.recipientName}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 80);
    downloadCanvasAsPng(canvas, `${slug}.png`);
    setStatusMessage(`Downloaded HD certificate PNG for ${activeData.recipientName}.`);
  };

  const handleDownloadAll = async () => {
    setDownloadingAll(true);
    setStatusMessage('');
    let count = 0;
    try {
      const offscreen = document.createElement('canvas');
      for (const tab of CERTIFICATE_TABS) {
        const certData = buildCertificateData(tab.id);
        if (!certData) continue;
        await renderCertificateToCanvas(offscreen, certData);
        const slug = `${tournament.name}_${tab.id}_${certData.recipientName}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .slice(0, 80);
        downloadCanvasAsPng(offscreen, `${slug}.png`);
        count += 1;
        // Brief pause so browsers allow multiple sequential downloads cleanly
        await new Promise((r) => window.setTimeout(r, 220));
      }
      setStatusMessage(
        count > 0
          ? `Downloaded ${count} HD tournament certificates (2400×1600 PNG).`
          : 'No eligible recipients available to download yet.',
      );
    } finally {
      setDownloadingAll(false);
    }
  };

  const handleUploadCustomPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxWidth: 720,
        maxHeight: 880,
        maxChars: 115_000,
      });
      setCustomPhotos((prev) => ({...prev, [selectedKind]: dataUrl}));
      setStatusMessage('Applied custom portrait/team photo to this certificate.');
    } catch {
      setStatusMessage('Could not load that image file. Try a PNG, JPG, or WebP photo.');
    }
  };

  const isTeamCert = selectedKind === 'champions' || selectedKind === 'runner_up';
  const isCaptainCert = selectedKind === 'best_captain';

  return (
    <div className="space-y-6">
      {/* Header + Quick Batch Export */}
      <div className="bg-[#121216] border border-zinc-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <FileBadge2 className="w-4 h-4 text-[#E11D2E]" />
            <h2 className="font-display text-lg font-semibold text-white">
              Official Tournament Certificates Studio
            </h2>
          </div>
          <p className="text-xs text-zinc-400">
            Print-ready 2400×1600 HD certificates for Champions, Runner-Up, Best Captain, Player of
            the Tournament, Dark Horse &amp; Golden Boot with tournament logo, recipient photo, and
            live date &amp; time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!activeData || rendering}
            onClick={handleDownloadActive}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Download Certificate (HD PNG)
          </button>
          <button
            type="button"
            disabled={downloadingAll}
            onClick={() => void handleDownloadAll()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Award className="w-3.5 h-3.5 text-amber-400" />
            {downloadingAll ? 'Exporting All...' : 'Download All 6 PNGs'}
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="rounded-lg bg-emerald-950/40 border border-emerald-900/70 px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage('')}
            className="text-emerald-300 hover:text-white text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 6-Certificate Selector Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {CERTIFICATE_TABS.map((tab) => {
          const preview = buildCertificateData(tab.id);
          const active = selectedKind === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSelectedKind(tab.id)}
              className={`p-3.5 rounded-xl border text-left transition-colors space-y-1.5 ${
                active
                  ? 'bg-[#18181F] border-[#E11D2E]'
                  : 'bg-[#121216] border-zinc-800 hover:border-zinc-700'
              }`}
            >
              <div className={`text-[11px] font-mono font-semibold ${tab.accentClass}`}>
                {tab.label}
              </div>
              <div className="text-sm font-bold text-white truncate">
                {preview ? preview.recipientName : 'Not Assigned'}
              </div>
              <div className="text-[11px] text-zinc-500 truncate">{tab.description}</div>
            </button>
          );
        })}
      </div>

      {/* Main Split: Live HD Certificate Preview + Customization Sidebar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 8 Columns: High-Res Certificate Canvas Preview */}
        <div className="xl:col-span-8 bg-[#121216] border border-zinc-800 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span className="font-mono">
              Live Preview · 2400 × 1600 HD · {activeData?.certificateId || 'Pending'}
            </span>
            {rendering && <span className="text-amber-300 font-mono">Rendering...</span>}
          </div>

          {activeData ? (
            <div className="relative rounded-lg overflow-hidden border border-zinc-800 bg-[#09090B]">
              <canvas
                ref={previewCanvasRef}
                className="w-full h-auto block aspect-[3/2]"
                aria-label={`${activeData.kind} certificate for ${activeData.recipientName}`}
              />
            </div>
          ) : (
            <div className="aspect-[3/2] rounded-lg border border-zinc-800 bg-[#09090B] flex flex-col items-center justify-center p-8 text-center space-y-2">
              <Award className="w-8 h-8 text-zinc-600" />
              <div className="text-sm font-semibold text-zinc-200">
                No Eligible Recipient Yet for This Certificate
              </div>
              <p className="text-xs text-zinc-500 max-w-md">
                {isTeamCert
                  ? 'Register at least 2 teams in this tournament to generate Champions and Runner-Up certificates.'
                  : 'Add players and record match stats under Awards & Growth (or select a recipient manually on the right) to generate this award certificate.'}
              </p>
            </div>
          )}
        </div>

        {/* Right 4 Columns: Certificate Details & Ceremony Customization */}
        <div className="xl:col-span-4 bg-[#121216] border border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="border-b border-zinc-800 pb-3">
            <h3 className="font-display text-base font-semibold text-white">
              Certificate Details &amp; Stamp
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Customize recipient, ceremony date/time, or photo before downloading.
            </p>
          </div>

          {/* Date & Time Control */}
          <div className="space-y-1.5">
            <label
              htmlFor="cert-datetime-input"
              className="flex items-center justify-between text-xs font-medium text-zinc-300"
            >
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#E11D2E]" />
                Date &amp; Time on Certificate
              </span>
              <button
                type="button"
                onClick={() => setIssuedDateTime(formatCertificateDateTime(new Date()))}
                className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white"
              >
                <RefreshCw className="w-3 h-3" />
                Set Now
              </button>
            </label>
            <input
              id="cert-datetime-input"
              type="text"
              value={issuedDateTime}
              onChange={(e) => setIssuedDateTime(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-white outline-none"
            />
          </div>

          {/* Recipient Override */}
          <div className="space-y-1.5">
            <label
              htmlFor="cert-recipient-select"
              className="block text-xs font-medium text-zinc-300"
            >
              {isTeamCert
                ? 'Recipient Team'
                : isCaptainCert
                  ? 'Recipient Captain'
                  : 'Recipient Player'}
            </label>
            <select
              id="cert-recipient-select"
              value={overrideIds[selectedKind] || ''}
              onChange={(e) =>
                setOverrideIds((prev) => ({
                  ...prev,
                  [selectedKind]: e.target.value,
                }))
              }
              className="w-full px-3 py-2 text-xs bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-white outline-none"
            >
              <option value="">
                Auto-Detected Winner (
                {selectedKind === 'champions'
                  ? autoChampion?.name || 'None'
                  : selectedKind === 'runner_up'
                    ? autoRunnerUp?.name || 'None'
                    : selectedKind === 'best_captain'
                      ? awards.leaders.bestCaptain?.captainName ||
                        awards.bestCaptainRace[0]?.captainName ||
                        'None'
                      : selectedKind === 'player_of_tournament'
                        ? awards.leaders.playerOfTournament?.player.name ||
                          awards.playerOfTournamentRace[0]?.player.name ||
                          'None'
                        : selectedKind === 'dark_horse'
                          ? awards.leaders.darkHorse?.player.name ||
                            awards.darkHorseRace[0]?.player.name ||
                            'None'
                          : awards.leaders.goldenBoot?.player.name ||
                            awards.goldenBootRace[0]?.player.name ||
                            'None'}
                )
              </option>
              {isTeamCert
                ? rankedTeams.map((t, idx) => (
                    <option key={t.id} value={t.id}>
                      #{idx + 1} {t.name} ({t.shortCode})
                    </option>
                  ))
                : isCaptainCert
                  ? awards.allCaptainRows.map((c, idx) => (
                      <option key={c.team.id} value={c.team.id}>
                        #{idx + 1} {c.captainName} · {c.team.shortCode}
                        {c.isFinalist ? ' (Finalist)' : ''} · {c.captainPerformanceScore} pts
                      </option>
                    ))
                  : players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.soldToTeamName ? ` · ${p.soldToTeamName}` : ''}
                      </option>
                    ))}
            </select>
          </div>

          {/* Custom Team / Player Photo Upload */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-zinc-300">
              {isTeamCert || isCaptainCert
                ? 'Team / Captain Photo on Certificate'
                : 'Winner Photo Override'}
            </div>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleUploadCustomPhoto(e)}
              className="hidden"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 rounded-lg transition-colors"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#E11D2E]" />
                {customPhotos[selectedKind]
                  ? 'Replace Photo'
                  : isTeamCert || isCaptainCert
                    ? 'Upload Captain / Team Photo'
                    : 'Upload / Override Photo'}
              </button>
              {customPhotos[selectedKind] && (
                <button
                  type="button"
                  onClick={() =>
                    setCustomPhotos((prev) => {
                      const next = {...prev};
                      delete next[selectedKind];
                      return next;
                    })
                  }
                  aria-label="Remove custom photo"
                  className="p-2 text-red-300 bg-red-950/40 hover:bg-red-950/70 border border-red-900/60 rounded-lg"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <p className="text-[11px] text-zinc-500">
              {isTeamCert || isCaptainCert
                ? 'Defaults to the team crest & drafted squad portraits if no custom photo is uploaded.'
                : 'Automatically uses the player photo from the Player Data Sheet.'}
            </p>
          </div>

          {/* Signatory Controls (Editable for Admins) */}
          {isAdmin && (
            <div className="space-y-3 pt-2 border-t border-zinc-800/80">
              <div className="space-y-1">
                <label
                  htmlFor="cert-signatory-name"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Authorized Signatory Name
                </label>
                <input
                  id="cert-signatory-name"
                  type="text"
                  maxLength={60}
                  value={signatoryName}
                  onChange={(e) => setSignatoryName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-white outline-none"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="cert-signatory-title"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Signatory Title
                </label>
                <input
                  id="cert-signatory-title"
                  type="text"
                  maxLength={80}
                  value={signatoryTitle}
                  onChange={(e) => setSignatoryTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#09090B] border border-zinc-700 focus:border-[#E11D2E] rounded-lg text-white outline-none"
                />
              </div>
            </div>
          )}

          {/* Tournament Logo Notice */}
          <div className="pt-2 border-t border-zinc-800/80 text-[11px] text-zinc-400 flex items-center gap-2.5">
            <img
              src={tournament.logoUrl || tournament.imageUrl || OFFICIAL_APP_LOGO_URL}
              alt={tournament.name}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover border border-zinc-700 shrink-0"
            />
            <span>
              {tournament.logoUrl || tournament.imageUrl
                ? `Using official uploaded logo of ${tournament.name}.`
                : 'Using official Generation Z Esports crest logo. Upload a custom tournament logo in Super Admin to override.'}
            </span>
          </div>
        </div>
      </div>

      {/* Official Completed Team Photos Studio */}
      {teams.length > 0 && (() => {
        const photoTeam =
          teams.find((t) => t.id === selectedPhotoTeamId) || rankedTeams[0] || teams[0];
        if (!photoTeam) return null;
        const photoRoster = players.filter(
          (p) => p.status === 'sold' && p.soldToTeamId === photoTeam.id,
        );
        return (
          <TeamPhotoStudioCard
            tournament={tournament}
            team={photoTeam}
            roster={photoRoster}
            teams={teams}
            allPlayers={players}
            onSelectTeamId={setSelectedPhotoTeamId}
          />
        );
      })()}
    </div>
  );
};
