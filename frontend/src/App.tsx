import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SplashScreen } from './components/SplashScreen';
import { Navbar } from './components/Navbar';
import { AnnouncementBanner } from './components/AnnouncementBanner';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Footer } from './components/Footer';
import { ForceUpdateModal, MandatoryUpdateInfo } from './components/ForceUpdateModal';
import { CommunityJoinModal } from './components/CommunityJoinModal';
import { CourseMorphReturnOverlay } from './components/CourseMorphReturnOverlay';
import { CourseAuthGatePage } from './pages/CourseAuthGatePage';
import { getNativeAppVersion, initNativeSecurity, isNativeMobile } from './lib/nativeSecurity';
import { initWebShield } from './lib/webShield';
import { apiFetch } from './lib/api';
import { applyTheme, getStoredTheme, useLearnixTheme } from './lib/theme';

const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const CoursesPage = lazy(() => import('./pages/CoursesPage').then((m) => ({ default: m.CoursesPage })));
const CreatorDetailsPage = lazy(() =>
  import('./pages/CreatorDetailsPage').then((m) => ({ default: m.CreatorDetailsPage }))
);
const CourseDetailsPage = lazy(() =>
  import('./pages/CourseDetailsPage').then((m) => ({ default: m.CourseDetailsPage }))
);
const CourseEnrollPage = lazy(() =>
  import('./pages/CourseEnrollPage').then((m) => ({ default: m.CourseEnrollPage }))
);
const SecurePaymentGatewayPage = lazy(() =>
  import('./pages/SecurePaymentGatewayPage').then((m) => ({
    default: m.SecurePaymentGatewayPage,
  }))
);
const WatchPage = lazy(() => import('./pages/WatchPage').then((m) => ({ default: m.WatchPage })));
const DownloadAppPage = lazy(() =>
  import('./pages/DownloadAppPage').then((m) => ({ default: m.DownloadAppPage }))
);
const ExamsPage = lazy(() => import('./pages/ExamsPage').then((m) => ({ default: m.ExamsPage })));
const QuestionBankStudyPage = lazy(() =>
  import('./pages/QuestionBankStudyPage').then((m) => ({ default: m.QuestionBankStudyPage }))
);
const TakeExamPage = lazy(() => import('./pages/TakeExamPage').then((m) => ({ default: m.TakeExamPage })));
const ExamResultPage = lazy(() =>
  import('./pages/ExamResultPage').then((m) => ({ default: m.ExamResultPage }))
);
const StudentDashboardPage = lazy(() =>
  import('./pages/StudentDashboardPage').then((m) => ({ default: m.StudentDashboardPage }))
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);
const AuthPage = lazy(() => import('./pages/AuthPage').then((m) => ({ default: m.AuthPage })));
const OnboardingPage = lazy(() =>
  import('./pages/OnboardingPage').then((m) => ({ default: m.OnboardingPage }))
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage }))
);
const LegalInfoPage = lazy(() =>
  import('./pages/LegalInfoPage').then((m) => ({ default: m.LegalInfoPage }))
);

const RouteFallback: React.FC<{ light?: boolean }> = ({ light }) => (
  <div
    className={`min-h-[60vh] flex items-center justify-center ${
      light ? 'bg-white' : 'bg-[#060918]'
    }`}
  >
    <div className="h-7 w-7 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
  </div>
);

const AppShell: React.FC = () => {
  const location = useLocation();
  const { user, loading } = useAuth();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';
  const isAuthPage =
    location.pathname === '/auth' ||
    location.pathname === '/login' ||
    location.pathname === '/signup';
  const isAdminPage = location.pathname.startsWith('/admin');
  const isJoinGatePage = location.pathname.startsWith('/join/');
  const isOnboardingPage = location.pathname === '/onboarding';
  const isPublicLegalPage =
    location.pathname === '/help' ||
    location.pathname === '/contact' ||
    location.pathname === '/terms' ||
    location.pathname === '/privacy' ||
    location.pathname === '/cookies' ||
    location.pathname === '/dmca';
  const isDownloadLandingPage =
    location.pathname === '/download-app' || location.pathname === '/download';
  const isPublicDownloadPage = isDownloadLandingPage || isPublicLegalPage;
  const isDistractionFreeExam =
    /\/exams\/[^/]+\/take/.test(location.pathname) || /\/exams\/attempt\/[^/]+/.test(location.pathname);
  const isNotificationsPage = location.pathname === '/notifications';
  const isProfilePage = location.pathname === '/dashboard';
  const isStudyPage = /\/exams\/[^/]+\/study/.test(location.pathname);
  const isSecurePayGatewayPage = /^\/enroll\/[^/]+\/pay$/.test(location.pathname);
  const isLightFullScreen =
    isOnboardingPage ||
    isNotificationsPage ||
    isProfilePage ||
    isStudyPage ||
    isSecurePayGatewayPage;
  const isStaffManager = Boolean(user && (user.role === 'ADMIN' || user.role === 'VIDEO_MANAGER'));
  const needsOnboarding = Boolean(user && !isStaffManager && user.onboardingCompleted === false);
  const nativeApp = isNativeMobile();

  // Routes on the Website that require an authenticated student/admin account
  const isProtectedWebRoute =
    location.pathname.startsWith('/dashboard') ||
    location.pathname.startsWith('/admin') ||
    location.pathname.startsWith('/notifications') ||
    location.pathname.startsWith('/onboarding') ||
    location.pathname.startsWith('/exams');

  if (loading && !isPublicDownloadPage) {
    return (
      <div className={`min-h-screen flex items-center justify-center ${isDark ? 'bg-[#060918]' : 'bg-white'}`}>
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#1570EF] border-t-transparent" />
      </div>
    );
  }

  // Native Mobile App: strict login-first gate before accessing any screen.
  // Website: guests can freely browse Home, Courses, Creators, Course Details, Checkout preview & Get App.
  if (!user && !isAuthPage && !isPublicDownloadPage) {
    if (nativeApp) {
      return <Navigate to="/login" replace />;
    }
    const directCourseMatch = location.pathname.match(/^\/(?:courses|enroll)\/([^/]+)(?:\/pay)?$/);
    if (directCourseMatch?.[1]) {
      return <Navigate to={`/join/${directCourseMatch[1]}`} replace />;
    }
    if (isProtectedWebRoute) {
      const returnTo = `${location.pathname}${location.search}`;
      return <Navigate to={`/login?redirect=${encodeURIComponent(returnTo)}`} replace />;
    }
  }

  if (user && isAuthPage) {
    if (needsOnboarding) {
      return <Navigate to="/onboarding" replace />;
    }
    const rawRedirect = new URLSearchParams(location.search).get('redirect') || '';
    const safeRedirect =
      rawRedirect.startsWith('/') &&
      !rawRedirect.startsWith('//') &&
      !rawRedirect.startsWith('/auth') &&
      !rawRedirect.startsWith('/login') &&
      !rawRedirect.startsWith('/signup')
        ? rawRedirect
        : '';
    return <Navigate to={safeRedirect || (isStaffManager ? '/admin' : '/')} replace />;
  }

  if (needsOnboarding && !isOnboardingPage && !isPublicDownloadPage) {
    return <Navigate to="/onboarding" replace />;
  }

  if (user && !needsOnboarding && isOnboardingPage) {
    let postTarget = '';
    try {
      const saved = sessionStorage.getItem('learnix_post_onboarding_redirect') || '';
      if (saved.startsWith('/') && !saved.startsWith('//') && !saved.startsWith('/auth')) {
        postTarget = saved;
      }
      sessionStorage.removeItem('learnix_post_onboarding_redirect');
    } catch {
      // ignore storage errors
    }
    return <Navigate to={postTarget || (isStaffManager ? '/admin' : '/')} replace />;
  }

  return (
      <div className={`min-h-screen transition-colors ${isAuthPage || isJoinGatePage ? 'bg-[#0f0f0f] text-slate-100' : isDownloadLandingPage ? 'bg-white text-[#0F172A]' : isDark && !isLightFullScreen ? 'bg-[#060918] text-slate-100' : isDark && isProfilePage ? 'bg-[#0B1120] text-[#F8FAFC]' : 'bg-white text-[#0F172A]'} ${!user || isAuthPage || isOnboardingPage || isJoinGatePage || isDownloadLandingPage || isAdminPage ? '' : 'pb-24 md:pb-0'}`}>
      {Boolean(user) && !isDistractionFreeExam && !isAuthPage && !isOnboardingPage && !isJoinGatePage && !isDownloadLandingPage && !isAdminPage && <AnnouncementBanner />}
      {!isDistractionFreeExam && !isLightFullScreen && !isAuthPage && !isJoinGatePage && !isAdminPage && <Navbar />}
      <main>
        <Suspense fallback={<RouteFallback light={!isDark && !isAuthPage && !isJoinGatePage || isLightFullScreen} />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/courses" element={<CoursesPage />} />
            <Route path="/creators/:creatorSlug" element={<CreatorDetailsPage />} />
            <Route path="/join/:slug" element={<CourseAuthGatePage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/login" element={<AuthPage />} />
            <Route path="/signup" element={<AuthPage />} />
            <Route path="/onboarding" element={<OnboardingPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/courses/:slug" element={<CourseDetailsPage />} />
            <Route path="/enroll/:slug" element={<CourseEnrollPage />} />
            <Route path="/enroll/:slug/pay" element={<SecurePaymentGatewayPage />} />
            <Route path="/watch/:lessonId" element={<WatchPage />} />
            <Route path="/download-app" element={<DownloadAppPage />} />
            <Route path="/download" element={<DownloadAppPage />} />
            <Route path="/help" element={<LegalInfoPage page="help" />} />
            <Route path="/contact" element={<LegalInfoPage page="contact" />} />
            <Route path="/terms" element={<LegalInfoPage page="terms" />} />
            <Route path="/privacy" element={<LegalInfoPage page="privacy" />} />
            <Route path="/cookies" element={<LegalInfoPage page="cookies" />} />
            <Route path="/dmca" element={<LegalInfoPage page="dmca" />} />
            <Route path="/downloads" element={<Navigate to="/" replace />} />
            <Route path="/exams" element={<ExamsPage />} />
            <Route path="/exams/:examId/study" element={<QuestionBankStudyPage />} />
            <Route path="/exams/:examId/take" element={<TakeExamPage />} />
            <Route path="/exams/attempt/:attemptId" element={<TakeExamPage />} />
            <Route path="/exams/results/:attemptId" element={<ExamResultPage />} />
            <Route path="/dashboard" element={<StudentDashboardPage />} />
            <Route path="/admin" element={<AdminDashboardPage />} />
            <Route path="*" element={<Navigate to={nativeApp && !user ? '/auth' : '/'} replace />} />
          </Routes>
        </Suspense>
      </main>
      <CourseMorphReturnOverlay />
      {!isDistractionFreeExam && !isAuthPage && !isOnboardingPage && !isJoinGatePage && !isDownloadLandingPage && !isAdminPage && <CommunityJoinModal />}
      {!isDistractionFreeExam && !isAuthPage && !isOnboardingPage && !isLightFullScreen && !isDownloadLandingPage && !isJoinGatePage && !isAdminPage && <Footer />}
      {Boolean(user) && !isDistractionFreeExam && !isAuthPage && !isOnboardingPage && !isJoinGatePage && !isDownloadLandingPage && !isAdminPage && <MobileBottomNav />}
    </div>
  );
};

export const App: React.FC = () => {
  const [showSplash, setShowSplash] = useState(() => !sessionStorage.getItem('learnix_splash_seen'));
  const [mandatoryUpdate, setMandatoryUpdate] = useState<MandatoryUpdateInfo | null>(null);

  useEffect(() => {
    applyTheme(getStoredTheme());
    initWebShield();

    const onForceUpdate = (evt: Event) => {
      const detail = (evt as CustomEvent<MandatoryUpdateInfo>).detail;
      if (detail) setMandatoryUpdate(detail);
    };
    window.addEventListener('learnix:force-update', onForceUpdate);

    initNativeSecurity()
      .then(async () => {
        if (!isNativeMobile()) return;
        const ver = await getNativeAppVersion();
        if (!ver) return;
        const res = await apiFetch<{
          release: MandatoryUpdateInfo & {
            minSupportedVersionCode: number;
            forceUpdate: boolean;
          };
        }>('/app/version');
        const r = res.release;
        const mustUpdate =
          ver.versionCode < r.minSupportedVersionCode ||
          (r.forceUpdate && ver.versionCode < r.latestVersionCode);
        if (mustUpdate) {
          setMandatoryUpdate(r);
        }
      })
      .catch(() => {
        // Running in web browser or offline
      });

    // Warm core route JS bundles during idle browser time for 0ms tab navigation
    const warmTimer = window.setTimeout(() => {
      void import('./pages/HomePage');
      void import('./pages/CoursesPage');
      void import('./pages/CreatorDetailsPage');
      void import('./pages/ExamsPage');
      void import('./pages/CourseDetailsPage');
    }, 900);

    return () => {
      window.clearTimeout(warmTimer);
      window.removeEventListener('learnix:force-update', onForceUpdate);
    };
  }, []);

  const handleSplashComplete = () => {
    sessionStorage.setItem('learnix_splash_seen', '1');
    setShowSplash(false);
  };

  return (
    <AuthProvider>
      <ForceUpdateModal updateInfo={mandatoryUpdate} />
      <SplashScreen visible={showSplash && !mandatoryUpdate} onComplete={handleSplashComplete} />
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
