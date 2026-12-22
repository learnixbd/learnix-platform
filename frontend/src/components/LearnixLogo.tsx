import React from 'react';
import { motion } from 'framer-motion';

interface LearnixLogoProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

/**
 * Pure symbol-only Learnix geometric emblem (no text inside the icon).
 * Combines a futuristic folded prism / ascending knowledge chevron in Deep Indigo, Electric Purple & Violet-Blue.
 */
export const LearnixLogo: React.FC<LearnixLogoProps> = ({
  size = 40,
  animated = false,
  className = '',
}) => {
  const uid = React.useId().replace(/:/g, '');
  const gradMain = `lnx-main-${uid}`;
  const gradAccent = `lnx-accent-${uid}`;
  const gradGlow = `lnx-glow-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Learnix Symbol"
    >
      <defs>
        <linearGradient id={gradMain} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="48%" stopColor="#6366F1" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>
        <linearGradient id={gradAccent} x1="16" y1="52" x2="56" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4338CA" />
          <stop offset="55%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#A78BFA" />
        </linearGradient>
        <radialGradient id={gradGlow} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#7C3AED" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#1E1B4B" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Subtle rounded squircle container */}
      <rect
        x="3"
        y="3"
        width="58"
        height="58"
        rx="16"
        fill="#0B1026"
        stroke={`url(#${gradMain})`}
        strokeWidth="1.5"
        strokeOpacity="0.45"
      />
      <circle cx="32" cy="32" r="24" fill={`url(#${gradGlow})`} />

      {/* Primary vertical prism pillar */}
      {animated ? (
        <motion.path
          d="M19 15L29 11V39L19 45V15Z"
          fill={`url(#${gradMain})`}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        />
      ) : (
        <path d="M19 15L29 11V39L19 45V15Z" fill={`url(#${gradMain})`} />
      )}

      {/* Lower ascending base prism */}
      {animated ? (
        <motion.path
          d="M19 45L29 39H48L43 49H23L19 45Z"
          fill={`url(#${gradAccent})`}
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, delay: 0.18, ease: [0.22, 1, 0.36, 1] }}
        />
      ) : (
        <path d="M19 45L29 39H48L43 49H23L19 45Z" fill={`url(#${gradAccent})`} />
      )}

      {/* Floating spark / apex node */}
      {animated ? (
        <motion.path
          d="M36 17L47 24L36 31V17Z"
          fill="#C4B5FD"
          initial={{ opacity: 0, scale: 0.4 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.34, ease: [0.22, 1, 0.36, 1] }}
        />
      ) : (
        <path d="M36 17L47 24L36 31V17Z" fill="#C4B5FD" />
      )}
    </svg>
  );
};
