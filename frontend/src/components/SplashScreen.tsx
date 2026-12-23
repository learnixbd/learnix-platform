import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface SplashScreenProps {
  visible: boolean;
  onComplete: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ visible, onComplete }) => {
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => {
      onComplete();
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [visible, onComplete]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="learnix-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.03, filter: 'blur(6px)' }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden select-none"
          style={{ background: 'linear-gradient(155deg, #7600ff, #7a18ea, #7e37cf, #825ab1)' }}
        >
          <iframe
            src="/intro/learnix-intro.html?v=1.0.27"
            title="Learnix Intro"
            className="h-full w-full border-0 pointer-events-none"
            tabIndex={-1}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
};
