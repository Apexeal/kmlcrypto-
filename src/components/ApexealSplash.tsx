import React, { useEffect, useMemo, useState } from 'react';
import { getApexealLogoDataUrl } from '../assets/apexealLogoHex';

interface ApexealSplashProps {
  onComplete: () => void;
}

export const ApexealLogoMark: React.FC<{
  sizeClass?: string;
  glow?: boolean;
}> = ({ sizeClass = 'w-52 sm:w-64', glow = false }) => {
  const [imgError, setImgError] = useState(false);
  const logoDataUrl = useMemo(() => getApexealLogoDataUrl(), []);

  if (imgError) {
    return (
      <div
        className={`${sizeClass} aspect-[640/317] flex items-center justify-center`}
        aria-label="Apexeal Studios logo"
      >
        <svg viewBox="0 0 120 60" className="w-full h-full text-green-400" fill="none">
          <path
            d="M28 50L56 10L82 50L69 50L56 30L41 50Z"
            stroke="currentColor"
            strokeWidth="2.5"
            fill="currentColor"
            fillOpacity="0.2"
          />
          <path
            d="M12 46C34 26 78 14 106 24C112 26 106 34 94 38"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </div>
    );
  }

  return (
    <div className={`${sizeClass} flex items-center justify-center shrink-0`}>
      <img
        src={logoDataUrl}
        alt="Apexeal Studios logo"
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`w-full h-auto object-contain select-none ${
          glow ? 'drop-shadow-[0_0_24px_rgba(34,197,94,0.34)]' : ''
        }`}
      />
    </div>
  );
};

export const ApexealSplash: React.FC<ApexealSplashProps> = ({ onComplete }) => {
  const [phase, setPhase] = useState<'ENTER' | 'HOLD' | 'EXIT'>('ENTER');

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const enterMs = prefersReducedMotion ? 20 : 80;
    const exitStartMs = prefersReducedMotion ? 550 : 1850;
    const doneMs = prefersReducedMotion ? 750 : 2300;
    let dismissed = false;
    let tManualDone: number | undefined;

    const finishOnce = () => {
      if (dismissed) return;
      dismissed = true;
      onComplete();
    };

    const tEnter = window.setTimeout(() => setPhase('HOLD'), enterMs);
    const tExit = window.setTimeout(() => setPhase('EXIT'), exitStartMs);
    const tDone = window.setTimeout(finishOnce, doneMs);

    const dismissNow = () => {
      if (dismissed) return;
      window.clearTimeout(tExit);
      window.clearTimeout(tDone);
      setPhase('EXIT');
      tManualDone = window.setTimeout(finishOnce, 180);
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        dismissNow();
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => {
      window.clearTimeout(tEnter);
      window.clearTimeout(tExit);
      window.clearTimeout(tDone);
      if (tManualDone !== undefined) window.clearTimeout(tManualDone);
      window.removeEventListener('keydown', handleKey);
    };
  }, [onComplete]);

  const handleDismissClick = () => {
    setPhase('EXIT');
    window.setTimeout(onComplete, 180);
  };

  const visible = phase === 'HOLD';

  return (
    <div
      role="dialog"
      aria-label="Apexeal Studios"
      onClick={handleDismissClick}
      className={`fixed inset-0 z-50 bg-[#020603] flex flex-col items-center justify-center px-6 cursor-pointer select-none transition-opacity duration-400 ease-out ${
        phase === 'EXIT' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(34,197,94,0.14)_0%,rgba(16,185,129,0.05)_44%,transparent_72%)]"
      />

      <div
        className={`relative z-10 flex flex-col items-center text-center transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          visible
            ? 'opacity-100 translate-y-0 scale-100'
            : phase === 'EXIT'
            ? 'opacity-0 -translate-y-1 scale-[1.02]'
            : 'opacity-0 translate-y-2 scale-[0.97]'
        }`}
      >
        <ApexealLogoMark sizeClass="w-52 sm:w-64" glow />

        <div className="mt-5 font-display text-2xl sm:text-3xl font-bold tracking-[0.32em] text-green-50 pl-[0.32em]">
          APEXEAL
        </div>

        <div className="mt-2 text-xs sm:text-sm font-medium tracking-[0.16em] text-green-300/80">
          Beyond Beginnings
        </div>
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          handleDismissClick();
        }}
        className="absolute bottom-8 z-10 text-xs text-green-200/45 hover:text-green-200/80 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-green-400 rounded px-2 py-1"
      >
        Click anywhere to continue
      </button>
    </div>
  );
};
