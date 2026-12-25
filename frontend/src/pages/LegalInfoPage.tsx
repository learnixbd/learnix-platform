import React, { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  HelpCircle,
  Mail,
  FileText,
  ShieldCheck,
  Cookie,
  Scale,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import { useLearnixTheme } from '../lib/theme';

export type LegalPageSlug = 'help' | 'contact' | 'terms' | 'privacy' | 'cookies' | 'dmca';

interface LegalSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

interface LegalPageDoc {
  slug: LegalPageSlug;
  navLabel: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  updatedAt: string;
  icon: React.ComponentType<{ className?: string }>;
  sections: LegalSection[];
}

const LEGAL_PAGES: Record<LegalPageSlug, LegalPageDoc> = {
  help: {
    slug: 'help',
    navLabel: 'Help',
    eyebrow: 'SUPPORT & GUIDES',
    title: 'Learnix Help Center',
    subtitle:
      'Everything you need to know about enrolling in courses, streaming HD classes, taking timed MCQ exams, and using the Android app.',
    updatedAt: 'December 2026',
    icon: HelpCircle,
    sections: [
      {
        heading: '1. Getting Started & Choosing Your Batch',
        paragraphs: [
          'Sign in with your Google account or email to personalize Learnix around your academic class and batch (Class 6–10, SSC, HSC, or University Admission).',
          'From the Home page you can browse Recently Added and Most Purchased courses or filter instantly by batch pills without losing your place.',
        ],
        bullets: [
          'My Courses tab automatically highlights your enrolled courses and courses tailored to your academic profile.',
          'Switch seamlessly between Light and Dark themes anytime from the top navigation bar.',
        ],
      },
      {
        heading: '2. Course Enrollment Plans (Trial, Ad-Free TK Pass & Free Plan)',
        paragraphs: [
          'Every course on Learnix offers flexible enrollment options so no student is locked out of learning:',
        ],
        bullets: [
          '7-Day Free Trial (Mobile App Exclusive): Enjoy 7 full days of 100% ad-free HD video classes, notes, and offline downloads on the official Learnix Android app (1 time per mobile device).',
          'Ad-Free Premium Pass (Buy with TK): One-time course enrollment with coupon support for permanent zero-ad video streaming, lecture notes, and model exams.',
          'Free Enrollment (With Ads): Enroll for ৳0 and unlock lectures and notes supported by short sponsored ads. You can upgrade to Ad-Free anytime.',
        ],
      },
      {
        heading: '3. Video Playback, Quality & Offline Downloads',
        paragraphs: [
          'Our adaptive HLS video player automatically adjusts between 360p, 480p, 720p, and 1080p based on your internet speed, with manual quality lock, 0.25x–4x speed control, and double-tap 10-second seek.',
          'Offline video downloads are available exclusively inside the official Learnix Android app so you can save lectures in the background and watch without mobile data or Wi-Fi.',
        ],
      },
      {
        heading: '4. Question Bank & Timed Model Exams',
        paragraphs: [
          'Visit the Exams section to study chapter-wise board and admission questions with full mathematical LaTeX rendering, or take timed MCQ assessments with instant scorecards and explanations.',
        ],
      },
    ],
  },
  contact: {
    slug: 'contact',
    navLabel: 'Contact',
    eyebrow: 'GET IN TOUCH',
    title: 'Contact Us',
    subtitle:
      'Have a question about your account, course enrollment, technical support, or content inquiries? Reach out to our team.',
    updatedAt: 'December 2026',
    icon: Mail,
    sections: [
      {
        heading: '1. Student & Technical Support',
        paragraphs: [
          'For help with sign-in, course access, video playback, or exam attempts, please email our support desk with your registered account email and a brief description of the issue.',
        ],
        bullets: [
          'Support Email: support@learnix.krishnodiaraisaobayedhighschool.site',
          'Official Platform: https://learnix.krishnodiaraisaobayedhighschool.site',
          'Typical Response Time: Within 24 hours (Saturday – Thursday)',
        ],
      },
      {
        heading: '2. Course & Academic Feedback',
        paragraphs: [
          'Spotted a typo in a question bank explanation or want to request a specific batch track? Let us know via email with the course name, subject, and chapter title.',
        ],
      },
      {
        heading: '3. Creator & Copyright Inquiries',
        paragraphs: [
          'Content owners and educational partners requesting attribution updates or content takedowns can contact our compliance team directly at support@learnix.krishnodiaraisaobayedhighschool.site with the subject line "Copyright / Takedown Request".',
        ],
      },
    ],
  },
  terms: {
    slug: 'terms',
    navLabel: 'Terms',
    eyebrow: 'LEGAL AGREEMENT',
    title: 'Terms of Service',
    subtitle:
      'Please read these Terms of Service carefully before using the Learnix website and official Android application.',
    updatedAt: 'December 2026',
    icon: FileText,
    sections: [
      {
        heading: '1. Acceptance of Terms',
        paragraphs: [
          'By creating an account, accessing, or using Learnix across web or mobile, you agree to comply with these Terms of Service and all applicable laws.',
        ],
      },
      {
        heading: '2. Educational Purpose & Content Organization',
        paragraphs: [
          'Learnix indexes and organizes educational study tracks, notes, and practice assessments into a structured learning interface for students.',
          'Your enrollment grants a personal, non-transferable, revocable license to view and study through the official Learnix player and interface.',
        ],
      },
      {
        heading: '3. Account Integrity & Anti-Abuse Policy',
        paragraphs: [
          'To keep the platform fair, fast, and secure for every student, the following actions are strictly prohibited:',
        ],
        bullets: [
          'Sharing a single account across multiple unauthorized users or commercial groups.',
          'Using modified/repackaged APKs, automated scrapers, stream rippers, debugger hooks, or browser tamper extensions.',
          'Attempting to bypass promotional ad gates, trial hardware limits, or encrypted stream tokens.',
        ],
      },
      {
        heading: '4. Pricing, Trials & Upgrades',
        paragraphs: [
          'Courses may offer a one-time 7-day mobile free trial (limited strictly to one activation per physical mobile device), ad-supported free enrollment, and paid Ad-Free TK Passes. Promotional discounts and coupon codes apply at checkout as displayed.',
        ],
      },
    ],
  },
  privacy: {
    slug: 'privacy',
    navLabel: 'Privacy',
    eyebrow: 'DATA PROTECTION',
    title: 'Privacy Policy',
    subtitle:
      'How Learnix collects, safeguards, and uses minimal student information to deliver synced courses and exams.',
    updatedAt: 'December 2026',
    icon: ShieldCheck,
    sections: [
      {
        heading: '1. Information We Collect',
        paragraphs: [
          'We collect only the essential data required to provide your account, sync your study progress, and protect platform security:',
        ],
        bullets: [
          'Account Profile: Your name, email address, profile avatar, and selected academic class/batch.',
          'Learning Activity: Enrolled courses, video resume positions, completed lessons, and MCQ exam scores.',
          'Security & Device Signals: One-way cryptographic device hashes used solely to prevent unauthorized account hijacking, modified APK abuse, and duplicate free-trial claims.',
        ],
      },
      {
        heading: '2. How We Use Your Data',
        paragraphs: [
          'Your data is used strictly to authenticate your sessions, personalize your class/batch catalog, sync video playback positions between sessions, and generate exam analytics.',
          'We never sell, rent, or trade personal student information to third-party marketers.',
        ],
      },
      {
        heading: '3. Data Security & Account Deletion',
        paragraphs: [
          'All network communication is encrypted over HTTPS/TLS, and session credentials are protected with cryptographic signatures and HttpOnly cookies.',
          'You may update your profile or request permanent account deactivation anytime from your Student Dashboard settings or by emailing support.',
        ],
      },
    ],
  },
  cookies: {
    slug: 'cookies',
    navLabel: 'Cookies',
    eyebrow: 'STORAGE & SESSIONS',
    title: 'Cookie & Local Storage Policy',
    subtitle:
      'Clear explanation of the essential cookies and browser storage items Learnix uses to keep you signed in and remember your preferences.',
    updatedAt: 'December 2026',
    icon: Cookie,
    sections: [
      {
        heading: '1. Essential Authentication & Stream Cookies',
        paragraphs: [
          'Learnix uses strictly necessary HttpOnly cookies that cannot be read by third-party scripts:',
        ],
        bullets: [
          'Session Cookies (__lx_at, __lx_rt): Keep your account securely signed in across page reloads.',
          'Stream Protection Cookie (__lx_bsa): Short-lived session-bound token that authorizes encrypted HLS video playback without exposing underlying media URLs.',
        ],
      },
      {
        heading: '2. Preference Storage (Local Storage)',
        paragraphs: [
          'We store lightweight preferences in your browser so your interface feels instant on every visit:',
        ],
        bullets: [
          'Theme & Language (learnix_theme, learnix_lang): Remembers your Light/Dark mode and English/Bangla language choice.',
          'Player Settings (learnix_autoplay): Remembers your preferred lecture autoplay toggle and volume preferences.',
        ],
      },
      {
        heading: '3. Zero Third-Party Tracking Cookies',
        paragraphs: [
          'Learnix does not embed invasive third-party behavioral ad-tracking pixels across your study workspace.',
        ],
      },
    ],
  },
  dmca: {
    slug: 'dmca',
    navLabel: 'DMCA & Copyright',
    eyebrow: 'INTELLECTUAL PROPERTY',
    title: 'DMCA & Copyright Policy',
    subtitle:
      'Our external provider disclaimer and fast-track takedown procedure for copyright owners.',
    updatedAt: 'December 2026',
    icon: Scale,
    sections: [
      {
        heading: '1. External Content Disclaimer',
        paragraphs: [
          'Learnix hosts and owns none of the third-party videos or notes. External educational materials originate from their respective providers and creators; we organize study curricula and structured learning tools in order.',
          'All creator names, logos, and trademarks displayed on the platform belong to their respective owners.',
        ],
      },
      {
        heading: '2. Fast-Track Takedown Procedure',
        paragraphs: [
          'We respect the intellectual property rights of educators, publishers, and creators. If something indexed or organized here belongs to you and you would like it removed, we will take it down promptly upon request.',
          'Please send a removal notice to support@learnix.krishnodiaraisaobayedhighschool.site including:',
        ],
        bullets: [
          'Your name, organization, and contact email address.',
          'The exact course title, slug, or lesson URL on Learnix.',
          'A brief statement confirming that you are the copyright holder or authorized representative.',
        ],
      },
      {
        heading: '3. Removal Timeline',
        paragraphs: [
          'Verified copyright removal requests are processed with high priority—typically within 24 to 48 hours of receipt.',
        ],
      },
    ],
  },
};

const NAV_ORDER: LegalPageSlug[] = ['help', 'contact', 'terms', 'privacy', 'cookies', 'dmca'];

export const LegalInfoPage: React.FC<{ page: LegalPageSlug }> = ({ page }) => {
  const location = useLocation();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const doc = LEGAL_PAGES[page] || LEGAL_PAGES.help;
  const Icon = doc.icon;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [location.pathname, page]);

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 pb-24 space-y-8">
      {/* Top Back + Page Switcher Pills */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <Link
          to="/"
          className={`inline-flex w-fit items-center gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors ${
            isDark
              ? 'border-white/10 bg-[#0d142c] text-slate-200 hover:border-violet-400/40 hover:text-white'
              : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:text-slate-950 shadow-sm'
          }`}
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Home</span>
        </Link>

        <nav aria-label="Legal & support pages" className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
          {NAV_ORDER.map((slug) => {
            const item = LEGAL_PAGES[slug];
            const active = slug === doc.slug;
            return (
              <Link
                key={slug}
                to={`/${slug}`}
                className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition-all ${
                  active
                    ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-600/25'
                    : isDark
                    ? 'border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10 hover:text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                {item.navLabel}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Hero Header Card */}
      <div
        className={`relative overflow-hidden rounded-3xl border p-6 sm:p-10 ${
          isDark
            ? 'border-indigo-500/25 bg-gradient-to-br from-[#0d1534] via-[#0a1026] to-[#150f32] shadow-2xl'
            : 'border-indigo-100 bg-gradient-to-br from-indigo-50/90 via-white to-violet-50/80 shadow-lg shadow-indigo-950/5'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-600/30">
            <Icon className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`text-[11px] font-extrabold uppercase tracking-wider ${
                  isDark ? 'text-violet-300' : 'text-indigo-600'
                }`}
              >
                {doc.eyebrow}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                  isDark ? 'bg-white/10 text-slate-300' : 'bg-slate-200/75 text-slate-700'
                }`}
              >
                Updated {doc.updatedAt}
              </span>
            </div>
            <h1
              className={`font-display text-2xl sm:text-4xl font-extrabold tracking-tight ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              {doc.title}
            </h1>
            <p className={`text-sm sm:text-base leading-relaxed max-w-2xl ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              {doc.subtitle}
            </p>
          </div>
        </div>
      </div>

      {/* Content Sections */}
      <div className="space-y-5">
        {doc.sections.map((sec) => (
          <section
            key={sec.heading}
            className={`rounded-2xl border p-6 sm:p-7 space-y-3.5 ${
              isDark
                ? 'border-white/10 bg-[#0b1126]/90'
                : 'border-slate-200/90 bg-white shadow-sm'
            }`}
          >
            <h2
              className={`font-display text-lg sm:text-xl font-bold ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              {sec.heading}
            </h2>
            {sec.paragraphs.map((p, i) => (
              <p
                key={i}
                className={`text-sm sm:text-[15px] leading-relaxed ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {p}
              </p>
            ))}
            {sec.bullets && sec.bullets.length > 0 && (
              <ul className="space-y-2 pt-1">
                {sec.bullets.map((b, i) => (
                  <li
                    key={i}
                    className={`flex items-start gap-2.5 text-sm leading-relaxed ${
                      isDark ? 'text-slate-200' : 'text-slate-700'
                    }`}
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {/* Quick Action Footer Card */}
      <div
        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border p-5 ${
          isDark
            ? 'border-indigo-500/20 bg-[#0d1430]'
            : 'border-slate-200 bg-slate-50'
        }`}
      >
        <div className="space-y-0.5">
          <p className={`text-sm font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
            Need direct assistance or official mobile access?
          </p>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
            Download the official Learnix Android app or reach our team anytime.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/download-app"
            className="learnix-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white"
          >
            <span>Get Android App</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
          {doc.slug !== 'contact' && (
            <Link
              to="/contact"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs font-bold transition-colors ${
                isDark
                  ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              <span>Contact Support</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};
