import React from 'react';
import { motion } from 'framer-motion';
import brandIconUrl from '../assets/learnix-brand-v27.png';
import wordmarkDarkUrl from '../assets/learnix-wordmark-dark-v27.png';
import wordmarkWhiteUrl from '../assets/learnix-wordmark-white-v27.png';

interface LearnixLogoProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

/**
 * Rounded Learnix brand symbol card (Vite content-hashed asset so browsers & CDN never serve stale cache).
 */
export const LearnixLogo: React.FC<LearnixLogoProps> = ({
  size = 40,
  animated = false,
  className = '',
}) => {
  const radius = Math.max(10, Math.round(size * 0.32));

  if (animated) {
    return (
      <motion.img
        src={brandIconUrl}
        alt="Learnix"
        width={size}
        height={size}
        draggable={false}
        style={{
          width: size,
          height: size,
          borderRadius: radius,
        }}
        className={`block object-cover select-none shadow-[0_8px_22px_rgba(122,24,234,0.32)] ring-1 ring-white/20 ${className}`}
        initial={{ opacity: 0, scale: 0.78 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      />
    );
  }

  return (
    <img
      src={brandIconUrl}
      alt="Learnix"
      width={size}
      height={size}
      draggable={false}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
      }}
      className={`block object-cover select-none shadow-[0_4px_14px_rgba(122,24,234,0.24)] ring-1 ring-black/10 ${className}`}
    />
  );
};

interface LearnixWordmarkProps {
  height?: number;
  isDark?: boolean;
  className?: string;
}

/**
 * Custom Learnix geometric brand wordmark extracted directly from the official brand artwork.
 */
export const LearnixWordmark: React.FC<LearnixWordmarkProps> = ({
  height = 20,
  isDark = false,
  className = '',
}) => {
  return (
    <img
      src={isDark ? wordmarkWhiteUrl : wordmarkDarkUrl}
      alt="learnix"
      draggable={false}
      style={{ height, width: 'auto' }}
      className={`block object-contain select-none ${className}`}
    />
  );
};
