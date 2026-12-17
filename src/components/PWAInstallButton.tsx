import React, {useState} from 'react';
import {Download, Laptop, Smartphone, WifiOff, X} from 'lucide-react';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWAInstall';
import {GenZLogo} from './GenZLogo';

interface PWAInstallButtonProps {
  variant?: 'full' | 'compact';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({variant = 'full'}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowGuide(true);
  };

  const buttonClass =
    variant === 'compact'
      ? 'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : 'w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 rounded-lg transition-colors whitespace-nowrap cursor-pointer';

  const label = isInstallable
    ? 'Install App'
    : isIOS
      ? 'Install on iPhone / iPad'
      : 'Install App (PC / Mobile)';

  return (
    <>
      <button type="button" onClick={() => void handleClick()} className={buttonClass}>
        <Download className={`w-3.5 h-3.5 ${variant === 'compact' ? 'text-white' : 'text-emerald-400'}`} />
        {label}
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Install GENERATION Z ESPORTS AUCTION"
        >
          <div className="w-full max-w-md rounded-xl bg-[#121216] border border-zinc-800 p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <GenZLogo size={32} />
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    Install GENERATION Z ESPORTS AUCTION
                  </h3>
                  <p className="text-[11px] text-zinc-400">Works on PC, Android &amp; iPhone/iPad</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-4 space-y-2">
                <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-[#E11D2E]" />
                  iPhone / iPad (Safari)
                </div>
                <ol className="space-y-1.5 text-xs text-zinc-300 list-decimal list-inside leading-relaxed">
                  <li>Open this page in <strong>Safari</strong> (not Chrome/in-app browser).</li>
                  <li>Tap the <strong>Share</strong> icon in the bottom toolbar.</li>
                  <li>Scroll down and tap <strong>Add to Home Screen</strong> → <strong>Add</strong>.</li>
                </ol>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-zinc-300">
                <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-3.5 space-y-1.5">
                  <div className="font-semibold text-white flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-emerald-400" />
                    Android (Chrome / Edge / Samsung)
                  </div>
                  <p className="text-zinc-400 leading-relaxed">
                    Tap browser menu (<strong>⋮</strong>) → <strong>Add to Home screen</strong> →{' '}
                    <strong>Install</strong>.
                  </p>
                </div>
                <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-3.5 space-y-1.5">
                  <div className="font-semibold text-white flex items-center gap-1.5">
                    <Laptop className="w-4 h-4 text-sky-400" />
                    PC / Mac (Chrome / Edge / Safari)
                  </div>
                  <p className="text-zinc-400 leading-relaxed">
                    Click the <strong>Install</strong> icon on the right side of the address bar, or
                    in Safari click <strong>File → Add to Dock</strong>.
                  </p>
                </div>
                <div className="rounded-lg bg-[#09090B] border border-zinc-800 p-3.5 space-y-1.5">
                  <div className="font-semibold text-white flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-[#E11D2E]" />
                    iPhone / iPad (Safari)
                  </div>
                  <p className="text-zinc-400 leading-relaxed">
                    Tap <strong>Share</strong> → <strong>Add to Home Screen</strong> →{' '}
                    <strong>Add</strong>.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5" />
      Offline Mode — Cached auction view active
    </div>
  );
};
