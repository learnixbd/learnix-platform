import React from 'react';
import { motion } from 'framer-motion';

interface LearnixLogoProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

/**
 * Rounded Learnix brand symbol card (no text inside the icon).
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
        src="/learnix-logo.png"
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
      src="/learnix-logo.png"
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
      src={isDark ? '/learnix-wordmark-white.png' : '/learnix-wordmark-dark.png'}
      alt="learnix"
      draggable={false}
      style={{ height, width: 'auto' }}
      className={`block object-contain select-none ${className}`}
    />
  );
};
