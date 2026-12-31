import { useEffect, useState } from 'react';
import { apiFetch } from './api';

export interface PlatformFeaturesConfig {
  announcementEnabled: boolean;
  announcementTitle: string;
  announcementSubtitle: string;
  announcementBgColor: string;
  announcementLinkUrl: string;

  paymentsEnabled: boolean;
  checkoutTimerEnabled: boolean;
  checkoutOfferHours: number;
  bkashEnabled: boolean;
  nagadEnabled: boolean;
  walletEnabled: boolean;

  referralEnabled: boolean;
  referralRewardTk: number;

  heroCarouselEnabled: boolean;
  heroAutoSlideSec: number;
  creatorsRowEnabled: boolean;
  teachersRowEnabled: boolean;
  continueLearningEnabled: boolean;
  recentlyAddedEnabled: boolean;
  batchFilterPills: string[];

  supportWhatsappUrl: string;
  supportTelegramUrl: string;
  supportEmail: string;
  facebookPageUrl: string;
  footerDisclaimer: string;
  copyrightText: string;
}

export interface PlatformGatewayState {
  bkashNumber: string;
  nagadNumber: string;
  paymentsEnabled: boolean;
  bkashEnabled: boolean;
  nagadEnabled: boolean;
  walletEnabled: boolean;
  checkoutTimerEnabled: boolean;
  checkoutOfferHours: number;
}

export interface PlatformCommunityState {
  enabled: boolean;
  whatsappChannelUrl: string;
  telegramChannelUrl: string;
  telegramGroupUrl: string;
}

export interface PublicPlatformBundle {
  config: PlatformFeaturesConfig;
  community: PlatformCommunityState;
  paymentGateways: PlatformGatewayState;
}

export const DEFAULT_FRONTEND_PLATFORM_CONFIG: PlatformFeaturesConfig = {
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

const DEFAULT_BUNDLE: PublicPlatformBundle = {
  config: DEFAULT_FRONTEND_PLATFORM_CONFIG,
  community: {
    enabled: true,
    whatsappChannelUrl: 'https://whatsapp.com/channel/0029VaLearnix',
    telegramChannelUrl: 'https://t.me/LearnixOfficial',
    telegramGroupUrl: 'https://t.me/Learnix_Community',
  },
  paymentGateways: {
    bkashNumber: '01560052209',
    nagadNumber: '01771416086',
    paymentsEnabled: true,
    bkashEnabled: true,
    nagadEnabled: true,
    walletEnabled: true,
    checkoutTimerEnabled: true,
    checkoutOfferHours: 168,
  },
};

let memoryBundle: PublicPlatformBundle | null = null;
let inflightPromise: Promise<PublicPlatformBundle> | null = null;
const listeners = new Set<(b: PublicPlatformBundle) => void>();

export function notifyPlatformConfigChanged(next?: Partial<PublicPlatformBundle>): void {
  if (next && memoryBundle) {
    memoryBundle = {
      config: next.config ? { ...memoryBundle.config, ...next.config } : memoryBundle.config,
      community: next.community
        ? { ...memoryBundle.community, ...next.community }
        : memoryBundle.community,
      paymentGateways: next.paymentGateways
        ? { ...memoryBundle.paymentGateways, ...next.paymentGateways }
        : memoryBundle.paymentGateways,
    };
    for (const fn of listeners) fn(memoryBundle);
  } else {
    memoryBundle = null;
    void fetchPublicPlatformBundle(true);
  }
}

export async function fetchPublicPlatformBundle(force = false): Promise<PublicPlatformBundle> {
  if (!force && memoryBundle) return memoryBundle;
  if (!force && inflightPromise) return inflightPromise;

  inflightPromise = apiFetch<PublicPlatformBundle>('/app/platform-config')
    .then((res) => {
      const merged: PublicPlatformBundle = {
        config: { ...DEFAULT_FRONTEND_PLATFORM_CONFIG, ...(res.config || {}) },
        community: { ...DEFAULT_BUNDLE.community, ...(res.community || {}) },
        paymentGateways: { ...DEFAULT_BUNDLE.paymentGateways, ...(res.paymentGateways || {}) },
      };
      memoryBundle = merged;
      for (const fn of listeners) fn(merged);
      return merged;
    })
    .catch(() => memoryBundle || DEFAULT_BUNDLE)
    .finally(() => {
      inflightPromise = null;
    });

  return inflightPromise;
}

export function usePlatformConfig(): PublicPlatformBundle {
  const [bundle, setBundle] = useState<PublicPlatformBundle>(() => memoryBundle || DEFAULT_BUNDLE);

  useEffect(() => {
    const onUpdate = (next: PublicPlatformBundle) => setBundle(next);
    listeners.add(onUpdate);
    void fetchPublicPlatformBundle();
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  return bundle;
}
