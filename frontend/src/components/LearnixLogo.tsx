import React from 'react';
import { motion } from 'framer-motion';

interface LearnixLogoProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

/**
 * Learnix brand symbol emblem (no text inside the icon).
 */
export const LearnixLogo: React.FC<LearnixLogoProps> = ({
  size = 40,
  animated = false,
  className = '',
}) => {
  const radius = Math.max(6, Math.round(size * 0.22));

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
        className={`block object-cover select-none shadow-[0_8px_24px_rgba(99,102,241,0.35)] ring-1 ring-white/15 ${className}`}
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
      className={`block object-cover select-none shadow-[0_4px_14px_rgba(99,102,241,0.22)] ring-1 ring-black/10 ${className}`}
    />
  );
};
