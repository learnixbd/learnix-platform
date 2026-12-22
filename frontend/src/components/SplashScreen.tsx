import React, { useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface SplashScreenProps {
  visible: boolean;
  onComplete: () => void;
}

const EXTRUDE_STEPS = [
  [8.0, 9.0],
  [7.2, 8.1],
  [6.4, 7.2],
  [5.6, 6.3],
  [4.8, 5.4],
  [4.0, 4.5],
  [3.2, 3.6],
  [2.4, 2.7],
  [1.6, 1.8],
  [0.8, 0.9],
];

const BASE_PATH = 'M36 210L88 180H178L154 222H56Z';
const STEM_PATH = 'M36 42L88 14V180L36 210Z';

export const SplashScreen: React.FC<SplashScreenProps> = ({ visible, onComplete }) => {
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      onComplete();
    }, 2600);
    return () => clearTimeout(timer);
  }, [visible, onComplete]);

  const dustParticles = useMemo(
    () =>
      Array.from({ length: 40 }, (_, i) => {
        const a = i * 2.4;
        const r = 80 + ((i * 37) % 110);
        return {
          key: i,
          cx: 100 + Math.cos(a) * r,
          cy: 125 + Math.sin(a) * r,
          r: 0.7 + (i % 3) * 0.6,
          fill: i % 3 ? '#b9a8ff' : '#9ff8ff',
        };
      }),
    [],
  );

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="learnix-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.04, filter: 'blur(8px)' }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#07061a] overflow-hidden select-none"
        >
          <style>{`
            .lnx-intro-svg { width: min(52vw, 230px); overflow: visible; }
            .lnx-intro-all { transform-origin: 100px 120px; animation: lnx-settle 1s 1.25s cubic-bezier(.2,.8,.2,1) both; }
            .lnx-intro-stem { transform-origin: 70px 180px; animation: lnx-drop 1.25s cubic-bezier(.16,1,.2,1) both; }
            .lnx-intro-base { transform-origin: 70px 180px; animation: lnx-slide 1.25s .15s cubic-bezier(.16,1,.2,1) both; }
            .lnx-intro-floor { animation: lnx-glow 2s 1.3s both; }
            .lnx-intro-dust { transform-origin: 100px 125px; animation: lnx-dust 1.8s 1.2s cubic-bezier(.1,.7,.3,1) both; }
            @keyframes lnx-drop {
              0% { opacity: 0; transform: translate(60px, -100vh) scale(7) rotate(25deg); }
              20% { opacity: 1; }
            }
            @keyframes lnx-slide {
              0% { opacity: 0; transform: translate(-100vw, 60vh) scale(7) rotate(-35deg); }
              20% { opacity: 1; }
            }
            @keyframes lnx-settle {
              35% { transform: scale(1.09); }
            }
            @keyframes lnx-glow {
              0% { opacity: 0; }
              30% { opacity: .9; }
              100% { opacity: .45; }
            }
            @keyframes lnx-dust {
              0% { opacity: 0; transform: scale(.2); }
              20% { opacity: 1; }
              100% { opacity: 0; transform: scale(1.5); }
            }
            @media (prefers-reduced-motion: reduce) {
              .lnx-intro-all, .lnx-intro-stem, .lnx-intro-base, .lnx-intro-floor, .lnx-intro-dust {
                animation: none !important;
              }
            }
          `}</style>

          <svg
            className="lnx-intro-svg"
            viewBox="0 0 200 240"
            role="img"
            aria-label="Learnix L logo"
          >
            <defs>
              <linearGradient id="lnx-a" x1="0" y1="0" x2="1" y2="1">
                <stop stopColor="#e9e4ff" />
                <stop offset=".35" stopColor="#9b7bff" />
                <stop offset="1" stopColor="#4320d0" />
              </linearGradient>
              <linearGradient id="lnx-b" x1="0" y1="1" x2="1" y2="0">
                <stop stopColor="#5b2fe0" />
                <stop offset=".55" stopColor="#2fb8f5" />
                <stop offset="1" stopColor="#b5fbff" />
              </linearGradient>
              <linearGradient id="lnx-rim" x1="0" y1="0" x2="1" y2="1">
                <stop stopColor="#fff" />
                <stop offset=".5" stopColor="#fff" stopOpacity=".1" />
                <stop offset="1" stopColor="#8ff6ff" />
              </linearGradient>
              <radialGradient id="lnx-g">
                <stop stopColor="#6a47ff" stopOpacity=".55" />
                <stop offset="1" stopColor="#6a47ff" stopOpacity="0" />
              </radialGradient>
            </defs>

            <g>
              {dustParticles.map((p) => (
                <circle
                  key={p.key}
                  className="lnx-intro-dust"
                  cx={p.cx}
                  cy={p.cy}
                  r={p.r}
                  fill={p.fill}
                />
              ))}
            </g>

            <ellipse className="lnx-intro-floor" cx="108" cy="250" rx="90" ry="9" fill="url(#lnx-g)" />

            <g className="lnx-intro-all">
              <g className="lnx-intro-base">
                {EXTRUDE_STEPS.map(([dx, dy], idx) => (
                  <path
                    key={`b-${idx}`}
                    d={BASE_PATH}
                    transform={`translate(${dx} ${dy})`}
                    fill="#1c0d68"
                  />
                ))}
                <path d={BASE_PATH} fill="url(#lnx-b)" />
                <path d={BASE_PATH} fill="none" stroke="url(#lnx-rim)" strokeWidth="1.2" />
              </g>

              <g className="lnx-intro-stem">
                {EXTRUDE_STEPS.map(([dx, dy], idx) => (
                  <path
                    key={`s-${idx}`}
                    d={STEM_PATH}
                    transform={`translate(${dx} ${dy})`}
                    fill="#1c0d68"
                  />
                ))}
                <path d={STEM_PATH} fill="url(#lnx-a)" />
                <path d={STEM_PATH} fill="none" stroke="url(#lnx-rim)" strokeWidth="1.2" />
              </g>
            </g>
          </svg>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
