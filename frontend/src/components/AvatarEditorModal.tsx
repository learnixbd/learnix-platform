import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Glasses,
  Shirt,
  Cat,
  Headphones,
  Crown,
  Palette,
  Sparkles,
  Smile,
  User,
} from 'lucide-react';
import {
  AvatarConfig,
  AvatarOptionThumb,
  BG_COLORS,
  GLASSES_COLORS,
  HAIR_COLORS,
  LearnixAvatar,
  SHIRT_COLORS,
} from './LearnixAvatar';

type TabKey =
  | 'hair'
  | 'facialHair'
  | 'beard'
  | 'glasses'
  | 'shirt'
  | 'pets'
  | 'accessory'
  | 'hats'
  | 'background';

const TABS: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
  { key: 'hair', label: 'HAIR', icon: <User className="w-4 h-4" /> },
  { key: 'facialHair', label: 'FACIAL HAIR', icon: <Sparkles className="w-4 h-4" /> },
  { key: 'beard', label: 'BEARD', icon: <Smile className="w-4 h-4" /> },
  { key: 'glasses', label: 'GLASSES', icon: <Glasses className="w-4 h-4" /> },
  { key: 'shirt', label: 'SHIRT', icon: <Shirt className="w-4 h-4" /> },
  { key: 'pets', label: 'PETS', icon: <Cat className="w-4 h-4" /> },
  { key: 'accessory', label: 'ACCESSORY 1', icon: <Headphones className="w-4 h-4" /> },
  { key: 'hats', label: 'HATS', icon: <Crown className="w-4 h-4" /> },
  { key: 'background', label: 'BACKGROUND', icon: <Palette className="w-4 h-4" /> },
];

interface Props {
  initialConfig: AvatarConfig;
  saving?: boolean;
  onClose: () => void;
  onConfirm: (config: AvatarConfig) => void;
}

export const AvatarEditorModal: React.FC<Props> = ({
  initialConfig,
  saving = false,
  onClose,
  onConfirm,
}) => {
  const [cfg, setCfg] = useState<AvatarConfig>(initialConfig);
  const [activeTab, setActiveTab] = useState<TabKey>('hair');
  const sectionRefs = useRef<Record<TabKey, HTMLDivElement | null>>({
    hair: null,
    facialHair: null,
    beard: null,
    glasses: null,
    shirt: null,
    pets: null,
    accessory: null,
    hats: null,
    background: null,
  });

  const jumpTo = (key: TabKey) => {
    setActiveTab(key);
    const el = sectionRefs.current[key];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const renderColorRow = (
    colors: string[],
    selected: string,
    onSelect: (c: string) => void
  ) => (
    <div className="flex flex-wrap gap-3 mt-2.5">
      {colors.map((c) => {
        const active = selected.toLowerCase() === c.toLowerCase();
        return (
          <button
            key={c}
            type="button"
            onClick={() => onSelect(c)}
            className={`w-12 h-12 rounded-2xl transition-all shadow-sm ${
              active
                ? 'ring-2 ring-offset-2 ring-[#00703C] scale-105'
                : 'border border-slate-200 hover:scale-105'
            }`}
            style={{ backgroundColor: c }}
            aria-label={c}
          />
        );
      })}
    </div>
  );

  const renderGrid = (
    category: 'hair' | 'facialHair' | 'beard' | 'glasses' | 'pet' | 'accessory' | 'hat',
    count: number,
    selected: number,
    color: string,
    onSelect: (idx: number) => void
  ) => (
    <div className="grid grid-cols-4 gap-2.5 mt-3">
      {Array.from({ length: count }).map((_, idx) => {
        const active = selected === idx;
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onSelect(idx)}
            className={`aspect-square rounded-2xl flex items-center justify-center transition-all ${
              active
                ? 'bg-[#D7EBE0] border-2 border-[#00703C] shadow-sm'
                : 'bg-white border border-slate-200 hover:border-slate-300 shadow-xs'
            }`}
          >
            <AvatarOptionThumb category={category} index={idx} color={color} />
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-[#F4F6F5] flex flex-col">
      {/* Top Bar */}
      <div className="bg-white border-b border-slate-100 px-4 h-14 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="w-10 h-10 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-900"
          aria-label="Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-[17px] font-bold text-slate-900">অ্যাভাটার এডিট করো</h2>
        <div className="w-10" />
      </div>

      {/* Live Preview Stage */}
      <div
        className="w-full h-56 sm:h-64 flex items-end justify-center shrink-0 overflow-hidden transition-colors"
        style={{ backgroundColor: cfg.bgColor }}
      >
        <LearnixAvatar config={cfg} size={228} />
      </div>

      {/* Horizontal Category Tabs */}
      <div className="bg-white border-b border-slate-200 overflow-x-auto no-scrollbar shrink-0">
        <div className="flex items-center px-2 min-w-max">
          {TABS.map((t) => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => jumpTo(t.key)}
                className={`flex items-center gap-2 px-4 py-3.5 text-xs font-bold tracking-wide border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#00703C] text-[#00703C]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Sections */}
      <div className="flex-1 overflow-y-auto px-4 pt-5 pb-28 max-w-xl w-full mx-auto space-y-7">
        {/* HAIR */}
        <div ref={(el) => { sectionRefs.current.hair = el; }}>
          <h3 className="text-base font-bold text-slate-900">চুলের</h3>
          <p className="text-xs font-medium text-slate-500 mt-2">রঙ নির্বাচন করো</p>
          {renderColorRow(HAIR_COLORS, cfg.hairColor, (c) => setCfg((p) => ({ ...p, hairColor: c })))}
          <p className="text-xs font-medium text-slate-500 mt-4">আকার নির্বাচন করো</p>
          {renderGrid('hair', 16, cfg.hair, cfg.hairColor, (i) => setCfg((p) => ({ ...p, hair: i })))}
        </div>

        {/* FACIAL HAIR */}
        <div ref={(el) => { sectionRefs.current.facialHair = el; }} className="pt-2 border-t border-slate-200/80">
          <h3 className="text-base font-bold text-slate-900">দাড়ি-গোঁফের</h3>
          <p className="text-xs font-medium text-slate-500 mt-2">রঙ নির্বাচন করো</p>
          {renderColorRow(HAIR_COLORS, cfg.facialHairColor, (c) =>
            setCfg((p) => ({ ...p, facialHairColor: c }))
          )}
          <p className="text-xs font-medium text-slate-500 mt-4">আকার নির্বাচন করো</p>
          {renderGrid('facialHair', 4, cfg.facialHair, cfg.facialHairColor, (i) =>
            setCfg((p) => ({ ...p, facialHair: i }))
          )}
        </div>

        {/* BEARD */}
        <div ref={(el) => { sectionRefs.current.beard = el; }} className="pt-2 border-t border-slate-200/80">
          <h3 className="text-base font-bold text-slate-900">দাড়ির</h3>
          <p className="text-xs font-medium text-slate-500 mt-2">রঙ নির্বাচন করো</p>
          {renderColorRow(HAIR_COLORS, cfg.beardColor, (c) =>
            setCfg((p) => ({ ...p, beardColor: c }))
          )}
          <p className="text-xs font-medium text-slate-500 mt-4">আকার নির্বাচন করো</p>
          {renderGrid('beard', 6, cfg.beard, cfg.beardColor, (i) =>
            setCfg((p) => ({ ...p, beard: i }))
          )}
        </div>

        {/* GLASSES */}
        <div ref={(el) => { sectionRefs.current.glasses = el; }} className="pt-2 border-t border-slate-200/80">
          <h3 className="text-base font-bold text-slate-900">চশমার</h3>
          <p className="text-xs font-medium text-slate-500 mt-2">রঙ নির্বাচন করো</p>
          {renderColorRow(GLASSES_COLORS, cfg.glassesColor, (c) =>
            setCfg((p) => ({ ...p, glassesColor: c }))
          )}
          <p className="text-xs font-medium text-slate-500 mt-4">আকার নির্বাচন করো</p>
          {renderGrid('glasses', 12, cfg.glasses, cfg.glassesColor, (i) =>
            setCfg((p) => ({ ...p, glasses: i }))
          )}
        </div>

        {/* SHIRT */}
        <div ref={(el) => { sectionRefs.current.shirt = el; }} className="pt-2 border-t border-slate-200/80">
          <h3 className="text-base font-bold text-slate-900">জামার</h3>
          <p className="text-xs font-medium text-slate-500 mt-2">রঙ নির্বাচন করো</p>
          {renderColorRow(SHIRT_COLORS, cfg.shirtColor, (c) =>
            setCfg((p) => ({ ...p, shirtColor: c }))
          )}
        </div>

        {/* PETS */}
        <div ref={(el) => { sectionRefs.current.pets = el; }} className="pt-2 border-t border-slate-200/80">
          <h3 className="text-base font-bold text-slate-900">Pets</h3>
          <p className="text-xs font-medium text-slate-500 mt-2">আকার নির্বাচন করো</p>
          {renderGrid('pet', 3, cfg.pet, '#111827', (i) => setCfg((p) => ({ ...p, pet: i })))}
        </div>

        {/* ACCESSORY 1 */}
        <div ref={(el) => { sectionRefs.current.accessory = el; }} className="pt-2 border-t border-slate-200/80">
          <h3 className="text-base font-bold text-slate-900">এক্সেসরি ১</h3>
          <p className="text-xs font-medium text-slate-500 mt-2">আকার নির্বাচন করো</p>
          {renderGrid('accessory', 4, cfg.accessory, '#111827', (i) =>
            setCfg((p) => ({ ...p, accessory: i }))
          )}
        </div>

        {/* HATS */}
        <div ref={(el) => { sectionRefs.current.hats = el; }} className="pt-2 border-t border-slate-200/80">
          <h3 className="text-base font-bold text-slate-900">টুপি</h3>
          <p className="text-xs font-medium text-slate-500 mt-2">আকার নির্বাচন করো</p>
          {renderGrid('hat', 15, cfg.hat, '#111827', (i) => setCfg((p) => ({ ...p, hat: i })))}
        </div>

        {/* BACKGROUND */}
        <div ref={(el) => { sectionRefs.current.background = el; }} className="pt-2 border-t border-slate-200/80">
          <h3 className="text-base font-bold text-slate-900">ব্যাকগ্রাউন্ড</h3>
          <p className="text-xs font-medium text-slate-500 mt-2">রঙ নির্বাচন করো</p>
          {renderColorRow(BG_COLORS, cfg.bgColor, (c) => setCfg((p) => ({ ...p, bgColor: c })))}
        </div>
      </div>

      {/* Sticky Confirm Button */}
      <div className="fixed bottom-0 inset-x-0 bg-gradient-to-t from-[#F4F6F5] via-[#F4F6F5] to-transparent px-4 pt-3 pb-5">
        <div className="max-w-xl mx-auto">
          <button
            type="button"
            disabled={saving}
            onClick={() => onConfirm(cfg)}
            className="w-full h-12 rounded-2xl bg-[#00703C] hover:bg-[#005B30] disabled:opacity-60 text-white font-bold text-base shadow-md transition-colors"
          >
            {saving ? 'সেভ হচ্ছে...' : 'কনফার্ম করো'}
          </button>
        </div>
      </div>
    </div>
  );
};
