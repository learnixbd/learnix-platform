import React from 'react';
import { motion } from 'framer-motion';
import brandIconUrl from '../assets/learnix-brand-v27.png';
import wordmarkLightThemeUrl from '../assets/learnix-wordmark-light-v51.png';
import wordmarkDarkThemeUrl from '../assets/learnix-wordmark-dark-v51.png';

interface LearnixLogoProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

/**
 * Rounded Learnix brand symbol card.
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
 * Official Learnix custom brand wordmark with integrated purple emblem (1:1 matched with App Home header).
 */
export const LearnixWordmark: React.FC<LearnixWordmarkProps> = ({
  height = 30,
  isDark = false,
  className = '',
}) => {
  return (
    <img
      src={isDark ? wordmarkDarkThemeUrl : wordmarkLightThemeUrl}
      alt="Learnix"
      draggable={false}
      style={{ height, width: 'auto' }}
      className={`block object-contain select-none ${className}`}
    />
  );
};
