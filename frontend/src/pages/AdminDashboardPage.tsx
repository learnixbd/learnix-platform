import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  DollarSign,
  Users,
  BookOpen,
  UploadCloud,
  Tag,
  FileCheck2,
  Plus,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Eye,
  EyeOff,
  Smartphone,
  Image as ImageIcon,
  FileText,
  Trash2,
  FolderPlus,
  ChevronDown,
  ChevronUp,
  Video,
} from 'lucide-react';
import { apiFetch, formatPrice, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface AdminAnalytics {
  storageMode: string;
  r2Bucket: string;
  metrics: {
    totalStudents: number;
    totalCourses: number;
    totalEnrollments: number;
    totalExams: number;
    totalRevenueCents: number;
    totalTransactions: number;
  };
  recentPayments: Array<{
    id: string;
    finalCents: number;
    createdAt: string;
    user: { fullName: string; email: string };
    course: { title: string };
    coupon?: { code: string } | null;
  }>;
  recentAccessLogs: Array<{
    id: string;
    action: string;
    granted: boolean;
    reason: string | null;
    createdAt: string;
    user?: { email: string } | null;
    lesson: { title: string };
  }>;
}

interface AdminLesson {
  id: string;
  title: string;
  description?: string | null;
  topic?: string | null;
  lectureNumber?: number;
  thumbnailUrl?: string | null;
  isDemo: boolean;
  videoAsset?: { processingStatus: string; storageProvider: string; r2ObjectKey: string } | null;
}

interface AdminChapter {
  id: string;
  subjectId?: string | null;
  title: string;
  lessons: AdminLesson[];
}

interface AdminNote {
  id: string;
  subjectId?: string | null;
  chapterId?: string | null;
  title: string;
  topic?: string | null;
  description?: string | null;
  fileUrl?: string | null;
}

interface AdminSubjectExam {
  id: string;
  title: string;
  examType: string;
  durationMinutes: number;
  totalMarks: number;
  _count?: { questions: number };
}

interface AdminSubject {
  id: string;
  name: string;
  sortOrder: number;
  chapters: AdminChapter[];
  notes: AdminNote[];
  exams: AdminSubjectExam[];
}

interface AdminCourse {
  id: string;
  title: string;
  slug: string;
  className?: string | null;
  batchName?: string | null;
  thumbnailUrl?: string;
  priceCents: number;
  isPremium: boolean;
  isPublished: boolean;
  category: { name: string };
  subjects?: AdminSubject[];
  chapters: AdminChapter[];
  notes?: AdminNote[];
  exams?: AdminSubjectExam[];
  _count: { enrollments: number };
}

interface AdminCoupon {
  id: string;
  code: string;
  discountType: string;
  discountValue: number;
  usedCount: number;
  maxUses: number | null;
  isActive: boolean;
  expiresAt: string | null;
}

interface AdminStudent {
  id: string;
  fullName: string;
  email: string;
  role: string;
  enrollments: Array<{ id: string; course: { title: string } }>;
  examCount: number;
  deviceLock?: {
    locked: boolean;
    platform: 'WEB' | 'APK' | null;
    deviceName: string | null;
    boundAt: string | null;
    boundExpiresAt: string | null;
    lastActiveAt: string | null;
  };
}

export const AdminDashboardPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'analytics' | 'courses' | 'r2-upload' | 'coupons' | 'exams' | 'students' | 'app-updates'>('analytics');
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [courses, setCourses] = useState<AdminCourse[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [students, setStudents] = useState<AdminStudent[]>([]);
  const [feedback, setFeedback] = useState('');

  // New Course Form
  const [newCourse, setNewCourse] = useState({
    title: '',
    slug: '',
    className: 'Class 10',
    batchName: 'SSC 2027',
    subtitle: '',
    description: '',
    thumbnailUrl: 'https://images.unsplash.com/photo-1555949963-aa79dcee981c?auto=format&fit=crop&w=900&q=80',
    instructorName: 'Learnix Academic Team',
    categoryId: '',
    priceDollars: '99',
    isPremium: true,
    subjects: ['পদার্থবিজ্ঞান', 'রসায়ন', 'উচ্চতর গণিত'] as string[],
  });
  const [subjectInput, setSubjectInput] = useState('');
  const [courseThumbUploading, setCourseThumbUploading] = useState(false);

  // Course Structure Manager (Subjects -> Class / Note / Exam)
  const [expandedCourseId, setExpandedCourseId] = useState<string | null>(null);
  const [activeSubjectByCourse, setActiveSubjectByCourse] = useState<Record<string, string>>({});
  const [activeSectionByCourse, setActiveSectionByCourse] = useState<Record<string, 'class' | 'note' | 'exam'>>({});
  const [addSubjectName, setAddSubjectName] = useState('');
  const [addChapterTitle, setAddChapterTitle] = useState('');
  const [newNoteForm, setNewNoteForm] = useState({
    title: '',
    chapterId: '',
    topic: '',
    description: '',
    fileUrl: '',
  });
  const [noteFileUploading, setNoteFileUploading] = useState(false);
  const [quickExamForm, setQuickExamForm] = useState({
    title: '',
    durationMinutes: 20,
    negativeMarking: 0.25,
  });

  // R2 Structured Video Uploader State
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [newUploadSubjectName, setNewUploadSubjectName] = useState('');
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [newUploadChapterTitle, setNewUploadChapterTitle] = useState('');
  const [videoTopic, setVideoTopic] = useState('');
  const [videoLectureNumber, setVideoLectureNumber] = useState(1);
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDescription, setVideoDescription] = useState('');
  const [videoThumbnailUrl, setVideoThumbnailUrl] = useState('');
  const [videoThumbUploading, setVideoThumbUploading] = useState(false);
  const [videoIsDemo, setVideoIsDemo] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'done' | 'error'>('idle');
  const [uploadError, setUploadError] = useState('');

  // New Coupon Form
  const [newCoupon, setNewCoupon] = useState({
    code: '',
    description: '',
    discountType: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED',
    discountValue: 20,
    maxUses: 100,
  });

  // New Exam Form
  const [newExam, setNewExam] = useState({
    title: '',
    description: '',
    examType: 'CHAPTER' as 'PRACTICE' | 'MODEL' | 'CHAPTER' | 'SUBJECT' | 'FULL_LENGTH',
    subject: 'পদার্থবিজ্ঞান',
    chapterName: '',
    questionFormat: 'MCQ' as 'MCQ' | 'CQ' | 'KA_VANDAR' | 'KHA_VANDAR' | 'WRITTEN',
    sourceTag: 'BOARD' as 'BOARD' | 'SCHOOL' | 'MADRASA' | 'TEST_PAPER' | 'MODEL',
    isLive: false,
    durationMinutes: 30,
    negativeMarking: 0.25,
  });

  // Android APK Release & Force-Update State
  const [appRelease, setAppRelease] = useState({
    latestVersionCode: 1,
    latestVersionName: '1.0.0',
    minSupportedVersionCode: 1,
    forceUpdate: true,
    releaseNotes: '',
    websiteDownloadUrl: 'https://learnix-platform.onrender.com/download-app',
    apkDownloadUrl: '',
    apkSha256: '',
    fileSizeMb: '',
  });
  const [savingRelease, setSavingRelease] = useState(false);
  const [storageUsage, setStorageUsage] = useState<{
    provider: 'R2' | 'LOCAL';
    bucketName: string;
    activePoolId?: 'primary' | 'overflow';
    usedBytes: number;
    limitBytes: number;
    remainingBytes: number;
    usedGb: number;
    limitGb: number;
    remainingGb: number;
    usedPercent: number;
    objectCount: number;
    maxSingleFileRemainingBytes?: number;
    buckets?: Array<{
      poolId: 'primary' | 'overflow';
      label: string;
      provider: 'R2' | 'LOCAL';
      bucketName: string;
      usedBytes: number;
      limitBytes: number;
      remainingBytes: number;
      usedGb: number;
      limitGb: number;
      remainingGb: number;
      usedPercent: number;
      objectCount: number;
      isFull: boolean;
      isActiveTarget: boolean;
    }>;
  } | null>(null);
  const [releaseHistory, setReleaseHistory] = useState<
    Array<{
      id: string;
      versionCode: number;
      versionName: string;
      releaseNotes: string;
      apkDownloadUrl: string;
      apkSha256: string | null;
      fileSizeMb: number | null;
      forceUpdate: boolean;
      publishedAt: string;
    }>
  >([]);

  const loadAdminData = async () => {
    try {
      const [an, co, cat, cp, st, rel, stg] = await Promise.all([
        apiFetch<AdminAnalytics>('/admin/analytics'),
        apiFetch<{ courses: AdminCourse[] }>('/admin/courses'),
        apiFetch<{ categories: Array<{ id: string; name: string }> }>('/admin/categories'),
        apiFetch<{ coupons: AdminCoupon[] }>('/admin/coupons'),
        apiFetch<{ students: AdminStudent[] }>('/admin/students'),
        apiFetch<{
          release: {
            latestVersionCode: number;
            latestVersionName: string;
            minSupportedVersionCode: number;
            forceUpdate: boolean;
            releaseNotes: string;
            websiteDownloadUrl: string;
            apkDownloadUrl: string;
            apkSha256: string | null;
            fileSizeMb: number | null;
          };
          history?: Array<{
            id: string;
            versionCode: number;
            versionName: string;
            releaseNotes: string;
            apkDownloadUrl: string;
            apkSha256: string | null;
            fileSizeMb: number | null;
            forceUpdate: boolean;
            publishedAt: string;
          }>;
        }>('/admin/app-release').catch(() => null),
        apiFetch<{
          usage: {
            provider: 'R2' | 'LOCAL';
            bucketName: string;
            usedBytes: number;
            limitBytes: number;
            remainingBytes: number;
            usedGb: number;
            limitGb: number;
            remainingGb: number;
            usedPercent: number;
            objectCount: number;
          };
        }>('/admin/storage-usage').catch(() => null),
      ]);
      setAnalytics(an);
      setCourses(co.courses);
      setCategories(cat.categories);
      setCoupons(cp.coupons);
      setStudents(st.students);
      if (stg?.usage) {
        setStorageUsage(stg.usage);
      }
      if (rel?.release) {
        setAppRelease({
          latestVersionCode: rel.release.latestVersionCode,
          latestVersionName: rel.release.latestVersionName,
          minSupportedVersionCode: rel.release.minSupportedVersionCode,
          forceUpdate: rel.release.forceUpdate,
          releaseNotes: rel.release.releaseNotes || '',
          websiteDownloadUrl: rel.release.websiteDownloadUrl || '',
          apkDownloadUrl: rel.release.apkDownloadUrl || '',
          apkSha256: rel.release.apkSha256 || '',
          fileSizeMb: rel.release.fileSizeMb != null ? String(rel.release.fileSizeMb) : '',
        });
        setReleaseHistory(rel.history || []);
      }
      if (cat.categories[0] && !newCourse.categoryId) {
        setNewCourse((prev) => ({ ...prev, categoryId: cat.categories[0].id }));
      }
      if (co.courses[0] && !selectedCourseId) {
        const firstCourse = co.courses[0];
        setSelectedCourseId(firstCourse.id);
        const firstSub = firstCourse.subjects?.[0];
        if (firstSub) {
          setSelectedSubjectId(firstSub.id);
          const firstCh = firstSub.chapters?.[0];
          if (firstCh) {
            setSelectedChapterId(firstCh.id);
            setVideoLectureNumber((firstCh.lessons?.length || 0) + 1);
          }
        } else if (firstCourse.chapters?.[0]) {
          setSelectedChapterId(firstCourse.chapters[0].id);
          setVideoLectureNumber((firstCourse.chapters[0].lessons?.length || 0) + 1);
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (!user) {
      navigate('/auth');
      return;
    }
    if (user.role !== 'ADMIN') {
      navigate('/dashboard');
      return;
    }
    loadAdminData();
  }, [user, navigate]);

  // Helper: upload a thumbnail image or note PDF directly to R2 and return its public proxy URL
  const uploadAssetToR2 = async (
    file: File,
    assetType: 'thumbnail' | 'resource',
    courseId: string
  ): Promise<string> => {
    const presigned = await apiFetch<{
      provider: 'R2' | 'LOCAL';
      uploadUrl: string;
      objectKey: string;
      publicMediaUrl?: string;
    }>('/admin/uploads/presign', {
      method: 'POST',
      body: JSON.stringify({
        fileName: file.name,
        contentType: file.type || (assetType === 'thumbnail' ? 'image/jpeg' : 'application/pdf'),
        assetType,
        courseId: courseId || 'general',
        fileSizeBytes: file.size,
      }),
    });

    const targetUrl =
      presigned.provider === 'R2' ? presigned.uploadUrl : resolveApiUrl(presigned.uploadUrl);

    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', targetUrl, true);
      xhr.setRequestHeader(
        'Content-Type',
        file.type || (assetType === 'thumbnail' ? 'image/jpeg' : 'application/pdf')
      );
      if (presigned.provider === 'LOCAL') {
        const token = localStorage.getItem('learnix_access_token');
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new Error(`Upload rejected (${xhr.status})`));
      };
      xhr.onerror = () => reject(new Error('Network error during asset upload'));
      xhr.send(file);
    });

    return presigned.publicMediaUrl || `/api/courses/media?key=${encodeURIComponent(presigned.objectKey)}`;
  };

  const handleCourseThumbnailFile = async (file: File | null) => {
    if (!file) return;
    setCourseThumbUploading(true);
    setFeedback('');
    try {
      const url = await uploadAssetToR2(file, 'thumbnail', 'general');
      setNewCourse((p) => ({ ...p, thumbnailUrl: url }));
      setFeedback('Course thumbnail uploaded to Cloudflare R2.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Thumbnail upload failed');
    } finally {
      setCourseThumbUploading(false);
    }
  };

  const handleVideoThumbnailFile = async (file: File | null) => {
    if (!file) return;
    setVideoThumbUploading(true);
    setFeedback('');
    try {
      const url = await uploadAssetToR2(file, 'thumbnail', selectedCourseId || 'general');
      setVideoThumbnailUrl(url);
      setFeedback('Video thumbnail uploaded to Cloudflare R2.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Video thumbnail upload failed');
    } finally {
      setVideoThumbUploading(false);
    }
  };

  const handleNoteFileUpload = async (file: File | null, courseId: string) => {
    if (!file) return;
    setNoteFileUploading(true);
    setFeedback('');
    try {
      const url = await uploadAssetToR2(file, 'resource', courseId);
      setNewNoteForm((p) => ({ ...p, fileUrl: url, title: p.title || file.name.replace(/\.[^.]+$/, '') }));
      setFeedback('Note file uploaded to Cloudflare R2.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Note upload failed');
    } finally {
      setNoteFileUploading(false);
    }
  };

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback('');
    try {
      const slug =
        newCourse.slug.trim() ||
        newCourse.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      const priceCents = Math.round(Number(newCourse.priceDollars || 0) * 100);
      await apiFetch('/admin/courses', {
        method: 'POST',
        body: JSON.stringify({
          title: newCourse.title,
          slug,
          className: newCourse.className,
          batchName: newCourse.batchName,
          subtitle:
            newCourse.subtitle.trim() ||
            [newCourse.className, newCourse.batchName].filter(Boolean).join(' · '),
          description: newCourse.description || `${newCourse.title} — ${newCourse.className} (${newCourse.batchName})`,
          thumbnailUrl: newCourse.thumbnailUrl,
          instructorName: newCourse.instructorName,
          categoryId: newCourse.categoryId || undefined,
          priceCents,
          isPremium: priceCents > 0,
          isPublished: true,
          subjects: newCourse.subjects,
        }),
      });
      setNewCourse((p) => ({
        ...p,
        title: '',
        slug: '',
        subtitle: '',
        description: '',
      }));
      setFeedback('Course created with Class, Batch, Thumbnail & Subjects.');
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to create course');
    }
  };

  const handleAddSubjectToCourse = async (courseId: string) => {
    const name = addSubjectName.trim();
    if (!name) return;
    await apiFetch(`/admin/courses/${courseId}/subjects`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    setAddSubjectName('');
    setFeedback(`Subject "${name}" added.`);
    await loadAdminData();
  };

  const handleAddChapterToSubject = async (courseId: string, subjectId: string) => {
    const title = addChapterTitle.trim();
    if (!title) return;
    await apiFetch(`/admin/courses/${courseId}/chapters`, {
      method: 'POST',
      body: JSON.stringify({ title, subjectId }),
    });
    setAddChapterTitle('');
    setFeedback(`Chapter "${title}" added.`);
    await loadAdminData();
  };

  const handleAddNoteToSubject = async (e: React.FormEvent, courseId: string, subjectId: string) => {
    e.preventDefault();
    if (!newNoteForm.title.trim()) return;
    await apiFetch(`/admin/courses/${courseId}/notes`, {
      method: 'POST',
      body: JSON.stringify({
        subjectId,
        chapterId: newNoteForm.chapterId || null,
        title: newNoteForm.title.trim(),
        topic: newNoteForm.topic.trim() || null,
        description: newNoteForm.description.trim() || null,
        fileUrl: newNoteForm.fileUrl.trim() || null,
      }),
    });
    setNewNoteForm({ title: '', chapterId: '', topic: '', description: '', fileUrl: '' });
    setFeedback('Note added to subject.');
    await loadAdminData();
  };

  const handleDeleteNote = async (noteId: string) => {
    await apiFetch(`/admin/notes/${noteId}`, { method: 'DELETE' });
    setFeedback('Note deleted.');
    await loadAdminData();
  };

  const handleAddSubjectExam = async (e: React.FormEvent, courseId: string, subject: AdminSubject) => {
    e.preventDefault();
    if (!quickExamForm.title.trim()) return;
    await apiFetch('/admin/exams', {
      method: 'POST',
      body: JSON.stringify({
        title: quickExamForm.title.trim(),
        description: `${subject.name} — ${quickExamForm.title.trim()}`,
        examType: 'SUBJECT',
        subject: subject.name,
        courseId,
        subjectId: subject.id,
        durationMinutes: Number(quickExamForm.durationMinutes) || 20,
        negativeMarking: Number(quickExamForm.negativeMarking) || 0,
      }),
    });
    setQuickExamForm({ title: '', durationMinutes: 20, negativeMarking: 0.25 });
    setFeedback(`Exam added under ${subject.name}.`);
    await loadAdminData();
  };

  const togglePublishCourse = async (course: AdminCourse) => {
    await apiFetch(`/admin/courses/${course.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isPublished: !course.isPublished }),
    });
    await loadAdminData();
  };

  const toggleDemoLesson = async (lessonId: string, current: boolean) => {
    await apiFetch(`/admin/lessons/${lessonId}`, {
      method: 'PATCH',
      body: JSON.stringify({ isDemo: !current }),
    });
    await loadAdminData();
  };

  const handleBumpNextPatch = () => {
    const parts = (appRelease.latestVersionName || '1.0.0')
      .replace(/^v/i, '')
      .split('.')
      .map((n) => Number.parseInt(n, 10));
    const major = Number.isFinite(parts[0]) ? parts[0] : 1;
    const minor = Number.isFinite(parts[1]) ? parts[1] : 0;
    const patch = (Number.isFinite(parts[2]) ? parts[2] : 0) + 1;
    const nextName = `${major}.${minor}.${patch}`;
    const nextCode = Number(appRelease.latestVersionCode || 1) + 1;
    setAppRelease((p) => ({
      ...p,
      latestVersionCode: nextCode,
      latestVersionName: nextName,
      releaseNotes: `- Release v${nextName} improvements and bug fixes.`,
    }));
    setFeedback(`Prepared v${nextName} (Build ${nextCode}). Add your changelog bullets and click Publish.`);
  };

  const handleSaveAppRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRelease(true);
    setFeedback('');
    try {
      await apiFetch('/admin/app-release', {
        method: 'PUT',
        body: JSON.stringify({
          latestVersionCode: Number(appRelease.latestVersionCode),
          latestVersionName: appRelease.latestVersionName.trim(),
          minSupportedVersionCode: Number(appRelease.minSupportedVersionCode),
          forceUpdate: appRelease.forceUpdate,
          releaseNotes: appRelease.releaseNotes.trim(),
          websiteDownloadUrl: appRelease.websiteDownloadUrl.trim(),
          apkDownloadUrl: appRelease.apkDownloadUrl.trim(),
          apkSha256: appRelease.apkSha256.trim() || null,
          fileSizeMb: appRelease.fileSizeMb ? Number(appRelease.fileSizeMb) : null,
        }),
      });
      setFeedback('APK release config saved. Older Android apps will immediately show the unclosable update popup.');
      await loadAdminData();
    } catch (err: any) {
      setFeedback(err?.message || 'Failed to update APK release settings.');
    } finally {
      setSavingRelease(false);
    }
  };

  const handleR2Upload = async () => {
    if (!uploadFile || !selectedCourseId) return;
    if (!videoTitle.trim()) {
      setUploadStatus('error');
      setUploadError('Please enter a Video Title.');
      return;
    }
    if (!selectedSubjectId && !newUploadSubjectName.trim()) {
      setUploadStatus('error');
      setUploadError('Please select a Subject or enter a new Subject name.');
      return;
    }
    if (!selectedChapterId && !newUploadChapterTitle.trim()) {
      setUploadStatus('error');
      setUploadError('Please select a Chapter or enter a new Chapter title.');
      return;
    }
    if (storageUsage && uploadFile.size > (storageUsage.maxSingleFileRemainingBytes ?? storageUsage.remainingBytes)) {
      setUploadStatus('error');
      setUploadError(
        `Upload blocked: file (${(uploadFile.size / (1024 * 1024 * 1024)).toFixed(2)} GB) exceeds your remaining safe free-tier quota (${storageUsage.remainingGb.toFixed(2)} GB of ${storageUsage.limitGb.toFixed(2)} GB cap).`
      );
      return;
    }
    setUploadStatus('uploading');
    setUploadProgress(0);
    setUploadError('');

    try {
      const presigned = await apiFetch<{
        provider: 'R2' | 'LOCAL';
        uploadUrl: string;
        objectKey: string;
      }>('/admin/uploads/presign', {
        method: 'POST',
        body: JSON.stringify({
          fileName: uploadFile.name,
          contentType: uploadFile.type || 'video/mp4',
          assetType: 'video',
          courseId: selectedCourseId,
          fileSizeBytes: uploadFile.size,
        }),
      });

      const targetUrl =
        presigned.provider === 'R2' ? presigned.uploadUrl : resolveApiUrl(presigned.uploadUrl);

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', targetUrl, true);
        xhr.setRequestHeader('Content-Type', uploadFile.type || 'video/mp4');
        if (presigned.provider === 'LOCAL') {
          const token = localStorage.getItem('learnix_access_token');
          if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            setUploadProgress(Math.round((ev.loaded / ev.total) * 100));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve();
          else reject(new Error(`Upload rejected (${xhr.status})`));
        };
        xhr.onerror = () => reject(new Error('Network error during upload'));
        xhr.send(uploadFile);
      });

      await apiFetch('/admin/videos/publish', {
        method: 'POST',
        body: JSON.stringify({
          courseId: selectedCourseId,
          subjectId: selectedSubjectId && selectedSubjectId !== '__new__' ? selectedSubjectId : null,
          newSubjectName:
            !selectedSubjectId || selectedSubjectId === '__new__' ? newUploadSubjectName.trim() : undefined,
          chapterId: selectedChapterId && selectedChapterId !== '__new__' ? selectedChapterId : null,
          newChapterTitle:
            !selectedChapterId || selectedChapterId === '__new__' ? newUploadChapterTitle.trim() : undefined,
          title: videoTitle.trim(),
          description: videoDescription.trim() || undefined,
          topic: videoTopic.trim() || undefined,
          lectureNumber: Number(videoLectureNumber) || 1,
          thumbnailUrl: videoThumbnailUrl.trim() || null,
          isDemo: videoIsDemo,
          objectKey: presigned.objectKey,
          mimeType: uploadFile.type || 'video/mp4',
          fileSizeBytes: uploadFile.size,
        }),
      });

      setUploadStatus('done');
      setFeedback(
        `Uploaded & published Lecture #${videoLectureNumber} "${videoTitle.trim()}" (${presigned.provider}).`
      );
      setVideoTitle('');
      setVideoDescription('');
      setVideoTopic('');
      setVideoLectureNumber((n) => n + 1);
      setUploadFile(null);
      await loadAdminData();
    } catch (err) {
      setUploadStatus('error');
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/admin/coupons', {
      method: 'POST',
      body: JSON.stringify({
        code: newCoupon.code,
        description: newCoupon.description,
        discountType: newCoupon.discountType,
        discountValue:
          newCoupon.discountType === 'FIXED'
            ? Number(newCoupon.discountValue) * 100
            : Number(newCoupon.discountValue),
        maxUses: Number(newCoupon.maxUses) || null,
      }),
    });
    setNewCoupon({ code: '', description: '', discountType: 'PERCENTAGE', discountValue: 20, maxUses: 100 });
    setFeedback('Coupon created.');
    await loadAdminData();
  };

  const toggleCouponActive = async (coupon: AdminCoupon) => {
    await apiFetch(`/admin/coupons/${coupon.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive: !coupon.isActive }),
    });
    await loadAdminData();
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch<{ exam: { id: string } }>('/admin/exams', {
      method: 'POST',
      body: JSON.stringify(newExam),
    });
    // Add an initial starter question so exam is immediately testable
    await apiFetch(`/admin/exams/${res.exam.id}/questions`, {
      method: 'POST',
      body: JSON.stringify({
        prompt: `Sample verification question for ${newExam.title}: Which principle guarantees zero-trust media delivery?`,
        options: [
          { id: 'a', text: 'Short-lived signed URLs + enrollment verification' },
          { id: 'b', text: 'Public unauthenticated storage buckets' },
          { id: 'c', text: 'Hardcoded client API keys' },
          { id: 'd', text: 'Plaintext local MP4 downloads' },
        ],
        correctOption: 'a',
        explanation: 'Short-lived backend-signed URLs bound to authenticated enrollments protect private R2 buckets.',
        marks: 4,
        topic: newExam.subject,
        difficulty: 'Medium',
      }),
    });
    setNewExam({
      title: '',
      description: '',
      examType: 'PRACTICE',
      subject: 'Physics 1st Paper',
      chapterName: 'Chapter 1',
      questionFormat: 'MCQ',
      sourceTag: 'MODEL',
      isLive: false,
      durationMinutes: 20,
      negativeMarking: 0.25,
    });
    setFeedback('Exam created and published to the Examination Center.');
    await loadAdminData();
  };

  const handleResetDeviceLock = async (student: AdminStudent) => {
    try {
      const res = await apiFetch<{ message: string }>(`/admin/students/${student.id}/reset-device`, {
        method: 'POST',
      });
      setFeedback(res.message);
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to reset device lock');
    }
  };

  if (!analytics) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 space-y-6">
        <div className="h-32 rounded-3xl skeleton-shimmer" />
        <div className="h-96 rounded-3xl skeleton-shimmer" />
      </div>
    );
  }

  const selectedCourseObj = courses.find((c) => c.id === selectedCourseId) || null;
  const subjectsForSelectedCourse = selectedCourseObj?.subjects || [];
  const selectedSubjectObj =
    subjectsForSelectedCourse.find((s) => s.id === selectedSubjectId) || null;
  const chaptersForUpload = selectedSubjectObj
    ? selectedSubjectObj.chapters
    : selectedCourseObj?.chapters || [];

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 pb-20 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 border border-violet-400/30 px-3 py-1 text-xs font-semibold text-violet-200 mb-2">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            Admin Studio · Storage: {analytics.storageMode} ({analytics.r2Bucket})
          </div>
          <h1 className="font-display text-3xl font-extrabold text-white">Learnix Control Plane</h1>
        </div>

        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-2xl border border-indigo-500/20 bg-[#0d1430] p-1">
          {[
            { id: 'analytics', label: 'Analytics' },
            { id: 'courses', label: 'Courses' },
            { id: 'r2-upload', label: 'R2 Video Upload' },
            { id: 'coupons', label: 'Coupons' },
            { id: 'exams', label: 'Exams' },
            { id: 'students', label: 'Students' },
            { id: 'app-updates', label: 'APK Updates' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                tab === t.id ? 'bg-violet-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {feedback}
        </div>
      )}

      {/* Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Revenue', val: formatPrice(analytics.metrics.totalRevenueCents), icon: DollarSign, color: 'text-emerald-400' },
          { label: 'Active Students', val: analytics.metrics.totalStudents, icon: Users, color: 'text-indigo-400' },
          { label: 'Published Courses', val: analytics.metrics.totalCourses, icon: BookOpen, color: 'text-violet-400' },
          { label: 'Active Enrollments', val: analytics.metrics.totalEnrollments, icon: FileCheck2, color: 'text-amber-400' },
        ].map((m) => {
          const Icon = m.icon;
          return (
            <div key={m.label} className="glass-card rounded-2xl p-5 flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-400">{m.label}</p>
                <p className="font-display text-2xl font-extrabold text-white mt-1">{m.val}</p>
              </div>
              <Icon className={`h-6 w-6 ${m.color}`} />
            </div>
          );
        })}
      </div>

      {/* TAB: Analytics & Security Logs */}
      {tab === 'analytics' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="glass-card rounded-3xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-white">Recent Transactions</h2>
            {analytics.recentPayments.length === 0 ? (
              <p className="text-xs text-slate-400">No paid transactions recorded yet.</p>
            ) : (
              <div className="space-y-2.5">
                {analytics.recentPayments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-xl bg-[#080d22] p-3 text-xs">
                    <div>
                      <div className="font-semibold text-white">{p.course.title}</div>
                      <div className="text-slate-400">{p.user.email}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-emerald-400">{formatPrice(p.finalCents)}</div>
                      {p.coupon && <div className="text-[10px] text-violet-300">Code: {p.coupon.code}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass-card rounded-3xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-white">Secure Video Access Audit Log</h2>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {analytics.recentAccessLogs.map((log) => (
                <div key={log.id} className="flex items-center justify-between rounded-xl bg-[#080d22] p-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{log.lesson.title}</div>
                    <div className="text-slate-400">
                      {log.user?.email || 'Guest'} · {log.action} ({log.reason})
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      log.granted ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {log.granted ? 'GRANTED' : 'DENIED'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: Courses CRUD */}
      {tab === 'courses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateCourse} className="lg:col-span-5 glass-card rounded-3xl p-6 space-y-3.5 h-fit">
            <div className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-violet-400" />
              <h2 className="font-display text-lg font-bold text-white">Create New Course</h2>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-400">Course Name</label>
              <input
                required
                placeholder="e.g. ACS FRB 27 / SSC 2027 Full Course"
                value={newCourse.title}
                onChange={(e) => setNewCourse({ ...newCourse, title: e.target.value })}
                className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2.5 text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-400">Class (কোন ক্লাস)</label>
                <input
                  required
                  list="learnix-class-presets"
                  placeholder="Class 10 / SSC / HSC"
                  value={newCourse.className}
                  onChange={(e) => setNewCourse({ ...newCourse, className: e.target.value })}
                  className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
                />
                <datalist id="learnix-class-presets">
                  <option value="Class 9" />
                  <option value="Class 10" />
                  <option value="SSC" />
                  <option value="HSC" />
                  <option value="Admission" />
                </datalist>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-400">Batch (ওই ক্লাসের ব্যাচ)</label>
                <input
                  required
                  placeholder="e.g. SSC 2027 / FRB 27"
                  value={newCourse.batchName}
                  onChange={(e) => setNewCourse({ ...newCourse, batchName: e.target.value })}
                  className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            {/* Course Thumbnail Upload + URL + Preview */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
                <ImageIcon className="h-3.5 w-3.5 text-violet-400" />
                Course Thumbnail
              </label>
              <div className="flex items-center gap-2">
                <label className="cursor-pointer shrink-0 rounded-xl border border-violet-500/40 bg-violet-600/20 px-3 py-2 text-[11px] font-semibold text-violet-200 hover:bg-violet-600/30">
                  {courseThumbUploading ? 'Uploading...' : 'Upload Image'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleCourseThumbnailFile(e.target.files?.[0] || null)}
                  />
                </label>
                <input
                  placeholder="or paste thumbnail URL"
                  value={newCourse.thumbnailUrl}
                  onChange={(e) => setNewCourse({ ...newCourse, thumbnailUrl: e.target.value })}
                  className="flex-1 min-w-0 rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
                />
              </div>
              {newCourse.thumbnailUrl && (
                <div className="overflow-hidden rounded-xl border border-indigo-500/20 bg-[#080d22] h-28">
                  <img
                    src={resolveApiUrl(newCourse.thumbnailUrl)}
                    alt="Course Thumbnail Preview"
                    className="h-full w-full object-cover"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-400">Price (৳ / USD)</label>
                <input
                  type="number"
                  min={0}
                  placeholder="Price"
                  value={newCourse.priceDollars}
                  onChange={(e) => setNewCourse({ ...newCourse, priceDollars: e.target.value })}
                  className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-400">Category</label>
                <select
                  value={newCourse.categoryId}
                  onChange={(e) => setNewCourse({ ...newCourse, categoryId: e.target.value })}
                  className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-400">Description</label>
              <textarea
                required
                rows={2}
                placeholder="Course details, syllabus overview..."
                value={newCourse.description}
                onChange={(e) => setNewCourse({ ...newCourse, description: e.target.value })}
                className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2 text-xs text-white"
              />
            </div>

            {/* Subjects Builder */}
            <div className="space-y-2 rounded-2xl border border-indigo-500/20 bg-[#080d22]/80 p-3.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold text-violet-200">
                  Subjects ({newCourse.subjects.length}) — ভেতরে Class, Note ও Exam থাকবে
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {newCourse.subjects.map((sub) => (
                  <span
                    key={sub}
                    className="inline-flex items-center gap-1.5 rounded-full bg-violet-600/25 border border-violet-400/30 px-2.5 py-1 text-[11px] font-medium text-violet-100"
                  >
                    {sub}
                    <button
                      type="button"
                      onClick={() =>
                        setNewCourse((p) => ({
                          ...p,
                          subjects: p.subjects.filter((item) => item !== sub),
                        }))
                      }
                      className="text-violet-300 hover:text-rose-300"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  placeholder="Add Subject (e.g. জীববিজ্ঞান, বাংলা, English)"
                  value={subjectInput}
                  onChange={(e) => setSubjectInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const clean = subjectInput.trim();
                      if (clean && !newCourse.subjects.includes(clean)) {
                        setNewCourse((p) => ({ ...p, subjects: [...p.subjects, clean] }));
                        setSubjectInput('');
                      }
                    }
                  }}
                  className="flex-1 rounded-xl border border-indigo-500/25 bg-[#0c1330] px-3 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = subjectInput.trim();
                    if (clean && !newCourse.subjects.includes(clean)) {
                      setNewCourse((p) => ({ ...p, subjects: [...p.subjects, clean] }));
                      setSubjectInput('');
                    }
                  }}
                  className="rounded-xl bg-violet-600/30 border border-violet-500/40 px-3 py-1.5 text-xs font-semibold text-violet-100 hover:bg-violet-600/45"
                >
                  + Add
                </button>
              </div>
            </div>

            <button type="submit" className="learnix-gradient-btn w-full rounded-xl py-2.5 text-xs font-semibold text-white">
              Create & Publish Course
            </button>
          </form>

          {/* Existing Courses + Subject / Class / Note / Exam Manager */}
          <div className="lg:col-span-7 space-y-4">
            {courses.map((c) => {
              const isExpanded = expandedCourseId === c.id;
              const subjects = c.subjects || [];
              const activeSubId = activeSubjectByCourse[c.id] || subjects[0]?.id || '';
              const activeSubject = subjects.find((s) => s.id === activeSubId) || null;
              const activeSec = activeSectionByCourse[c.id] || 'class';

              return (
                <div key={c.id} className="glass-card rounded-2xl p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {c.thumbnailUrl && (
                        <img
                          src={resolveApiUrl(c.thumbnailUrl)}
                          alt={c.title}
                          className="h-14 w-20 rounded-xl object-cover border border-white/10 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <h3 className="font-display text-base font-bold text-white truncate">{c.title}</h3>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          {c.className && (
                            <span className="rounded-full bg-indigo-500/20 border border-indigo-400/30 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
                              {c.className}
                            </span>
                          )}
                          {c.batchName && (
                            <span className="rounded-full bg-violet-500/20 border border-violet-400/30 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                              {c.batchName}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400">
                            {formatPrice(c.priceCents)} · {subjects.length} subjects · {c._count.enrollments} enrolled
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedCourseId(isExpanded ? null : c.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-indigo-400/30 bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25"
                      >
                        Manage Content
                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePublishCourse(c)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                          c.isPublished
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-slate-700/50 text-slate-300'
                        }`}
                      >
                        {c.isPublished ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                        {c.isPublished ? 'Published' : 'Draft'}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-3 border-t border-white/10 space-y-4">
                      {/* Subject Tabs + Add Subject */}
                      <div className="flex flex-wrap items-center gap-2">
                        {subjects.map((sub) => (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => setActiveSubjectByCourse((p) => ({ ...p, [c.id]: sub.id }))}
                            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                              activeSubId === sub.id
                                ? 'bg-violet-600 text-white'
                                : 'bg-[#080d22] text-slate-300 border border-white/10 hover:text-white'
                            }`}
                          >
                            {sub.name}
                          </button>
                        ))}
                        <div className="flex items-center gap-1.5">
                          <input
                            placeholder="+ New Subject"
                            value={addSubjectName}
                            onChange={(e) => setAddSubjectName(e.target.value)}
                            className="w-32 rounded-xl border border-indigo-500/25 bg-[#080d22] px-2.5 py-1.5 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleAddSubjectToCourse(c.id)}
                            className="rounded-xl bg-indigo-500/25 px-2.5 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/40"
                          >
                            Add
                          </button>
                        </div>
                      </div>

                      {activeSubject ? (
                        <div className="rounded-2xl border border-indigo-500/20 bg-[#080d22]/90 p-4 space-y-4">
                          {/* Sub-tabs: Class | Note | Exam */}
                          <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
                            {[
                              { id: 'class', label: `Class (${activeSubject.chapters.length} ch)` },
                              { id: 'note', label: `Note (${activeSubject.notes.length})` },
                              { id: 'exam', label: `Exam (${activeSubject.exams.length})` },
                            ].map((sec) => (
                              <button
                                key={sec.id}
                                type="button"
                                onClick={() =>
                                  setActiveSectionByCourse((p) => ({
                                    ...p,
                                    [c.id]: sec.id as 'class' | 'note' | 'exam',
                                  }))
                                }
                                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                                  activeSec === sec.id
                                    ? 'bg-indigo-600 text-white'
                                    : 'text-slate-400 hover:text-white'
                                }`}
                              >
                                {sec.label}
                              </button>
                            ))}
                          </div>

                          {/* CLASS SECTION: Chapters -> Topics -> Lectures */}
                          {activeSec === 'class' && (
                            <div className="space-y-3">
                              <div className="flex gap-2">
                                <input
                                  placeholder={`Add Chapter in ${activeSubject.name}...`}
                                  value={addChapterTitle}
                                  onChange={(e) => setAddChapterTitle(e.target.value)}
                                  className="flex-1 rounded-xl border border-indigo-500/25 bg-[#0c1330] px-3 py-2 text-xs text-white"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleAddChapterToSubject(c.id, activeSubject.id)}
                                  className="inline-flex items-center gap-1 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white"
                                >
                                  <FolderPlus className="h-3.5 w-3.5" /> Add Chapter
                                </button>
                              </div>

                              {activeSubject.chapters.length === 0 ? (
                                <p className="text-xs text-slate-400">
                                  No chapters yet. Add a chapter here or upload a video directly from the R2 Video Upload tab.
                                </p>
                              ) : (
                                activeSubject.chapters.map((ch) => (
                                  <div key={ch.id} className="rounded-xl border border-white/10 bg-[#0c1330] p-3 space-y-2">
                                    <div className="flex items-center justify-between">
                                      <span className="text-xs font-bold text-violet-200">{ch.title}</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedCourseId(c.id);
                                          setSelectedSubjectId(activeSubject.id);
                                          setSelectedChapterId(ch.id);
                                          setVideoLectureNumber(ch.lessons.length + 1);
                                          setTab('r2-upload');
                                        }}
                                        className="inline-flex items-center gap-1 rounded-lg bg-violet-500/20 px-2.5 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/35"
                                      >
                                        <Video className="h-3 w-3" /> + Upload Video
                                      </button>
                                    </div>
                                    <div className="space-y-1.5">
                                      {ch.lessons.map((l) => (
                                        <div
                                          key={l.id}
                                          className="flex items-center justify-between gap-2 rounded-lg bg-[#080d22] px-3 py-2 text-xs"
                                        >
                                          <div className="min-w-0">
                                            <span className="text-violet-300 font-semibold mr-1.5">
                                              L-{l.lectureNumber || 1}
                                            </span>
                                            <span className="text-slate-100">{l.title}</span>
                                            {l.topic && (
                                              <span className="ml-2 rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] text-indigo-200">
                                                {l.topic}
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-2 shrink-0">
                                            <span className="text-[10px] text-slate-400">
                                              {l.videoAsset?.storageProvider || 'NO VIDEO'}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => toggleDemoLesson(l.id, l.isDemo)}
                                              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                                                l.isDemo ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-slate-300'
                                              }`}
                                            >
                                              {l.isDemo ? 'Free Demo' : 'Premium'}
                                            </button>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ))
                              )}
                            </div>
                          )}

                          {/* NOTE SECTION */}
                          {activeSec === 'note' && (
                            <div className="space-y-3">
                              <form
                                onSubmit={(e) => handleAddNoteToSubject(e, c.id, activeSubject.id)}
                                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-white/10 bg-[#0c1330] p-3"
                              >
                                <input
                                  required
                                  placeholder="Note Title (e.g. ভেক্টর লেকচার শিট ১)"
                                  value={newNoteForm.title}
                                  onChange={(e) => setNewNoteForm((p) => ({ ...p, title: e.target.value }))}
                                  className="rounded-lg border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
                                />
                                <select
                                  value={newNoteForm.chapterId}
                                  onChange={(e) => setNewNoteForm((p) => ({ ...p, chapterId: e.target.value }))}
                                  className="rounded-lg border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
                                >
                                  <option value="">All Chapters / General</option>
                                  {activeSubject.chapters.map((ch) => (
                                    <option key={ch.id} value={ch.id}>
                                      {ch.title}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  placeholder="Topic (optional)"
                                  value={newNoteForm.topic}
                                  onChange={(e) => setNewNoteForm((p) => ({ ...p, topic: e.target.value }))}
                                  className="rounded-lg border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
                                />
                                <div className="flex items-center gap-1.5">
                                  <label className="cursor-pointer shrink-0 rounded-lg bg-violet-600/25 border border-violet-400/30 px-2.5 py-2 text-[11px] font-semibold text-violet-200">
                                    {noteFileUploading ? 'Uploading...' : 'Upload PDF'}
                                    <input
                                      type="file"
                                      accept=".pdf,image/*"
                                      className="hidden"
                                      onChange={(e) => handleNoteFileUpload(e.target.files?.[0] || null, c.id)}
                                    />
                                  </label>
                                  <input
                                    placeholder="or PDF/Drive URL"
                                    value={newNoteForm.fileUrl}
                                    onChange={(e) => setNewNoteForm((p) => ({ ...p, fileUrl: e.target.value }))}
                                    className="flex-1 min-w-0 rounded-lg border border-indigo-500/25 bg-[#080d22] px-2.5 py-2 text-xs text-white"
                                  />
                                </div>
                                <button
                                  type="submit"
                                  className="sm:col-span-2 rounded-lg bg-violet-600 py-2 text-xs font-semibold text-white hover:bg-violet-500"
                                >
                                  + Save Note to {activeSubject.name}
                                </button>
                              </form>

                              {activeSubject.notes.length === 0 ? (
                                <p className="text-xs text-slate-400">No notes added for this subject yet.</p>
                              ) : (
                                <div className="space-y-1.5">
                                  {activeSubject.notes.map((n) => (
                                    <div
                                      key={n.id}
                                      className="flex items-center justify-between rounded-lg bg-[#0c1330] px-3 py-2 text-xs"
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        <FileText className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                        <span className="text-white truncate">{n.title}</span>
                                        {n.topic && (
                                          <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] text-indigo-200">
                                            {n.topic}
                                          </span>
                                        )}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteNote(n.id)}
                                        className="text-rose-400 hover:text-rose-300"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {/* EXAM SECTION */}
                          {activeSec === 'exam' && (
                            <div className="space-y-3">
                              <form
                                onSubmit={(e) => handleAddSubjectExam(e, c.id, activeSubject)}
                                className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl border border-white/10 bg-[#0c1330] p-3"
                              >
                                <input
                                  required
                                  placeholder={`New Exam Title for ${activeSubject.name}`}
                                  value={quickExamForm.title}
                                  onChange={(e) => setQuickExamForm((p) => ({ ...p, title: e.target.value }))}
                                  className="sm:col-span-2 rounded-lg border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
                                />
                                <input
                                  type="number"
                                  min={5}
                                  placeholder="Minutes"
                                  value={quickExamForm.durationMinutes}
                                  onChange={(e) =>
                                    setQuickExamForm((p) => ({ ...p, durationMinutes: Number(e.target.value) }))
                                  }
                                  className="rounded-lg border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
                                />
                                <button
                                  type="submit"
                                  className="sm:col-span-3 rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                                >
                                  + Create Subject Exam
                                </button>
                              </form>

                              {activeSubject.exams.length === 0 ? (
                                <p className="text-xs text-slate-400">No exams linked to this subject yet.</p>
                              ) : (
                                <div className="space-y-1.5">
                                  {activeSubject.exams.map((ex) => (
                                    <div
                                      key={ex.id}
                                      className="flex items-center justify-between rounded-lg bg-[#0c1330] px-3 py-2 text-xs"
                                    >
                                      <span className="text-white font-medium">{ex.title}</span>
                                      <span className="text-[11px] text-slate-400">
                                        {ex.durationMinutes}m · {ex._count?.questions ?? 0} Qs
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400">Add a subject above to organize Classes, Notes & Exams.</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB: Cloudflare R2 Video Uploader */}
      {tab === 'r2-upload' && (
        <div className="glass-card max-w-4xl rounded-3xl p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-600/20 border border-violet-500/30">
              <UploadCloud className="h-6 w-6 text-violet-300" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-white">Structured Video Upload (Cloudflare R2)</h2>
              <p className="text-xs text-slate-400">
                Course → Class → Batch → Subject → Chapter → Topic → Lecture No + Thumbnail, Title & Description.
              </p>
            </div>
          </div>

          {storageUsage && (
            <div className="rounded-2xl border border-emerald-500/25 bg-[#080d22] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-emerald-300">
                  Free-Tier Auto-Failover Pool ({storageUsage.limitGb.toFixed(2)} GB Safe Total · 9.50 GB/Bucket)
                </span>
                <span className="font-mono text-slate-200">
                  {storageUsage.usedGb.toFixed(2)} GB used · {storageUsage.remainingGb.toFixed(2)} GB free ({storageUsage.objectCount} files)
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    storageUsage.usedPercent >= 90
                      ? 'bg-rose-500'
                      : storageUsage.usedPercent >= 75
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                  }`}
                  style={{ width: `${Math.min(100, storageUsage.usedPercent)}%` }}
                />
              </div>

              {storageUsage.buckets && storageUsage.buckets.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {storageUsage.buckets.map((b) => (
                    <div
                      key={b.poolId}
                      className={`rounded-xl border p-3 space-y-1.5 ${
                        b.isActiveTarget
                          ? 'border-indigo-400/40 bg-indigo-500/10'
                          : 'border-slate-700/60 bg-slate-900/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-white">{b.label}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            b.isFull
                              ? 'bg-rose-500/20 text-rose-300'
                              : b.isActiveTarget
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-slate-700 text-slate-300'
                          }`}
                        >
                          {b.isFull ? 'Full (9.5 GB Cap)' : b.isActiveTarget ? 'Active Target' : 'Standby Overflow'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                        <span>{b.bucketName}</span>
                        <span>
                          {b.usedGb.toFixed(2)} / {b.limitGb.toFixed(2)} GB
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            b.usedPercent >= 90
                              ? 'bg-rose-500'
                              : b.usedPercent >= 75
                                ? 'bg-amber-400'
                                : 'bg-indigo-400'
                          }`}
                          style={{ width: `${Math.min(100, b.usedPercent)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Row 1: Course, Class, Batch */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Course (কোন কোর্স)</label>
              <select
                value={selectedCourseId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setSelectedCourseId(cid);
                  const found = courses.find((c) => c.id === cid);
                  const firstSub = found?.subjects?.[0];
                  setSelectedSubjectId(firstSub?.id || '');
                  const firstCh = firstSub?.chapters?.[0] || found?.chapters?.[0];
                  setSelectedChapterId(firstCh?.id || '');
                  setVideoLectureNumber((firstCh?.lessons?.length || 0) + 1);
                }}
                className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2.5 text-xs text-white"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Class (কোন ক্লাস)</label>
              <input
                readOnly
                value={selectedCourseObj?.className || 'General'}
                className="w-full rounded-xl border border-indigo-500/20 bg-[#080d22]/60 px-3 py-2.5 text-xs text-indigo-200 font-semibold"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Batch (কোন ব্যাচ)</label>
              <input
                readOnly
                value={selectedCourseObj?.batchName || 'All Batch'}
                className="w-full rounded-xl border border-indigo-500/20 bg-[#080d22]/60 px-3 py-2.5 text-xs text-violet-200 font-semibold"
              />
            </div>
          </div>

          {/* Row 2: Subject, Chapter, Topic, Lecture No */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Subject (কোন সাবজেক্ট)</label>
              <select
                value={selectedSubjectId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setSelectedSubjectId(sid);
                  const sub = subjectsForSelectedCourse.find((s) => s.id === sid);
                  const firstCh = sub?.chapters?.[0];
                  setSelectedChapterId(firstCh?.id || '');
                  setVideoLectureNumber((firstCh?.lessons?.length || 0) + 1);
                }}
                className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2.5 text-xs text-white"
              >
                <option value="">-- Select / Create New --</option>
                {subjectsForSelectedCourse.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value="__new__">+ New Subject</option>
              </select>
              {(!selectedSubjectId || selectedSubjectId === '__new__') && (
                <input
                  placeholder="New Subject Name"
                  value={newUploadSubjectName}
                  onChange={(e) => setNewUploadSubjectName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-violet-500/35 bg-[#0c1330] px-3 py-2 text-xs text-white"
                />
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Chapter (কোন অধ্যায়)</label>
              <select
                value={selectedChapterId}
                onChange={(e) => {
                  const chId = e.target.value;
                  setSelectedChapterId(chId);
                  const ch = chaptersForUpload.find((item) => item.id === chId);
                  if (ch) setVideoLectureNumber((ch.lessons?.length || 0) + 1);
                }}
                className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2.5 text-xs text-white"
              >
                <option value="">-- Select / Create New --</option>
                {chaptersForUpload.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))}
                <option value="__new__">+ New Chapter</option>
              </select>
              {(!selectedChapterId || selectedChapterId === '__new__') && (
                <input
                  placeholder="New Chapter Title"
                  value={newUploadChapterTitle}
                  onChange={(e) => setNewUploadChapterTitle(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-violet-500/35 bg-[#0c1330] px-3 py-2 text-xs text-white"
                />
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Topic (টপিক)</label>
              <input
                placeholder="e.g. ভেক্টর বিভাজন"
                value={videoTopic}
                onChange={(e) => setVideoTopic(e.target.value)}
                className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2.5 text-xs text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Lecture No (কত নং লেকচার)</label>
              <input
                type="number"
                min={1}
                value={videoLectureNumber}
                onChange={(e) => setVideoLectureNumber(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2.5 text-xs text-white font-semibold"
              />
            </div>
          </div>

          {/* Row 3: Video Title, Description, Thumbnail */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Video Title</label>
                <input
                  required
                  placeholder="e.g. অধ্যায় ২: গতি ও সমীকরণ — লেকচার ১"
                  value={videoTitle}
                  onChange={(e) => setVideoTitle(e.target.value)}
                  className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2.5 text-xs text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-300">Video Description</label>
                <textarea
                  rows={3}
                  placeholder="What students will learn in this lecture..."
                  value={videoDescription}
                  onChange={(e) => setVideoDescription(e.target.value)}
                  className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2 text-xs text-white"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={videoIsDemo}
                  onChange={(e) => setVideoIsDemo(e.target.checked)}
                  className="rounded border-indigo-500/40 bg-[#080d22]"
                />
                Allow as Free Demo Lecture
              </label>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <ImageIcon className="h-3.5 w-3.5 text-violet-400" />
                Video Thumbnail
              </label>
              <div className="flex items-center gap-2">
                <label className="cursor-pointer shrink-0 rounded-xl border border-violet-500/40 bg-violet-600/20 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-600/30">
                  {videoThumbUploading ? 'Uploading...' : 'Upload Thumbnail'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleVideoThumbnailFile(e.target.files?.[0] || null)}
                  />
                </label>
                <input
                  placeholder="or thumbnail URL"
                  value={videoThumbnailUrl}
                  onChange={(e) => setVideoThumbnailUrl(e.target.value)}
                  className="flex-1 min-w-0 rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="overflow-hidden rounded-2xl border border-indigo-500/20 bg-[#080d22] h-32 flex items-center justify-center">
                {videoThumbnailUrl ? (
                  <img
                    src={resolveApiUrl(videoThumbnailUrl)}
                    alt="Video Thumbnail Preview"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-xs text-slate-500">Video thumbnail preview</span>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border-2 border-dashed border-indigo-500/35 bg-[#080d22] p-8 text-center space-y-3">
            <input
              type="file"
              accept="video/*,.m3u8,.mp4,.webm"
              onChange={(e) => {
                setUploadFile(e.target.files?.[0] || null);
                setUploadStatus('idle');
                setUploadProgress(0);
              }}
              className="text-xs text-slate-300 file:mr-4 file:rounded-xl file:border-0 file:bg-violet-600 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-violet-500"
            />
            {uploadFile && (
              <p className="text-xs text-violet-200">
                Selected: {uploadFile.name} ({(uploadFile.size / (1024 * 1024)).toFixed(2)} MB)
              </p>
            )}
          </div>

          {uploadStatus === 'uploading' && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-violet-200">
                <span>Uploading to private storage...</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-indigo-500 to-violet-400 transition-all"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {uploadStatus === 'error' && (
            <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
              <span className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4" /> {uploadError}
              </span>
              <button
                onClick={handleR2Upload}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-500/30 px-3 py-1 font-semibold text-white"
              >
                <RefreshCw className="h-3 w-3" /> Retry
              </button>
            </div>
          )}

          <button
            onClick={handleR2Upload}
            disabled={
              !uploadFile ||
              !selectedCourseId ||
              !videoTitle.trim() ||
              uploadStatus === 'uploading' ||
              Boolean(
                storageUsage &&
                  uploadFile &&
                  uploadFile.size > (storageUsage.maxSingleFileRemainingBytes ?? storageUsage.remainingBytes)
              )
            }
            className="learnix-gradient-btn rounded-xl px-6 py-3 text-sm font-semibold text-white disabled:opacity-40"
          >
            {storageUsage &&
            uploadFile &&
            uploadFile.size > (storageUsage.maxSingleFileRemainingBytes ?? storageUsage.remainingBytes)
              ? 'Blocked: Exceeds 9.5 GB Safe Free Limit on All Buckets'
              : uploadStatus === 'uploading'
                ? 'Uploading...'
                : `Upload & Publish Lecture #${videoLectureNumber}`}
          </button>
        </div>
      )}

      {/* TAB: Coupons */}
      {tab === 'coupons' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateCoupon} className="glass-card rounded-3xl p-6 space-y-3.5 h-fit">
            <div className="flex items-center gap-2">
              <Tag className="h-5 w-5 text-violet-400" />
              <h2 className="font-display text-lg font-bold text-white">Create Coupon</h2>
            </div>
            <input
              required
              placeholder="CODE (e.g. LAUNCH40)"
              value={newCoupon.code}
              onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value.toUpperCase() })}
              className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2 text-xs text-white"
            />
            <input
              placeholder="Description"
              value={newCoupon.description}
              onChange={(e) => setNewCoupon({ ...newCoupon, description: e.target.value })}
              className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2 text-xs text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newCoupon.discountType}
                onChange={(e) =>
                  setNewCoupon({ ...newCoupon, discountType: e.target.value as 'PERCENTAGE' | 'FIXED' })
                }
                className="rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
              >
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FIXED">Fixed ($)</option>
              </select>
              <input
                type="number"
                min={1}
                value={newCoupon.discountValue}
                onChange={(e) => setNewCoupon({ ...newCoupon, discountValue: Number(e.target.value) })}
                className="rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
              />
            </div>
            <button type="submit" className="learnix-gradient-btn w-full rounded-xl py-2.5 text-xs font-semibold text-white">
              Create Coupon
            </button>
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4 h-fit">
            {coupons.map((cp) => (
              <div key={cp.id} className="glass-card rounded-2xl p-5 flex items-center justify-between">
                <div>
                  <div className="font-mono text-base font-bold text-white">{cp.code}</div>
                  <div className="text-xs text-violet-300 mt-0.5">
                    {cp.discountType === 'PERCENTAGE'
                      ? `${cp.discountValue}% OFF`
                      : `${formatPrice(cp.discountValue)} OFF`}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Used {cp.usedCount} / {cp.maxUses ?? '∞'}
                  </div>
                </div>
                <button
                  onClick={() => toggleCouponActive(cp)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                    cp.isActive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  {cp.isActive ? 'Active' : 'Paused'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: Exams Builder */}
      {tab === 'exams' && (
        <form onSubmit={handleCreateExam} className="glass-card max-w-2xl rounded-3xl p-6 space-y-4">
          <h2 className="font-display text-xl font-bold text-white">Create Subject / Chapter Exam & Question Bank Set</h2>
          <input
            required
            placeholder="Exam Title (e.g. ঢাকা বোর্ড ২০২৬ / অধ্যায় ৩: বল)"
            value={newExam.title}
            onChange={(e) => setNewExam({ ...newExam, title: e.target.value })}
            className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2.5 text-sm text-white"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              placeholder="Subject (e.g. পদার্থবিজ্ঞান, বাংলা ১ম পত্র)"
              value={newExam.subject}
              onChange={(e) => setNewExam({ ...newExam, subject: e.target.value })}
              className="rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2.5 text-sm text-white"
            />
            <input
              placeholder="Chapter / Topic Name (optional)"
              value={newExam.chapterName}
              onChange={(e) => setNewExam({ ...newExam, chapterName: e.target.value })}
              className="rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2.5 text-sm text-white"
            />
          </div>
          <textarea
            required
            rows={2}
            placeholder="Exam description & instructions"
            value={newExam.description}
            onChange={(e) => setNewExam({ ...newExam, description: e.target.value })}
            className="w-full rounded-xl border border-indigo-500/25 bg-[#080d22] px-3.5 py-2.5 text-sm text-white"
          />
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <select
              value={newExam.examType}
              onChange={(e) => setNewExam({ ...newExam, examType: e.target.value as typeof newExam.examType })}
              className="rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
            >
              <option value="CHAPTER">Chapter-wise</option>
              <option value="MODEL">Model Test</option>
              <option value="SUBJECT">Subject-wise</option>
              <option value="PRACTICE">Practice</option>
              <option value="FULL_LENGTH">Full-Length</option>
            </select>
            <select
              value={newExam.questionFormat}
              onChange={(e) => setNewExam({ ...newExam, questionFormat: e.target.value as typeof newExam.questionFormat })}
              className="rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
            >
              <option value="MCQ">MCQ</option>
              <option value="CQ">CQ</option>
              <option value="KA_VANDAR">ক ভাণ্ডার</option>
              <option value="KHA_VANDAR">খ ভাণ্ডার</option>
              <option value="WRITTEN">WRITTEN</option>
            </select>
            <select
              value={newExam.sourceTag}
              onChange={(e) => setNewExam({ ...newExam, sourceTag: e.target.value as typeof newExam.sourceTag })}
              className="rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
            >
              <option value="BOARD">বোর্ড (Board)</option>
              <option value="SCHOOL">স্কুল (School)</option>
              <option value="MADRASA">মাদ্রাসা (Madrasa)</option>
              <option value="TEST_PAPER">টেস্ট পেপার (Test Paper)</option>
              <option value="MODEL">মডেল টেস্ট (Model)</option>
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3 items-center">
            <input
              type="number"
              min={1}
              value={newExam.durationMinutes}
              onChange={(e) => setNewExam({ ...newExam, durationMinutes: Number(e.target.value) })}
              placeholder="Minutes"
              className="rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
            />
            <input
              type="number"
              step={0.25}
              min={0}
              value={newExam.negativeMarking}
              onChange={(e) => setNewExam({ ...newExam, negativeMarking: Number(e.target.value) })}
              placeholder="Negative Mark"
              className="rounded-xl border border-indigo-500/25 bg-[#080d22] px-3 py-2 text-xs text-white"
            />
            <label className="flex items-center gap-2 text-xs font-semibold text-rose-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newExam.isLive}
                onChange={(e) => setNewExam({ ...newExam, isLive: e.target.checked })}
                className="h-4 w-4 rounded accent-rose-500"
              />
              Live Model Test
            </label>
          </div>
          <button type="submit" className="learnix-gradient-btn rounded-xl px-6 py-2.5 text-sm font-semibold text-white">
            Create & Publish Exam
          </button>
        </form>
      )}

      {/* TAB: Students */}
      {tab === 'students' && (
        <div className="glass-card rounded-3xl p-6 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/10 text-xs uppercase text-slate-400">
              <tr>
                <th className="py-3 pr-4">Name</th>
                <th className="py-3 pr-4">Email</th>
                <th className="py-3 pr-4">Role</th>
                <th className="py-3 pr-4">Device Lock (1 ID = 1 Device)</th>
                <th className="py-3 pr-4">Enrollments</th>
                <th className="py-3 pr-4">Exams</th>
                <th className="py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {students.map((s) => (
                <tr key={s.id}>
                  <td className="py-3.5 pr-4 font-semibold text-white">{s.fullName}</td>
                  <td className="py-3.5 pr-4 text-slate-300">{s.email}</td>
                  <td className="py-3.5 pr-4">
                    <span className="rounded-full bg-indigo-500/20 px-2.5 py-0.5 text-xs text-indigo-200">
                      {s.role}
                    </span>
                  </td>
                  <td className="py-3.5 pr-4">
                    {s.deviceLock?.locked ? (
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                          {s.deviceLock.platform === 'APK' ? 'APK Locked' : 'Web Locked'}
                        </span>
                        {s.deviceLock.boundExpiresAt && (
                          <div className="text-[11px] text-slate-400">
                            Exp: {new Date(s.deviceLock.boundExpiresAt).toLocaleDateString()}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="rounded-full bg-slate-700/50 px-2.5 py-0.5 text-xs text-slate-400">
                        Unlocked
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 pr-4 text-slate-300">{s.enrollments.length}</td>
                  <td className="py-3.5 pr-4 text-slate-300">{s.examCount}</td>
                  <td className="py-3.5">
                    {s.deviceLock?.locked && (
                      <button
                        onClick={() => handleResetDeviceLock(s)}
                        className="rounded-xl bg-rose-500/20 border border-rose-500/30 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/30 transition"
                      >
                        Reset Device
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: Android APK Force Updates */}
      {tab === 'app-updates' && (
        <div className="space-y-6">
        <form onSubmit={handleSaveAppRelease} className="glass-card rounded-3xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
                <Smartphone className="h-5 w-5 text-violet-400" /> Android APK Release &amp; Version Changelog
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Every published update (v1.0.1, v1.0.2, ...) automatically updates the website&apos;s What&apos;s New &amp; Release History on /download-app and notifies older Android APKs.
              </p>
            </div>
            <button
              type="button"
              onClick={handleBumpNextPatch}
              className="rounded-xl border border-violet-400/35 bg-violet-500/15 px-3.5 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 transition"
            >
              + Next Patch (v{(() => {
                const p = (appRelease.latestVersionName || '1.0.0').replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10));
                return `${Number.isFinite(p[0]) ? p[0] : 1}.${Number.isFinite(p[1]) ? p[1] : 0}.${(Number.isFinite(p[2]) ? p[2] : 0) + 1}`;
              })()})
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Latest Version Code (int)</label>
              <input
                type="number"
                min={1}
                required
                value={appRelease.latestVersionCode}
                onChange={(e) => setAppRelease((p) => ({ ...p, latestVersionCode: Number(e.target.value) }))}
                className="w-full rounded-xl border border-indigo-500/20 bg-[#0b1026] px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Latest Version Name</label>
              <input
                type="text"
                required
                placeholder="1.0.1"
                value={appRelease.latestVersionName}
                onChange={(e) => setAppRelease((p) => ({ ...p, latestVersionName: e.target.value }))}
                className="w-full rounded-xl border border-indigo-500/20 bg-[#0b1026] px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Min Supported Version Code</label>
              <input
                type="number"
                min={1}
                required
                value={appRelease.minSupportedVersionCode}
                onChange={(e) => setAppRelease((p) => ({ ...p, minSupportedVersionCode: Number(e.target.value) }))}
                className="w-full rounded-xl border border-indigo-500/20 bg-[#0b1026] px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Website Update Page URL (opened by Update Now button)
              </label>
              <input
                type="url"
                required
                placeholder="https://learnix-platform.onrender.com/download-app"
                value={appRelease.websiteDownloadUrl}
                onChange={(e) => setAppRelease((p) => ({ ...p, websiteDownloadUrl: e.target.value }))}
                className="w-full rounded-xl border border-indigo-500/20 bg-[#0b1026] px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Direct Signed APK Download URL (used on /download-app)
              </label>
              <input
                type="text"
                required
                placeholder="https://.../Learnix-v1.0.1.apk"
                value={appRelease.apkDownloadUrl}
                onChange={(e) => setAppRelease((p) => ({ ...p, apkDownloadUrl: e.target.value }))}
                className="w-full rounded-xl border border-indigo-500/20 bg-[#0b1026] px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">APK SHA-256 Checksum (optional)</label>
              <input
                type="text"
                placeholder="64-character hex SHA-256"
                value={appRelease.apkSha256}
                onChange={(e) => setAppRelease((p) => ({ ...p, apkSha256: e.target.value }))}
                className="w-full rounded-xl border border-indigo-500/20 bg-[#0b1026] px-3.5 py-2.5 font-mono text-xs text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">File Size (MB)</label>
              <input
                type="number"
                step="0.1"
                min={0}
                placeholder="12.5"
                value={appRelease.fileSizeMb}
                onChange={(e) => setAppRelease((p) => ({ ...p, fileSizeMb: e.target.value }))}
                className="w-full rounded-xl border border-indigo-500/20 bg-[#0b1026] px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Release Notes</label>
            <textarea
              rows={3}
              required
              value={appRelease.releaseNotes}
              onChange={(e) => setAppRelease((p) => ({ ...p, releaseNotes: e.target.value }))}
              className="w-full rounded-xl border border-indigo-500/20 bg-[#0b1026] px-3.5 py-2.5 text-sm text-white focus:border-violet-500 focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 cursor-pointer">
            <input
              type="checkbox"
              checked={appRelease.forceUpdate}
              onChange={(e) => setAppRelease((p) => ({ ...p, forceUpdate: e.target.checked }))}
              className="h-4 w-4 accent-violet-500"
            />
            <span>
              <strong>Enforce Unclosable Force-Update:</strong> Block older APKs from dismissing the update popup and return HTTP 426 from all API endpoints until updated.
            </span>
          </label>

          <button
            type="submit"
            disabled={savingRelease}
            className="learnix-gradient-btn rounded-xl px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {savingRelease ? 'Publishing Release...' : 'Publish APK Update & Changelog'}
          </button>
        </form>

        {releaseHistory.length > 0 && (
          <div className="glass-card rounded-3xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-white">Published Release History (Shown on Website)</h3>
            <div className="space-y-3">
              {releaseHistory.map((item) => (
                <div key={item.id} className="rounded-2xl border border-indigo-500/15 bg-[#0b1026] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-violet-500/20 px-2.5 py-0.5 text-xs font-bold text-violet-200">
                        v{item.versionName}
                      </span>
                      <span className="text-xs text-slate-400">Build {item.versionCode}</span>
                      {item.fileSizeMb ? <span className="text-xs text-slate-500">· {item.fileSizeMb} MB</span> : null}
                    </div>
                    <span className="text-xs text-slate-500">
                      {new Date(item.publishedAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 whitespace-pre-line leading-relaxed">{item.releaseNotes}</p>
                </div>
              ))}
            </div>
          </div>
        )}
        </div>
      )}
    </div>
  );
};
