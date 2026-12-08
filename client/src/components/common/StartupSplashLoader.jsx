import { useEffect, useRef, useState } from 'react';

/**
 * Architectural brand preloader – "the house comes alive".
 *
 * Sequence (~3.2s):
 *  1. Blueprint grid + stars fade in; a light pen traces the house outline
 *     while the ground line grows out from the centre.
 *  2. Roof underside, chimney and tile lines are drawn.
 *  3. The house switches on: interior glow, windows light up one by one,
 *     the door glows and spills light onto the ground, smoke rises.
 *  4. The emblem rises into the house, the wordmark unfolds.
 *  5. The emblem glides into the element marked data-brand-logo="true".
 */

// 200 x 200 drawing space
const HOUSE = 'M 40 170 L 40 98 L 24 98 L 100 28 L 176 98 L 160 98 L 160 170 Z';
const ROOF_INNER = 'M 40 98 L 100 44 L 160 98';
const CHIMNEY = 'M 134 59 L 134 38 L 151 38 L 151 75';
const DOOR = 'M 90 170 L 90 151 A 10 10 0 0 1 110 151 L 110 170';
const GROUND_L = 'M 100 170 L 8 170';
const GROUND_R = 'M 100 170 L 192 170';

const DRAW_MS = 1400;
const EXIT_AT_MS = 2900;
const FLIGHT_MS = 720;

const WORD = 'Good Feel';

const STARS = [
  { l: '14%', t: '18%', s: 2, d: 0.2 },
  { l: '82%', t: '14%', s: 2, d: 0.9 },
  { l: '26%', t: '72%', s: 1.5, d: 0.5 },
  { l: '74%', t: '68%', s: 2, d: 1.2 },
  { l: '9%', t: '46%', s: 1.5, d: 0.7 },
  { l: '91%', t: '44%', s: 1.5, d: 0.3 },
  { l: '60%', t: '8%', s: 1.5, d: 1.1 },
  { l: '38%', t: '86%', s: 1.5, d: 0.1 },
];

const WindowPane = ({ x, delay }) => (
  <g className="gf-window" style={{ animationDelay: `${delay}s` }}>
    <rect x={x} y="122" width="14" height="22" rx="1.5" fill="url(#gfWarm)" />
    <path
      d={`M ${x + 7} 122 L ${x + 7} 144 M ${x} 133 L ${x + 14} 133`}
      stroke="rgba(8,13,12,0.55)"
      strokeWidth="0.9"
    />
    <rect
      x={x}
      y="122"
      width="14"
      height="22"
      rx="1.5"
      stroke="rgba(253,230,138,0.9)"
      strokeWidth="1"
    />
  </g>
);

const StartupSplashLoader = ({ onComplete }) => {
  const [exiting, setExiting] = useState(false);
  const [unmounted, setUnmounted] = useState(false);
  const [flightStyle, setFlightStyle] = useState(null);

  const logoRef = useRef(null);
  const targetLogoRef = useRef(null);
  const hasTriggeredExit = useRef(false);
  const timers = useRef([]);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const restoreTarget = () => {
    if (targetLogoRef.current) targetLogoRef.current.style.opacity = '1';
  };

  const triggerExit = () => {
    if (hasTriggeredExit.current) return;
    hasTriggeredExit.current = true;

    const logoEl = logoRef.current;
    const targetEl = document.querySelector('[data-brand-logo="true"]');

    if (logoEl) {
      const startRect = logoEl.getBoundingClientRect();
      const targetRect = targetEl?.getBoundingClientRect();

      if (targetEl && targetRect && targetRect.width > 0 && targetRect.height > 0) {
        targetLogoRef.current = targetEl;
        targetEl.style.transition = 'opacity 150ms ease';
        targetEl.style.opacity = '0';

        const dx = targetRect.left + targetRect.width / 2 - (startRect.left + startRect.width / 2);
        const dy = targetRect.top + targetRect.height / 2 - (startRect.top + startRect.height / 2);
        const scale = targetRect.width / startRect.width;

        setFlightStyle({
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`,
          opacity: 1,
        });
      } else {
        const dx = 36 - (startRect.left + startRect.width / 2);
        const dy = 36 - (startRect.top + startRect.height / 2);
        setFlightStyle({
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.42)`,
          opacity: 0,
        });
      }
    }

    setExiting(true);

    timers.current.push(
      setTimeout(() => {
        restoreTarget();
        setUnmounted(true);
        onCompleteRef.current?.();
      }, FLIGHT_MS + 20)
    );
  };

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setUnmounted(true);
      onCompleteRef.current?.();
      return undefined;
    }

    timers.current.push(setTimeout(triggerExit, EXIT_AT_MS));

    return () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
      restoreTarget();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (unmounted) return null;

  const fade = exiting ? 'opacity-0' : 'opacity-100';

  return (
    <div
      aria-label="Loading application"
      role="status"
      className="fixed inset-0 z-[9999] flex flex-col items-center justify-center overflow-hidden select-none pointer-events-none"
    >
      <style>{`
        .gf-root {
          --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
          --ease-io: cubic-bezier(0.65, 0, 0.35, 1);
        }

        /* ---------- Atmosphere ---------- */
        @keyframes gfGridIn { 0% { opacity: 0; transform: scale(1.08); } 100% { opacity: 1; transform: scale(1); } }
        .gf-grid {
          opacity: 0;
          background-image:
            linear-gradient(rgba(52,211,153,0.065) 1px, transparent 1px),
            linear-gradient(90deg, rgba(52,211,153,0.065) 1px, transparent 1px);
          background-size: 32px 32px;
          background-position: center;
          -webkit-mask-image: radial-gradient(circle at 50% 46%, #000 0%, transparent 62%);
                  mask-image: radial-gradient(circle at 50% 46%, #000 0%, transparent 62%);
          animation: gfGridIn 1.3s var(--ease-out) forwards;
        }
        @keyframes gfTwinkle { 0%,100% { opacity: 0.1; transform: scale(0.8); } 50% { opacity: 0.9; transform: scale(1.25); } }
        .gf-star {
          position: absolute; border-radius: 9999px; background: #d1fae5;
          box-shadow: 0 0 6px rgba(167,243,208,0.8);
          opacity: 0; animation: gfTwinkle 2.6s ease-in-out infinite;
        }

        /* ---------- Strokes (pathLength=1 => geometry independent) ---------- */
        @keyframes gfStroke { 0% { stroke-dashoffset: 1; } 100% { stroke-dashoffset: 0; } }
        .gf-stroke { stroke-dasharray: 1; stroke-dashoffset: 1; }
        .gf-house   { animation: gfStroke ${DRAW_MS}ms var(--ease-io) 0.1s forwards; }
        .gf-roof    { animation: gfStroke 700ms var(--ease-io) 1.0s forwards; }
        .gf-chimney { animation: gfStroke 600ms var(--ease-io) 1.1s forwards; }
        .gf-door    { animation: gfStroke 600ms var(--ease-io) 1.55s forwards; }
        .gf-ground  { animation: gfStroke 900ms var(--ease-io) 0.25s forwards; }

        /* Roof tile lines */
        @keyframes gfTiles { 0% { opacity: 0; } 100% { opacity: 1; } }
        .gf-tiles { opacity: 0; animation: gfTiles 0.8s var(--ease-out) 1.4s forwards; }

        /* ---------- Light pen ---------- */
        @keyframes gfPen {
          0% { offset-distance: 0%; opacity: 0; }
          6% { opacity: 1; }
          92% { opacity: 1; }
          100% { offset-distance: 100%; opacity: 0; }
        }
        .gf-pen {
          position: absolute; left: 0; top: 0; width: 8px; height: 8px; margin: -4px 0 0 -4px;
          border-radius: 9999px; background: #ecfdf5;
          box-shadow: 0 0 6px 2px rgba(110,231,183,0.95), 0 0 18px 6px rgba(52,211,153,0.55), 0 0 40px 12px rgba(20,184,166,0.25);
          offset-path: path('${HOUSE}'); offset-rotate: 0deg; offset-distance: 0%;
          opacity: 0; animation: gfPen ${DRAW_MS}ms var(--ease-io) 0.1s forwards;
        }

        /* ---------- Lights on ---------- */
        @keyframes gfInterior { 0% { opacity: 0; } 40% { opacity: 0.6; } 55% { opacity: 0.4; } 100% { opacity: 1; } }
        .gf-interior { opacity: 0; animation: gfInterior 0.9s var(--ease-out) 1.5s forwards; }

        @keyframes gfFlicker {
          0% { opacity: 0; } 30% { opacity: 0.9; } 42% { opacity: 0.35; } 60% { opacity: 1; } 100% { opacity: 1; }
        }
        .gf-window { opacity: 0; animation: gfFlicker 0.6s ease-out forwards; filter: drop-shadow(0 0 5px rgba(251,191,36,0.8)); }
        .gf-doorfill { opacity: 0; animation: gfFlicker 0.7s ease-out 2.0s forwards; }

        @keyframes gfSpill { 0% { opacity: 0; transform: scaleY(0.3); } 100% { opacity: 1; transform: scaleY(1); } }
        .gf-spill { opacity: 0; transform-origin: 100px 170px; animation: gfSpill 0.9s var(--ease-out) 2.05s forwards; }

        @keyframes gfBloom { 0% { opacity: 0; transform: scale(0.6); } 60% { opacity: 1; } 100% { opacity: 0.9; transform: scale(1); } }
        .gf-bloom {
          opacity: 0;
          background: radial-gradient(circle, rgba(52,211,153,0.22) 0%, rgba(20,184,166,0.08) 38%, transparent 68%);
          animation: gfBloom 1.2s var(--ease-out) 1.45s forwards;
        }
        @keyframes gfRing { 0% { opacity: 0.55; transform: scale(0.7); } 100% { opacity: 0; transform: scale(1.8); } }
        .gf-ring { opacity: 0; border: 1px solid rgba(52,211,153,0.5); animation: gfRing 1.2s var(--ease-out) 1.45s forwards; }

        /* ---------- Chimney smoke ---------- */
        @keyframes gfSmoke {
          0%   { opacity: 0;    transform: translate(0, 0) scale(0.5); }
          20%  { opacity: 0.38; }
          100% { opacity: 0;    transform: translate(18px, -54px) scale(2.4); }
        }
        .gf-smoke {
          position: absolute; left: 142px; top: 34px; width: 10px; height: 10px; margin: -5px 0 0 -5px;
          border-radius: 9999px; background: rgba(226,232,240,0.55); filter: blur(4px);
          opacity: 0; animation: gfSmoke 2.4s ease-out infinite;
        }

        /* ---------- Emblem ---------- */
        @keyframes gfLogoIn {
          0% { opacity: 0; transform: translateY(12px) scale(0.84); filter: blur(7px); }
          100% { opacity: 1; transform: translateY(0) scale(1); filter: blur(0); }
        }
        .gf-logo-in { opacity: 0; animation: gfLogoIn 0.9s var(--ease-out) 1.35s forwards; }

        /* ---------- Wordmark ---------- */
        @keyframes gfLetter { 0% { opacity: 0; transform: translateY(105%); } 100% { opacity: 1; transform: translateY(0); } }
        .gf-letter { display: inline-block; opacity: 0; animation: gfLetter 0.6s var(--ease-out) forwards; }

        /* ---------- Hairline ---------- */
        @keyframes gfHairline { 0% { transform: scaleX(0); } 100% { transform: scaleX(1); } }
        @keyframes gfShine { 0% { transform: translateX(-120%); } 100% { transform: translateX(340%); } }
        .gf-hairline { transform-origin: left center; transform: scaleX(0); animation: gfHairline 2.6s var(--ease-io) 0.1s forwards; }
        .gf-shine { transform: translateX(-120%); animation: gfShine 1.1s var(--ease-io) 1.9s forwards; }
      `}</style>

      {/* Backdrop */}
      <div
        className={`gf-root absolute inset-0 bg-[#080d0c] transition-opacity duration-[650ms] ease-[cubic-bezier(0.65,0,0.35,1)] ${exiting ? 'opacity-0' : 'opacity-100 pointer-events-auto'
          }`}
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 46%, rgba(20,184,166,0.09) 0%, rgba(8,13,12,1) 66%)',
        }}
      >
        <div className="gf-grid absolute inset-0" />
        {STARS.map((s, i) => (
          <span
            key={i}
            className="gf-star"
            style={{ left: s.l, top: s.t, width: s.s, height: s.s, animationDelay: `${s.d}s` }}
          />
        ))}
        <div
          className="absolute inset-0"
          style={{
            background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.55) 100%)',
          }}
        />
      </div>

      {/* Centerpiece */}
      <div className="gf-root relative z-10 flex flex-col items-center">
        <div className="relative flex items-center justify-center w-[200px] h-[200px]">
          {/* Bloom + ring */}
          <div className={`absolute -inset-20 rounded-full transition-opacity duration-300 ${fade}`}>
            <div className="gf-bloom absolute inset-0 rounded-full" />
          </div>
          <div className={`absolute inset-4 rounded-full transition-opacity duration-300 ${fade}`}>
            <div className="gf-ring absolute inset-0 rounded-full" />
          </div>

          {/* House */}
          <div className={`absolute inset-0 transition-opacity duration-300 ${fade}`}>
            <svg viewBox="0 0 200 200" className="absolute inset-0 w-full h-full overflow-visible" fill="none" aria-hidden="true">
              <defs>
                <linearGradient id="gfInterior" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(110,231,183,0.22)" />
                  <stop offset="60%" stopColor="rgba(52,211,153,0.08)" />
                  <stop offset="100%" stopColor="rgba(20,184,166,0.02)" />
                </linearGradient>
                <linearGradient id="gfStroke" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#a7f3d0" />
                  <stop offset="50%" stopColor="#34d399" />
                  <stop offset="100%" stopColor="#2dd4bf" />
                </linearGradient>
                <linearGradient id="gfGround" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="rgba(52,211,153,0)" />
                  <stop offset="100%" stopColor="rgba(110,231,183,0.9)" />
                </linearGradient>
                <linearGradient id="gfGroundR" x1="1" y1="0" x2="0" y2="0">
                  <stop offset="0%" stopColor="rgba(52,211,153,0)" />
                  <stop offset="100%" stopColor="rgba(110,231,183,0.9)" />
                </linearGradient>
                <linearGradient id="gfWarm" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fde68a" />
                  <stop offset="100%" stopColor="#f59e0b" />
                </linearGradient>
                <linearGradient id="gfSpillGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(253,224,71,0.45)" />
                  <stop offset="100%" stopColor="rgba(253,224,71,0)" />
                </linearGradient>
                <clipPath id="gfHouseClip">
                  <path d={HOUSE} />
                </clipPath>
              </defs>

              {/* Light spilling from the door onto the ground */}
              <path d="M 90 170 L 110 170 L 128 196 L 72 196 Z" fill="url(#gfSpillGrad)" className="gf-spill" />

              {/* Interior glow */}
              <path d={HOUSE} fill="url(#gfInterior)" className="gf-interior" />

              {/* Roof tile lines (clipped to the house) */}
              <g clipPath="url(#gfHouseClip)" className="gf-tiles" stroke="rgba(52,211,153,0.22)" strokeWidth="0.8">
                <path d="M 40 90 L 100 38 L 160 90" />
                <path d="M 40 82 L 100 32 L 160 82" />
                <path d="M 40 74 L 100 28 L 160 74" />
              </g>

              {/* Ghost outline */}
              <path d={HOUSE} stroke="rgba(52,211,153,0.10)" strokeWidth="1" strokeLinejoin="round" />

              {/* Windows + door fill */}
              <WindowPane x={50} delay={1.75} />
              <WindowPane x={136} delay={1.9} />
              <path
                d="M 90 170 L 90 151 A 10 10 0 0 1 110 151 L 110 170 Z"
                fill="url(#gfWarm)"
                opacity="0.9"
                className="gf-doorfill"
                style={{ filter: 'drop-shadow(0 0 6px rgba(251,191,36,0.8))' }}
              />

              <g style={{ filter: 'drop-shadow(0 0 5px rgba(52,211,153,0.45))' }}>
                {/* Ground line grows from the centre outwards */}
                <path d={GROUND_L} pathLength="1" stroke="url(#gfGround)" strokeWidth="1.2" strokeLinecap="round" className="gf-stroke gf-ground" />
                <path d={GROUND_R} pathLength="1" stroke="url(#gfGroundR)" strokeWidth="1.2" strokeLinecap="round" className="gf-stroke gf-ground" />

                {/* Main outline */}
                <path d={HOUSE} pathLength="1" stroke="url(#gfStroke)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="gf-stroke gf-house" />
                {/* Roof underside */}
                <path d={ROOF_INNER} pathLength="1" stroke="rgba(110,231,183,0.55)" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" className="gf-stroke gf-roof" />
                {/* Chimney */}
                <path d={CHIMNEY} pathLength="1" stroke="rgba(255,255,255,0.6)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" className="gf-stroke gf-chimney" />
                {/* Door */}
                <path d={DOOR} pathLength="1" stroke="rgba(253,230,138,0.9)" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" className="gf-stroke gf-door" />
              </g>
            </svg>

            {/* Light pen */}
            <span className="gf-pen" aria-hidden="true" />

            {/* Chimney smoke */}
            <span className="gf-smoke" style={{ animationDelay: '2.0s' }} />
            <span className="gf-smoke" style={{ animationDelay: '2.8s' }} />
            <span className="gf-smoke" style={{ animationDelay: '3.6s' }} />
          </div>

          {/* Flying emblem */}
          <div
            ref={logoRef}
            style={{
              ...(flightStyle || {}),
              transition: `transform ${FLIGHT_MS - 40}ms cubic-bezier(0.76, 0, 0.24, 1), opacity ${FLIGHT_MS - 40}ms ease`,
              willChange: 'transform, opacity',
            }}
            className="relative z-20 -mt-2 flex items-center justify-center w-[72px] h-[72px]"
          >
            <img
              src="/logo.webp"
              alt="Good Feel"
              className="w-full h-full object-contain gf-logo-in"
              onError={(e) => {
                e.currentTarget.src = '/favicon.png';
              }}
            />
          </div>
        </div>

        {/* Wordmark + hairline */}
        <div
          className={`flex flex-col items-center transition-all duration-300 ${exiting ? 'opacity-0 translate-y-1.5' : 'opacity-100 translate-y-0'
            }`}
        >
          <div className="mt-2 overflow-hidden" aria-hidden="true">
            <span className="flex text-sm font-medium uppercase tracking-[0.34em] text-zinc-200">
              {WORD.split('').map((ch, i) => (
                <span key={i} className="gf-letter" style={{ animationDelay: `${1.5 + i * 0.055}s` }}>
                  {ch === ' ' ? '\u00A0' : ch}
                </span>
              ))}
            </span>
          </div>

          <div className="relative mt-5 w-32 h-px bg-white/[0.07] overflow-hidden">
            <div className="absolute inset-0 bg-emerald-400/70 gf-hairline" />
            <div
              className="absolute inset-y-0 left-0 w-10 gf-shine"
              style={{ background: 'linear-gradient(90deg, transparent, rgba(236,253,245,0.95), transparent)' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default StartupSplashLoader;