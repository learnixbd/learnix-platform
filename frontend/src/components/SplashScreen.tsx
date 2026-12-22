import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { LearnixLogo } from './LearnixLogo';

interface SplashScreenProps {
  visible: boolean;
  onComplete: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ visible, onComplete }) => {
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      onComplete();
    }, 1850);
    return () => clearTimeout(timer);
  }, [visible, onComplete]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="learnix-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.04, filter: 'blur(8px)' }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#050816] overflow-hidden"
        >
          {/* Ambient radial indigo/purple glow */}
          <motion.div
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: [0.25, 0.65, 0.45], scale: [0.85, 1.15, 1.05] }}
            transition={{ duration: 1.6, ease: 'easeInOut' }}
            className="absolute w-[420px] h-[420px] rounded-full pointer-events-none"
            style={{
              background:
                'radial-gradient(circle, rgba(124,58,237,0.42) 0%, rgba(79,70,229,0.2) 45%, rgba(6,9,24,0) 75%)',
              filter: 'blur(42px)',
            }}
          />

          {/* Animated logo emblem */}
          <motion.div
            initial={{ opacity: 0, scale: 0.72 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 flex flex-col items-center"
          >
            <div className="relative">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 0.85, 0.4] }}
                transition={{ duration: 1.4, delay: 0.25 }}
                className="absolute -inset-4 rounded-3xl bg-violet-500/25 blur-2xl"
              />
              <LearnixLogo size={96} animated />
            </div>

            <motion.div
              initial={{ opacity: 0, y: 12, letterSpacing: '0.32em' }}
              animate={{ opacity: 1, y: 0, letterSpacing: '0.22em' }}
              transition={{ duration: 0.65, delay: 0.4, ease: [0.22, 1, 0.36, 1] }}
              className="mt-6 font-display text-2xl font-bold uppercase text-white"
            >
              LEARNIX
            </motion.div>

            <motion.div
              initial={{ scaleX: 0, opacity: 0 }}
              animate={{ scaleX: 1, opacity: 1 }}
              transition={{ duration: 0.75, delay: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="mt-3 h-[2px] w-28 origin-center rounded-full bg-gradient-to-r from-transparent via-violet-400 to-transparent"
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
