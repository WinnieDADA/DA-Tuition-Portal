import { useState, useEffect } from 'react';
import { Download, X, Share } from 'lucide-react';

const DISMISSED_KEY = 'da_pwa_dismissed_v2';

function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
}

function isInStandaloneMode() {
  return window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
}

export default function PWAInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [isIOSDevice, setIsIOSDevice] = useState(false);

  useEffect(() => {
    // Already installed — don't show
    if (isInStandaloneMode()) return;
    // Previously dismissed — don't show
    if (localStorage.getItem(DISMISSED_KEY)) return;

    const ios = isIOS();
    setIsIOSDevice(ios);

    if (ios) {
      // iOS doesn't fire beforeinstallprompt — show manual instructions after a short delay
      const t = setTimeout(() => setShowPrompt(true), 3000);
      return () => clearTimeout(t);
    }

    const handler = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setShowPrompt(true);
    };

    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  function dismiss() {
    localStorage.setItem(DISMISSED_KEY, '1');
    setShowPrompt(false);
  }

  async function install() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') setShowPrompt(false);
    setDeferredPrompt(null);
  }

  if (!showPrompt) return null;

  return (
    <div
      role="dialog"
      aria-label="Install DA Tuition app"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9999] w-[calc(100%-2rem)] max-w-sm"
    >
      <div className="bg-white rounded-2xl shadow-xl border border-da-gold/30 p-4 flex gap-3 items-start">
        <img src="/pwa-192.png" alt="" className="w-10 h-10 rounded-xl shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-da-navy">Install DA Tuition</p>
          {isIOSDevice ? (
            <p className="text-xs text-da-navy-700 mt-0.5">
              Tap <Share size={12} className="inline mx-0.5" /> then{' '}
              <strong>Add to Home Screen</strong> to install.
            </p>
          ) : (
            <p className="text-xs text-da-navy-700 mt-0.5">
              Install the DA Tuition app for quick access and push notifications.
            </p>
          )}
          {!isIOSDevice && (
            <button
              onClick={install}
              className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-white bg-da-gold px-3 py-1.5 rounded-lg hover:opacity-90 transition-opacity"
            >
              <Download size={12} />
              Install app
            </button>
          )}
        </div>
        <button
          onClick={dismiss}
          aria-label="Dismiss install prompt"
          className="shrink-0 text-da-navy-700 hover:text-da-navy transition-colors mt-0.5"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
