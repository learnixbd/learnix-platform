import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AcademicProfile, useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';
import { usePlatformConfig } from '../lib/platformConfig';

interface RawOnboardingSubmission {
  track?: string;
  cls?: string;
  level?: string;
  ssc?: string;
  hsc?: string;
  alim?: string;
  ver?: string;
  div?: string;
}

interface OnboardingBridge {
  getInitialStateJson: () => string;
  hapticTick: () => void;
  openCommunityChannel: (key: string, url: string) => void;
  completeCommunityOnly: () => void;
  submitOnboarding: (payloadJson: string) => void;
}

declare global {
  interface Window {
    LearnixOnboardingBridge?: OnboardingBridge;
  }
}

function mapSubmissionToAcademicProfile(raw: RawOnboardingSubmission): AcademicProfile {
  const cls = String(raw.cls || '');
  let stream = 'Class 6 - 10';
  let level = 'Class 10';
  let batch = 'SSC 2027';

  if (cls === 'hi') {
    stream = 'Class 11 - 12';
    const isAlim = raw.level === 'alim';
    level = isAlim ? 'Alim' : 'HSC';
    if (isAlim) {
      batch = `Alim ${raw.alim || '2027'}`;
    } else {
      const hscCode = String(raw.hsc || '3');
      if (hscCode === '1') {
        stream = 'Admission';
        level = 'Admission';
        batch = 'Re-Admission 2025';
      } else if (hscCode === '2') {
        stream = 'Admission';
        level = 'Admission';
        batch = 'Admission 2026';
      } else if (hscCode === '4') {
        batch = 'HSC 2028';
      } else {
        batch = 'HSC 2027';
      }
    }
  } else if (cls === 'ssc') {
    stream = 'Class 6 - 10';
    level = 'SSC';
    batch = `SSC ${raw.ssc || '2027'}`;
  } else if (['5', '6', '7', '8'].includes(cls)) {
    stream = 'Class 6 - 10';
    level = `Class ${cls}`;
    batch = `Class ${cls}`;
  }

  const version = raw.ver === 'en' ? 'English' : 'Bangla';
  const group =
    raw.div === 'h'
      ? 'Humanities'
      : raw.div === 'c'
        ? 'Business Studies'
        : raw.div === 's'
          ? 'Science'
          : undefined;

  return { stream, level, version, batch, group };
}

export const OnboardingPage: React.FC = () => {
  const { user, completeOnboarding, markCommunityJoined } = useAuth();
  const { community } = usePlatformConfig();
  const navigate = useNavigate();
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const bridge: OnboardingBridge = {
      getInitialStateJson: () =>
        JSON.stringify({
          userName: user?.fullName?.trim() || 'শিক্ষার্থী',
          communityOnly: false,
          communityEnabled: community.enabled,
          communityJoined: Boolean(user?.communityJoined),
          whatsappChannelUrl: community.whatsappChannelUrl,
          telegramChannelUrl: community.telegramChannelUrl,
          telegramGroupUrl: community.telegramGroupUrl,
        }),
      hapticTick: () => {
        try {
          navigator.vibrate?.(12);
        } catch {
          // ignore
        }
      },
      openCommunityChannel: (_key: string, url: string) => {
        if (url) {
          window.open(url, '_blank', 'noopener,noreferrer');
        }
      },
      completeCommunityOnly: () => {
        if (user) {
          try {
            localStorage.setItem(`learnix_community_done_${user.id}`, '1');
          } catch {
            // ignore
          }
        }
        void apiFetch('/student/community-joined', { method: 'POST' }).catch(() => {});
        markCommunityJoined();
        navigate('/', { replace: true });
      },
      submitOnboarding: (payloadJson: string) => {
        void (async () => {
          try {
            const parsed = JSON.parse(payloadJson || '{}') as RawOnboardingSubmission;
            const profile = mapSubmissionToAcademicProfile(parsed);
            await completeOnboarding(profile);
            if (community.enabled && user) {
              try {
                localStorage.setItem(`learnix_community_done_${user.id}`, '1');
              } catch {
                // ignore
              }
              await apiFetch('/student/community-joined', { method: 'POST' }).catch(() => {});
              markCommunityJoined();
            }
            let target = '/';
            try {
              const saved = sessionStorage.getItem('learnix_post_onboarding_redirect') || '';
              if (saved.startsWith('/') && !saved.startsWith('//') && !saved.startsWith('/auth')) {
                target = saved;
              }
              sessionStorage.removeItem('learnix_post_onboarding_redirect');
            } catch {
              // ignore
            }
            navigate(target, { replace: true });
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'সেভ করতে সমস্যা হয়েছে, আবার চেষ্টা করো।';
            const win = iframeRef.current?.contentWindow as
              | (Window & { __lxOnSubmitError?: (m: string) => void })
              | null;
            win?.__lxOnSubmitError?.(msg);
          }
        })();
      },
    };

    window.LearnixOnboardingBridge = bridge;
    return () => {
      delete window.LearnixOnboardingBridge;
    };
  }, [user, community, completeOnboarding, markCommunityJoined, navigate]);

  useEffect(() => {
    const win = iframeRef.current?.contentWindow as
      | (Window & { __lxHydrateState?: (s: Record<string, unknown>) => void })
      | null;
    win?.__lxHydrateState?.({
      userName: user?.fullName?.trim() || 'শিক্ষার্থী',
      communityEnabled: community.enabled,
      communityJoined: Boolean(user?.communityJoined),
      whatsappChannelUrl: community.whatsappChannelUrl,
      telegramChannelUrl: community.telegramChannelUrl,
      telegramGroupUrl: community.telegramGroupUrl,
    });
  }, [user, community]);

  return (
    <div className="fixed inset-0 z-50 bg-[#f6f3fe]">
      <iframe
        ref={iframeRef}
        src="/onboarding-flow.html"
        title="Learnix Onboarding"
        className="h-full w-full border-0 block"
      />
    </div>
  );
};
