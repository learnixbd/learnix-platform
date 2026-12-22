import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SplashScreen } from './components/SplashScreen';
import { Navbar } from './components/Navbar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { ForceUpdateModal, MandatoryUpdateInfo } from './components/ForceUpdateModal';
import { HomePage } from './pages/HomePage';
import { CoursesPage } from './pages/CoursesPage';
import { CourseDetailsPage } from './pages/CourseDetailsPage';
import { WatchPage } from './pages/WatchPage';
import { DownloadAppPage } from './pages/DownloadAppPage';
import { ExamsPage } from './pages/ExamsPage';
import { QuestionBankStudyPage } from './pages/QuestionBankStudyPage';
import { TakeExamPage } from './pages/TakeExamPage';
import { ExamResultPage } from './pages/ExamResultPage';
import { StudentDashboardPage } from './pages/StudentDashboardPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AuthPage } from './pages/AuthPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { getNativeAppVersion, initNativeSecurity, isNativeMobile } from './lib/nativeSecurity';
import { initWebShield } from './lib/webShield';
import { apiFetch } from './lib/api';

const AppShell: React.FC = () => {
  const location = useLocation();
  const { user, loading } = useAuth();
  const isAuthPage = location.pathname === '/auth';
  const isOnboardingPage = location.pathname === '/onboarding';
  const isPublicDownloadPage = location.pathname === '/download-app';
  const isDistractionFreeExam =
    /\/exams\/[^/]+\/take/.test(location.pathname) || /\/exams\/attempt\/[^/]+/.test(location.pathname);
  const isNotificationsPage = location.pathname === '/notifications';
  const isProfilePage = location.pathname === '/dashboard';
  const isStudyPage = /\/exams\/[^/]+\/study/.test(location.pathname);
  const isLightFullScreen = isAuthPage || isOnboardingPage || isNotificationsPage || isProfilePage || isStudyPage;
  const needsOnboarding = Boolean(user && user.role !== 'ADMIN' && user.onboardingCompleted === false);

  // Mandatory Login-First Gate: prevent accessing any app screen without signing in
  if (loading && !isPublicDownloadPage) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0D7A48] border-t-transparent" />
      </div>
    );
  }

  if (!user && !isAuthPage && !isPublicDownloadPage) {
    return <Navigate to="/auth" replace />;
  }

  if (user && isAuthPage) {
    if (needsOnboarding) {
      return <Navigate to="/onboarding" replace />;
    }
    return <Navigate to={user.role === 'ADMIN' ? '/admin' : '/'} replace />;
  }

  if (needsOnboarding && !isOnboardingPage && !isPublicDownloadPage) {
    return <Navigate to="/onboarding" replace />;
  }

  if (user && !needsOnboarding && isOnboardingPage) {
    return <Navigate to={user.role === 'ADMIN' ? '/admin' : '/'} replace />;
  }

  return (
      <div className={`min-h-screen ${isLightFullScreen ? 'bg-white text-[#0F172A]' : 'bg-[#060918] text-slate-100'} ${isAuthPage || isOnboardingPage ? '' : 'pb-24 md:pb-0'}`}>
      {!isDistractionFreeExam && !isLightFullScreen && <Navbar />}
      <main>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/courses" element={<CoursesPage />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/courses/:slug" element={<CourseDetailsPage />} />
          <Route path="/watch/:lessonId" element={<WatchPage />} />
          <Route path="/download-app" element={<DownloadAppPage />} />
          <Route path="/downloads" element={<Navigate to="/" replace />} />
          <Route path="/exams" element={<ExamsPage />} />
          <Route path="/exams/:examId/study" element={<QuestionBankStudyPage />} />
          <Route path="/exams/:examId/take" element={<TakeExamPage />} />
          <Route path="/exams/attempt/:attemptId" element={<TakeExamPage />} />
          <Route path="/exams/results/:attemptId" element={<ExamResultPage />} />
          <Route path="/dashboard" element={<StudentDashboardPage />} />
          <Route path="/admin" element={<AdminDashboardPage />} />
          <Route path="*" element={<Navigate to={user ? '/' : '/auth'} replace />} />
        </Routes>
      </main>
      {!isDistractionFreeExam && !isAuthPage && !isOnboardingPage && <MobileBottomNav />}
    </div>
  );
};

export const App: React.FC = () => {
  const [showSplash, setShowSplash] = useState(() => !sessionStorage.getItem('learnix_splash_seen'));
  const [mandatoryUpdate, setMandatoryUpdate] = useState<MandatoryUpdateInfo | null>(null);

  useEffect(() => {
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

    return () => {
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
