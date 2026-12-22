import React from 'react';

export interface AvatarConfig {
  hair: number;        // 0..15
  hairColor: string;
  facialHair: number;  // 0..3
  facialHairColor: string;
  beard: number;       // 0..5
  beardColor: string;
  glasses: number;     // 0..11
  glassesColor: string;
  shirtColor: string;
  pet: number;         // 0..2
  accessory: number;   // 0..3
  hat: number;         // 0..14
  bgColor: string;
}

export const DEFAULT_AVATAR_CONFIG: AvatarConfig = {
  hair: 0,
  hairColor: '#111827',
  facialHair: 0,
  facialHairColor: '#111827',
  beard: 0,
  beardColor: '#111827',
  glasses: 0,
  glassesColor: '#0F172A',
  shirtColor: '#0B7B9E',
  pet: 0,
  accessory: 0,
  hat: 0,
  bgColor: '#A5A6F6',
};

export const HAIR_COLORS = ['#111827', '#452719', '#A85B0A', '#FFFFFF', '#9333EA'];
export const GLASSES_COLORS = ['#0F172A', '#EF4444', '#38BDF8', '#16A34A', '#9333EA', '#F97316', '#F472B6'];
export const SHIRT_COLORS = ['#0B7B9E', '#7E22CE', '#B91C1C', '#262626', '#00A651', '#FFFFFF'];
export const BG_COLORS = ['#A5A6F6', '#BFDBFE', '#BBF7D0', '#FDE68A', '#FECDD3', '#E9D5FF', '#FED7AA', '#E2E8F0'];

const PREFIX = 'learnix-avatar:';

export function isCustomAvatar(avatarUrl: string | null | undefined): boolean {
  return typeof avatarUrl === 'string' && avatarUrl.startsWith(PREFIX);
}

export function parseAvatarConfig(avatarUrl: string | null | undefined): AvatarConfig {
  if (!isCustomAvatar(avatarUrl)) return { ...DEFAULT_AVATAR_CONFIG };
  try {
    const raw = JSON.parse((avatarUrl as string).slice(PREFIX.length));
    return {
      hair: typeof raw.hair === 'number' ? raw.hair : DEFAULT_AVATAR_CONFIG.hair,
      hairColor: typeof raw.hairColor === 'string' ? raw.hairColor : DEFAULT_AVATAR_CONFIG.hairColor,
      facialHair: typeof raw.facialHair === 'number' ? raw.facialHair : DEFAULT_AVATAR_CONFIG.facialHair,
      facialHairColor: typeof raw.facialHairColor === 'string' ? raw.facialHairColor : DEFAULT_AVATAR_CONFIG.facialHairColor,
      beard: typeof raw.beard === 'number' ? raw.beard : DEFAULT_AVATAR_CONFIG.beard,
      beardColor: typeof raw.beardColor === 'string' ? raw.beardColor : DEFAULT_AVATAR_CONFIG.beardColor,
      glasses: typeof raw.glasses === 'number' ? raw.glasses : DEFAULT_AVATAR_CONFIG.glasses,
      glassesColor: typeof raw.glassesColor === 'string' ? raw.glassesColor : DEFAULT_AVATAR_CONFIG.glassesColor,
      shirtColor: typeof raw.shirtColor === 'string' ? raw.shirtColor : DEFAULT_AVATAR_CONFIG.shirtColor,
      pet: typeof raw.pet === 'number' ? raw.pet : DEFAULT_AVATAR_CONFIG.pet,
      accessory: typeof raw.accessory === 'number' ? raw.accessory : DEFAULT_AVATAR_CONFIG.accessory,
      hat: typeof raw.hat === 'number' ? raw.hat : DEFAULT_AVATAR_CONFIG.hat,
      bgColor: typeof raw.bgColor === 'string' ? raw.bgColor : DEFAULT_AVATAR_CONFIG.bgColor,
    };
  } catch {
    return { ...DEFAULT_AVATAR_CONFIG };
  }
}

export function serializeAvatarConfig(cfg: AvatarConfig): string {
  return PREFIX + JSON.stringify(cfg);
}

function renderHairBack(hair: number, color: string) {
  switch (hair) {
    case 1: // Long straight back
    case 6: // Side long
    case 7: // Shoulder bob
    case 8: // Straight long
      return <rect x="64" y="62" width="112" height="122" rx="28" fill={color} />;
    case 2: // Curly afro
    case 4: // Fluffy curly
      return (
        <g fill={color}>
          <circle cx="72" cy="86" r="24" />
          <circle cx="168" cy="86" r="24" />
          <circle cx="68" cy="122" r="22" />
          <circle cx="172" cy="122" r="22" />
          <circle cx="92" cy="60" r="24" />
          <circle cx="148" cy="60" r="24" />
          <circle cx="120" cy="54" r="26" />
        </g>
      );
    case 5: // Pigtails
      return (
        <g fill={color}>
          <circle cx="60" cy="94" r="18" />
          <circle cx="180" cy="94" r="18" />
          <path d="M52 104 Q44 128 56 138" stroke={color} strokeWidth="14" strokeLinecap="round" fill="none" />
          <path d="M188 104 Q196 128 184 138" stroke={color} strokeWidth="14" strokeLinecap="round" fill="none" />
        </g>
      );
    case 13: // Twin high buns
      return (
        <g fill={color}>
          <circle cx="78" cy="58" r="18" />
          <circle cx="162" cy="58" r="18" />
          <rect x="68" y="72" width="104" height="106" rx="24" />
        </g>
      );
    case 15: // Braids
      return (
        <g fill={color}>
          <path d="M74 96 C62 124 60 148 52 162" stroke={color} strokeWidth="14" strokeLinecap="round" fill="none" />
          <path d="M166 96 C178 124 180 148 188 162" stroke={color} strokeWidth="14" strokeLinecap="round" fill="none" />
        </g>
      );
    default:
      return null;
  }
}

function renderHairFront(hair: number, color: string) {
  switch (hair) {
    case 0: // Classic side-swept (default)
      return (
        <g fill={color}>
          <path d="M68 102 V76 C68 58 84 52 104 52 C110 46 126 46 146 52 C164 56 174 68 176 86 C176 92 172 98 166 96 C150 92 122 86 106 72 C88 70 76 80 74 102 Z" />
          <rect x="68" y="88" width="8" height="22" rx="4" />
          <rect x="164" y="88" width="8" height="20" rx="4" />
        </g>
      );
    case 1: // Full sleek hair
      return <path d="M66 96 C66 58 92 48 120 48 C148 48 174 58 174 96 C160 76 140 72 120 72 C100 72 80 76 66 96 Z" fill={color} />;
    case 2: // Curly top
      return (
        <g fill={color}>
          <circle cx="92" cy="64" r="18" />
          <circle cx="120" cy="58" r="20" />
          <circle cx="148" cy="64" r="18" />
        </g>
      );
    case 3: // Pompadour / quiff
      return (
        <path d="M72 98 V74 C72 52 96 42 124 44 C150 46 168 58 168 82 C154 72 132 68 112 72 C92 76 80 84 72 98 Z" fill={color} />
      );
    case 4: // Soft wavy
      return <path d="M68 94 C68 54 96 48 120 48 C144 48 172 54 172 94 C156 76 138 74 120 76 C102 74 84 76 68 94 Z" fill={color} />;
    case 5: // Pigtail bangs
      return <path d="M70 96 C70 58 94 50 120 50 C146 50 170 58 170 96 C152 80 134 76 120 78 C106 76 88 80 70 96 Z" fill={color} />;
    case 6: // Side parted long
      return <path d="M66 102 C66 56 92 48 120 48 C148 48 174 56 174 102 C154 78 114 70 66 102 Z" fill={color} />;
    case 7: // Middle part bob
      return (
        <path d="M66 102 C66 56 92 48 120 48 C148 48 174 56 174 102 C158 84 134 74 120 66 C106 74 82 84 66 102 Z" fill={color} />
      );
    case 8: // Straight bangs
      return <path d="M68 90 C68 54 94 48 120 48 C146 48 172 54 172 90 H68 Z" fill={color} />;
    case 9: // Top bun / undercut
      return (
        <g fill={color}>
          <circle cx="120" cy="46" r="14" />
          <path d="M74 92 C74 60 94 54 120 54 C146 54 166 60 166 92 C150 76 90 76 74 92 Z" />
        </g>
      );
    case 10: // Bowl cut
      return <path d="M68 94 C68 54 94 48 120 48 C146 48 172 54 172 94 C150 86 90 86 68 94 Z" fill={color} />;
    case 11: // Messy spikes
      return (
        <path d="M68 96 L74 68 L90 54 L104 62 L120 44 L136 60 L152 52 L166 70 L172 96 C152 78 88 78 68 96 Z" fill={color} />
      );
    case 12: // Short buzz
      return <path d="M72 94 C72 60 94 54 120 54 C146 54 168 60 168 94 C154 74 86 74 72 94 Z" fill={color} />;
    case 13: // Twin high buns front
      return <path d="M70 92 C70 58 94 50 120 50 C146 50 170 58 170 92 C150 78 90 78 70 92 Z" fill={color} />;
    case 14: // Spiky anime
      return (
        <path d="M66 98 L62 72 L82 62 L92 46 L112 58 L126 42 L142 58 L162 50 L174 74 L172 98 C154 80 86 80 66 98 Z" fill={color} />
      );
    case 15: // Hijab / scarf wrap style
      return (
        <path
          d="M66 102 C66 56 92 48 120 48 C148 48 174 56 174 102 C156 80 136 74 120 74 C104 74 84 80 66 102 Z"
          fill={color}
        />
      );
    default:
      return null;
  }
}

function renderFacialHair(style: number, color: string) {
  switch (style) {
    case 1: // Thin straight mustache
      return (
        <g fill={color}>
          <rect x="98" y="142" width="18" height="5" rx="2.5" />
          <rect x="124" y="142" width="18" height="5" rx="2.5" />
        </g>
      );
    case 2: // Soul patch / tiny dot
      return <rect x="115" y="160" width="10" height="8" rx="3" fill={color} />;
    case 3: // Classic curled mustache
      return (
        <path
          d="M90 144 C98 152 112 150 120 143 C128 150 142 152 150 144 C146 158 128 160 120 151 C112 160 94 158 90 144 Z"
          fill={color}
        />
      );
    default:
      return null;
  }
}

function renderBeard(style: number, color: string) {
  switch (style) {
    case 1: // Chin strap
      return (
        <path
          d="M72 138 V152 C72 172 90 180 120 180 C150 180 168 172 168 152 V138 H158 V150 C158 164 144 170 120 170 C96 170 82 164 82 150 V138 Z"
          fill={color}
        />
      );
    case 2: // Full thick beard
      return (
        <path
          d="M72 134 V156 C72 184 94 196 120 196 C146 196 168 184 168 156 V134 H156 V150 C156 164 144 170 120 170 C96 170 84 164 84 150 V134 Z"
          fill={color}
        />
      );
    case 3: // Goatee triangle
      return <path d="M98 162 L120 188 L142 162 Q120 170 98 162 Z" fill={color} />;
    case 4: // Full box beard with mouth cutout
      return (
        <path
          d="M72 136 V158 C72 178 92 186 120 186 C148 186 168 178 168 158 V136 H156 V150 C156 160 144 164 120 164 C96 164 84 160 84 150 V136 Z"
          fill={color}
        />
      );
    case 5: // Pointed goatee
      return (
        <path
          d="M96 150 H144 V168 C144 180 132 190 120 192 C108 190 96 180 96 168 Z"
          fill={color}
        />
      );
    default:
      return null;
  }
}

function renderGlasses(style: number, color: string) {
  if (style === 0) return null;
  const isSunglasses = style >= 8;
  const fill = isSunglasses ? '#111827' : 'rgba(255,255,255,0.18)';
  const sw = style % 2 === 0 ? 4 : 3;

  if (style === 1 || style === 2 || style === 5 || style === 9 || style === 10) {
    // Round / Oval frames
    const r = style === 5 ? 16 : 14;
    return (
      <g stroke={color} strokeWidth={sw} fill={fill}>
        <circle cx="98" cy="112" r={r} />
        <circle cx="142" cy="112" r={r} />
        <line x1={98 + r} y1="112" x2={142 - r} y2="112" />
        <line x1="72" y1="110" x2={98 - r} y2="112" />
        <line x1={142 + r} y1="112" x2="168" y2="110" />
        {isSunglasses && (
          <>
            <line x1="91" y1="105" x2="103" y2="117" stroke="rgba(255,255,255,0.45)" strokeWidth="2.5" />
            <line x1="135" y1="105" x2="147" y2="117" stroke="rgba(255,255,255,0.45)" strokeWidth="2.5" />
          </>
        )}
      </g>
    );
  }

  // Square / Aviator / Cat-eye frames
  const rx = style === 7 || style === 8 ? 8 : 5;
  return (
    <g stroke={color} strokeWidth={sw} fill={fill}>
      <rect x="82" y="99" width="32" height="24" rx={rx} />
      <rect x="126" y="99" width="32" height="24" rx={rx} />
      <line x1="114" y1="109" x2="126" y2="109" />
      <line x1="72" y1="108" x2="82" y2="108" />
      <line x1="158" y1="108" x2="168" y2="108" />
      {isSunglasses && (
        <>
          <line x1="89" y1="104" x2="100" y2="117" stroke="rgba(255,255,255,0.45)" strokeWidth="2.5" />
          <line x1="133" y1="104" x2="144" y2="117" stroke="rgba(255,255,255,0.45)" strokeWidth="2.5" />
        </>
      )}
    </g>
  );
}

function renderAccessory(acc: number) {
  if (acc === 0) return null;
  const bandColor = acc === 1 ? '#1E3A8A' : acc === 2 ? '#EA580C' : '#15803D';
  const cupColor = acc === 1 ? '#3B82F6' : acc === 2 ? '#FACC15' : '#22C55E';
  return (
    <g>
      <path d="M64 114 C64 60 90 44 120 44 C150 44 176 60 176 114" fill="none" stroke={bandColor} strokeWidth="9" strokeLinecap="round" />
      <rect x="52" y="102" width="16" height="32" rx="8" fill={cupColor} stroke={bandColor} strokeWidth="3" />
      <rect x="172" y="102" width="16" height="32" rx="8" fill={cupColor} stroke={bandColor} strokeWidth="3" />
    </g>
  );
}

function renderHat(hat: number) {
  switch (hat) {
    case 1: // Red cap
      return (
        <g>
          <path d="M68 82 C68 48 92 40 120 40 C148 40 172 48 172 82 Z" fill="#DC2626" />
          <path d="M62 82 Q120 72 184 84 Q120 90 62 82 Z" fill="#991B1B" />
          <circle cx="120" cy="62" r="5" fill="#FFFFFF" />
        </g>
      );
    case 2: // White cap
      return (
        <g>
          <path d="M68 82 C68 48 92 40 120 40 C148 40 172 48 172 82 Z" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="2" />
          <path d="M62 82 Q120 72 184 84 Q120 90 62 82 Z" fill="#E2E8F0" />
          <circle cx="120" cy="60" r="5" fill="#EF4444" />
        </g>
      );
    case 3: // Black cap
      return (
        <g>
          <path d="M68 82 C68 48 92 40 120 40 C148 40 172 48 172 82 Z" fill="#1E293B" />
          <path d="M62 82 Q120 72 184 84 Q120 90 62 82 Z" fill="#0F172A" />
          <circle cx="120" cy="62" r="4" fill="#FFFFFF" />
        </g>
      );
    case 4: // Astronaut helmet
      return (
        <g>
          <circle cx="120" cy="112" r="64" fill="none" stroke="#E2E8F0" strokeWidth="10" />
          <path d="M74 90 Q120 66 166 90" fill="none" stroke="#94A3B8" strokeWidth="4" />
        </g>
      );
    case 5: // Orange headband
      return (
        <g>
          <rect x="68" y="68" width="104" height="18" rx="9" fill="#FB923C" />
          <circle cx="120" cy="77" r="5" fill="#FEF08A" />
        </g>
      );
    case 6: // Pink sun hat
      return (
        <g>
          <ellipse cx="120" cy="78" rx="70" ry="14" fill="#DB2777" />
          <path d="M80 78 C80 48 100 42 120 42 C140 42 160 48 160 78 Z" fill="#EC4899" />
        </g>
      );
    case 7: // Cute blue bow
      return (
        <g transform="translate(148, 52) rotate(18)">
          <polygon points="0,12 -18,0 -18,24" fill="#38BDF8" />
          <polygon points="0,12 18,0 18,24" fill="#0284C7" />
          <circle cx="0" cy="12" r="5" fill="#0369A1" />
        </g>
      );
    case 8: // Space visor helmet
      return (
        <g>
          <path d="M64 114 C64 56 88 42 120 42 C152 42 176 56 176 114" fill="none" stroke="#1E3A8A" strokeWidth="14" />
          <rect x="74" y="62" width="92" height="24" rx="12" fill="#1D4ED8" opacity="0.85" />
        </g>
      );
    case 9: // Golden crown
      return (
        <g>
          <polygon points="86,74 92,44 108,60 120,38 132,60 148,44 154,74" fill="#FACC15" stroke="#CA8A04" strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="120" cy="64" r="4" fill="#EF4444" />
        </g>
      );
    case 10: // Purple beanie
      return (
        <g>
          <path d="M68 82 C68 46 92 38 120 38 C148 38 172 46 172 82 Z" fill="#6366F1" />
          <rect x="66" y="72" width="108" height="14" rx="7" fill="#4338CA" />
        </g>
      );
    case 11: // Purple beanie with badge
      return (
        <g>
          <path d="M68 82 C68 46 92 38 120 38 C148 38 172 46 172 82 Z" fill="#7C3AED" />
          <rect x="66" y="72" width="108" height="14" rx="7" fill="#5B21B6" />
          <circle cx="152" cy="79" r="5" fill="#FACC15" />
        </g>
      );
    case 12: // Blue sport visor
      return (
        <g>
          <rect x="68" y="64" width="104" height="16" rx="8" fill="#2563EB" />
          <rect x="86" y="68" width="68" height="8" rx="4" fill="#93C5FD" />
        </g>
      );
    case 13: // Pink fedora
      return (
        <g>
          <rect x="58" y="74" width="124" height="10" rx="5" fill="#F472B6" />
          <path d="M80 76 L88 46 H152 L160 76 Z" fill="#EC4899" />
          <rect x="84" y="66" width="72" height="6" fill="#BE185D" />
        </g>
      );
    case 14: // Straw sunhat
      return (
        <g>
          <ellipse cx="120" cy="78" rx="74" ry="14" fill="#D97706" />
          <path d="M82 76 C82 46 100 40 120 40 C140 40 158 46 158 76 Z" fill="#F59E0B" />
          <rect x="82" y="68" width="76" height="7" fill="#92400E" />
        </g>
      );
    default:
      return null;
  }
}

function renderPet(pet: number) {
  if (pet === 1) {
    // Cute hatched chick on right shoulder
    return (
      <g transform="translate(174, 174)">
        <circle cx="22" cy="20" r="16" fill="#FACC15" />
        <polygon points="22,2 18,10 26,10" fill="#F59E0B" />
        <circle cx="16" cy="18" r="2.3" fill="#111827" />
        <circle cx="28" cy="18" r="2.3" fill="#111827" />
        <polygon points="22,20 18,25 26,25" fill="#EA580C" />
        <path d="M6 26 L12 34 L18 28 L24 34 L30 28 L38 26 C38 38 30 44 22 44 C14 44 6 38 6 26 Z" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
      </g>
    );
  }
  if (pet === 2) {
    // Cute white puppy on right shoulder
    return (
      <g transform="translate(172, 172)">
        <ellipse cx="12" cy="12" rx="6" ry="9" fill="#E2E8F0" />
        <ellipse cx="34" cy="12" rx="6" ry="9" fill="#E2E8F0" />
        <circle cx="23" cy="24" r="18" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
        <circle cx="17" cy="21" r="2.5" fill="#111827" />
        <circle cx="29" cy="21" r="2.5" fill="#111827" />
        <ellipse cx="23" cy="26" rx="3.5" ry="2.5" fill="#111827" />
        <ellipse cx="23" cy="31" rx="3" ry="4" fill="#F472B6" />
      </g>
    );
  }
  return null;
}

export const LearnixAvatar: React.FC<{
  config: AvatarConfig;
  size?: number;
  className?: string;
  rounded?: boolean;
}> = ({ config, size = 180, className = '', rounded = false }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 240 240"
      className={className}
      style={{ borderRadius: rounded ? '9999px' : undefined, display: 'block' }}
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width="240" height="240" fill={config.bgColor || DEFAULT_AVATAR_CONFIG.bgColor} />

      {/* Back Hair */}
      {renderHairBack(config.hair, config.hairColor)}

      {/* Neck & Shirt */}
      <rect x="100" y="170" width="40" height="28" rx="10" fill="#F4A8A8" />
      <path
        d="M58 240 L68 202 C74 188 94 184 120 184 C146 184 166 188 172 202 L182 240 Z"
        fill={config.shirtColor || DEFAULT_AVATAR_CONFIG.shirtColor}
        stroke={config.shirtColor === '#FFFFFF' ? '#CBD5E1' : 'none'}
        strokeWidth="2"
      />
      {/* Collar */}
      <rect x="96" y="178" width="48" height="14" rx="7" fill={config.shirtColor || DEFAULT_AVATAR_CONFIG.shirtColor} />

      {/* Ears */}
      <circle cx="68" cy="118" r="11" fill="#F7B7B7" />
      <path d="M66 114 C63 116 63 121 66 123" stroke="#D98A8A" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      <circle cx="172" cy="118" r="11" fill="#F7B7B7" />
      <path d="M174 114 C177 116 177 121 174 123" stroke="#D98A8A" strokeWidth="2.5" fill="none" strokeLinecap="round" />

      {/* Face */}
      <rect x="72" y="66" width="96" height="114" rx="26" fill="#FFC5C5" />

      {/* Eyebrows */}
      <path d="M84 96 Q98 87 110 95" stroke="#1E293B" strokeWidth="5.5" strokeLinecap="round" fill="none" />
      <path d="M130 95 Q142 87 156 96" stroke="#1E293B" strokeWidth="5.5" strokeLinecap="round" fill="none" />

      {/* Eyes */}
      <rect x="85" y="106" width="26" height="12" rx="6" fill="#FFFFFF" />
      <circle cx="101" cy="112" r="5" fill="#111827" />
      <circle cx="103" cy="110" r="1.6" fill="#FFFFFF" />

      <rect x="129" y="106" width="26" height="12" rx="6" fill="#FFFFFF" />
      <circle cx="139" cy="112" r="5" fill="#111827" />
      <circle cx="141" cy="110" r="1.6" fill="#FFFFFF" />

      {/* Nose */}
      <path d="M120 110 V128 C120 132 126 133 126 129" stroke="#D98A8A" strokeWidth="3.5" strokeLinecap="round" fill="none" />

      {/* Beard (under mouth) */}
      {renderBeard(config.beard, config.beardColor)}

      {/* Smile */}
      <path d="M100 152 Q122 158 142 145" stroke="#C97C7C" strokeWidth="5.5" strokeLinecap="round" fill="none" />

      {/* Facial Hair */}
      {renderFacialHair(config.facialHair, config.facialHairColor)}

      {/* Front Hair */}
      {renderHairFront(config.hair, config.hairColor)}

      {/* Glasses */}
      {renderGlasses(config.glasses, config.glassesColor)}

      {/* Accessory (Headphones) */}
      {renderAccessory(config.accessory)}

      {/* Hat */}
      {renderHat(config.hat)}

      {/* Pet */}
      {renderPet(config.pet)}
    </svg>
  );
};

export const AvatarOptionThumb: React.FC<{
  category: 'hair' | 'facialHair' | 'beard' | 'glasses' | 'pet' | 'accessory' | 'hat';
  index: number;
  color: string;
}> = ({ category, index, color }) => {
  return (
    <svg width="56" height="56" viewBox="0 0 240 240" className="mx-auto block">
      {category === 'pet' && index > 0 ? (
        <g transform="translate(-86, -86) scale(1.1)">{renderPet(index)}</g>
      ) : (
        <>
          {category === 'hair' && renderHairBack(index, color)}
          <circle cx="68" cy="118" r="10" fill="#F7B7B7" />
          <circle cx="172" cy="118" r="10" fill="#F7B7B7" />
          <rect x="72" y="66" width="96" height="114" rx="26" fill="#FFC5C5" />
          {category === 'hair' && renderHairFront(index, color)}
          {category === 'facialHair' && renderFacialHair(index, color)}
          {category === 'beard' && renderBeard(index, color)}
          {category === 'glasses' && renderGlasses(index, color)}
          {category === 'accessory' && renderAccessory(index)}
          {category === 'hat' && renderHat(index)}
        </>
      )}
    </svg>
  );
};
