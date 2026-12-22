import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { SplashScreen } from './components/SplashScreen';
import { Navbar } from './components/Navbar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { HomePage } from './pages/HomePage';
import { CourseDetailsPage } from './pages/CourseDetailsPage';
import { WatchPage } from './pages/WatchPage';
import { DownloadsPage } from './pages/DownloadsPage';
import { ExamsPage } from './pages/ExamsPage';
import { TakeExamPage } from './pages/TakeExamPage';
import { ExamResultPage } from './pages/ExamResultPage';
import { StudentDashboardPage } from './pages/StudentDashboardPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AuthPage } from './pages/AuthPage';
import { initNativeSecurity } from './lib/nativeSecurity';

const AppShell: React.FC = () => {
  const location = useLocation();
  const isDistractionFreeExam = /\/exams\/[^/]+\/take/.test(location.pathname);

  return (
    <div className="min-h-screen bg-[#060918] text-slate-100 pb-16 md:pb-0">
      {!isDistractionFreeExam && <Navbar />}
      <main>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/courses/:slug" element={<CourseDetailsPage />} />
          <Route path="/watch/:lessonId" element={<WatchPage />} />
          <Route path="/downloads" element={<DownloadsPage />} />
          <Route path="/exams" element={<ExamsPage />} />
          <Route path="/exams/:examId/take" element={<TakeExamPage />} />
          <Route path="/exams/results/:attemptId" element={<ExamResultPage />} />
          <Route path="/dashboard" element={<StudentDashboardPage />} />
          <Route path="/admin" element={<AdminDashboardPage />} />
        </Routes>
      </main>
      {!isDistractionFreeExam && <MobileBottomNav />}
    </div>
  );
};

export const App: React.FC = () => {
  const [showSplash, setShowSplash] = useState(() => !sessionStorage.getItem('learnix_splash_seen'));

  useEffect(() => {
    initNativeSecurity().catch(() => {
      // Running in web browser; native Android protections are skipped
    });
  }, []);

  const handleSplashComplete = () => {
    sessionStorage.setItem('learnix_splash_seen', '1');
    setShowSplash(false);
  };

  return (
    <AuthProvider>
      <SplashScreen visible={showSplash} onComplete={handleSplashComplete} />
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
