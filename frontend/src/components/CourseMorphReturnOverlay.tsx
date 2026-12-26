import React, { useLayoutEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { consumeGatePosterExit } from '../lib/courseGateTransition';

interface ActiveReturnFlight {
  thumbSrc: string;
  from: { left: number; top: number; width: number; height: number };
  to: { left: number; top: number; width: number; height: number };
  targetEl: HTMLElement;
}

/**
 * Smoothly flies the CourseAuthGatePage poster back into its original card slot
 * when the visitor presses Browser Back or clicks the top-left Learnix brand logo.
 */
export const CourseMorphReturnOverlay: React.FC = () => {
  const location = useLocation();
  const [flight, setFlight] = useState<ActiveReturnFlight | null>(null);

  useLayoutEffect(() => {
    if (location.pathname.startsWith('/join/')) {
      setFlight(null);
      return;
    }

    const exitSnap = consumeGatePosterExit();
    if (!exitSnap) return;

    let cancelled = false;
    let attempts = 0;

    const tryAttachToCard = () => {
      if (cancelled) return;
      const selector = `[data-course-morph-slug="${CSS.escape(exitSnap.slug)}"]`;
      const cardBox = document.querySelector<HTMLElement>(selector);

      if (cardBox) {
        const r = cardBox.getBoundingClientRect();
        if (
          r.width > 20 &&
          r.height > 20 &&
          r.bottom > 0 &&
          r.top < window.innerHeight
        ) {
          cardBox.style.opacity = '0';
          setFlight({
            thumbSrc: exitSnap.thumbSrc,
            from: exitSnap.rect,
            to: { left: r.left, top: r.top, width: r.width, height: r.height },
            targetEl: cardBox,
          });
          return;
        }
      }

      attempts += 1;
      if (attempts < 14) {
        window.requestAnimationFrame(tryAttachToCard);
      }
    };

    tryAttachToCard();

    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

  if (!flight) return null;

  const dx = flight.from.left - flight.to.left;
  const dy = flight.from.top - flight.to.top;
  const sx = flight.from.width / flight.to.width;
  const sy = flight.from.height / flight.to.height;

  const finishFlight = () => {
    try {
      flight.targetEl.style.opacity = '';
    } catch {
      // ignore
    }
    setFlight(null);
  };

  return (
    <motion.div
      aria-hidden="true"
      initial={{
        x: dx,
        y: dy,
        scaleX: sx,
        scaleY: sy,
      }}
      animate={{
        x: 0,
        y: 0,
        scaleX: 1,
        scaleY: 1,
      }}
      transition={{
        duration: 0.46,
        ease: [0.22, 1, 0.36, 1],
      }}
      onAnimationComplete={finishFlight}
      style={{
        position: 'fixed',
        left: flight.to.left,
        top: flight.to.top,
        width: flight.to.width,
        height: flight.to.height,
        transformOrigin: '0 0',
        zIndex: 80,
      }}
      className="pointer-events-none overflow-hidden rounded-xl border border-white/15 bg-slate-900 shadow-2xl will-change-transform"
    >
      <img
        src={flight.thumbSrc}
        alt=""
        decoding="sync"
        className="h-full w-full object-cover object-center"
      />
    </motion.div>
  );
};
