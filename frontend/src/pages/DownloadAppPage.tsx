import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  HardDriveDownload,
  Home,
  Minus,
  Moon,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  User,
  Wifi,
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
    heroTitleAccent: 'All Classes, Notes & Exams in One Flagship App',
    heroDesc:
      'From Class 6–10 and SSC/HSC batches to University Admission — stream adaptive HD lectures, unlock a 7-day ad-free mobile trial, save offline videos, and practice LaTeX MCQ exams in one ultra-fast native Android app.',
    downloadBtn: 'Download Official APK',
    exploreBtn: 'Explore Web Catalog',
    subMeta: 'Android 5.0+ · Direct Official APK · 7-Day Free Trial Included',
    stat1Val: '6–12+',
    stat1Label: 'Classes & Batches',
    stat2Val: '1080p',
    stat2Label: 'Adaptive HD & Offline',
    stat3Val: '7 Days',
    stat3Label: 'Ad-Free Mobile Trial',
    tutEyebrow: 'NATIVE EXPERIENCE',
    tutTitle: 'Engineered for Speed, Clarity & Offline Study',
    tutSub: 'Instant video startup, background encrypted vault downloads, and distraction-free live MCQ tests.',
    tutPlayTitle: 'Adaptive HD Streaming · Background Vault · Zero Buffer Lag',
    tutPlayDesc:
      'Switch seamlessly between 360p–1080p, double-tap 10s seek, 0.25x–4x speed, and watch downloaded lectures anywhere without mobile data.',
    tutAction: 'Browse Courses',
    featEyebrow: 'APP CAPABILITIES',
    featTitle: 'Everything Built Into Learnix',
    featSub: 'Crafted specifically for Bangladeshi board, batch, and admission students.',
    features: [
      {
        title: 'All Classes & Top Platforms',
        desc: 'Class 6 to HSC & Admission — structured subjects, chapters, and lectures from top educators.',
        icon: BookOpen,
      },
      {
        title: 'Flagship HD Video Player',
        desc: 'Adaptive 360p–1080p streaming, 0.25x–4x speed, glass settings menu, and double-tap 10s seek.',
        icon: Zap,
      },
      {
        title: 'Background Offline Vault',
        desc: 'Download lectures with thumbnails even while your screen is off and play instantly offline.',
        icon: HardDriveDownload,
      },
      {
        title: 'LaTeX Question Bank',
        desc: 'Board & admission MCQs with crisp mathematical LaTeX formulas and step-by-step solutions.',
        icon: FileText,
      },
      {
        title: 'Timed MCQ Model Tests',
        desc: 'Exam-hall countdown timer, instant scorecards, accuracy analytics, and chapter mastery.',
        icon: ClipboardCheck,
      },
      {
        title: 'Instant Light & Dark Mode',
        desc: 'Zero-lag theme switching designed for comfortable daytime reading and late-night revision.',
        icon: Moon,
      },
    ],
    stepsEyebrow: 'QUICK START',
    stepsTitle: 'Ready in Three Simple Steps',
    stepsSub: 'Install in under a minute and sync automatically with your Google account.',
    steps: [
      {
        num: '01',
        title: 'Download & Install APK',
        desc: 'Tap the download button above to get the verified official Learnix Android package.',
        icon: Smartphone,
      },
      {
        num: '02',
        title: 'Claim 7-Day Ad-Free Trial',
        desc: 'Sign in with Google, pick your batch, and activate 7 days of 100% ad-free mobile access.',
        icon: Sparkles,
      },
      {
        num: '03',
        title: 'Stream, Download & Ace Exams',
        desc: 'Watch HD classes, save lessons for offline study, and practice timed chapter MCQs.',
        icon: BookOpen,
      },
    ],
    guideEyebrow: 'INSTALLATION GUIDE',
    guideTitle: 'Installing for the First Time?',
    guideSub:
      'Learnix is distributed directly from our official server instead of the Play Store, so Android asks for install permission once. This is completely normal.',
    guideCallout:
      'Official Direct Release: This APK comes straight from Learnix servers. Always download updates only from this page.',
    guideSteps: [
      'Tap the Download Official APK button above to save the package to your phone.',
      'Open the downloaded APK file. If prompted by Android, tap Settings.',
      'Enable "Allow from this source" and go back to the installer.',
      'Tap Install (if Play Protect prompts, select "Install anyway") and launch Learnix.',
    ],
    faqEyebrow: 'QUESTIONS & ANSWERS',
    faqTitle: 'Frequently Asked Questions',
    faqSub: 'Clear answers to the most common questions before installing.',
    faqs: [
      {
        q: 'How does the 7-Day Free Trial work?',
        a: 'Every physical Android phone can claim a 7-Day 100% Ad-Free Trial once inside the official Learnix app. You can also enroll for free with short ads or buy the Ad-Free TK Pass anytime.',
      },
      {
        q: 'Which classes and batches are covered?',
        a: 'Learnix covers Class 6 to Class 10, SSC 2026/2027/2028, HSC 2027/2028, and University & Engineering Admission tracks.',
      },
      {
        q: 'Can I watch downloaded videos without internet?',
        a: 'Yes! Lectures saved to your Offline Vault inside the Android app play instantaneously even when Wi-Fi and mobile data are turned off.',
      },
      {
        q: 'Why is Learnix distributed as a direct APK?',
        a: 'Direct distribution lets us ship instant performance upgrades, faster video streaming optimizations, and offline study tools directly to students without multi-week store delays.',
      },
      {
        q: 'Will my progress sync between the website and the Android app?',
        a: 'Yes. Sign in with the same account and your enrolled courses, video resume positions, and exam history stay automatically synced.',
      },
    ],
  },
  bn: {
    badge: 'অফিশিয়াল Learnix অ্যান্ড্রয়েড অ্যাপ',
    heroTitleTop: 'Learnix — ক্লাস ৬ থেকে অ্যাডমিশন',
    heroTitleAccent: 'সব ক্লাস, নোট ও পরীক্ষা এক প্রিমিয়াম অ্যাপে',
    heroDesc:
      '৬ষ্ঠ থেকে ১০ম শ্রেণি, SSC/HSC ব্যাচ এবং বিশ্ববিদ্যালয় ভর্তি প্রস্তুতি — অ্যাডাপ্টিভ HD ভিডিও ক্লাস, ৭ দিনের অ্যাড-ফ্রি মোবাইল ট্রায়াল, অফলাইন ডাউনলোড ও LaTeX মডেল টেস্ট এখন এক অ্যাপেই।',
    downloadBtn: 'অফিশিয়াল APK ডাউনলোড',
    exploreBtn: 'ওয়েব ক্যাটালগ দেখুন',
    subMeta: 'অ্যান্ড্রয়েড ৫.০+ · সরাসরি অফিশিয়াল APK · ৭ দিনের ফ্রি ট্রায়ালসহ',
    stat1Val: '৬–১২+',
    stat1Label: 'শ্রেণি ও ব্যাচ',
    stat2Val: '1080p',
    stat2Label: 'HD ও অফলাইন ভল্ট',
    stat3Val: '৭ দিন',
    stat3Label: 'অ্যাড-ফ্রি ট্রায়াল',
    tutEyebrow: 'নেটিভ এক্সপেরিয়েন্স',
    tutTitle: 'সুপার ফাস্ট স্ট্রিমিং ও অফলাইন পড়াশোনা',
    tutSub: 'ইনস্ট্যান্ট ভিডিও স্টার্টআপ, ব্যাকগ্রাউন্ড ডাউনলোড এবং ঝামেলাহীন লাইভ MCQ পরীক্ষা।',
    tutPlayTitle: 'অ্যাডাপ্টিভ HD প্লেয়ার · ব্যাকগ্রাউন্ড অফলাইন ভল্ট · জিরো ল্যাগ',
    tutPlayDesc:
      '360p–1080p কোয়ালিটি, ডাবল-ট্যাপ ১০ সেকেন্ড স্কিপ, 0.25x–4x স্পিড এবং ইন্টারনেট ছাড়াই ডাউনলোড করা ক্লাস দেখার সুবিধা।',
    tutAction: 'কোর্স দেখুন',
    featEyebrow: 'অ্যাপ ফিচার',
    featTitle: 'যা যা পাচ্ছেন Learnix অ্যাপে',
    featSub: 'বোর্ড, ব্যাচ ও অ্যাডমিশন শিক্ষার্থীদের জন্য প্রিমিয়ামভাবে তৈরি।',
    features: [
      {
        title: 'সব শ্রেণি ও সেরা প্ল্যাটফর্ম',
        desc: '৬ষ্ঠ শ্রেণি থেকে SSC, HSC ও অ্যাডমিশন — বিষয়, অধ্যায় ও লেকচার অনুযায়ী সাজানো কোর্স।',
        icon: BookOpen,
      },
      {
        title: 'প্রিমিয়াম HD ভিডিও প্লেয়ার',
        desc: 'অ্যাডাপ্টিভ 360p–1080p, 0.25x–4x স্পিড, গ্লাস সেটিংস মেনু ও ডাবল-ট্যাপ ১০ সেকেন্ড স্কিপ।',
        icon: Zap,
      },
      {
        title: 'ব্যাকগ্রাউন্ড অফলাইন ডাউনলোড',
        desc: 'স্ক্রিন অফ রেখেও থাম্বনেইলসহ লেকচার ডাউনলোড করুন এবং ইন্টারনেট ছাড়াই দেখুন।',
        icon: HardDriveDownload,
      },
      {
        title: 'প্রশ্নব্যাংক ও LaTeX সমাধান',
        desc: 'বোর্ড ও অ্যাডমিশন MCQ প্রশ্ন, নিখুঁত LaTeX গণিত ফরম্যাট এবং বিস্তারিত ব্যাখ্যা।',
        icon: FileText,
      },
      {
        title: 'টাইমড MCQ মডেল টেস্ট',
        desc: 'লাইভ টাইমার, ইনস্ট্যান্ট স্কোরকার্ড ও অ্যাকিউরেসি অ্যানালিটিক্সসহ অধ্যায়ভিত্তিক পরীক্ষা।',
        icon: ClipboardCheck,
      },
      {
        title: 'ডার্ক ও লাইট মোড',
        desc: 'দিনে বা রাতে চোখের আরাম — এক ট্যাপেই পুরো অ্যাপ লাইট বা ডার্ক থিমে বদলে নিন।',
        icon: Moon,
      },
    ],
    stepsEyebrow: 'কীভাবে শুরু করবেন',
    stepsTitle: 'মাত্র তিন ধাপেই শুরু',
    stepsSub: 'এক মিনিটেই ইনস্টল করে Google অ্যাকাউন্ট দিয়ে যুক্ত হোন।',
    steps: [
      {
        num: '০১',
        title: 'অ্যাপ ডাউনলোড ও ইনস্টল',
        desc: 'উপরের বাটন থেকে অফিশিয়াল Learnix APK ডাউনলোড করে ফোনে ইনস্টল করুন।',
        icon: Smartphone,
      },
      {
        num: '০২',
        title: '৭ দিনের ফ্রি ট্রায়াল চালু করুন',
        desc: 'Google দিয়ে সাইন ইন করে ব্যাচ সিলেক্ট করুন এবং ৭ দিনের অ্যাড-ফ্রি ট্রায়াল নিন।',
        icon: Sparkles,
      },
      {
        num: '০৩',
        title: 'ক্লাস, ডাউনলোড ও পরীক্ষা',
        desc: 'HD ক্লাস দেখুন, অফলাইনে সেভ রাখুন এবং মডেল টেস্ট দিয়ে প্রস্তুতি যাচাই করুন।',
        icon: BookOpen,
      },
    ],
    guideEyebrow: 'ইনস্টল গাইড',
    guideTitle: 'প্রথমবার ইনস্টল করছেন?',
    guideSub:
      'অ্যাপটি সরাসরি আমাদের অফিশিয়াল সার্ভার থেকে দেওয়া হয়, তাই ফোন একবার ইনস্টলের অনুমতি চাইবে। এটি সম্পূর্ণ স্বাভাবিক।',
    guideCallout:
      'অফিশিয়াল রিলিজ: এই APK সরাসরি আমাদের সার্ভার থেকে আসে। সবসময় শুধুমাত্র এই পেজ থেকেই আপডেট ডাউনলোড করুন।',
    guideSteps: [
      'উপরের বাটন থেকে অফিশিয়াল APK ফাইলটি ডাউনলোড করুন।',
      'ডাউনলোড শেষে ফাইলটিতে ট্যাপ করুন এবং সেটিংস অপশনে যান।',
      '"Allow from this source" চালু করে ইনস্টলারে ফিরে আসুন।',
      'Install-এ ট্যাপ করুন (Play Protect দেখালে "Install anyway" বেছে নিন)।',
    ],
    faqEyebrow: 'সাধারণ প্রশ্ন',
    faqTitle: 'শিক্ষার্থীদের সচরাচর প্রশ্ন',
    faqSub: 'ইনস্টল করার আগে সবচেয়ে বেশি জিজ্ঞাসিত প্রশ্নগুলোর উত্তর।',
    faqs: [
      {
        q: '৭ দিনের ফ্রি ট্রায়াল কীভাবে কাজ করে?',
        a: 'প্রতিটি অ্যান্ড্রয়েড ফোনে অফিশিয়াল অ্যাপ থেকে একবার ৭ দিনের সম্পূর্ণ অ্যাড-ফ্রি ট্রায়াল নেওয়া যায়। এছাড়া ফ্রি প্ল্যান (বিজ্ঞাপনসহ) বা TK দিয়ে স্থায়ী অ্যাড-ফ্রি পাস নেওয়ার সুবিধাও রয়েছে।',
      },
      {
        q: 'কোন কোন শ্রেণি ও ব্যাচের কোর্স আছে?',
        a: '৬ষ্ঠ থেকে ১০ম শ্রেণি, SSC 2026/2027/2028, HSC 2027/2028 এবং বিশ্ববিদ্যালয় ও ইঞ্জিনিয়ারিং ভর্তি প্রস্তুতির কোর্স রয়েছে।',
      },
      {
        q: 'ডাউনলোড করা ভিডিও কি ইন্টারনেট ছাড়া চলবে?',
        a: 'হ্যাঁ, অ্যাপের অফলাইন ভল্টে ডাউনলোড করা লেকচার ডেটা বা ওয়াইফাই ছাড়াই সাথে সাথে প্লে হয়।',
      },
      {
        q: 'অ্যাপটি Play Store-এর বদলে সরাসরি APK কেন?',
        a: 'সরাসরি APK দেওয়ার ফলে আমরা স্টোর রিভিউয়ের বিলম্ব ছাড়াই দ্রুত নতুন ফিচার ও ফাস্ট ভিডিও স্ট্রিমিং আপডেট পৌঁছে দিতে পারি।',
      },
      {
        q: 'ওয়েবসাইট ও অ্যাপের প্রগ্রেস কি সিঙ্ক থাকবে?',
        a: 'হ্যাঁ, একই অ্যাকাউন্টে লগইন করলে আপনার ভর্তি হওয়া কোর্স, ভিডিও রিজিউম পজিশন ও পরীক্ষার ফলাফল স্বয়ংক্রিয়ভাবে সিঙ্ক থাকবে।',
      },
    ],
  },
} as const;

/**
 * Realistic 3D Titanium Smartphone Hardware Frame rendering the actual flagship Learnix Mobile UI.
 */
const RealisticPhoneShowcase: React.FC<{ isDark: boolean; versionName: string }> = ({
  isDark,
  versionName,
}) => {
  return (
    <div className="relative mx-auto w-[308px] sm:w-[334px] select-none">
      {/* Multi-layered studio backlight glow */}
      <div
        className={`pointer-events-none absolute -inset-6 rounded-[3.6rem] blur-2xl transition-opacity ${
          isDark
            ? 'bg-gradient-to-tr from-indigo-600/35 via-violet-600/25 to-sky-500/30 opacity-95'
            : 'bg-gradient-to-tr from-indigo-500/25 via-violet-500/20 to-sky-400/25 opacity-90'
        }`}
      />

      {/* Hardware Side Buttons (Left: Silent + Volume Up/Down, Right: Power) */}
      <div className="pointer-events-none absolute -left-[3px] top-24 h-7 w-[3px] rounded-l-md bg-gradient-to-b from-slate-400 to-slate-600" />
      <div className="pointer-events-none absolute -left-[3px] top-36 h-12 w-[3px] rounded-l-md bg-gradient-to-b from-slate-400 to-slate-600" />
      <div className="pointer-events-none absolute -left-[3px] top-52 h-12 w-[3px] rounded-l-md bg-gradient-to-b from-slate-400 to-slate-600" />
      <div className="pointer-events-none absolute -right-[3px] top-40 h-16 w-[3px] rounded-r-md bg-gradient-to-b from-slate-400 to-slate-600" />

      {/* Outer Titanium Metallic Chassis */}
      <div className="relative rounded-[3.1rem] bg-gradient-to-b from-slate-300 via-slate-700 to-slate-900 p-[3px] shadow-[0_32px_70px_-18px_rgba(2,6,23,0.72)]">
        {/* Inner Anodized Bezel */}
        <div className="rounded-[2.95rem] bg-[#05070f] p-[9px]">
          {/* OLED Display Glass Viewport */}
          <div className="dark-hero relative overflow-hidden rounded-[2.45rem] bg-[#070b1a] text-white border border-white/[0.08]">
            {/* Top Status Bar + Dynamic Island */}
            <div className="relative flex items-center justify-between px-5 pt-2.5 pb-1.5 text-[10.5px] font-semibold text-white/90">
              <span className="tracking-tight font-bold">9:41</span>

              {/* Dynamic Island Pill with optical lens reflection */}
              <div className="flex h-[22px] w-[88px] items-center justify-end rounded-full bg-black px-2.5 ring-1 ring-white/10">
                <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400/90 animate-pulse" />
                <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-tr from-indigo-950 via-sky-700/60 to-violet-400/50 ring-1 ring-white/15" />
              </div>

              <div className="flex items-center gap-1.5">
                <Wifi className="h-3 w-3 text-white/90" />
                <span className="text-[9.5px] font-extrabold text-sky-300">5G</span>
                <div className="flex items-center">
                  <div className="h-2.5 w-5 rounded-[3px] border border-white/60 p-[1.5px]">
                    <div className="h-full w-full rounded-[1.5px] bg-emerald-400" />
                  </div>
                </div>
              </div>
            </div>

            {/* Real Learnix App Top Navbar */}
            <div className="flex items-center justify-between px-4 pt-1.5 pb-2.5 border-b border-white/[0.07]">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500/30 to-violet-600/30 p-0.5 ring-1 ring-white/15">
                  <LearnixLogo size={22} />
                </div>
                <div className="leading-none">
                  <span className="font-display text-[13.5px] font-extrabold tracking-tight text-white">
                    learnix
                  </span>
                  <span className="ml-1.5 rounded bg-indigo-500/25 px-1.5 py-0.5 text-[8.5px] font-bold text-indigo-200">
                    v{versionName}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.07] text-slate-200">
                  <Search className="h-3.5 w-3.5" />
                </div>
                <div className="relative flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.07] text-slate-200">
                  <Bell className="h-3.5 w-3.5" />
                  <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-rose-500" />
                </div>
              </div>
            </div>

            {/* App Screen Scroll Body */}
            <div className="space-y-3 px-3.5 pt-3 pb-4">
              {/* Featured Auto-Rotating Hero Banner (Most Purchased & Recent) */}
              <div className="relative overflow-hidden rounded-2xl border border-indigo-400/25 bg-gradient-to-br from-[#131f52] via-[#1b1448] to-[#0a1330] p-3.5 shadow-lg">
                <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-fuchsia-500/25 blur-xl" />
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 border border-amber-300/35 px-2 py-0.5 text-[8.5px] font-extrabold uppercase tracking-wider text-amber-200">
                    <Sparkles className="h-2.5 w-2.5 text-amber-300" />
                    Most Purchased
                  </span>
                  <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[8.5px] font-extrabold text-white shadow">
                    41% OFF
                  </span>
                </div>

                <h4 className="mt-2 font-display text-[13px] font-extrabold leading-snug text-white">
                  SSC &amp; HSC Final Revision Premium Batch
                </h4>
                <p className="mt-0.5 text-[10px] text-slate-300">
                  48 HD Lectures · Notes · Model Exams
                </p>

                <div className="mt-2.5 flex items-center justify-between">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-display text-sm font-black text-white">৳499</span>
                    <span className="text-[10px] text-slate-400 line-through">৳850</span>
                    <span className="rounded bg-violet-500/25 px-1.5 py-0.5 text-[8.5px] font-bold text-violet-200">
                      7D Free Trial
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1 rounded-lg bg-[#1570EF] px-2.5 py-1 text-[9.5px] font-extrabold text-white shadow">
                    <Play className="h-2.5 w-2.5 fill-current" />
                    <span>Enroll</span>
                  </div>
                </div>

                {/* Carousel Dots */}
                <div className="mt-2.5 flex items-center justify-center gap-1">
                  <span className="h-1 w-4 rounded-full bg-violet-400" />
                  <span className="h-1 w-1 rounded-full bg-white/35" />
                  <span className="h-1 w-1 rounded-full bg-white/35" />
                </div>
              </div>

              {/* Batch Filter Pills */}
              <div className="flex items-center gap-1.5 overflow-hidden">
                <span className="rounded-lg bg-white px-2.5 py-1 text-[9.5px] font-extrabold text-slate-950">
                  All
                </span>
                <span className="rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[9.5px] font-semibold text-slate-200">
                  SSC 27
                </span>
                <span className="rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[9.5px] font-semibold text-slate-200">
                  HSC 27
                </span>
                <span className="rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[9.5px] font-semibold text-slate-200">
                  Admission
                </span>
              </div>

              {/* Compact Recently Added Horizontal Section */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-display text-[11px] font-extrabold text-white">
                    Recently Added
                  </span>
                  <span className="text-[9px] font-bold text-sky-400">See All →</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {/* Mini Course Card 1 */}
                  <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0d1430]">
                    <div className="relative h-16 bg-gradient-to-br from-blue-900 via-indigo-900 to-slate-900 p-2 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="rounded bg-black/55 px-1.5 py-0.5 text-[8px] font-bold text-sky-300">
                          SSC 27
                        </span>
                        <span className="rounded bg-rose-500 px-1.5 py-0.5 text-[8px] font-extrabold text-white">
                          -38%
                        </span>
                      </div>
                      <span className="font-display text-[9.5px] font-extrabold text-amber-300">
                        পদার্থবিজ্ঞান · FRB
                      </span>
                    </div>
                    <div className="p-2 space-y-1">
                      <p className="text-[10px] font-bold text-white truncate">
                        Physics Complete Batch
                      </p>
                      <div className="flex items-center justify-between">
                        <div className="flex items-baseline gap-1">
                          <span className="text-[10.5px] font-extrabold text-emerald-400">৳499</span>
                          <span className="text-[8.5px] text-slate-400 line-through">৳800</span>
                        </div>
                        <span className="text-[8px] font-bold text-violet-300">Free/TK</span>
                      </div>
                    </div>
                  </div>

                  {/* Mini Course Card 2 */}
                  <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0d1430]">
                    <div className="relative h-16 bg-gradient-to-br from-purple-900 via-fuchsia-900 to-slate-900 p-2 flex flex-col justify-between">
                      <div className="flex items-center justify-between">
                        <span className="rounded bg-black/55 px-1.5 py-0.5 text-[8px] font-bold text-violet-200">
                          HSC 27
                        </span>
                        <span className="rounded bg-emerald-500 px-1.5 py-0.5 text-[8px] font-extrabold text-white">
                          -40%
                        </span>
                      </div>
                      <span className="font-display text-[9.5px] font-extrabold text-cyan-200">
                        উচ্চতর গণিত · ACS
                      </span>
                    </div>
                    <div className="p-2 space-y-1">
                      <p className="text-[10px] font-bold text-white truncate">
                        Higher Math Cycle 1
                      </p>
                      <div className="flex items-center justify-between">
                        <div className="flex items-baseline gap-1">
                          <span className="text-[10.5px] font-extrabold text-emerald-400">৳599</span>
                          <span className="text-[8.5px] text-slate-400 line-through">৳999</span>
                        </div>
                        <span className="text-[8px] font-bold text-violet-300">Free/TK</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Active Offline Download & Exam Strip */}
              <div className="flex items-center justify-between rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  </div>
                  <div className="leading-tight">
                    <p className="text-[9.5px] font-extrabold text-white">Offline Vault Ready</p>
                    <p className="text-[8.5px] text-emerald-200/80">1080p Saved · Zero Data Playback</p>
                  </div>
                </div>
                <span className="rounded-md bg-emerald-500/25 px-1.5 py-0.5 text-[8px] font-extrabold text-emerald-200">
                  INSTANT
                </span>
              </div>
            </div>

            {/* App Floating Bottom Navigation Bar */}
            <div className="px-3 pb-2">
              <div className="grid grid-cols-5 items-center rounded-2xl border border-sky-400/20 bg-[#0d1632]/95 p-1 shadow-lg">
                <div className="flex flex-col items-center justify-center rounded-xl bg-[#1570EF] py-1 text-white shadow">
                  <Home className="h-3.5 w-3.5" />
                  <span className="mt-0.5 text-[8px] font-extrabold">Home</span>
                </div>
                <div className="flex flex-col items-center justify-center py-1 text-slate-400">
                  <BookOpen className="h-3.5 w-3.5" />
                  <span className="mt-0.5 text-[8px] font-semibold">Courses</span>
                </div>
                <div className="flex flex-col items-center justify-center py-1 text-slate-400">
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  <span className="mt-0.5 text-[8px] font-semibold">Exams</span>
                </div>
                <div className="flex flex-col items-center justify-center py-1 text-slate-400">
                  <HardDriveDownload className="h-3.5 w-3.5" />
                  <span className="mt-0.5 text-[8px] font-semibold">Vault</span>
                </div>
                <div className="flex flex-col items-center justify-center py-1 text-slate-400">
                  <User className="h-3.5 w-3.5" />
                  <span className="mt-0.5 text-[8px] font-semibold">Profile</span>
                </div>
              </div>
              {/* Android Gesture Home Bar */}
              <div className="mx-auto mt-2 h-1 w-24 rounded-full bg-white/30" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const DownloadAppPage: React.FC = () => {
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const [lang] = useLearnixLanguage();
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
          latestVersionCode: 31,
          latestVersionName: '1.0.30',
          minSupportedVersionCode: 31,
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
    ? 'border-white/10 bg-[#0b1126]/90 shadow-[0_20px_50px_-24px_rgba(79,70,229,0.38)]'
    : 'border-slate-200/90 bg-white shadow-[0_20px_48px_-24px_rgba(15,23,42,0.1)]';

  const sectionBorder = isDark ? 'border-white/10' : 'border-slate-200/80';
  const headingText = isDark ? 'text-white' : 'text-slate-900';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="relative overflow-hidden pb-24">
      {/* Studio Ambient Mesh Glows */}
      <div
        className={`pointer-events-none absolute -top-36 left-1/4 h-[420px] w-[420px] rounded-full blur-[130px] ${
          isDark ? 'bg-indigo-600/25' : 'bg-indigo-500/12'
        }`}
      />
      <div
        className={`pointer-events-none absolute top-32 right-1/5 h-[360px] w-[360px] rounded-full blur-[120px] ${
          isDark ? 'bg-violet-600/20' : 'bg-sky-500/12'
        }`}
      />

      {/* HERO SECTION */}
      <section className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-8 sm:pt-14 pb-20">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          {/* Left Hero Copy */}
          <div className="lg:col-span-7 space-y-6">
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-bold shadow-sm ${
                isDark
                  ? 'border-indigo-400/30 bg-indigo-500/15 text-indigo-200'
                  : 'border-indigo-200 bg-indigo-50 text-indigo-700'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
              <span>{t.badge}</span>
              {release && (
                <span className="rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
                  v{release.latestVersionName}
                </span>
              )}
            </div>

            <h1
              className={`font-display text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.13] ${headingText}`}
            >
              {t.heroTitleTop}
              <span className="mt-2 block bg-gradient-to-r from-indigo-500 via-violet-500 to-sky-500 bg-clip-text text-transparent">
                {t.heroTitleAccent}
              </span>
            </h1>

            <p className={`max-w-xl text-sm sm:text-base leading-relaxed ${mutedText}`}>
              {t.heroDesc}
            </p>

            {/* Primary Download & Explore CTAs */}
            <div className="space-y-3 pt-1">
              {loading ? (
                <div className="h-14 w-64 animate-pulse rounded-2xl bg-indigo-500/20" />
              ) : (
                <div className="flex flex-wrap items-center gap-3.5">
                  <a
                    href={downloadHref}
                    download
                    className="learnix-gradient-btn inline-flex items-center gap-3 rounded-2xl px-7 py-4 text-sm sm:text-base font-extrabold text-white shadow-xl shadow-indigo-600/30 transition-all hover:scale-[1.02] active:scale-[0.99]"
                  >
                    <Download className="h-5 w-5" />
                    <span>{t.downloadBtn}</span>
                    {release && (
                      <span className="rounded-lg bg-white/20 px-2.5 py-0.5 text-xs font-bold">
                        v{release.latestVersionName}
                      </span>
                    )}
                  </a>

                  <Link
                    to="/courses"
                    className={`inline-flex items-center gap-2 rounded-2xl border px-5 py-4 text-sm font-bold transition-all ${
                      isDark
                        ? 'border-white/15 bg-white/[0.04] text-slate-100 hover:bg-white/10'
                        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    <BookOpen className="h-4 w-4 text-indigo-500" />
                    <span>{t.exploreBtn}</span>
                  </Link>
                </div>
              )}

              <p className={`text-xs font-semibold ${mutedText}`}>
                {t.subMeta}
                {release?.fileSizeMb ? ` · ${release.fileSizeMb.toFixed(1)} MB` : ''}
              </p>
            </div>

            {/* 3 Hero Metrics Cards */}
            <div className="grid max-w-lg grid-cols-3 gap-3 sm:gap-4 pt-3">
              {[
                { val: t.stat1Val, label: t.stat1Label },
                { val: t.stat2Val, label: t.stat2Label },
                { val: t.stat3Val, label: t.stat3Label },
              ].map((st) => (
                <div
                  key={st.label}
                  className={`rounded-2xl border px-3.5 py-3 ${
                    isDark
                      ? 'border-white/10 bg-white/[0.03]'
                      : 'border-slate-200/90 bg-slate-50/80'
                  }`}
                >
                  <div className={`font-display text-xl sm:text-2xl font-extrabold ${headingText}`}>
                    {st.val}
                  </div>
                  <div className={`mt-0.5 text-[11px] font-semibold ${mutedText}`}>{st.label}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Side: Realistic Titanium Smartphone Hardware Screen */}
          <div className="lg:col-span-5 flex justify-center lg:justify-end">
            <RealisticPhoneShowcase
              isDark={isDark}
              versionName={release?.latestVersionName || '1.0.30'}
            />
          </div>
        </div>
      </section>

      {/* NATIVE PLAYER & OFFLINE SHOWCASE */}
      <section className={`border-t py-16 ${sectionBorder}`}>
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="space-y-1.5">
            <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-500">
              {t.tutEyebrow}
            </span>
            <h2 className={`font-display text-2xl sm:text-3xl font-extrabold ${headingText}`}>
              {t.tutTitle}
            </h2>
            <p className={`text-sm ${mutedText}`}>{t.tutSub}</p>
          </div>

          <div className="dark-hero relative overflow-hidden rounded-3xl border border-indigo-500/25 bg-gradient-to-br from-[#0b132e] via-[#121a3f] to-[#1a103d] p-6 sm:p-10 shadow-2xl">
            <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-violet-600/25 blur-3xl" />
            <div className="relative flex flex-col items-center text-center space-y-5 py-6 sm:py-8">
              <Link
                to="/courses"
                aria-label={t.tutAction}
                className="group flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow-xl shadow-indigo-600/40 transition-transform hover:scale-110"
              >
                <Play className="h-7 w-7 fill-white translate-x-0.5" />
              </Link>
              <div className="space-y-2 max-w-xl">
                <h3 className="font-display text-lg sm:text-2xl font-extrabold text-white">
                  {t.tutPlayTitle}
                </h3>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {t.tutPlayDesc}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1 text-xs font-bold text-indigo-100">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5">
                  <Zap className="h-3.5 w-3.5 text-amber-300" /> 360p – 1080p Adaptive
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5">
                  <WifiOff className="h-3.5 w-3.5 text-emerald-300" /> Encrypted Offline Vault
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3.5 py-1.5">
                  <ClipboardCheck className="h-3.5 w-3.5 text-sky-300" /> LaTeX MCQ Suite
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
            <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-500">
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
                  className={`rounded-2xl border p-6 transition-all hover:-translate-y-0.5 hover:border-indigo-500/45 ${cardSurface}`}
                >
                  <div
                    className={`mb-4 flex h-11 w-11 items-center justify-center rounded-xl ${
                      isDark
                        ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-400/25'
                        : 'bg-indigo-50 text-indigo-600 border border-indigo-200/80'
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
            <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-500">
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
                <div key={step.num} className={`relative rounded-2xl border p-6 ${cardSurface}`}>
                  <span
                    className={`absolute right-5 top-4 font-display text-3xl font-black ${
                      isDark ? 'text-white/10' : 'text-slate-200'
                    }`}
                  >
                    {step.num}
                  </span>
                  <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-600/25">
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
              <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-500">
                {t.guideEyebrow}
              </span>
              <h2 className={`font-display text-2xl sm:text-3xl font-extrabold ${headingText}`}>
                {t.guideTitle}
              </h2>
              <p className={`text-sm leading-relaxed ${mutedText}`}>{t.guideSub}</p>

              <div
                className={`flex items-start gap-3 rounded-2xl border p-4 text-xs sm:text-sm leading-relaxed ${
                  isDark
                    ? 'border-indigo-400/25 bg-indigo-500/10 text-indigo-200'
                    : 'border-indigo-200 bg-indigo-50/80 text-indigo-950'
                }`}
              >
                <ShieldCheck className="h-5 w-5 shrink-0 text-indigo-500 mt-0.5" />
                <span>{t.guideCallout}</span>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-3.5">
              {t.guideSteps.map((stepText, idx) => (
                <div
                  key={idx}
                  className={`flex items-start gap-4 rounded-2xl border p-4 ${cardSurface}`}
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 text-xs font-extrabold text-white shadow-sm">
                    {idx + 1}
                  </div>
                  <p
                    className={`pt-1 text-sm leading-relaxed ${
                      isDark ? 'text-slate-200' : 'text-slate-700'
                    }`}
                  >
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
            <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-500">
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
