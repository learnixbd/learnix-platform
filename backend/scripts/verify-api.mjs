// End-to-end API verification script for Learnix backend
const BASE = 'http://localhost:4000/api';

async function req(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function run() {
  console.log('1. Health check...');
  const health = await req('/health');
  if (health.status !== 200) throw new Error(`Health failed: ${health.status}`);

  console.log('2. Home catalog...');
  const home = await req('/courses/home');
  if (home.status !== 200 || !home.data.featured?.length) {
    throw new Error('Home catalog missing featured courses');
  }

  console.log('3. Student login & token rotation...');
  const login = await req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: 'student@learnix.io',
      password: 'ChangeMeStudent!2026',
      deviceId: 'verify-device-1',
    }),
  });
  if (login.status !== 200 || !login.data.accessToken) throw new Error('Student login failed');
  const authHeader = { Authorization: `Bearer ${login.data.accessToken}` };

  const refreshed = await req('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: login.data.refreshToken }),
  });
  if (refreshed.status !== 200 || !refreshed.data.refreshToken) {
    throw new Error('Refresh token rotation failed');
  }
  const freshAuth = { Authorization: `Bearer ${refreshed.data.accessToken}` };

  console.log('4. Coupon validation (backend-authoritative)...');
  const courseId = home.data.premium[0].id;
  const coupon = await req('/coupons/validate', {
    method: 'POST',
    headers: freshAuth,
    body: JSON.stringify({ courseId, code: 'LEARNIX30' }),
  });
  if (coupon.status !== 200 || !coupon.data.valid) throw new Error('Coupon validation failed');

  console.log('5. Video playback authorization & offline license...');
  const detail = await req(`/courses/${home.data.featured[0].slug}`, { headers: freshAuth });
  const firstLessonId = detail.data.course.chapters[0].lessons[0].id;
  const playAuth = await req(`/video/lessons/${firstLessonId}/authorize`, {
    method: 'POST',
    headers: freshAuth,
    body: JSON.stringify({ deviceId: 'verify-device-1' }),
  });
  if (playAuth.status !== 200 || !playAuth.data.playback?.streamUrl) {
    throw new Error('Video authorization failed');
  }

  const offlineLic = await req(`/video/lessons/${firstLessonId}/offline-license`, {
    method: 'POST',
    headers: freshAuth,
    body: JSON.stringify({ deviceId: 'verify-device-1' }),
  });
  if (offlineLic.status !== 201 || !offlineLic.data.sessionContentKeyB64) {
    throw new Error('Offline license failed');
  }

  console.log('6. Timed exam start -> answer -> submit -> analytics...');
  const exams = await req('/exams', { headers: freshAuth });
  const examId = exams.data.exams[0].id;
  const start = await req(`/exams/${examId}/start`, { method: 'POST', headers: freshAuth });
  if (start.status !== 201 && start.status !== 200) throw new Error('Exam start failed');
  const attemptId = start.data.attemptId;
  const q0 = start.data.questions[0];
  await req(`/exams/attempts/${attemptId}/answer`, {
    method: 'PUT',
    headers: freshAuth,
    body: JSON.stringify({ questionId: q0.id, selectedOption: q0.options[0].id, markedForReview: false }),
  });
  const submit = await req(`/exams/attempts/${attemptId}/submit`, { method: 'POST', headers: freshAuth });
  if (submit.status !== 200) throw new Error('Exam submit failed');
  const result = await req(`/exams/attempts/${attemptId}/result`, { headers: freshAuth });
  if (result.status !== 200 || !result.data.review?.length) throw new Error('Exam result failed');

  console.log('7. Admin RBAC check (student blocked, admin allowed)...');
  const studentAdminTry = await req('/admin/analytics', { headers: freshAuth });
  if (studentAdminTry.status !== 403) throw new Error('RBAC failed: student accessed admin');

  const adminLogin = await req('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'admin@learnix.io', password: 'ChangeMeAdmin!2026' }),
  });
  const adminAnalytics = await req('/admin/analytics', {
    headers: { Authorization: `Bearer ${adminLogin.data.accessToken}` },
  });
  if (adminAnalytics.status !== 200) throw new Error('Admin analytics failed');

  console.log('ALL E2E CHECKS PASSED!');
}

run().catch((err) => {
  console.error('E2E VERIFICATION FAILED:', err);
  process.exit(1);
});
