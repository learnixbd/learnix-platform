import { prisma } from './prisma';

export const PLATFORM_CONFIG_META_KEY = 'platform_features_config_v1';
const REFERRAL_REWARD_V30_MIGRATION_KEY = 'referral_reward_v30_migrated';

export interface PlatformFeaturesConfig {
  // 1. Top Announcement Banner (Web & App optional notice bar)
  announcementEnabled: boolean;
  announcementTitle: string;
  announcementSubtitle: string;
  announcementBgColor: string;
  announcementLinkUrl: string;

  // 2. Course Checkout & Payment Methods
  paymentsEnabled: boolean;
  checkoutTimerEnabled: boolean;
  checkoutOfferHours: number;
  bkashEnabled: boolean;
  nagadEnabled: boolean;
  walletEnabled: boolean;

  // 3. Referral & Wallet System
  referralEnabled: boolean;
  referralRewardTk: number;

  // 4. Home & Catalog UI Sections
  heroCarouselEnabled: boolean;
  heroAutoSlideSec: number;
  creatorsRowEnabled: boolean;
  teachersRowEnabled: boolean;
  continueLearningEnabled: boolean;
  recentlyAddedEnabled: boolean;
  batchFilterPills: string[];

  // 5. Support, Social & Footer Content
  supportWhatsappUrl: string;
  supportTelegramUrl: string;
  supportEmail: string;
  facebookPageUrl: string;
  footerDisclaimer: string;
  copyrightText: string;
}

export const DEFAULT_PLATFORM_CONFIG: PlatformFeaturesConfig = {
  announcementEnabled: true,
  announcementTitle: 'More courses coming soon !',
  announcementSubtitle: 'We are working hard to bring all the courses to you',
  announcementBgColor: '#A81111',
  announcementLinkUrl: '',

  paymentsEnabled: true,
  checkoutTimerEnabled: true,
  checkoutOfferHours: 168,
  bkashEnabled: true,
  nagadEnabled: true,
  walletEnabled: true,

  referralEnabled: true,
  referralRewardTk: 30,

  heroCarouselEnabled: true,
  heroAutoSlideSec: 6,
  creatorsRowEnabled: true,
  teachersRowEnabled: true,
  continueLearningEnabled: true,
  recentlyAddedEnabled: true,
  batchFilterPills: [
    'All',
    'Admission',
    'HSC 28',
    'HSC 27',
    'SSC 26',
    'SSC 27',
    'SSC 28',
    'Class 9',
    'Class 8',
    'Class 7',
    'Class 6',
  ],

  supportWhatsappUrl: 'https://whatsapp.com/channel/0029VaLearnix',
  supportTelegramUrl: 'https://t.me/LearnixOfficial',
  supportEmail: 'support@learnix.site',
  facebookPageUrl: 'https://facebook.com',
  footerDisclaimer:
    'Learnix hosts and owns none of the videos or notes. They all come from external providers. We only put them in order. If something here is yours, we take it down when you ask.',
  copyrightText: '© 2026 Learnix',
};

let cachedConfig: { value: PlatformFeaturesConfig; expiresAt: number } | null = null;
let v30MigrationChecked = false;

function sanitizePlatformConfig(raw: Partial<PlatformFeaturesConfig> | null | undefined): PlatformFeaturesConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const pills = Array.isArray(src.batchFilterPills)
    ? src.batchFilterPills.map((p) => String(p || '').trim()).filter(Boolean)
    : [];

  return {
    announcementEnabled:
      typeof src.announcementEnabled === 'boolean'
        ? src.announcementEnabled
        : DEFAULT_PLATFORM_CONFIG.announcementEnabled,
    announcementTitle:
      typeof src.announcementTitle === 'string' && src.announcementTitle.trim()
        ? src.announcementTitle.trim()
        : DEFAULT_PLATFORM_CONFIG.announcementTitle,
    announcementSubtitle:
      typeof src.announcementSubtitle === 'string'
        ? src.announcementSubtitle.trim()
        : DEFAULT_PLATFORM_CONFIG.announcementSubtitle,
    announcementBgColor:
      typeof src.announcementBgColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(src.announcementBgColor.trim())
        ? src.announcementBgColor.trim()
        : DEFAULT_PLATFORM_CONFIG.announcementBgColor,
    announcementLinkUrl:
      typeof src.announcementLinkUrl === 'string' ? src.announcementLinkUrl.trim() : '',

    paymentsEnabled:
      typeof src.paymentsEnabled === 'boolean'
        ? src.paymentsEnabled
        : DEFAULT_PLATFORM_CONFIG.paymentsEnabled,
    checkoutTimerEnabled:
      typeof src.checkoutTimerEnabled === 'boolean'
        ? src.checkoutTimerEnabled
        : DEFAULT_PLATFORM_CONFIG.checkoutTimerEnabled,
    checkoutOfferHours:
      typeof src.checkoutOfferHours === 'number' && Number.isFinite(src.checkoutOfferHours)
        ? Math.max(1, Math.min(720, Math.round(src.checkoutOfferHours)))
        : DEFAULT_PLATFORM_CONFIG.checkoutOfferHours,
    bkashEnabled:
      typeof src.bkashEnabled === 'boolean' ? src.bkashEnabled : DEFAULT_PLATFORM_CONFIG.bkashEnabled,
    nagadEnabled:
      typeof src.nagadEnabled === 'boolean' ? src.nagadEnabled : DEFAULT_PLATFORM_CONFIG.nagadEnabled,
    walletEnabled:
      typeof src.walletEnabled === 'boolean' ? src.walletEnabled : DEFAULT_PLATFORM_CONFIG.walletEnabled,

    referralEnabled:
      typeof src.referralEnabled === 'boolean'
        ? src.referralEnabled
        : DEFAULT_PLATFORM_CONFIG.referralEnabled,
    referralRewardTk:
      typeof src.referralRewardTk === 'number' && Number.isFinite(src.referralRewardTk)
        ? Math.max(0, Math.min(5000, Math.round(src.referralRewardTk)))
        : DEFAULT_PLATFORM_CONFIG.referralRewardTk,

    heroCarouselEnabled:
      typeof src.heroCarouselEnabled === 'boolean'
        ? src.heroCarouselEnabled
        : DEFAULT_PLATFORM_CONFIG.heroCarouselEnabled,
    heroAutoSlideSec:
      typeof src.heroAutoSlideSec === 'number' && Number.isFinite(src.heroAutoSlideSec)
        ? Math.max(3, Math.min(30, Math.round(src.heroAutoSlideSec)))
        : DEFAULT_PLATFORM_CONFIG.heroAutoSlideSec,
    creatorsRowEnabled:
      typeof src.creatorsRowEnabled === 'boolean'
        ? src.creatorsRowEnabled
        : DEFAULT_PLATFORM_CONFIG.creatorsRowEnabled,
    teachersRowEnabled:
      typeof src.teachersRowEnabled === 'boolean'
        ? src.teachersRowEnabled
        : DEFAULT_PLATFORM_CONFIG.teachersRowEnabled,
    continueLearningEnabled:
      typeof src.continueLearningEnabled === 'boolean'
        ? src.continueLearningEnabled
        : DEFAULT_PLATFORM_CONFIG.continueLearningEnabled,
    recentlyAddedEnabled:
      typeof src.recentlyAddedEnabled === 'boolean'
        ? src.recentlyAddedEnabled
        : DEFAULT_PLATFORM_CONFIG.recentlyAddedEnabled,
    batchFilterPills: pills.length > 0 ? pills : [...DEFAULT_PLATFORM_CONFIG.batchFilterPills],

    supportWhatsappUrl:
      typeof src.supportWhatsappUrl === 'string'
        ? src.supportWhatsappUrl.trim()
        : DEFAULT_PLATFORM_CONFIG.supportWhatsappUrl,
    supportTelegramUrl:
      typeof src.supportTelegramUrl === 'string'
        ? src.supportTelegramUrl.trim()
        : DEFAULT_PLATFORM_CONFIG.supportTelegramUrl,
    supportEmail:
      typeof src.supportEmail === 'string' && src.supportEmail.trim()
        ? src.supportEmail.trim()
        : DEFAULT_PLATFORM_CONFIG.supportEmail,
    facebookPageUrl:
      typeof src.facebookPageUrl === 'string'
        ? src.facebookPageUrl.trim()
        : DEFAULT_PLATFORM_CONFIG.facebookPageUrl,
    footerDisclaimer:
      typeof src.footerDisclaimer === 'string'
        ? src.footerDisclaimer.trim()
        : DEFAULT_PLATFORM_CONFIG.footerDisclaimer,
    copyrightText:
      typeof src.copyrightText === 'string' && src.copyrightText.trim()
        ? src.copyrightText.trim()
        : DEFAULT_PLATFORM_CONFIG.copyrightText,
  };
}

export function invalidatePlatformConfigCache(): void {
  cachedConfig = null;
}

export async function getPlatformConfig(): Promise<PlatformFeaturesConfig> {
  const now = Date.now();
  if (cachedConfig && cachedConfig.expiresAt > now) {
    return cachedConfig.value;
  }

  try {
    if (!v30MigrationChecked) {
      v30MigrationChecked = true;
      const migRow = await prisma.systemMeta.findUnique({
        where: { key: REFERRAL_REWARD_V30_MIGRATION_KEY },
      });
      if (!migRow) {
        const existingRow = await prisma.systemMeta.findUnique({
          where: { key: PLATFORM_CONFIG_META_KEY },
        });
        if (existingRow?.value) {
          const parsedExisting = JSON.parse(existingRow.value) as Partial<PlatformFeaturesConfig>;
          if (parsedExisting.referralRewardTk === 50 || parsedExisting.referralRewardTk === undefined) {
            const migrated = sanitizePlatformConfig({ ...parsedExisting, referralRewardTk: 30 });
            await prisma.systemMeta.upsert({
              where: { key: PLATFORM_CONFIG_META_KEY },
              update: { value: JSON.stringify(migrated) },
              create: { key: PLATFORM_CONFIG_META_KEY, value: JSON.stringify(migrated) },
            });
          }
        }
        await prisma.systemMeta.upsert({
          where: { key: REFERRAL_REWARD_V30_MIGRATION_KEY },
          update: { value: '1' },
          create: { key: REFERRAL_REWARD_V30_MIGRATION_KEY, value: '1' },
        });
      }
    }

    const row = await prisma.systemMeta.findUnique({ where: { key: PLATFORM_CONFIG_META_KEY } });
    if (row?.value) {
      const parsed = JSON.parse(row.value) as Partial<PlatformFeaturesConfig>;
      const clean = sanitizePlatformConfig(parsed);
      cachedConfig = { value: clean, expiresAt: now + 15_000 };
      return clean;
    }
  } catch {
    // fallback to defaults
  }

  const fallback = sanitizePlatformConfig(DEFAULT_PLATFORM_CONFIG);
  cachedConfig = { value: fallback, expiresAt: now + 15_000 };
  return fallback;
}

export async function updatePlatformConfig(
  patch: Partial<PlatformFeaturesConfig>
): Promise<PlatformFeaturesConfig> {
  const current = await getPlatformConfig();
  const next = sanitizePlatformConfig({ ...current, ...patch });
  await prisma.systemMeta.upsert({
    where: { key: PLATFORM_CONFIG_META_KEY },
    update: { value: JSON.stringify(next) },
    create: { key: PLATFORM_CONFIG_META_KEY, value: JSON.stringify(next) },
  });
  cachedConfig = { value: next, expiresAt: Date.now() + 15_000 };
  return next;
}
