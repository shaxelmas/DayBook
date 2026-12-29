import React, { useState } from 'react';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface Props {
  compact?: boolean;
  fullWidth?: boolean;
}

export const PWAInstallButton: React.FC<Props> = ({ compact = false, fullWidth = false }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const buttonClass = `inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
    fullWidth ? 'w-full px-4 py-2.5 text-sm min-h-[44px]' : compact ? 'px-3 py-1.5 text-xs min-h-[40px]' : 'px-4 py-2 text-sm min-h-[44px]'
  }`;

  if (isInstallable) {
    return (
      <button type="button" onClick={() => void install()} className={buttonClass}>
        <Download className="h-4 w-4 text-[#1E3A5F]" />
        <span>Install App</span>
      </button>
    );
  }

  return (
    <>
      <button type="button" onClick={() => setShowGuide(true)} className={buttonClass}>
        <Smartphone className="h-4 w-4 text-[#1E3A5F]" />
        <span>{isIOS ? 'Add to Phone' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-0 sm:p-4">
          <div className="w-full max-w-sm rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-start justify-between gap-4">
              <h3 className="text-base font-semibold text-slate-900">
                {isIOS ? 'Install Daybook on iPhone' : 'Install Daybook on Phone'}
              </h3>
              <button
                type="button"
                aria-label="Close instructions"
                onClick={() => setShowGuide(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isInIframe && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
                One-tap install is blocked inside this preview frame. Open your shared or published
                Daybook link directly in Chrome or Safari on your phone first.
              </p>
            )}

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-600 list-decimal list-inside">
                <li>
                  Open this link directly in <strong>Safari</strong> (not inside another app).
                </li>
                <li>
                  Tap the <strong>Share</strong> button at the bottom of Safari.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>Launch Daybook from your home screen for full-screen use and reminders.</li>
              </ol>
            ) : isAndroid ? (
              <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-600 list-decimal list-inside">
                <li>
                  Open this link directly in <strong>Chrome</strong> (not inside an in-app browser).
                </li>
                <li>
                  Tap the <strong>⋮ menu</strong> button in the top-right corner.
                </li>
                <li>
                  Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </li>
                <li>Confirm to place Daybook on your home screen.</li>
              </ol>
            ) : (
              <div className="mt-4 space-y-3 text-sm leading-relaxed text-slate-600">
                <p>
                  <strong>Android (Chrome):</strong> Open your shared Daybook link directly in
                  Chrome, tap <strong>⋮</strong>, then tap <strong>Install app</strong> or{' '}
                  <strong>Add to Home screen</strong>.
                </p>
                <p>
                  <strong>iPhone / iPad (Safari):</strong> Open the link in Safari, tap{' '}
                  <strong>Share</strong>, then tap <strong>Add to Home Screen</strong>.
                </p>
              </div>
            )}

            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    <span>Link copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-slate-600" />
                    <span>Copy app link</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full min-h-[44px] rounded-lg bg-[#1E3A5F] px-4 py-2 text-sm font-medium text-white hover:bg-[#162D4A] transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
