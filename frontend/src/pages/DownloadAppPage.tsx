import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  ClipboardCheck,
  Download,
  FileText,
  Globe,
  HardDriveDownload,
  Moon,
  Play,
  Plus,
  Minus,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  WifiOff,
  Zap,
} from 'lucide-react';
import { apiFetch, resolveApiUrl } from '../lib/api';
import { LearnixLogo } from '../components/LearnixLogo';
import { useLearnixTheme } from '../lib/theme';
import { useLearnixLanguage } from '../lib/language';

interface AppReleaseData {
  latestVersionCode: number;
  latestVersionName: string;
  minSupportedVersionCode: number;
  forceUpdate: boolean;
  releaseNotes: string;
  websiteDownloadUrl: string;
  apkDownloadUrl: string;
  fileSizeMb: number | null;
  updatedAt: string;
}

const COPY = {
  en: {
    badge: 'Official Learnix Android App',
    heroTitleTop: 'Learnix — Class 6 to Admission',
    heroTitleAccent: 'All Classes, Notes & Exams in One Place',
    heroDesc:
      'From Class 6–10 and SSC/HSC batches to University Admission — get structured HD video lectures, offline downloads, chapter-wise question banks, and timed MCQ exams in one fast app.',
    downloadBtn: 'Download App',
    exploreBtn: 'Browse Courses',
    subMeta: 'Android 5.0+ · Direct APK · Free to Start',
    stat1Val: '6–12+',
    stat1Label: 'Classes',
    stat2Val: 'HD',
    stat2Label: 'Video & Notes',
    stat3Val: '7 Days',
    stat3Label: 'Free Trial',
    mockWelcome: 'Welcome back',
    mockSub: 'What do you want to study today?',
    mockSearch: 'Search courses, chapters, exams...',
    mockTiles: [
      { title: 'Class 6–10', sub: 'Academic Foundation', grad: 'from-orange-500 to-rose-500' },
      { title: 'SSC & HSC', sub: 'Board & Batch Prep', grad: 'from-sky-500 to-blue-600' },
      { title: 'Admission', sub: 'Varsity & Engineering', grad: 'from-violet-500 to-purple-600' },
      { title: 'Question Bank', sub: 'LaTeX & Solutions', grad: 'from-emerald-500 to-teal-600' },
      { title: 'Model Tests', sub: 'Timed MCQ Practice', grad: 'from-amber-500 to-orange-600' },
      { title: 'Offline Vault', sub: 'Saved HD Lectures', grad: 'from-cyan-500 to-indigo-600' },
    ],
    tutEyebrow: 'WALKTHROUGH',
    tutTitle: 'See How Learnix Works',
    tutSub: 'Installing the APK, streaming HD classes, and saving lectures offline — all in seconds.',
    tutPlayTitle: 'Fast Startup · Zero Lag · Built for Bangladesh',
    tutPlayDesc: 'Adaptive 360p–1080p streaming with double-tap 10s seek, playback speed control, and instant resume.',
    tutAction: 'Start Learning on Web',
    featEyebrow: 'FEATURES',
    featTitle: 'Everything You Need',
    featSub: 'Built for distraction-free study, speed, and reliability.',
    features: [
      {
        title: 'All Classes & Batches',
        desc: 'Class 6 to HSC & Admission — structured courses organized cleanly by subject, chapter, and lecture.',
        icon: BookOpen,
      },
      {
        title: 'Fast HD Video Player',
        desc: 'Adaptive 360p–1080p quality, 0.5x–2x speed, double-tap 10s seek, and smart resume playback.',
        icon: Zap,
      },
      {
        title: 'Offline Video Downloads',
        desc: 'Download lectures with thumbnails in the background and watch smoothly even without internet.',
        icon: HardDriveDownload,
      },
      {
        title: 'Question Bank & LaTeX',
        desc: 'Board & practice MCQs with crisp mathematical LaTeX rendering and step-by-step explanations.',
        icon: FileText,
      },
      {
        title: 'Timed MCQ Model Tests',
        desc: 'Exam-hall timer, instant scorecards, accuracy analytics, and chapter-wise performance tracking.',
        icon: ClipboardCheck,
      },
      {
        title: 'Dark & Light Mode',
        desc: 'Comfortable studying day or night — switch seamlessly between crisp Light and Dark themes.',
        icon: Moon,
      },
    ],
    stepsEyebrow: 'HOW IT WORKS',
    stepsTitle: 'Start in Three Steps',
    stepsSub: 'Get set up in under a minute with your Google account.',
    steps: [
      {
        num: '1',
        title: 'Install the App',
        desc: 'Download the official APK and install — quick one-tap Google Sign-In ready.',
        icon: Smartphone,
      },
      {
        num: '2',
        title: 'Pick Your Batch',
        desc: 'Select your class & batch to unlock tailored courses, plus a 7-day ad-free mobile trial.',
        icon: Search,
      },
      {
        num: '3',
        title: 'Watch & Practice',
        desc: 'Stream HD lectures, save lessons offline, and test yourself with live MCQ exams.',
        icon: BookOpen,
      },
    ],
    guideEyebrow: 'INSTALL GUIDE',
    guideTitle: 'Installing for the First Time?',
    guideSub:
      'Learnix is distributed directly from our official server instead of the Play Store, so Android asks for install permission once. This is completely normal.',
    guideCallout:
      'This APK is served directly from our official Learnix server. Never install packages downloaded from unknown third-party sites.',
    guideSteps: [
      'Tap the Download App button above to save the official APK file.',
      'Once downloaded, tap the APK file. If Android says "Not allowed from this source", tap Settings.',
      'Turn on "Allow from this source" and return to the installer.',
      'Tap Install. If Play Protect shows a prompt, choose "Install anyway".',
    ],
    faqEyebrow: 'FAQ',
    faqTitle: 'Frequently Asked Questions',
    faqSub: 'Quick answers to what students ask most before installing.',
    faqs: [
      {
        q: 'Is Learnix free to use?',
        a: 'Yes! You can enroll in free courses, use the question bank and model tests, and new mobile devices get a 7-day ad-free trial. You can also upgrade anytime for permanent ad-free access.',
      },
      {
        q: 'Which classes and batches are available?',
        a: 'Learnix covers Class 6 to Class 10, SSC 2026/2027/2028, HSC 2027/2028, and University Admission preparation.',
      },
      {
        q: 'Why is the app not on Google Play Store?',
        a: 'Direct APK distribution lets us deliver instant updates, faster video playback optimizations, and offline study features directly to students without store delays.',
      },
      {
        q: 'Can I watch downloaded classes without internet?',
        a: 'Yes. Once you download a lecture inside the Learnix app, it stays saved in your Offline Vault so you can watch anytime without mobile data or Wi-Fi.',
      },
      {
        q: 'Is the APK safe to install?',
        a: 'Yes, the file comes directly from our verified official server. Always download Learnix only from this website.',
      },
    ],
  },
  bn: {
    badge: 'অফিশিয়াল Learnix অ্যান্ড্রয়েড অ্যাপ',
    heroTitleTop: 'Learnix — ক্লাস ৬ থেকে অ্যাডমিশন',
    heroTitleAccent: 'সব ক্লাস, নোট ও পরীক্ষা এক জায়গায়',
    heroDesc:
      '৬ষ্ঠ থেকে ১০ম শ্রেণি, SSC/HSC ব্যাচ এবং বিশ্ববিদ্যালয় ভর্তি প্রস্তুতি — সব কিছুর জন্যই পাচ্ছেন HD ভিডিও ক্লাস, অফলাইন ডাউনলোড, অধ্যায়ভিত্তিক প্রশ্নব্যাংক ও টাইমড মডেল টেস্ট।',
    downloadBtn: 'অ্যাপ ডাউনলোড করুন',
    exploreBtn: 'কোর্স দেখুন',
    subMeta: 'অ্যান্ড্রয়েড ৫.০+ · সরাসরি APK · ফ্রি শুরু করুন',
    stat1Val: '৬–১২+',
    stat1Label: 'শ্রেণি ও ব্যাচ',
    stat2Val: 'HD',
    stat2Label: 'ভিডিও ও নোট',
    stat3Val: '৭ দিন',
    stat3Label: 'ফ্রি ট্রায়াল',
    mockWelcome: 'স্বাগতম',
    mockSub: 'আজ কোন বিষয়টি পড়তে চাও?',
    mockSearch: 'কোর্স, অধ্যায় বা পরীক্ষা খুঁজুন...',
    mockTiles: [
      { title: '৬ষ্ঠ–১০ম শ্রেণি', sub: 'একাডেমিক ফাউন্ডেশন', grad: 'from-orange-500 to-rose-500' },
      { title: 'SSC ও HSC', sub: 'বোর্ড ও ব্যাচ প্রস্তুতি', grad: 'from-sky-500 to-blue-600' },
      { title: 'অ্যাডমিশন', sub: 'ভার্সিটি ও ইঞ্জিনিয়ারিং', grad: 'from-violet-500 to-purple-600' },
      { title: 'প্রশ্নব্যাংক', sub: 'LaTeX ও সমাধান', grad: 'from-emerald-500 to-teal-600' },
      { title: 'মডেল টেস্ট', sub: 'টাইমড MCQ পরীক্ষা', grad: 'from-amber-500 to-orange-600' },
      { title: 'অফলাইন ভল্ট', sub: 'সেভ করা ভিডিও ক্লাস', grad: 'from-cyan-500 to-indigo-600' },
    ],
    tutEyebrow: 'টিউটোরিয়াল',
    tutTitle: 'অ্যাপটি কীভাবে কাজ করে দেখুন',
    tutSub: 'অ্যাপ ইনস্টল করা থেকে শুরু করে HD ক্লাস ও অফলাইন ডাউনলোড — সব কিছু কয়েক সেকেন্ডেই।',
    tutPlayTitle: 'দ্রুত স্টার্টআপ · জিরো ল্যাগ · বাংলাদেশের নেটওয়ার্কে অপ্টিমাইজড',
    tutPlayDesc: 'অ্যাডাপ্টিভ 360p–1080p কোয়ালিটি, ডাবল-ট্যাপ ১০ সেকেন্ড স্কিপ, স্পিড কন্ট্রোল ও স্মার্ট রিজিউম।',
    tutAction: 'ওয়েবে পড়া শুরু করুন',
    featEyebrow: 'ফিচার',
    featTitle: 'যা যা পাবেন',
    featSub: 'পড়াশোনার জন্য যা দরকার, কোনো ঝামেলা ছাড়াই।',
    features: [
      {
        title: 'সব শ্রেণি ও ব্যাচ',
        desc: '৬ষ্ঠ শ্রেণি থেকে SSC, HSC ও অ্যাডমিশন — বিষয়, অধ্যায় ও লেকচার অনুযায়ী সাজানো কোর্স।',
        icon: BookOpen,
      },
      {
        title: 'ফাস্ট HD ভিডিও প্লেয়ার',
        desc: 'অ্যাডাপ্টিভ 360p–1080p, 0.5x–2x স্পিড, ডাবল-ট্যাপ ১০ সেকেন্ড স্কিপ ও স্মার্ট রিজিউম।',
        icon: Zap,
      },
      {
        title: 'অফলাইন ভিডিও ডাউনলোড',
        desc: 'লেকচার ব্যাকগ্রাউন্ডে ডাউনলোড করে রাখুন — ইন্টারনেট ছাড়াই যেকোনো সময় দেখুন।',
        icon: HardDriveDownload,
      },
      {
        title: 'প্রশ্নব্যাংক ও LaTeX',
        desc: 'বোর্ড ও প্র্যাকটিস MCQ প্রশ্ন, পরিষ্কার LaTeX গণিত ফরম্যাট এবং বিস্তারিত সমাধান।',
        icon: FileText,
      },
      {
        title: 'টাইমড MCQ মডেল টেস্ট',
        desc: 'লাইভ টাইমার, ইনস্ট্যান্ট রেজাল্ট, অ্যাকিউরেসি অ্যানালিটিক্স ও অধ্যায়ভিত্তিক প্র্যাকটিস।',
        icon: ClipboardCheck,
      },
      {
        title: 'ডার্ক ও লাইট মোড',
        desc: 'দিনে বা রাতে চোখের আরাম — এক ট্যাপেই পুরো অ্যাপ লাইট বা ডার্ক থিমে বদলে নিন।',
        icon: Moon,
      },
    ],
    stepsEyebrow: 'কীভাবে কাজ করে',
    stepsTitle: 'তিন ধাপেই শুরু',
    stepsSub: 'মাত্র এক মিনিটেই আপনার পড়াশোনা শুরু করুন।',
    steps: [
      {
        num: '১',
        title: 'অ্যাপ ইনস্টল করুন',
        desc: 'অফিশিয়াল APK ডাউনলোড করে ইনস্টল করুন — এক ট্যাপেই Google Sign-In সুবিধা।',
        icon: Smartphone,
      },
      {
        num: '২',
        title: 'আপনার ব্যাচ বেছে নিন',
        desc: 'শ্রেণি ও ব্যাচ সিলেক্ট করুন এবং মোবাইলে পান ৭ দিনের অ্যাড-ফ্রি ফ্রি ট্রায়াল।',
        icon: Search,
      },
      {
        num: '৩',
        title: 'ক্লাস ও পরীক্ষা দিন',
        desc: 'HD ক্লাস দেখুন, অফলাইনের জন্য সেভ করুন এবং মডেল টেস্টে নিজেকে যাচাই করুন।',
        icon: BookOpen,
      },
    ],
    guideEyebrow: 'ইনস্টল গাইড',
    guideTitle: 'প্রথমবার ইনস্টল করছেন?',
    guideSub:
      'অ্যাপটি Play Store-এ নেই, তাই ফোন একবার ইনস্টলের অনুমতি চাইবে। এটি সম্পূর্ণ স্বাভাবিক।',
    guideCallout:
      'APK ফাইলটি সরাসরি আমাদের অফিশিয়াল সার্ভার থেকে আসে। অন্য কোথাও থেকে ডাউনলোড করা ফাইল ইনস্টল করবেন না।',
    guideSteps: [
      'উপরের বাটন থেকে APK ফাইলটি ডাউনলোড করুন।',
      'ডাউনলোড শেষে ফাইলটিতে ট্যাপ করুন। ফোন যদি "এই উৎস থেকে ইনস্টল করা যাবে না" দেখায়, সেটিংসে যেতে বলবে।',
      '"এই উৎস থেকে অনুমতি দিন" (Allow from this source) চালু করে ফিরে আসুন।',
      'আবার ইনস্টলে ট্যাপ করুন। Play Protect সতর্কতা দেখালে "Install anyway" বেছে নিন।',
    ],
    faqEyebrow: 'সাধারণ প্রশ্ন',
    faqTitle: 'যা জানতে চান',
    faqSub: 'ইনস্টল করার আগে শিক্ষার্থীরা সবচেয়ে বেশি যা জিজ্ঞেস করেন।',
    faqs: [
      {
        q: 'Learnix কি সম্পূর্ণ ফ্রি?',
        a: 'হ্যাঁ! ফ্রি কোর্স, প্রশ্নব্যাংক ও মডেল টেস্ট ব্যবহার করতে পারবেন এবং নতুন মোবাইল ডিভাইসে থাকছে ৭ দিনের অ্যাড-ফ্রি ট্রায়াল। চাইলে যেকোনো সময় অ্যাড-ফ্রি ভার্সনে আপগ্রেড করতে পারবেন।',
      },
      {
        q: 'কোন কোন শ্রেণি ও ব্যাচের কোর্স পাওয়া যায়?',
        a: '৬ষ্ঠ থেকে ১০ম শ্রেণি, SSC 2026/2027/2028, HSC 2027/2028 এবং বিশ্ববিদ্যালয় ভর্তি প্রস্তুতির কোর্স রয়েছে।',
      },
      {
        q: 'অ্যাপটি Play Store-এ নেই কেন?',
        a: 'সরাসরি APK দেওয়ার ফলে আমরা দ্রুত নতুন ফিচার, ফাস্ট ভিডিও প্লেয়ার আপডেট ও অফলাইন সুবিধা সরাসরি শিক্ষার্থীদের কাছে পৌঁছে দিতে পারি।',
      },
      {
        q: 'ডাউনলোড করা ক্লাস কি ইন্টারনেট ছাড়া দেখা যায়?',
        a: 'হ্যাঁ। অ্যাপের ভেতর একবার লেকচার ডাউনলোড করলে সেটি অফলাইন ভল্টে সেভ থাকে এবং ডেটা বা ওয়াইফাই ছাড়াই দেখা যায়।',
      },
      {
        q: 'অ্যাপটি কি নিরাপদ?',
        a: 'সম্পূর্ণ নিরাপদ — ফাইলটি সরাসরি আমাদের অফিশিয়াল সার্ভার থেকে দেওয়া হয়। সবসময় শুধু এই ওয়েবসাইট থেকেই ডাউনলোড করুন।',
      },
    ],
  },
} as const;

export const DownloadAppPage: React.FC = () => {
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const [lang, setLang] = useLearnixLanguage();
  const t = COPY[lang];

  const [release, setRelease] = useState<AppReleaseData | null>(null);
  const [loading, setLoading] = useState(true);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    apiFetch<{ release: AppReleaseData }>('/app/version')
      .then((res) => {
        setRelease(res.release);
      })
      .catch(() => {
        setRelease({
          latestVersionCode: 30,
          latestVersionName: '1.0.29',
          minSupportedVersionCode: 30,
          forceUpdate: true,
          releaseNotes: '',
          websiteDownloadUrl: window.location.href,
          apkDownloadUrl: '/api/app/download',
          fileSizeMb: null,
          updatedAt: new Date().toISOString(),
        });
      })
      .finally(() => setLoading(false));
  }, []);

  const rawApkUrl = release?.apkDownloadUrl || '/api/app/download';
  const downloadHref = release
    ? rawApkUrl.includes('/downloads/')
      ? resolveApiUrl('/api/app/download')
      : resolveApiUrl(rawApkUrl)
    : '#';

  const cardSurface = isDark
    ? 'border-white/10 bg-[#0b1024]/90 shadow-[0_18px_50px_-24px_rgba(79,70,229,0.35)]'
    : 'border-slate-200/90 bg-white shadow-[0_18px_45px_-24px_rgba(15,23,42,0.12)]';

  const sectionBorder = isDark ? 'border-white/10' : 'border-slate-200/80';
  const headingText = isDark ? 'text-white' : 'text-slate-900';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="relative overflow-hidden pb-24">
      {/* Subtle Ambient Glows */}
      <div
        className={`pointer-events-none absolute -top-32 left-1/4 h-96 w-96 rounded-full blur-[120px] ${
          isDark ? 'bg-violet-600/20' : 'bg-violet-500/12'
        }`}
      />
      <div
        className={`pointer-events-none absolute top-40 right-1/4 h-80 w-80 rounded-full blur-[110px] ${
          isDark ? 'bg-indigo-600/15' : 'bg-sky-500/12'
        }`}
      />

      {/* HERO SECTION */}
      <section className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-16">
        {/* Top utility bar with language switcher */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
          <div
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold ${
              isDark
                ? 'border-violet-400/30 bg-violet-500/15 text-violet-200'
                : 'border-violet-200 bg-violet-50 text-violet-700'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-violet-500" />
            <span>{t.badge}</span>
            {release && (
              <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-bold text-white">
                v{release.latestVersionName}
              </span>
            )}
          </div>

          <div
            className={`inline-flex items-center gap-1 rounded-full border p-1 text-xs font-semibold ${
              isDark ? 'border-white/10 bg-white/5' : 'border-slate-200 bg-slate-100'
            }`}
          >
            <Globe className={`ml-2 h-3.5 w-3.5 ${mutedText}`} />
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`rounded-full px-3 py-1 transition-all ${
                lang === 'en'
                  ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-sm'
                  : isDark
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLang('bn')}
              className={`rounded-full px-3 py-1 transition-all ${
                lang === 'bn'
                  ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-sm'
                  : isDark
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              বাংলা
            </button>
          </div>
        </div>

        <div className="grid items-center gap-12 lg:grid-cols-12">
          {/* Left Content */}
          <div className="lg:col-span-7 space-y-6">
            <h1 className={`font-display text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.15] ${headingText}`}>
              {t.heroTitleTop}
              <span className="mt-2 block bg-gradient-to-r from-fuchsia-500 via-violet-500 to-indigo-500 bg-clip-text text-transparent">
                {t.heroTitleAccent}
              </span>
            </h1>

            <p className={`max-w-xl text-sm sm:text-base leading-relaxed ${mutedText}`}>
              {t.heroDesc}
            </p>

            {/* Primary CTA Buttons */}
            <div className="space-y-2.5 pt-1">
              {loading ? (
                <div className="h-12 w-60 animate-pulse rounded-2xl bg-violet-500/20" />
              ) : (
                <div className="flex flex-wrap items-center gap-3.5">
                  <a
                    href={downloadHref}
                    download
                    className="inline-flex items-center gap-2.5 rounded-2xl bg-gradient-to-r from-fuchsia-600 via-violet-600 to-indigo-600 px-6 py-3.5 text-sm sm:text-base font-bold text-white shadow-lg shadow-violet-600/30 transition-all hover:scale-[1.02] hover:shadow-violet-500/40 active:scale-[0.99]"
                  >
                    <Download className="h-4 w-4" />
                    <span>{t.downloadBtn}</span>
                    {release && (
                      <span className="rounded-lg bg-white/20 px-2 py-0.5 text-xs font-semibold">
                        v{release.latestVersionName}
                      </span>
                    )}
                  </a>

                  <Link
                    to="/courses"
                    className={`inline-flex items-center gap-2 rounded-2xl border px-5 py-3.5 text-sm font-semibold transition-all ${
                      isDark
                        ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    <BookOpen className="h-4 w-4 text-violet-500" />
                    <span>{t.exploreBtn}</span>
                  </Link>
                </div>
              )}

              <p className={`text-xs font-medium ${mutedText}`}>
                {t.subMeta}
                {release?.fileSizeMb ? ` · ${release.fileSizeMb.toFixed(1)} MB` : ''}
              </p>
            </div>

            {/* 3 Hero Metrics */}
            <div className={`grid max-w-md grid-cols-3 gap-6 border-t pt-6 ${sectionBorder}`}>
              <div>
                <div className={`font-display text-2xl sm:text-3xl font-extrabold ${headingText}`}>
                  {t.stat1Val}
                </div>
                <div className={`mt-0.5 text-xs font-medium ${mutedText}`}>{t.stat1Label}</div>
              </div>
              <div>
                <div className={`font-display text-2xl sm:text-3xl font-extrabold ${headingText}`}>
                  {t.stat2Val}
                </div>
                <div className={`mt-0.5 text-xs font-medium ${mutedText}`}>{t.stat2Label}</div>
              </div>
              <div>
                <div className={`font-display text-2xl sm:text-3xl font-extrabold ${headingText}`}>
                  {t.stat3Val}
                </div>
                <div className={`mt-0.5 text-xs font-medium ${mutedText}`}>{t.stat3Label}</div>
              </div>
            </div>
          </div>

          {/* Right Side: Premium Phone Mockup */}
          <div className="lg:col-span-5 flex justify-center lg:justify-end">
            <div
              className={`w-full max-w-[320px] rounded-[2.2rem] border-4 p-4 shadow-2xl transition-all ${
                isDark
                  ? 'border-slate-800 bg-[#0d132b] shadow-violet-950/60'
                  : 'border-slate-900/10 bg-[#0d132b] shadow-indigo-900/20'
              }`}
            >
              {/* Mockup Header */}
              <div className="flex items-center justify-between pb-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 p-1">
                    <LearnixLogo size={24} />
                  </div>
                  <span className="font-display text-sm font-bold text-white tracking-tight">
                    Learnix
                  </span>
                </div>
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  Android 5.0+
                </span>
              </div>

              <div className="mb-3">
                <p className="text-sm font-bold text-white">{t.mockWelcome}</p>
                <p className="text-[11px] text-slate-400">{t.mockSub}</p>
              </div>

              {/* Mockup Search Bar */}
              <div className="mb-3.5 flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[11px] text-slate-400">
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <span>{t.mockSearch}</span>
              </div>

              {/* 6 Gradient Category Tiles */}
              <div className="grid grid-cols-2 gap-2.5">
                {t.mockTiles.map((tile) => (
                  <div
                    key={tile.title}
                    className={`rounded-2xl bg-gradient-to-br ${tile.grad} p-3 text-white shadow-md`}
                  >
                    <div className="text-xs font-extrabold leading-tight">{tile.title}</div>
                    <div className="mt-1 text-[10px] text-white/85 leading-snug">{tile.sub}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* TUTORIAL / WALKTHROUGH SECTION */}
      <section className={`border-t py-16 ${sectionBorder}`}>
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="space-y-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-violet-500">
              {t.tutEyebrow}
            </span>
            <h2 className={`font-display text-2xl sm:text-3xl font-extrabold ${headingText}`}>
              {t.tutTitle}
            </h2>
            <p className={`text-sm ${mutedText}`}>{t.tutSub}</p>
          </div>

          <div className="relative overflow-hidden rounded-3xl border border-violet-500/25 bg-gradient-to-br from-[#0e1430] via-[#13193b] to-[#1a103b] p-6 sm:p-10 shadow-2xl">
            <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-fuchsia-600/20 blur-3xl" />
            <div className="relative flex flex-col items-center text-center space-y-5 py-6 sm:py-10">
              <Link
                to="/courses"
                aria-label={t.tutAction}
                className="group flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-r from-fuchsia-500 to-violet-600 text-white shadow-xl shadow-fuchsia-600/40 transition-transform hover:scale-110"
              >
                <Play className="h-7 w-7 fill-white translate-x-0.5" />
              </Link>
              <div className="space-y-2 max-w-xl">
                <h3 className="font-display text-lg sm:text-2xl font-bold text-white">
                  {t.tutPlayTitle}
                </h3>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {t.tutPlayDesc}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1 text-xs font-semibold text-violet-200">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1">
                  <Zap className="h-3.5 w-3.5 text-amber-300" /> 360p – 1080p Auto
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1">
                  <WifiOff className="h-3.5 w-3.5 text-emerald-300" /> Offline Vault
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1">
                  <ClipboardCheck className="h-3.5 w-3.5 text-sky-300" /> Live MCQ Exams
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FEATURES GRID (6 CARDS) */}
      <section className={`border-t py-16 ${sectionBorder}`}>
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="space-y-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-violet-500">
              {t.featEyebrow}
            </span>
            <h2 className={`font-display text-2xl sm:text-3xl font-extrabold ${headingText}`}>
              {t.featTitle}
            </h2>
            <p className={`text-sm ${mutedText}`}>{t.featSub}</p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {t.features.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className={`rounded-2xl border p-6 transition-all hover:-translate-y-0.5 hover:border-violet-500/40 ${cardSurface}`}
                >
                  <div
                    className={`mb-4 flex h-11 w-11 items-center justify-center rounded-xl ${
                      isDark
                        ? 'bg-violet-500/15 text-violet-300 border border-violet-400/20'
                        : 'bg-violet-50 text-violet-600 border border-violet-200/80'
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className={`font-display text-base font-bold ${headingText}`}>
                    {feat.title}
                  </h3>
                  <p className={`mt-2 text-xs sm:text-sm leading-relaxed ${mutedText}`}>
                    {feat.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS (3 STEPS) */}
      <section className={`border-t py-16 ${sectionBorder}`}>
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="space-y-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-violet-500">
              {t.stepsEyebrow}
            </span>
            <h2 className={`font-display text-2xl sm:text-3xl font-extrabold ${headingText}`}>
              {t.stepsTitle}
            </h2>
            <p className={`text-sm ${mutedText}`}>{t.stepsSub}</p>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {t.steps.map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.num}
                  className={`relative rounded-2xl border p-6 ${cardSurface}`}
                >
                  <span
                    className={`absolute right-5 top-4 font-display text-3xl font-black ${
                      isDark ? 'text-white/10' : 'text-slate-200'
                    }`}
                  >
                    {step.num}
                  </span>
                  <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 to-violet-600 text-white shadow-md shadow-violet-600/25">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className={`font-display text-base font-bold ${headingText}`}>
                    {step.title}
                  </h3>
                  <p className={`mt-2 text-xs sm:text-sm leading-relaxed ${mutedText}`}>
                    {step.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FIRST TIME INSTALL GUIDE */}
      <section className={`border-t py-16 ${sectionBorder}`}>
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-8 lg:grid-cols-12 items-start">
            <div className="lg:col-span-5 space-y-4">
              <span className="text-xs font-bold uppercase tracking-wider text-violet-500">
                {t.guideEyebrow}
              </span>
              <h2 className={`font-display text-2xl sm:text-3xl font-extrabold ${headingText}`}>
                {t.guideTitle}
              </h2>
              <p className={`text-sm leading-relaxed ${mutedText}`}>{t.guideSub}</p>

              <div
                className={`flex items-start gap-3 rounded-2xl border p-4 text-xs sm:text-sm leading-relaxed ${
                  isDark
                    ? 'border-violet-400/25 bg-violet-500/10 text-violet-200'
                    : 'border-violet-200 bg-violet-50/80 text-violet-900'
                }`}
              >
                <ShieldCheck className="h-5 w-5 shrink-0 text-violet-500 mt-0.5" />
                <span>{t.guideCallout}</span>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              {t.guideSteps.map((stepText, idx) => (
                <div
                  key={idx}
                  className={`flex items-start gap-4 rounded-2xl border p-4 ${cardSurface}`}
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 to-violet-600 text-xs font-extrabold text-white shadow-sm">
                    {idx + 1}
                  </div>
                  <p className={`pt-1 text-sm leading-relaxed ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                    {stepText}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* FAQ ACCORDION */}
      <section className={`border-t py-16 ${sectionBorder}`}>
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="space-y-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-violet-500">
              {t.faqEyebrow}
            </span>
            <h2 className={`font-display text-2xl sm:text-3xl font-extrabold ${headingText}`}>
              {t.faqTitle}
            </h2>
            <p className={`text-sm ${mutedText}`}>{t.faqSub}</p>
          </div>

          <div className={`divide-y rounded-2xl border ${sectionBorder} ${cardSurface}`}>
            {t.faqs.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="px-5 py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 text-left"
                  >
                    <span className={`font-display text-sm sm:text-base font-bold ${headingText}`}>
                      {item.q}
                    </span>
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors ${
                        isDark
                          ? 'border-white/10 bg-white/5 text-slate-300'
                          : 'border-slate-200 bg-slate-100 text-slate-600'
                      }`}
                    >
                      {isOpen ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                    </span>
                  </button>
                  {isOpen && (
                    <p className={`mt-3 text-xs sm:text-sm leading-relaxed ${mutedText}`}>
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
