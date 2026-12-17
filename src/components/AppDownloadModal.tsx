import React, {useEffect, useState} from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Laptop,
  Smartphone,
  X,
} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import type {AppDistributionConfig} from '../types/auction';
import {GenZLogo} from './GenZLogo';

interface AppDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  distribution: AppDistributionConfig | null;
  isAdmin: boolean;
  onOpenAdminApkSettings?: () => void;
}

interface ServerApkStatus {
  hasLocalApk: boolean;
  envApkUrl: string;
  packageId: string;
  localSizeBytes: number;
}

export const AppDownloadModal: React.FC<AppDownloadModalProps> = ({
  isOpen,
  onClose,
  distribution,
  isAdmin,
  onOpenAdminApkSettings,
}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [serverStatus, setServerStatus] = useState<ServerApkStatus | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    fetch('/api/apk/status')
      .then((r) => (r.ok ? (r.json() as Promise<ServerApkStatus>) : null))
      .then((data) => setServerStatus(data))
      .catch(() => setServerStatus(null));
  }, [isOpen]);

  if (!isOpen) return null;

  const publishedApkUrl =
    (distribution?.apkDownloadUrl && /^https:\/\/[^\s]+$/.test(distribution.apkDownloadUrl)
      ? distribution.apkDownloadUrl
      : '') ||
    (serverStatus?.hasLocalApk ? '/api/apk/download' : '') ||
    serverStatus?.envApkUrl ||
    '';

  const packageId =
    distribution?.packageId || serverStatus?.packageId || 'com.generationzesports.auction';
  const versionLabel = distribution?.apkVersion || '1.0.0';

  const liveOrigin =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://ais-pre-mx4lsw2efnij66lenu2v3v-940023184836.asia-northeast1.run.app';
  const bubblewrapCmd = `npx @bubblewrap/cli init --manifest="${liveOrigin}/manifest.webmanifest" && npx @bubblewrap/cli build`;

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(bubblewrapCmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-download-title"
    >
      <div className="w-full max-w-xl rounded-xl bg-[#121216] border border-zinc-800 overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 shrink-0">
          <div className="flex items-center gap-3">
            <GenZLogo size={36} />
            <div>
              <h2
                id="app-download-title"
                className="font-display text-lg font-semibold tracking-wide text-white"
              >
                Download App &amp; Android APK
              </h2>
              <p className="text-xs text-zinc-400">
                GENERATION Z ESPORTS AUCTION · {packageId} · v{versionLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-white rounded-md"
            aria-label="Close download modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Section 1: Direct Signed Android APK */}
          <div className="bg-[#09090B] border border-zinc-800 rounded-xl p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-5 h-5 text-[#E11D2E] shrink-0" />
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Android APK Package (.apk)
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Signed Trusted Web Activity APK for Android 5.0+ devices
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs text-zinc-400 shrink-0">v{versionLabel}</span>
            </div>

            {publishedApkUrl ? (
              <div className="space-y-3">
                {distribution?.releaseNotes && (
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    {distribution.releaseNotes}
                  </p>
                )}
                <a
                  href={publishedApkUrl}
                  download="generation-z-esports-auction.apk"
                  target={publishedApkUrl.startsWith('http') ? '_blank' : undefined}
                  rel={publishedApkUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
                  className="w-full py-2.5 px-4 bg-[#E11D2E] hover:bg-[#c81827] text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Download Signed Android APK (.apk)
                </a>
                <p className="text-[11px] text-zinc-500">
                  On Android, open the downloaded .apk file and tap Install (enable &ldquo;Install
                  unknown apps&rdquo; if prompted).
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Android requires a real Java/Android SDK signed binary so phones never show a
                  &ldquo;package parsing error&rdquo;. Your Trusted Web Activity project (
                  <span className="font-mono text-zinc-200">android-twa/twa-manifest.json</span>)
                  and automated GitHub Actions APK builder (
                  <span className="font-mono text-zinc-200">
                    .github/workflows/build-android-apk.yml
                  </span>
                  ) are ready to generate your signed <span className="font-mono">.apk</span>.
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="/api/apk/twa-manifest"
                    download="twa-manifest.json"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-[#E11D2E]" />
                    Download TWA Config
                  </a>
                  <a
                    href={`https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(liveOrigin)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Generate Signed APK (PWABuilder)
                  </a>
                  {isAdmin && onOpenAdminApkSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAdminApkSettings();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Publish APK Link
                    </button>
                  )}
                </div>

                <div className="bg-[#121216] border border-zinc-800 rounded-lg p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span>Or compile locally with Google Bubblewrap CLI:</span>
                    <button
                      type="button"
                      onClick={() => void copyCommand()}
                      className="inline-flex items-center gap-1 text-zinc-300 hover:text-white"
                    >
                      {copiedCmd ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <code className="block font-mono text-[11px] text-zinc-300 break-all">
                    {bubblewrapCmd}
                  </code>
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Instant Install on Any Device Right Now (Android WebAPK / iOS / Desktop) */}
          <div className="bg-[#09090B] border border-zinc-800 rounded-xl p-5 space-y-3.5">
            <div className="flex items-center gap-2.5">
              <Laptop className="w-5 h-5 text-emerald-400 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Instant App Install (Works Now on Any Device)
                </h3>
                <p className="text-xs text-zinc-400">
                  Android Chrome builds a real WebAPK automatically · Fullscreen on iOS, Windows
                  &amp; macOS
                </p>
              </div>
            </div>

            {isInstalled ? (
              <div className="text-xs text-emerald-400 font-medium">
                GENERATION Z ESPORTS AUCTION is already installed as a standalone app on this
                device.
              </div>
            ) : isInstallable ? (
              <button
                type="button"
                onClick={() => void install()}
                className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                Install App Now (Android WebAPK / Desktop)
              </button>
            ) : isIOS ? (
              <ol className="text-xs text-zinc-300 space-y-1.5 list-decimal list-inside leading-relaxed">
                <li>
                  Open this link in <strong>Safari</strong> on iPhone or iPad.
                </li>
                <li>
                  Tap the <strong>Share</strong> icon in the bottom toolbar.
                </li>
                <li>
                  Tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                </li>
              </ol>
            ) : (
              <ol className="text-xs text-zinc-300 space-y-1.5 list-decimal list-inside leading-relaxed">
                <li>
                  <strong>Android Chrome / Edge:</strong> Tap the browser menu (⋮) →{' '}
                  <strong>Install app</strong> (Android generates &amp; installs a real WebAPK).
                </li>
                <li>
                  <strong>Desktop Chrome / Edge:</strong> Click the <strong>Install</strong> icon in
                  the address bar to launch in a dedicated app window.
                </li>
                <li>
                  <strong>iPhone / iPad Safari:</strong> Tap Share →{' '}
                  <strong>Add to Home Screen</strong>.
                </li>
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
