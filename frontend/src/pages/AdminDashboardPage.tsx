import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  LayoutDashboard,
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
  Pencil,
  ArrowUp,
  ArrowDown,
  X,
  Check,
  Search,
  HardDrive,
  ClipboardList,
  Activity,
  CreditCard,
  RotateCcw,
} from 'lucide-react';
import { apiFetch, formatPrice, resolveApiUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useLearnixTheme } from '../lib/theme';
import { AdminCommunitySettingsCard } from '../components/CommunityJoinModal';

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
  sortOrder?: number;
  durationSec?: number;
  thumbnailUrl?: string | null;
  isDemo: boolean;
  videoAsset?: {
    processingStatus: string;
    storageProvider: string;
    r2ObjectKey: string;
    fileSizeBytes?: number;
  } | null;
}

interface AdminChapter {
  id: string;
  subjectId?: string | null;
  title: string;
  sortOrder?: number;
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
  subtitle?: string;
  description?: string;
  className?: string | null;
  batchName?: string | null;
  thumbnailUrl?: string;
  coverUrl?: string;
  instructorName?: string;
  instructorTitle?: string;
  categoryId?: string;
  level?: 'Beginner' | 'Intermediate' | 'Advanced' | string;
  priceCents: number;
  isPremium: boolean;
  isFeatured?: boolean;
  isPopular?: boolean;
  isPublished: boolean;
  category: { id?: string; name: string };
  subjects?: AdminSubject[];
  chapters: AdminChapter[];
  notes?: AdminNote[];
  exams?: AdminSubjectExam[];
  stats?: {
    totalSubjects: number;
    totalChapters: number;
    totalLessons: number;
    uploadedVideos: number;
    totalVideoBytes: number;
    totalNotes: number;
    totalExams: number;
  };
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

type AdminTabId =
  | 'analytics'
  | 'courses'
  | 'r2-upload'
  | 'exams'
  | 'coupons'
  | 'students'
  | 'app-updates';

function formatBytesShort(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 MB';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDurationShort(sec?: number | null): string {
  if (!sec || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function detectVideoDurationSec(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    const cleanup = () => {
      URL.revokeObjectURL(url);
    };
    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      cleanup();
      resolve(dur);
    };
    video.onerror = () => {
      cleanup();
      resolve(0);
    };
    video.src = url;
  });
}

const SwitchToggle: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  isDark: boolean;
  accent?: 'blue' | 'emerald' | 'rose';
}> = ({ checked, onChange, label, isDark, accent = 'blue' }) => {
  const activeBg =
    accent === 'emerald'
      ? 'bg-emerald-500'
      : accent === 'rose'
        ? 'bg-rose-500'
        : 'bg-[#1570EF]';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2.5 text-xs font-semibold cursor-pointer select-none"
    >
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? activeBg : isDark ? 'bg-slate-700' : 'bg-slate-300'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4' : 'translate-x-1'
          }`}
        />
      </span>
      <span className={isDark ? 'text-slate-200' : 'text-slate-700'}>{label}</span>
    </button>
  );
};

export const AdminDashboardPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [theme] = useLearnixTheme();
  const isDark = theme === 'dark';

  const [tab, setTab] = useState<AdminTabId>('analytics');
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [courses, setCourses] = useState<AdminCourse[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [students, setStudents] = useState<AdminStudent[]>([]);
  const [feedback, setFeedback] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  // UI Filter & Drawer States
  const [showCreateCourse, setShowCreateCourse] = useState(false);
  const [courseQuery, setCourseQuery] = useState('');
  const [courseStatusFilter, setCourseStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [studentQuery, setStudentQuery] = useState('');
  const videoFileInputRef = useRef<HTMLInputElement | null>(null);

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

  // Course / Subject / Chapter / Lesson Edit & Serial Management State
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editCourseThumbUploading, setEditCourseThumbUploading] = useState(false);
  const [editCourseCoverUploading, setEditCourseCoverUploading] = useState(false);
  const [editCourseForm, setEditCourseForm] = useState({
    title: '',
    subtitle: '',
    className: '',
    batchName: '',
    priceDollars: '0',
    categoryId: '',
    instructorName: '',
    instructorTitle: '',
    level: 'Intermediate' as 'Beginner' | 'Intermediate' | 'Advanced',
    description: '',
    thumbnailUrl: '',
    coverUrl: '',
    isPremium: false,
    isFeatured: false,
    isPublished: true,
  });
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editSubjectName, setEditSubjectName] = useState('');
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);
  const [editChapterTitle, setEditChapterTitle] = useState('');
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [editLessonForm, setEditLessonForm] = useState({
    title: '',
    topic: '',
    lectureNumber: 1,
    durationSec: 0,
    description: '',
    isDemo: false,
  });

  // Structured Video Uploader State
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [newUploadSubjectName, setNewUploadSubjectName] = useState('');
  const [selectedChapterId, setSelectedChapterId] = useState('');
  const [newUploadChapterTitle, setNewUploadChapterTitle] = useState('');
  const [replaceLessonId, setReplaceLessonId] = useState<string | null>(null);
  const [videoTopic, setVideoTopic] = useState('');
  const [videoLectureNumber, setVideoLectureNumber] = useState(1);
  const [videoDurationSec, setVideoDurationSec] = useState(0);
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDescription, setVideoDescription] = useState('');
  const [videoThumbnailUrl, setVideoThumbnailUrl] = useState('');
  const [videoThumbUploading, setVideoThumbUploading] = useState(false);
  const [videoIsDemo, setVideoIsDemo] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadQueue, setUploadQueue] = useState<File[]>([]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadSpeedMbps, setUploadSpeedMbps] = useState(0);
  const [uploadEtaSec, setUploadEtaSec] = useState<number | null>(null);
  const [uploadLoadedBytes, setUploadLoadedBytes] = useState(0);
  const [uploadStageText, setUploadStageText] = useState('');
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'done' | 'error'>('idle');
  const [uploadError, setUploadError] = useState('');
  const uploadAbortRef = useRef<{ aborted: boolean; xhrs: XMLHttpRequest[] }>({
    aborted: false,
    xhrs: [],
  });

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
    subject: 'Physics',
    className: 'Class 10',
    groupName: 'Science',
    batchName: 'SSC 27',
    chapterName: '',
    questionFormat: 'MCQ' as 'MCQ' | 'CQ' | 'KA_VANDAR' | 'KHA_VANDAR' | 'WRITTEN',
    sourceTag: 'BOARD' as 'BOARD' | 'SCHOOL' | 'MADRASA' | 'TEST_PAPER' | 'MODEL',
    isLive: false,
    durationMinutes: 30,
    negativeMarking: 0.25,
  });

  // App Release & Changelog State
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

  const loadAdminData = async (manual = false) => {
    if (manual) setIsRefreshing(true);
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
      if (co.courses.length === 0) {
        setShowCreateCourse(true);
      }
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
    } finally {
      if (manual) setIsRefreshing(false);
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

  // Upload a thumbnail image or note PDF and return its media URL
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
      xhr.onerror = () => reject(new Error('Network error during file upload'));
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
      setFeedback('Course thumbnail uploaded.');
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
      setFeedback('Video thumbnail uploaded.');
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
      setFeedback('Note file uploaded.');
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
      setShowCreateCourse(false);
      setFeedback('Course created and published.');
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
    setFeedback('Note saved to subject.');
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

  const handleEditCourseThumbnailFile = async (file: File | null, courseId: string) => {
    if (!file) return;
    setEditCourseThumbUploading(true);
    setFeedback('');
    try {
      const url = await uploadAssetToR2(file, 'thumbnail', courseId);
      setEditCourseForm((p) => {
        const shouldSyncCover = !p.coverUrl.trim() || p.coverUrl.trim() === p.thumbnailUrl.trim();
        return {
          ...p,
          thumbnailUrl: url,
          coverUrl: shouldSyncCover ? url : p.coverUrl,
        };
      });
      setFeedback('Course thumbnail uploaded. Click "Save Changes" to apply.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Thumbnail upload failed');
    } finally {
      setEditCourseThumbUploading(false);
    }
  };

  const handleEditCourseCoverFile = async (file: File | null, courseId: string) => {
    if (!file) return;
    setEditCourseCoverUploading(true);
    setFeedback('');
    try {
      const url = await uploadAssetToR2(file, 'thumbnail', courseId);
      setEditCourseForm((p) => ({ ...p, coverUrl: url }));
      setFeedback('Course cover uploaded. Click "Save Changes" to apply.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Cover upload failed');
    } finally {
      setEditCourseCoverUploading(false);
    }
  };

  const startEditCourse = (c: AdminCourse) => {
    setEditingCourseId(c.id);
    const lvl = c.level === 'Beginner' || c.level === 'Advanced' ? c.level : 'Intermediate';
    setEditCourseForm({
      title: c.title,
      subtitle: c.subtitle || '',
      className: c.className || '',
      batchName: c.batchName || '',
      priceDollars: String(Math.round((c.priceCents || 0) / 100)),
      categoryId: c.categoryId || c.category?.id || '',
      instructorName: c.instructorName || 'Learnix Academic Team',
      instructorTitle: c.instructorTitle || 'Senior Instructor',
      level: lvl,
      description: c.description || '',
      thumbnailUrl: c.thumbnailUrl || '',
      coverUrl: c.coverUrl || c.thumbnailUrl || '',
      isPremium: Boolean(c.isPremium),
      isFeatured: Boolean(c.isFeatured),
      isPublished: Boolean(c.isPublished),
    });
  };

  const handleSaveCourseEdit = async (courseId: string) => {
    try {
      const priceCents = Math.max(0, Math.round(Number(editCourseForm.priceDollars || 0) * 100));
      const thumb = editCourseForm.thumbnailUrl.trim();
      const cover = editCourseForm.coverUrl.trim() || thumb;
      await apiFetch(`/admin/courses/${courseId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editCourseForm.title.trim(),
          subtitle: editCourseForm.subtitle.trim() || undefined,
          className: editCourseForm.className.trim() || null,
          batchName: editCourseForm.batchName.trim() || null,
          priceCents,
          categoryId: editCourseForm.categoryId || undefined,
          instructorName: editCourseForm.instructorName.trim() || undefined,
          instructorTitle: editCourseForm.instructorTitle.trim() || undefined,
          level: editCourseForm.level,
          isPremium: priceCents > 0 ? true : editCourseForm.isPremium,
          isFeatured: editCourseForm.isFeatured,
          isPublished: editCourseForm.isPublished,
          description: editCourseForm.description.trim() || undefined,
          thumbnailUrl: thumb || undefined,
          coverUrl: cover || undefined,
        }),
      });
      setEditingCourseId(null);
      setFeedback('Course updated.');
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to update course');
    }
  };

  const handleDeleteCourse = async (c: AdminCourse) => {
    if (!window.confirm(`Delete course "${c.title}" and all its chapters, lessons, and uploaded videos?`)) return;
    try {
      await apiFetch(`/admin/courses/${c.id}`, { method: 'DELETE' });
      if (expandedCourseId === c.id) setExpandedCourseId(null);
      setFeedback(`Course "${c.title}" deleted.`);
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to delete course');
    }
  };

  const handleSaveSubjectRename = async (subjectId: string) => {
    const clean = editSubjectName.trim();
    if (!clean) return;
    await apiFetch(`/admin/subjects/${subjectId}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: clean }),
    });
    setEditingSubjectId(null);
    setEditSubjectName('');
    setFeedback(`Subject renamed to "${clean}".`);
    await loadAdminData();
  };

  const handleMoveSubject = async (course: AdminCourse, idx: number, dir: -1 | 1) => {
    const subs = [...(course.subjects || [])];
    const target = idx + dir;
    if (target < 0 || target >= subs.length) return;
    [subs[idx], subs[target]] = [subs[target], subs[idx]];
    await apiFetch(`/admin/courses/${course.id}/subjects/reorder`, {
      method: 'POST',
      body: JSON.stringify({ orderedIds: subs.map((s) => s.id) }),
    });
    setFeedback('Subject order updated.');
    await loadAdminData();
  };

  const handleDeleteSubject = async (sub: AdminSubject) => {
    if (!window.confirm(`Delete subject "${sub.name}"?`)) return;
    await apiFetch(`/admin/subjects/${sub.id}`, { method: 'DELETE' });
    setFeedback(`Subject "${sub.name}" deleted.`);
    await loadAdminData();
  };

  const handleSaveChapterRename = async (chapterId: string) => {
    const clean = editChapterTitle.trim();
    if (!clean) return;
    await apiFetch(`/admin/chapters/${chapterId}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: clean }),
    });
    setEditingChapterId(null);
    setEditChapterTitle('');
    setFeedback(`Chapter renamed to "${clean}".`);
    await loadAdminData();
  };

  const handleMoveChapter = async (courseId: string, chapters: AdminChapter[], idx: number, dir: -1 | 1) => {
    const list = [...chapters];
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    [list[idx], list[target]] = [list[target], list[idx]];
    await apiFetch(`/admin/courses/${courseId}/chapters/reorder`, {
      method: 'POST',
      body: JSON.stringify({ orderedIds: list.map((ch) => ch.id) }),
    });
    setFeedback('Chapter order updated.');
    await loadAdminData();
  };

  const handleDeleteChapter = async (ch: AdminChapter) => {
    if (!window.confirm(`Delete chapter "${ch.title}" and all ${ch.lessons.length} lesson(s) inside it?`)) return;
    await apiFetch(`/admin/chapters/${ch.id}`, { method: 'DELETE' });
    setFeedback(`Chapter "${ch.title}" deleted.`);
    await loadAdminData();
  };

  const startEditLesson = (l: AdminLesson) => {
    setEditingLessonId(l.id);
    setEditLessonForm({
      title: l.title,
      topic: l.topic || '',
      lectureNumber: l.lectureNumber || 1,
      durationSec: l.durationSec || 0,
      description: l.description || '',
      isDemo: l.isDemo,
    });
  };

  const handleSaveLessonEdit = async (lessonId: string) => {
    try {
      await apiFetch(`/admin/lessons/${lessonId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editLessonForm.title.trim(),
          topic: editLessonForm.topic.trim() || null,
          lectureNumber: Math.max(1, Number(editLessonForm.lectureNumber) || 1),
          durationSec: Math.max(0, Number(editLessonForm.durationSec) || 0),
          description: editLessonForm.description.trim() || null,
          isDemo: editLessonForm.isDemo,
        }),
      });
      setEditingLessonId(null);
      setFeedback('Lecture updated.');
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to update lecture');
    }
  };

  const handleMoveLesson = async (chapterId: string, lessons: AdminLesson[], idx: number, dir: -1 | 1) => {
    const list = [...lessons];
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    [list[idx], list[target]] = [list[target], list[idx]];
    await apiFetch(`/admin/chapters/${chapterId}/lessons/reorder`, {
      method: 'POST',
      body: JSON.stringify({ orderedIds: list.map((l) => l.id) }),
    });
    setFeedback('Lecture order updated.');
    await loadAdminData();
  };

  const handleRemoveLessonVideo = async (l: AdminLesson) => {
    if (!window.confirm(`Remove uploaded video from "${l.title}"? The lecture entry will stay.`)) return;
    try {
      await apiFetch(`/admin/lessons/${l.id}/video`, { method: 'DELETE' });
      setFeedback(`Video removed from "${l.title}" and storage freed.`);
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to remove video');
    }
  };

  const handleDeleteLesson = async (l: AdminLesson) => {
    if (!window.confirm(`Delete lecture "${l.title}" and its uploaded video permanently?`)) return;
    try {
      await apiFetch(`/admin/lessons/${l.id}`, { method: 'DELETE' });
      setFeedback(`Lecture "${l.title}" deleted.`);
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to delete lecture');
    }
  };

  const handleDeleteSubjectExam = async (examId: string, title: string) => {
    if (!window.confirm(`Delete exam "${title}"?`)) return;
    await apiFetch(`/admin/exams/${examId}`, { method: 'DELETE' });
    setFeedback(`Exam "${title}" deleted.`);
    await loadAdminData();
  };

  const handlePickUploadFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const arr = Array.from(files);
    const first = arr[0];
    setUploadFile(first);
    setUploadQueue(arr.slice(1));
    setUploadStatus('idle');
    setUploadProgress(0);
    setUploadLoadedBytes(0);
    setUploadSpeedMbps(0);
    setUploadEtaSec(null);
    setUploadError('');

    const cleanTitle = first.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    if (!videoTitle.trim() && cleanTitle) {
      setVideoTitle(cleanTitle);
    }
    const dur = await detectVideoDurationSec(first);
    if (dur > 0) setVideoDurationSec(dur);
  };

  const handleCancelUpload = () => {
    uploadAbortRef.current.aborted = true;
    for (const xhr of uploadAbortRef.current.xhrs) {
      try {
        xhr.abort();
      } catch {
        // ignore
      }
    }
    uploadAbortRef.current.xhrs = [];
    setUploadStatus('idle');
    setUploadStageText('Upload cancelled.');
    setUploadProgress(0);
    setUploadSpeedMbps(0);
    setUploadEtaSec(null);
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
    setFeedback(`Prepared v${nextName} (Build ${nextCode}). Update your release notes and click Publish.`);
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
      setFeedback('App release and changelog published.');
      await loadAdminData();
    } catch (err: any) {
      setFeedback(err?.message || 'Failed to update app release settings.');
    } finally {
      setSavingRelease(false);
    }
  };

  const uploadSingleFileToR2 = async (
    file: File,
    courseId: string,
    onProgress: (loaded: number, total: number, stage: string) => void
  ): Promise<{ objectKey: string; provider: 'R2' | 'LOCAL' }> => {
    const MULTIPART_THRESHOLD = 20 * 1024 * 1024;
    const CHUNK_SIZE = 8 * 1024 * 1024;
    const CONCURRENCY = 3;

    const putChunkWithRetry = async (
      url: string,
      blob: Blob,
      contentType: string,
      isLocal: boolean,
      onChunkProgress: (loaded: number) => void
    ): Promise<string> => {
      let lastErr: Error | null = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        if (uploadAbortRef.current.aborted) throw new Error('Upload cancelled by user');
        try {
          const etag = await new Promise<string>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            uploadAbortRef.current.xhrs.push(xhr);
            xhr.open('PUT', url, true);
            if (contentType) xhr.setRequestHeader('Content-Type', contentType);
            if (isLocal) {
              const token = localStorage.getItem('learnix_access_token');
              if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
            }
            xhr.upload.onprogress = (ev) => {
              if (ev.lengthComputable) onChunkProgress(ev.loaded);
            };
            xhr.onload = () => {
              if (xhr.status >= 200 && xhr.status < 300) {
                resolve(xhr.getResponseHeader('ETag') || `"part-${Date.now()}"`);
              } else {
                reject(new Error(`Upload rejected (${xhr.status})`));
              }
            };
            xhr.onerror = () => reject(new Error('Network error during upload'));
            xhr.onabort = () => reject(new Error('Upload cancelled by user'));
            xhr.send(blob);
          });
          return etag;
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error('Part upload failed');
          if (uploadAbortRef.current.aborted) throw lastErr;
          if (attempt < 3) await new Promise((r) => setTimeout(r, 800 * attempt));
        }
      }
      throw lastErr || new Error('Upload failed after retries');
    };

    if (file.size > MULTIPART_THRESHOLD && analytics?.storageMode === 'CLOUDFLARE_R2') {
      onProgress(0, file.size, 'Preparing upload...');
      const init = await apiFetch<{ objectKey: string; uploadId: string }>('/admin/uploads/multipart/init', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          contentType: file.type || 'video/mp4',
          courseId,
          fileSizeBytes: file.size,
        }),
      });

      const totalParts = Math.ceil(file.size / CHUNK_SIZE);
      const partLoaded = new Array<number>(totalParts).fill(0);
      const completedParts: Array<{ ETag: string; PartNumber: number }> = [];
      let nextIdx = 0;

      const worker = async () => {
        while (nextIdx < totalParts) {
          if (uploadAbortRef.current.aborted) throw new Error('Upload cancelled by user');
          const idx = nextIdx++;
          const partNumber = idx + 1;
          const start = idx * CHUNK_SIZE;
          const end = Math.min(file.size, start + CHUNK_SIZE);
          const chunk = file.slice(start, end);

          const { url } = await apiFetch<{ url: string }>('/admin/uploads/multipart/part-url', {
            method: 'POST',
            body: JSON.stringify({
              objectKey: init.objectKey,
              uploadId: init.uploadId,
              partNumber,
            }),
          });

          const etag = await putChunkWithRetry(url, chunk, '', false, (loaded) => {
            partLoaded[idx] = loaded;
            const totalLoaded = partLoaded.reduce((a, b) => a + b, 0);
            onProgress(totalLoaded, file.size, `Uploading part ${partNumber} of ${totalParts}...`);
          });
          partLoaded[idx] = chunk.size;
          completedParts.push({ ETag: etag, PartNumber: partNumber });
          onProgress(
            partLoaded.reduce((a, b) => a + b, 0),
            file.size,
            `Uploaded ${completedParts.length} of ${totalParts} parts...`
          );
        }
      };

      try {
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, totalParts) }, () => worker()));
        completedParts.sort((a, b) => a.PartNumber - b.PartNumber);
        onProgress(file.size, file.size, 'Finalizing video...');
        await apiFetch('/admin/uploads/multipart/complete', {
          method: 'POST',
          body: JSON.stringify({
            objectKey: init.objectKey,
            uploadId: init.uploadId,
            parts: completedParts,
          }),
        });
        return { objectKey: init.objectKey, provider: 'R2' };
      } catch (err) {
        apiFetch('/admin/uploads/multipart/abort', {
          method: 'POST',
          body: JSON.stringify({ objectKey: init.objectKey, uploadId: init.uploadId }),
        }).catch(() => {});
        throw err;
      }
    }

    onProgress(0, file.size, 'Preparing upload...');
    const presigned = await apiFetch<{
      provider: 'R2' | 'LOCAL';
      uploadUrl: string;
      objectKey: string;
    }>('/admin/uploads/presign', {
      method: 'POST',
      body: JSON.stringify({
        fileName: file.name,
        contentType: file.type || 'video/mp4',
        assetType: 'video',
        courseId,
        fileSizeBytes: file.size,
      }),
    });

    const targetUrl =
      presigned.provider === 'R2' ? presigned.uploadUrl : resolveApiUrl(presigned.uploadUrl);

    await putChunkWithRetry(
      targetUrl,
      file,
      file.type || 'video/mp4',
      presigned.provider === 'LOCAL',
      (loaded) => onProgress(loaded, file.size, 'Uploading video...')
    );

    return { objectKey: presigned.objectKey, provider: presigned.provider };
  };

  const handleR2Upload = async () => {
    if (!uploadFile || !selectedCourseId) return;
    if (!videoTitle.trim()) {
      setUploadStatus('error');
      setUploadError('Please enter a Video Title.');
      return;
    }
    if (!replaceLessonId && !selectedSubjectId && !newUploadSubjectName.trim()) {
      setUploadStatus('error');
      setUploadError('Please select a Subject or enter a new Subject name.');
      return;
    }
    if (!replaceLessonId && !selectedChapterId && !newUploadChapterTitle.trim()) {
      setUploadStatus('error');
      setUploadError('Please select a Chapter or enter a new Chapter title.');
      return;
    }

    const filesToUpload = [uploadFile, ...uploadQueue];
    const totalBatchBytes = filesToUpload.reduce((sum, f) => sum + f.size, 0);
    if (storageUsage && totalBatchBytes > (storageUsage.maxSingleFileRemainingBytes ?? storageUsage.remainingBytes)) {
      setUploadStatus('error');
      setUploadError(
        `Selected file(s) (${(totalBatchBytes / (1024 * 1024 * 1024)).toFixed(2)} GB) exceed available storage (${storageUsage.remainingGb.toFixed(2)} GB remaining).`
      );
      return;
    }

    uploadAbortRef.current = { aborted: false, xhrs: [] };
    setUploadStatus('uploading');
    setUploadProgress(0);
    setUploadLoadedBytes(0);
    setUploadSpeedMbps(0);
    setUploadEtaSec(null);
    setUploadError('');

    let currentLecNum = Number(videoLectureNumber) || 1;
    let resolvedSubjectId = selectedSubjectId && selectedSubjectId !== '__new__' ? selectedSubjectId : null;
    let resolvedChapterId = selectedChapterId && selectedChapterId !== '__new__' ? selectedChapterId : null;
    let publishedCount = 0;

    try {
      for (let i = 0; i < filesToUpload.length; i++) {
        const f = filesToUpload[i];
        const startedAt = performance.now();
        const isFirst = i === 0;
        const itemTitle = isFirst
          ? videoTitle.trim()
          : f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || `Lecture ${currentLecNum}`;
        const itemDuration = isFirst && videoDurationSec > 0 ? videoDurationSec : await detectVideoDurationSec(f);

        const { objectKey } = await uploadSingleFileToR2(
          f,
          selectedCourseId,
          (loaded, total, stage) => {
            const pct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
            const elapsedSec = Math.max(0.2, (performance.now() - startedAt) / 1000);
            const bytesPerSec = loaded / elapsedSec;
            const mbps = bytesPerSec / (1024 * 1024);
            const remaining = bytesPerSec > 0 ? Math.max(0, Math.round((total - loaded) / bytesPerSec)) : null;
            setUploadProgress(pct);
            setUploadLoadedBytes(loaded);
            setUploadSpeedMbps(Number(mbps.toFixed(2)));
            setUploadEtaSec(remaining);
            setUploadStageText(
              filesToUpload.length > 1 ? `[${i + 1}/${filesToUpload.length}] ${stage}` : stage
            );
          }
        );

        setUploadStageText('Saving lecture details...');
        const pubRes = await apiFetch<{ subjectId?: string; chapterId?: string }>('/admin/videos/publish', {
          method: 'POST',
          body: JSON.stringify({
            courseId: selectedCourseId,
            subjectId: resolvedSubjectId,
            newSubjectName: !resolvedSubjectId ? newUploadSubjectName.trim() : undefined,
            chapterId: resolvedChapterId,
            newChapterTitle: !resolvedChapterId ? newUploadChapterTitle.trim() : undefined,
            lessonId: isFirst ? replaceLessonId : null,
            title: itemTitle,
            description: isFirst ? videoDescription.trim() || undefined : undefined,
            topic: videoTopic.trim() || undefined,
            lectureNumber: currentLecNum,
            thumbnailUrl: isFirst ? videoThumbnailUrl.trim() || null : null,
            durationSec: itemDuration,
            isDemo: videoIsDemo,
            objectKey,
            mimeType: f.type || 'video/mp4',
            fileSizeBytes: f.size,
          }),
        });

        if (!resolvedSubjectId && pubRes.subjectId) {
          resolvedSubjectId = pubRes.subjectId;
          setSelectedSubjectId(pubRes.subjectId);
        }
        if (!resolvedChapterId && pubRes.chapterId) {
          resolvedChapterId = pubRes.chapterId;
          setSelectedChapterId(pubRes.chapterId);
        }

        publishedCount += 1;
        currentLecNum += 1;
        if (publishedCount === filesToUpload.length) {
          setFeedback(
            replaceLessonId
              ? `Replaced video for "${itemTitle}".`
              : publishedCount > 1
                ? `Uploaded and published ${publishedCount} lectures.`
                : `Uploaded and published Lecture #${currentLecNum - 1} "${itemTitle}".`
          );
        }
      }

      setUploadStatus('done');
      setUploadStageText('Complete!');
      setReplaceLessonId(null);
      setVideoTitle('');
      setVideoDescription('');
      setVideoTopic('');
      setVideoDurationSec(0);
      setVideoLectureNumber(currentLecNum);
      setUploadFile(null);
      setUploadQueue([]);
      await loadAdminData();
    } catch (err) {
      if (uploadAbortRef.current.aborted) {
        setUploadStatus('idle');
      } else {
        setUploadStatus('error');
        setUploadError(err instanceof Error ? err.message : 'Upload failed');
      }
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
    await apiFetch(`/admin/exams/${res.exam.id}/questions`, {
      method: 'POST',
      body: JSON.stringify({
        prompt: `${newExam.title} — নিচের কোনটি ভেক্টর রাশি?`,
        options: [
          { id: 'a', text: 'সরণ' },
          { id: 'b', text: 'দ্রুতি' },
          { id: 'c', text: 'ভর' },
          { id: 'd', text: 'সময়' },
        ],
        correctOption: 'a',
        explanation: 'সরণের মান ও দিক উভয়ই থাকায় এটি একটি ভেক্টর রাশি।',
        marks: 4,
        topic: newExam.subject,
        difficulty: 'Medium',
      }),
    });
    setNewExam({
      title: '',
      description: '',
      examType: 'CHAPTER',
      subject: 'Physics',
      className: 'Class 10',
      groupName: 'Science',
      batchName: 'SSC 27',
      chapterName: 'Chapter 1',
      questionFormat: 'MCQ',
      sourceTag: 'BOARD',
      isLive: false,
      durationMinutes: 20,
      negativeMarking: 0.25,
    });
    setFeedback('Exam created and published.');
    await loadAdminData();
  };

  const handleResetDeviceLock = async (student: AdminStudent) => {
    try {
      const res = await apiFetch<{ message: string }>(`/admin/students/${student.id}/reset-device`, {
        method: 'POST',
      });
      setFeedback(res.message || 'Student session reset.');
      await loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to reset session');
    }
  };

  const filteredCourses = useMemo(() => {
    const q = courseQuery.trim().toLowerCase();
    return courses.filter((c) => {
      if (courseStatusFilter === 'published' && !c.isPublished) return false;
      if (courseStatusFilter === 'draft' && c.isPublished) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        (c.className || '').toLowerCase().includes(q) ||
        (c.batchName || '').toLowerCase().includes(q) ||
        (c.category?.name || '').toLowerCase().includes(q)
      );
    });
  }, [courses, courseQuery, courseStatusFilter]);

  const filteredStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.role.toLowerCase().includes(q)
    );
  }, [students, studentQuery]);

  // Cohesive Dark & Light Theme Tokens
  const pageBg = isDark ? 'bg-[#070B14] text-slate-100' : 'bg-[#F6F8FC] text-slate-900';
  const cardSurface = isDark
    ? 'bg-[#0D1322] border-white/[0.08] shadow-[0_12px_36px_rgba(0,0,0,0.4)]'
    : 'bg-white border-slate-200/90 shadow-[0_1px_3px_rgba(15,23,42,0.03),0_8px_24px_rgba(15,23,42,0.04)]';
  const subtleSurface = isDark
    ? 'bg-[#080D19] border-white/[0.07]'
    : 'bg-slate-50/90 border-slate-200/80';
  const nestedSurface = isDark
    ? 'bg-[#10182B] border-white/[0.08]'
    : 'bg-white border-slate-200/85';
  const inputClass = isDark
    ? 'bg-[#080D19] border-white/[0.1] text-slate-100 placeholder-slate-500 focus:border-[#1570EF]'
    : 'bg-slate-50/75 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#1570EF]';
  const headingText = isDark ? 'text-slate-100' : 'text-slate-900';
  const bodyText = isDark ? 'text-slate-300' : 'text-slate-600';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const labelText = isDark ? 'text-slate-300' : 'text-slate-700';
  const secondaryBtn = isDark
    ? 'border-white/[0.1] bg-[#131C31] text-slate-200 hover:bg-[#19243E]'
    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
  const dividerBorder = isDark ? 'border-white/[0.07]' : 'border-slate-200/80';

  if (!analytics) {
    return (
      <div
        style={{ colorScheme: isDark ? 'dark' : 'light' }}
        className={`min-h-[calc(100vh-4rem)] transition-colors ${pageBg}`}
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          <div
            className={`h-24 rounded-2xl border animate-pulse ${
              isDark ? 'bg-[#0D1322] border-white/[0.07]' : 'bg-white border-slate-200/80'
            }`}
          />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((k) => (
              <div
                key={k}
                className={`h-28 rounded-2xl border animate-pulse ${
                  isDark ? 'bg-[#0D1322] border-white/[0.07]' : 'bg-white border-slate-200/80'
                }`}
              />
            ))}
          </div>
          <div
            className={`h-96 rounded-2xl border animate-pulse ${
              isDark ? 'bg-[#0D1322] border-white/[0.07]' : 'bg-white border-slate-200/80'
            }`}
          />
        </div>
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

  const allSelectedFiles = uploadFile ? [uploadFile, ...uploadQueue] : [];
  const exceedsQuota = Boolean(
    storageUsage &&
      uploadFile &&
      allSelectedFiles.reduce((s, f) => s + f.size, 0) >
        (storageUsage.maxSingleFileRemainingBytes ?? storageUsage.remainingBytes)
  );

  const navItems: Array<{
    id: AdminTabId;
    label: string;
    icon: React.FC<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'analytics', label: 'Overview', icon: LayoutDashboard },
    { id: 'courses', label: 'Courses', icon: BookOpen, count: courses.length },
    { id: 'r2-upload', label: 'Video Upload', icon: UploadCloud },
    { id: 'exams', label: 'Exams', icon: ClipboardList, count: analytics.metrics.totalExams },
    { id: 'coupons', label: 'Coupons', icon: Tag, count: coupons.length },
    { id: 'students', label: 'Students', icon: Users, count: students.length },
    { id: 'app-updates', label: 'App & Links', icon: Smartphone },
  ];

  return (
    <div
      style={{ colorScheme: isDark ? 'dark' : 'light' }}
      className={`min-h-[calc(100vh-4rem)] transition-colors ${pageBg}`}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 space-y-6">
        {/* Top Admin Header */}
        <div
          className={`rounded-2xl border px-5 py-4 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${cardSurface}`}
        >
          <div className="flex items-center gap-3.5">
            <div
              style={{ color: '#FFFFFF' }}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1570EF] to-indigo-600 shadow-sm"
            >
              <LayoutDashboard className="h-5 w-5" />
            </div>
            <div>
              <h1 className={`font-display text-xl sm:text-2xl font-extrabold tracking-tight ${headingText}`}>
                Admin Panel
              </h1>
              <p className={`text-xs sm:text-[13px] mt-0.5 ${mutedText}`}>
                Manage courses, lectures, exams, coupons, students, and app updates.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => loadAdminData(true)}
              disabled={isRefreshing}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${secondaryBtn}`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('courses');
                setShowCreateCourse(true);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${secondaryBtn}`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Course</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('r2-upload')}
              style={{ color: '#FFFFFF' }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1570EF] hover:bg-[#175CD3] px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors cursor-pointer"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>Upload Video</span>
            </button>
          </div>
        </div>

        {/* Mobile & Tablet Horizontal Navigation Pill Bar */}
        <div className="lg:hidden">
          <div
            className={`no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-2xl border p-1.5 ${cardSurface}`}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  style={active ? { color: '#FFFFFF' } : undefined}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#1570EF] text-white shadow-sm'
                      : isDark
                        ? 'text-slate-300 hover:bg-white/[0.05]'
                        : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                  {typeof item.count === 'number' && (
                    <span
                      style={active ? { color: '#FFFFFF' } : undefined}
                      className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        active
                          ? 'bg-white/20'
                          : isDark
                            ? 'bg-white/[0.08] text-slate-300'
                            : 'bg-slate-200/80 text-slate-700'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Feedback Toast Banner */}
        <AnimatePresence>
          {feedback && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              className={`rounded-2xl border px-4 py-3 text-xs sm:text-sm flex items-center justify-between gap-3 ${
                isDark
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`}
                />
                <span className="font-medium">{feedback}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedback('')}
                className={`rounded-lg p-1 transition-colors cursor-pointer ${
                  isDark ? 'hover:bg-white/10 text-emerald-300' : 'hover:bg-emerald-100 text-emerald-700'
                }`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Workspace: Desktop Sticky Left Sidebar + Right Content Area */}
        <div className="lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-6 items-start">
          {/* Desktop Sidebar Navigation */}
          <aside className={`hidden lg:block sticky top-20 rounded-2xl border p-3 space-y-4 ${cardSurface}`}>
            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    style={active ? { color: '#FFFFFF' } : undefined}
                    className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 text-[13px] font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-[#1570EF] text-white shadow-sm'
                        : isDark
                          ? 'text-slate-300 hover:bg-white/[0.05] hover:text-slate-100'
                          : 'text-slate-600 hover:bg-slate-100/90 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {typeof item.count === 'number' && (
                      <span
                        style={active ? { color: '#FFFFFF' } : undefined}
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          active
                            ? 'bg-white/20'
                            : isDark
                              ? 'bg-white/[0.07] text-slate-300'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className={`rounded-xl border p-3.5 space-y-2.5 ${subtleSurface}`}>
              <div className={`text-[11px] font-bold uppercase tracking-wider ${mutedText}`}>
                Quick Summary
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className={mutedText}>Revenue</span>
                  <span className={`font-bold ${headingText}`}>
                    {formatPrice(analytics.metrics.totalRevenueCents)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className={mutedText}>Enrollments</span>
                  <span className={`font-bold ${headingText}`}>
                    {analytics.metrics.totalEnrollments}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className={mutedText}>App Build</span>
                  <span className={`font-bold ${headingText}`}>
                    v{appRelease.latestVersionName}
                  </span>
                </div>
              </div>
            </div>
          </aside>

          {/* Right Dynamic Tab Content */}
          <div className="min-w-0 space-y-6">
            {/* KPI Metric Cards Row */}
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
              {[
                {
                  label: 'Total Revenue',
                  val: formatPrice(analytics.metrics.totalRevenueCents),
                  sub: `${analytics.metrics.totalTransactions} transactions`,
                  icon: DollarSign,
                  targetTab: 'analytics' as AdminTabId,
                  iconBox: isDark
                    ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-400'
                    : 'bg-emerald-50 border-emerald-200/80 text-emerald-600',
                },
                {
                  label: 'Students',
                  val: analytics.metrics.totalStudents,
                  sub: 'Registered accounts',
                  icon: Users,
                  targetTab: 'students' as AdminTabId,
                  iconBox: isDark
                    ? 'bg-sky-500/12 border-sky-500/25 text-sky-400'
                    : 'bg-sky-50 border-sky-200/80 text-[#1570EF]',
                },
                {
                  label: 'Courses',
                  val: analytics.metrics.totalCourses,
                  sub: `${courses.filter((c) => c.isPublished).length} published`,
                  icon: BookOpen,
                  targetTab: 'courses' as AdminTabId,
                  iconBox: isDark
                    ? 'bg-indigo-500/12 border-indigo-500/25 text-indigo-400'
                    : 'bg-indigo-50 border-indigo-200/80 text-indigo-600',
                },
                {
                  label: 'Enrollments',
                  val: analytics.metrics.totalEnrollments,
                  sub: `${analytics.metrics.totalExams} exams live`,
                  icon: FileCheck2,
                  targetTab: 'exams' as AdminTabId,
                  iconBox: isDark
                    ? 'bg-amber-500/12 border-amber-500/25 text-amber-400'
                    : 'bg-amber-50 border-amber-200/80 text-amber-600',
                },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.label}
                    type="button"
                    onClick={() => setTab(m.targetTab)}
                    className={`text-left rounded-2xl border p-4 sm:p-5 transition-all hover:-translate-y-0.5 cursor-pointer ${cardSurface}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className={`text-xs font-semibold ${mutedText}`}>{m.label}</span>
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${m.iconBox}`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                    </div>
                    <div className={`font-display text-xl sm:text-2xl font-extrabold mt-2 ${headingText}`}>
                      {m.val}
                    </div>
                    <div className={`text-[11px] mt-1 truncate ${mutedText}`}>{m.sub}</div>
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={tab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
              >
                {/* TAB 1: OVERVIEW */}
                {tab === 'analytics' && (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                    {/* Recent Transactions */}
                    <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                              isDark
                                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                                : 'bg-emerald-50 border-emerald-200/80 text-emerald-600'
                            }`}
                          >
                            <CreditCard className="h-4 w-4" />
                          </div>
                          <div>
                            <h2 className={`font-display text-base font-bold ${headingText}`}>
                              Recent Transactions
                            </h2>
                            <p className={`text-xs ${mutedText}`}>Latest course enrollments and payments</p>
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${subtleSurface} ${mutedText}`}
                        >
                          {analytics.recentPayments.length}
                        </span>
                      </div>

                      {analytics.recentPayments.length === 0 ? (
                        <div
                          className={`rounded-xl border p-8 text-center text-xs ${subtleSurface} ${mutedText}`}
                        >
                          No paid transactions recorded yet.
                        </div>
                      ) : (
                        <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                          {analytics.recentPayments.map((p) => (
                            <div
                              key={p.id}
                              className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 text-xs ${subtleSurface}`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div
                                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold text-xs ${
                                    isDark
                                      ? 'bg-[#1570EF]/20 text-sky-300'
                                      : 'bg-sky-100 text-[#1570EF]'
                                  }`}
                                >
                                  {(p.user.fullName || p.user.email || 'S').charAt(0).toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                  <div className={`font-semibold truncate ${headingText}`}>
                                    {p.course.title}
                                  </div>
                                  <div className={`truncate mt-0.5 ${mutedText}`}>{p.user.email}</div>
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div
                                  className={`font-bold text-sm ${
                                    isDark ? 'text-emerald-400' : 'text-emerald-600'
                                  }`}
                                >
                                  {formatPrice(p.finalCents)}
                                </div>
                                {p.coupon ? (
                                  <span
                                    className={`inline-block mt-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                      isDark
                                        ? 'bg-indigo-500/15 text-indigo-300'
                                        : 'bg-indigo-50 text-indigo-700'
                                    }`}
                                  >
                                    {p.coupon.code}
                                  </span>
                                ) : (
                                  <div className={`text-[10px] mt-0.5 ${mutedText}`}>
                                    {new Date(p.createdAt).toLocaleDateString()}
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Recent Activity */}
                    <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                              isDark
                                ? 'bg-sky-500/10 border-sky-500/25 text-sky-400'
                                : 'bg-sky-50 border-sky-200/80 text-[#1570EF]'
                            }`}
                          >
                            <Activity className="h-4 w-4" />
                          </div>
                          <div>
                            <h2 className={`font-display text-base font-bold ${headingText}`}>
                              Recent Activity
                            </h2>
                            <p className={`text-xs ${mutedText}`}>Latest lecture playback requests</p>
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border ${subtleSurface} ${mutedText}`}
                        >
                          {analytics.recentAccessLogs.length}
                        </span>
                      </div>

                      {analytics.recentAccessLogs.length === 0 ? (
                        <div
                          className={`rounded-xl border p-8 text-center text-xs ${subtleSurface} ${mutedText}`}
                        >
                          No lecture playback activity yet.
                        </div>
                      ) : (
                        <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                          {analytics.recentAccessLogs.map((log) => (
                            <div
                              key={log.id}
                              className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 text-xs ${subtleSurface}`}
                            >
                              <div className="min-w-0">
                                <div className={`font-semibold truncate ${headingText}`}>
                                  {log.lesson.title}
                                </div>
                                <div className={`truncate mt-0.5 ${mutedText}`}>
                                  {log.user?.email || 'Guest'} ·{' '}
                                  {new Date(log.createdAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </div>
                              </div>
                              <span
                                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                  log.granted
                                    ? isDark
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : isDark
                                      ? 'bg-rose-500/15 text-rose-300'
                                      : 'bg-rose-50 text-rose-700 border border-rose-200'
                                }`}
                              >
                                {log.granted ? 'Allowed' : 'Restricted'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 2: COURSES */}
                {tab === 'courses' && (
                  <div className="space-y-5">
                    {/* Courses Toolbar: Search + Filter + Create Toggle */}
                    <div
                      className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardSurface}`}
                    >
                      <div className="flex flex-1 flex-col sm:flex-row sm:items-center gap-2.5">
                        <div className="relative flex-1 max-w-md">
                          <Search
                            className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 ${mutedText}`}
                          />
                          <input
                            value={courseQuery}
                            onChange={(e) => setCourseQuery(e.target.value)}
                            placeholder="Search courses by title, class, or batch..."
                            className={`w-full rounded-xl border py-2 pl-9 pr-3.5 text-xs sm:text-sm outline-none transition-colors ${inputClass}`}
                          />
                        </div>

                        <div
                          className={`inline-flex self-start sm:self-auto items-center rounded-xl border p-1 ${subtleSurface}`}
                        >
                          {(['all', 'published', 'draft'] as const).map((st) => {
                            const active = courseStatusFilter === st;
                            return (
                              <button
                                key={st}
                                type="button"
                                onClick={() => setCourseStatusFilter(st)}
                                style={active ? { color: '#FFFFFF' } : undefined}
                                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#1570EF] text-white'
                                    : isDark
                                      ? 'text-slate-400 hover:text-slate-200'
                                      : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {st}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowCreateCourse((prev) => !prev)}
                        style={{ color: '#FFFFFF' }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1570EF] hover:bg-[#175CD3] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors cursor-pointer"
                      >
                        {showCreateCourse ? (
                          <>
                            <ChevronUp className="h-4 w-4" />
                            <span>Hide Course Creator</span>
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" />
                            <span>Create New Course</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Collapsible Create Course Studio Card */}
                    <AnimatePresence initial={false}>
                      {showCreateCourse && (
                        <motion.form
                          initial={{ opacity: 0, y: -8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ duration: 0.18 }}
                          onSubmit={handleCreateCourse}
                          className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${cardSurface}`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <h2 className={`font-display text-base sm:text-lg font-bold ${headingText}`}>
                                Create New Course
                              </h2>
                              <p className={`text-xs mt-0.5 ${mutedText}`}>
                                Set up course details, academic target, thumbnail, and subjects.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowCreateCourse(false)}
                              className={`rounded-xl border p-2 transition-colors cursor-pointer ${secondaryBtn}`}
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                            <div className="lg:col-span-7 space-y-3.5">
                              <div>
                                <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                                  Course Title
                                </label>
                                <input
                                  required
                                  placeholder="e.g. ACS FRB 27 / SSC 2027 Full Course"
                                  value={newCourse.title}
                                  onChange={(e) => setNewCourse({ ...newCourse, title: e.target.value })}
                                  className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none transition-colors ${inputClass}`}
                                />
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                                    Class
                                  </label>
                                  <input
                                    required
                                    list="learnix-class-presets"
                                    placeholder="Class 10 / SSC / HSC"
                                    value={newCourse.className}
                                    onChange={(e) => setNewCourse({ ...newCourse, className: e.target.value })}
                                    className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none transition-colors ${inputClass}`}
                                  />
                                  <datalist id="learnix-class-presets">
                                    <option value="Class 6" />
                                    <option value="Class 7" />
                                    <option value="Class 8" />
                                    <option value="Class 9" />
                                    <option value="Class 10" />
                                    <option value="SSC" />
                                    <option value="HSC" />
                                    <option value="Admission" />
                                  </datalist>
                                </div>

                                <div>
                                  <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                                    Batch
                                  </label>
                                  <input
                                    required
                                    placeholder="e.g. SSC 2027 / FRB 27"
                                    value={newCourse.batchName}
                                    onChange={(e) => setNewCourse({ ...newCourse, batchName: e.target.value })}
                                    className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none transition-colors ${inputClass}`}
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                                    Price (৳ BDT)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    placeholder="0 for free"
                                    value={newCourse.priceDollars}
                                    onChange={(e) => setNewCourse({ ...newCourse, priceDollars: e.target.value })}
                                    className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none transition-colors ${inputClass}`}
                                  />
                                </div>

                                <div>
                                  <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                                    Category / Creator
                                  </label>
                                  <select
                                    value={newCourse.categoryId}
                                    onChange={(e) => setNewCourse({ ...newCourse, categoryId: e.target.value })}
                                    className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none transition-colors ${inputClass}`}
                                  >
                                    {categories.map((cat) => (
                                      <option key={cat.id} value={cat.id}>
                                        {cat.name}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>

                              <div>
                                <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                                  Description
                                </label>
                                <textarea
                                  required
                                  rows={3}
                                  placeholder="Course overview, syllabus highlights, and target students..."
                                  value={newCourse.description}
                                  onChange={(e) => setNewCourse({ ...newCourse, description: e.target.value })}
                                  className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none transition-colors ${inputClass}`}
                                />
                              </div>
                            </div>

                            <div className="lg:col-span-5 space-y-4">
                              {/* Thumbnail Upload & Preview */}
                              <div className={`rounded-xl border p-3.5 space-y-2.5 ${subtleSurface}`}>
                                <label className={`flex items-center gap-1.5 text-xs font-semibold ${labelText}`}>
                                  <ImageIcon className="h-3.5 w-3.5 text-[#1570EF]" />
                                  <span>Course Thumbnail</span>
                                </label>

                                <div className="flex items-center gap-2">
                                  <label
                                    className={`cursor-pointer shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${secondaryBtn}`}
                                  >
                                    {courseThumbUploading ? 'Uploading...' : 'Upload Image'}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={(e) => handleCourseThumbnailFile(e.target.files?.[0] || null)}
                                    />
                                  </label>
                                  <input
                                    placeholder="or paste image URL"
                                    value={newCourse.thumbnailUrl}
                                    onChange={(e) => setNewCourse({ ...newCourse, thumbnailUrl: e.target.value })}
                                    className={`flex-1 min-w-0 rounded-xl border px-3 py-2 text-xs outline-none transition-colors ${inputClass}`}
                                  />
                                </div>

                                {newCourse.thumbnailUrl && (
                                  <div className="overflow-hidden rounded-xl border border-black/10 aspect-video max-h-36 w-full">
                                    <img
                                      src={resolveApiUrl(newCourse.thumbnailUrl)}
                                      alt="Thumbnail preview"
                                      className="h-full w-full object-cover"
                                    />
                                  </div>
                                )}
                              </div>

                              {/* Subjects Builder */}
                              <div className={`rounded-xl border p-3.5 space-y-2.5 ${subtleSurface}`}>
                                <div className="flex items-center justify-between">
                                  <label className={`text-xs font-semibold ${labelText}`}>
                                    Subjects ({newCourse.subjects.length})
                                  </label>
                                  <span className={`text-[11px] ${mutedText}`}>Chapters, Notes &amp; Exams</span>
                                </div>

                                <div className="flex flex-wrap gap-1.5">
                                  {newCourse.subjects.map((sub) => (
                                    <span
                                      key={sub}
                                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                                        isDark
                                          ? 'border-sky-500/30 bg-sky-500/10 text-sky-200'
                                          : 'border-sky-200 bg-sky-50 text-[#1570EF]'
                                      }`}
                                    >
                                      <span>{sub}</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setNewCourse((p) => ({
                                            ...p,
                                            subjects: p.subjects.filter((item) => item !== sub),
                                          }))
                                        }
                                        className="opacity-70 hover:opacity-100 cursor-pointer"
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    </span>
                                  ))}
                                </div>

                                <div className="flex gap-2">
                                  <input
                                    placeholder="Add subject (e.g. জীববিজ্ঞান, English)"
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
                                    className={`flex-1 min-w-0 rounded-xl border px-3 py-2 text-xs outline-none transition-colors ${inputClass}`}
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
                                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${secondaryBtn}`}
                                  >
                                    Add
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className={`flex items-center justify-end gap-2.5 pt-3 border-t ${dividerBorder}`}>
                            <button
                              type="button"
                              onClick={() => setShowCreateCourse(false)}
                              className={`rounded-xl border px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${secondaryBtn}`}
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              style={{ color: '#FFFFFF' }}
                              className="rounded-xl bg-[#1570EF] hover:bg-[#175CD3] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition-colors cursor-pointer"
                            >
                              Create &amp; Publish Course
                            </button>
                          </div>
                        </motion.form>
                      )}
                    </AnimatePresence>

                    {/* Existing Courses List */}
                    {filteredCourses.length === 0 ? (
                      <div className={`rounded-2xl border p-10 text-center text-sm ${cardSurface} ${mutedText}`}>
                        No courses match your current search or filter.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {filteredCourses.map((c) => {
                          const isExpanded = expandedCourseId === c.id;
                          const subjects = c.subjects || [];
                          const activeSubId = activeSubjectByCourse[c.id] || subjects[0]?.id || '';
                          const activeSubject = subjects.find((s) => s.id === activeSubId) || null;
                          const activeSec = activeSectionByCourse[c.id] || 'class';

                          const courseStats = c.stats || {
                            totalSubjects: subjects.length,
                            totalChapters: c.chapters.length,
                            totalLessons: c.chapters.reduce((sum, ch) => sum + ch.lessons.length, 0),
                            uploadedVideos: c.chapters.reduce(
                              (sum, ch) => sum + ch.lessons.filter((l) => Boolean(l.videoAsset)).length,
                              0
                            ),
                            totalVideoBytes: 0,
                            totalNotes: subjects.reduce((sum, s) => sum + s.notes.length, 0),
                            totalExams: subjects.reduce((sum, s) => sum + s.exams.length, 0),
                          };
                          const isEditingThisCourse = editingCourseId === c.id;

                          return (
                            <div
                              key={c.id}
                              className={`rounded-2xl border p-4 sm:p-5 space-y-4 transition-colors ${cardSurface}`}
                            >
                              {/* Course Card Summary Row */}
                              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                                <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                                  {c.thumbnailUrl ? (
                                    <img
                                      src={resolveApiUrl(c.thumbnailUrl)}
                                      alt={c.title}
                                      className={`h-16 w-24 sm:h-18 sm:w-28 rounded-xl object-cover border shrink-0 ${dividerBorder}`}
                                    />
                                  ) : (
                                    <div
                                      className={`h-16 w-24 sm:h-18 sm:w-28 rounded-xl border flex items-center justify-center shrink-0 ${subtleSurface}`}
                                    >
                                      <BookOpen className={`h-5 w-5 ${mutedText}`} />
                                    </div>
                                  )}

                                  <div className="min-w-0 space-y-1.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <h3 className={`font-display text-base sm:text-lg font-bold truncate ${headingText}`}>
                                        {c.title}
                                      </h3>
                                      <span
                                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                          c.isPublished
                                            ? isDark
                                              ? 'bg-emerald-500/15 text-emerald-300'
                                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                            : isDark
                                              ? 'bg-slate-700/60 text-slate-300'
                                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                                        }`}
                                      >
                                        {c.isPublished ? 'Published' : 'Draft'}
                                      </span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {c.className && (
                                        <span
                                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                            isDark
                                              ? 'bg-sky-500/12 text-sky-300'
                                              : 'bg-sky-50 text-[#1570EF] border border-sky-200/70'
                                          }`}
                                        >
                                          {c.className}
                                        </span>
                                      )}
                                      {c.batchName && (
                                        <span
                                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                            isDark
                                              ? 'bg-indigo-500/12 text-indigo-300'
                                              : 'bg-indigo-50 text-indigo-700 border border-indigo-200/70'
                                          }`}
                                        >
                                          {c.batchName}
                                        </span>
                                      )}
                                      <span
                                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                          isDark
                                            ? 'bg-emerald-500/12 text-emerald-300'
                                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                                        }`}
                                      >
                                        {courseStats.uploadedVideos}/{courseStats.totalLessons} Videos
                                        {courseStats.totalVideoBytes > 0
                                          ? ` · ${formatBytesShort(courseStats.totalVideoBytes)}`
                                          : ''}
                                      </span>
                                    </div>

                                    <div className={`text-xs ${mutedText}`}>
                                      <span className={`font-semibold ${headingText}`}>
                                        {formatPrice(c.priceCents)}
                                      </span>{' '}
                                      · {c.category?.name || 'General'} · {courseStats.totalSubjects} subjects ·{' '}
                                      {courseStats.totalChapters} chapters · {c._count.enrollments} enrolled
                                    </div>
                                  </div>
                                </div>

                                {/* Action Buttons */}
                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedCourseId(isExpanded ? null : c.id)}
                                    style={isExpanded ? { color: '#FFFFFF' } : undefined}
                                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                                      isExpanded
                                        ? 'bg-[#1570EF] text-white'
                                        : `border ${secondaryBtn}`
                                    }`}
                                  >
                                    <span>Curriculum</span>
                                    {isExpanded ? (
                                      <ChevronUp className="h-3.5 w-3.5" />
                                    ) : (
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      isEditingThisCourse ? setEditingCourseId(null) : startEditCourse(c)
                                    }
                                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${secondaryBtn}`}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                    <span>Edit</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => togglePublishCourse(c)}
                                    title={c.isPublished ? 'Unpublish Course' : 'Publish Course'}
                                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${secondaryBtn}`}
                                  >
                                    {c.isPublished ? (
                                      <EyeOff className="h-3.5 w-3.5" />
                                    ) : (
                                      <Eye className="h-3.5 w-3.5" />
                                    )}
                                    <span className="hidden sm:inline">
                                      {c.isPublished ? 'Hide' : 'Publish'}
                                    </span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCourse(c)}
                                    title="Delete Course"
                                    className={`inline-flex items-center justify-center rounded-xl border p-2 transition-colors cursor-pointer ${
                                      isDark
                                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                                        : 'border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100'
                                    }`}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Inline Edit Course Drawer */}
                              {isEditingThisCourse && (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    handleSaveCourseEdit(c.id);
                                  }}
                                  className={`rounded-xl border p-4 sm:p-5 space-y-4 ${subtleSurface}`}
                                >
                                  <div className="flex items-center justify-between">
                                    <h4 className={`text-sm font-bold ${headingText}`}>Edit Course Details</h4>
                                    <button
                                      type="button"
                                      onClick={() => setEditingCourseId(null)}
                                      className={`rounded-lg p-1 cursor-pointer ${
                                        isDark
                                          ? 'text-slate-400 hover:text-slate-100'
                                          : 'text-slate-500 hover:text-slate-900'
                                      }`}
                                    >
                                      <X className="h-4 w-4" />
                                    </button>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                    <div>
                                      <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                                        Course Title
                                      </label>
                                      <input
                                        required
                                        value={editCourseForm.title}
                                        onChange={(e) =>
                                          setEditCourseForm((p) => ({ ...p, title: e.target.value }))
                                        }
                                        className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                      />
                                    </div>

                                    <div>
                                      <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                                        Subtitle
                                      </label>
                                      <input
                                        value={editCourseForm.subtitle}
                                        onChange={(e) =>
                                          setEditCourseForm((p) => ({ ...p, subtitle: e.target.value }))
                                        }
                                        className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                      />
                                    </div>

                                    <div>
                                      <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                                        Price (৳ BDT)
                                      </label>
                                      <input
                                        type="number"
                                        min={0}
                                        value={editCourseForm.priceDollars}
                                        onChange={(e) =>
                                          setEditCourseForm((p) => ({ ...p, priceDollars: e.target.value }))
                                        }
                                        className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                      />
                                    </div>

                                    <div>
                                      <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                                        Category / Creator
                                      </label>
                                      <select
                                        value={editCourseForm.categoryId}
                                        onChange={(e) =>
                                          setEditCourseForm((p) => ({ ...p, categoryId: e.target.value }))
                                        }
                                        className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                      >
                                        {categories.map((cat) => (
                                          <option key={cat.id} value={cat.id}>
                                            {cat.name}
                                          </option>
                                        ))}
                                      </select>
                                    </div>

                                    <div>
                                      <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                                        Class
                                      </label>
                                      <input
                                        value={editCourseForm.className}
                                        onChange={(e) =>
                                          setEditCourseForm((p) => ({ ...p, className: e.target.value }))
                                        }
                                        className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                      />
                                    </div>

                                    <div>
                                      <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                                        Batch
                                      </label>
                                      <input
                                        value={editCourseForm.batchName}
                                        onChange={(e) =>
                                          setEditCourseForm((p) => ({ ...p, batchName: e.target.value }))
                                        }
                                        className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                      />
                                    </div>

                                    <div>
                                      <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                                        Instructor Name
                                      </label>
                                      <input
                                        value={editCourseForm.instructorName}
                                        onChange={(e) =>
                                          setEditCourseForm((p) => ({ ...p, instructorName: e.target.value }))
                                        }
                                        className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                      />
                                    </div>

                                    <div>
                                      <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                                        Instructor Title
                                      </label>
                                      <input
                                        value={editCourseForm.instructorTitle}
                                        onChange={(e) =>
                                          setEditCourseForm((p) => ({ ...p, instructorTitle: e.target.value }))
                                        }
                                        className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                      />
                                    </div>

                                    <div>
                                      <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                                        Level
                                      </label>
                                      <select
                                        value={editCourseForm.level}
                                        onChange={(e) =>
                                          setEditCourseForm((p) => ({
                                            ...p,
                                            level: e.target.value as 'Beginner' | 'Intermediate' | 'Advanced',
                                          }))
                                        }
                                        className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                      >
                                        <option value="Beginner">Beginner</option>
                                        <option value="Intermediate">Intermediate</option>
                                        <option value="Advanced">Advanced</option>
                                      </select>
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                    <div className="space-y-2">
                                      <label className={`flex items-center gap-1.5 text-[11px] font-semibold ${labelText}`}>
                                        <ImageIcon className="h-3.5 w-3.5 text-[#1570EF]" />
                                        <span>Course Thumbnail</span>
                                      </label>
                                      <div className="flex items-center gap-2">
                                        <label
                                          className={`cursor-pointer shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold ${secondaryBtn}`}
                                        >
                                          {editCourseThumbUploading ? 'Uploading...' : 'Upload'}
                                          <input
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={(e) =>
                                              handleEditCourseThumbnailFile(e.target.files?.[0] || null, c.id)
                                            }
                                          />
                                        </label>
                                        <input
                                          placeholder="Thumbnail URL"
                                          value={editCourseForm.thumbnailUrl}
                                          onChange={(e) =>
                                            setEditCourseForm((p) => ({ ...p, thumbnailUrl: e.target.value }))
                                          }
                                          className={`flex-1 min-w-0 rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                        />
                                      </div>
                                      {editCourseForm.thumbnailUrl && (
                                        <div className="overflow-hidden rounded-xl border border-black/10 h-24">
                                          <img
                                            src={resolveApiUrl(editCourseForm.thumbnailUrl)}
                                            alt="Thumbnail"
                                            className="h-full w-full object-cover"
                                          />
                                        </div>
                                      )}
                                    </div>

                                    <div className="space-y-2">
                                      <label className={`flex items-center gap-1.5 text-[11px] font-semibold ${labelText}`}>
                                        <ImageIcon className="h-3.5 w-3.5 text-indigo-500" />
                                        <span>Cover Banner</span>
                                      </label>
                                      <div className="flex items-center gap-2">
                                        <label
                                          className={`cursor-pointer shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold ${secondaryBtn}`}
                                        >
                                          {editCourseCoverUploading ? 'Uploading...' : 'Upload'}
                                          <input
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={(e) =>
                                              handleEditCourseCoverFile(e.target.files?.[0] || null, c.id)
                                            }
                                          />
                                        </label>
                                        <input
                                          placeholder="Cover Banner URL"
                                          value={editCourseForm.coverUrl}
                                          onChange={(e) =>
                                            setEditCourseForm((p) => ({ ...p, coverUrl: e.target.value }))
                                          }
                                          className={`flex-1 min-w-0 rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                        />
                                      </div>
                                      {editCourseForm.coverUrl && (
                                        <div className="overflow-hidden rounded-xl border border-black/10 h-24">
                                          <img
                                            src={resolveApiUrl(editCourseForm.coverUrl)}
                                            alt="Cover"
                                            className="h-full w-full object-cover"
                                          />
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div>
                                    <label className={`block text-[11px] font-semibold mb-1 ${labelText}`}>
                                      Description
                                    </label>
                                    <textarea
                                      rows={2}
                                      value={editCourseForm.description}
                                      onChange={(e) =>
                                        setEditCourseForm((p) => ({ ...p, description: e.target.value }))
                                      }
                                      className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                    />
                                  </div>

                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                                    <div className="flex flex-wrap items-center gap-4">
                                      <SwitchToggle
                                        isDark={isDark}
                                        accent="emerald"
                                        checked={editCourseForm.isPublished}
                                        onChange={(v) => setEditCourseForm((p) => ({ ...p, isPublished: v }))}
                                        label="Published"
                                      />
                                      <SwitchToggle
                                        isDark={isDark}
                                        checked={editCourseForm.isFeatured}
                                        onChange={(v) => setEditCourseForm((p) => ({ ...p, isFeatured: v }))}
                                        label="Featured Hero"
                                      />
                                      <SwitchToggle
                                        isDark={isDark}
                                        checked={editCourseForm.isPremium}
                                        onChange={(v) => setEditCourseForm((p) => ({ ...p, isPremium: v }))}
                                        label="Premium Badge"
                                      />
                                    </div>

                                    <div className="flex items-center gap-2 self-end sm:self-auto">
                                      <button
                                        type="button"
                                        onClick={() => setEditingCourseId(null)}
                                        className={`rounded-xl border px-3.5 py-2 text-xs font-semibold cursor-pointer ${secondaryBtn}`}
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="submit"
                                        disabled={editCourseThumbUploading || editCourseCoverUploading}
                                        style={{ color: '#FFFFFF' }}
                                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                                      >
                                        <Check className="h-3.5 w-3.5" />
                                        <span>Save Changes</span>
                                      </button>
                                    </div>
                                  </div>
                                </form>
                              )}

                              {/* Expanded Curriculum Manager (Subjects -> Chapters/Lectures, Notes, Exams) */}
                              {isExpanded && (
                                <div className={`pt-4 border-t space-y-4 ${dividerBorder}`}>
                                  {/* Subject Pills + Reorder + Add Subject */}
                                  <div className="flex flex-wrap items-center gap-2">
                                    {subjects.map((sub, subIdx) => {
                                      const isSubActive = activeSubId === sub.id;
                                      return (
                                        <div
                                          key={sub.id}
                                          style={isSubActive ? { color: '#FFFFFF' } : undefined}
                                          className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                                            isSubActive
                                              ? 'bg-[#1570EF] text-white shadow-sm'
                                              : `border ${secondaryBtn}`
                                          }`}
                                        >
                                          {editingSubjectId === sub.id ? (
                                            <span className="inline-flex items-center gap-1">
                                              <input
                                                value={editSubjectName}
                                                onChange={(e) => setEditSubjectName(e.target.value)}
                                                onKeyDown={(e) => {
                                                  if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    handleSaveSubjectRename(sub.id);
                                                  }
                                                }}
                                                className={`w-28 rounded-lg border px-2 py-0.5 text-xs outline-none ${inputClass}`}
                                              />
                                              <button
                                                type="button"
                                                onClick={() => handleSaveSubjectRename(sub.id)}
                                                className="p-0.5 cursor-pointer"
                                              >
                                                <Check className="h-3.5 w-3.5" />
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setEditingSubjectId(null)}
                                                className="p-0.5 cursor-pointer"
                                              >
                                                <X className="h-3.5 w-3.5" />
                                              </button>
                                            </span>
                                          ) : (
                                            <>
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setActiveSubjectByCourse((p) => ({ ...p, [c.id]: sub.id }))
                                                }
                                                className="pr-1 cursor-pointer"
                                              >
                                                {subIdx + 1}. {sub.name}
                                              </button>
                                              {isSubActive && (
                                                <span className="inline-flex items-center gap-0.5 border-l border-white/25 pl-1.5">
                                                  <button
                                                    type="button"
                                                    disabled={subIdx === 0}
                                                    onClick={() => handleMoveSubject(c, subIdx, -1)}
                                                    title="Move earlier"
                                                    className="p-0.5 opacity-85 hover:opacity-100 disabled:opacity-30 cursor-pointer"
                                                  >
                                                    <ArrowUp className="h-3 w-3" />
                                                  </button>
                                                  <button
                                                    type="button"
                                                    disabled={subIdx === subjects.length - 1}
                                                    onClick={() => handleMoveSubject(c, subIdx, 1)}
                                                    title="Move later"
                                                    className="p-0.5 opacity-85 hover:opacity-100 disabled:opacity-30 cursor-pointer"
                                                  >
                                                    <ArrowDown className="h-3 w-3" />
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      setEditingSubjectId(sub.id);
                                                      setEditSubjectName(sub.name);
                                                    }}
                                                    title="Rename Subject"
                                                    className="p-0.5 opacity-85 hover:opacity-100 cursor-pointer"
                                                  >
                                                    <Pencil className="h-3 w-3" />
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => handleDeleteSubject(sub)}
                                                    title="Delete Subject"
                                                    className="p-0.5 opacity-85 hover:opacity-100 cursor-pointer"
                                                  >
                                                    <Trash2 className="h-3 w-3" />
                                                  </button>
                                                </span>
                                              )}
                                            </>
                                          )}
                                        </div>
                                      );
                                    })}

                                    <div className="flex items-center gap-1.5">
                                      <input
                                        placeholder="+ New Subject"
                                        value={addSubjectName}
                                        onChange={(e) => setAddSubjectName(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            handleAddSubjectToCourse(c.id);
                                          }
                                        }}
                                        className={`w-36 rounded-xl border px-3 py-1.5 text-xs outline-none ${inputClass}`}
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleAddSubjectToCourse(c.id)}
                                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer ${secondaryBtn}`}
                                      >
                                        Add
                                      </button>
                                    </div>
                                  </div>

                                  {activeSubject ? (
                                    <div className={`rounded-2xl border p-4 space-y-4 ${subtleSurface}`}>
                                      {/* Sub-navigation: Lectures | Notes | Exams */}
                                      <div className={`flex flex-wrap items-center gap-1.5 border-b pb-3 ${dividerBorder}`}>
                                        {[
                                          {
                                            id: 'class',
                                            label: `Lectures (${activeSubject.chapters.length} chapters)`,
                                          },
                                          { id: 'note', label: `Notes (${activeSubject.notes.length})` },
                                          { id: 'exam', label: `Exams (${activeSubject.exams.length})` },
                                        ].map((sec) => {
                                          const isSecActive = activeSec === sec.id;
                                          return (
                                            <button
                                              key={sec.id}
                                              type="button"
                                              onClick={() =>
                                                setActiveSectionByCourse((p) => ({
                                                  ...p,
                                                  [c.id]: sec.id as 'class' | 'note' | 'exam',
                                                }))
                                              }
                                              style={isSecActive ? { color: '#FFFFFF' } : undefined}
                                              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                                                isSecActive
                                                  ? 'bg-indigo-600 text-white'
                                                  : isDark
                                                    ? 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05]'
                                                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                                              }`}
                                            >
                                              {sec.label}
                                            </button>
                                          );
                                        })}
                                      </div>

                                      {/* SECTION A: CHAPTERS & LECTURES */}
                                      {activeSec === 'class' && (
                                        <div className="space-y-3">
                                          <div className="flex flex-col sm:flex-row gap-2">
                                            <input
                                              placeholder={`Add chapter in ${activeSubject.name}...`}
                                              value={addChapterTitle}
                                              onChange={(e) => setAddChapterTitle(e.target.value)}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                  e.preventDefault();
                                                  handleAddChapterToSubject(c.id, activeSubject.id);
                                                }
                                              }}
                                              className={`flex-1 rounded-xl border px-3.5 py-2 text-xs outline-none ${inputClass}`}
                                            />
                                            <button
                                              type="button"
                                              onClick={() => handleAddChapterToSubject(c.id, activeSubject.id)}
                                              style={{ color: '#FFFFFF' }}
                                              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1570EF] hover:bg-[#175CD3] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                                            >
                                              <FolderPlus className="h-3.5 w-3.5" />
                                              <span>Add Chapter</span>
                                            </button>
                                          </div>

                                          {activeSubject.chapters.length === 0 ? (
                                            <p className={`text-xs py-3 ${mutedText}`}>
                                              No chapters yet. Add a chapter above or upload directly from the Video Upload tab.
                                            </p>
                                          ) : (
                                            activeSubject.chapters.map((ch, chIdx) => {
                                              const uploadedInCh = ch.lessons.filter((l) =>
                                                Boolean(l.videoAsset)
                                              ).length;
                                              return (
                                                <div
                                                  key={ch.id}
                                                  className={`rounded-xl border p-3.5 space-y-3 ${nestedSurface}`}
                                                >
                                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                                    {editingChapterId === ch.id ? (
                                                      <div className="flex items-center gap-1.5 flex-1 min-w-0">
                                                        <input
                                                          value={editChapterTitle}
                                                          onChange={(e) => setEditChapterTitle(e.target.value)}
                                                          onKeyDown={(e) => {
                                                            if (e.key === 'Enter') {
                                                              e.preventDefault();
                                                              handleSaveChapterRename(ch.id);
                                                            }
                                                          }}
                                                          className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inputClass}`}
                                                        />
                                                        <button
                                                          type="button"
                                                          onClick={() => handleSaveChapterRename(ch.id)}
                                                          style={{ color: '#FFFFFF' }}
                                                          className="rounded-lg bg-emerald-600 p-1.5 text-white cursor-pointer"
                                                        >
                                                          <Check className="h-3.5 w-3.5" />
                                                        </button>
                                                        <button
                                                          type="button"
                                                          onClick={() => setEditingChapterId(null)}
                                                          className={`rounded-lg border p-1.5 cursor-pointer ${secondaryBtn}`}
                                                        >
                                                          <X className="h-3.5 w-3.5" />
                                                        </button>
                                                      </div>
                                                    ) : (
                                                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                                                        <span
                                                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                                            isDark
                                                              ? 'bg-indigo-500/15 text-indigo-300'
                                                              : 'bg-indigo-50 text-indigo-700'
                                                          }`}
                                                        >
                                                          Ch {chIdx + 1}
                                                        </span>
                                                        <span className={`text-xs sm:text-sm font-bold truncate ${headingText}`}>
                                                          {ch.title}
                                                        </span>
                                                        <span
                                                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                                            isDark
                                                              ? 'bg-emerald-500/12 text-emerald-300'
                                                              : 'bg-emerald-50 text-emerald-700'
                                                          }`}
                                                        >
                                                          {uploadedInCh}/{ch.lessons.length} videos
                                                        </span>
                                                      </div>
                                                    )}

                                                    <div className="flex flex-wrap items-center gap-1 shrink-0">
                                                      <button
                                                        type="button"
                                                        disabled={chIdx === 0}
                                                        onClick={() =>
                                                          handleMoveChapter(c.id, activeSubject.chapters, chIdx, -1)
                                                        }
                                                        title="Move chapter up"
                                                        className={`rounded-lg border p-1.5 disabled:opacity-30 cursor-pointer ${secondaryBtn}`}
                                                      >
                                                        <ArrowUp className="h-3 w-3" />
                                                      </button>
                                                      <button
                                                        type="button"
                                                        disabled={chIdx === activeSubject.chapters.length - 1}
                                                        onClick={() =>
                                                          handleMoveChapter(c.id, activeSubject.chapters, chIdx, 1)
                                                        }
                                                        title="Move chapter down"
                                                        className={`rounded-lg border p-1.5 disabled:opacity-30 cursor-pointer ${secondaryBtn}`}
                                                      >
                                                        <ArrowDown className="h-3 w-3" />
                                                      </button>
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          setEditingChapterId(ch.id);
                                                          setEditChapterTitle(ch.title);
                                                        }}
                                                        title="Rename chapter"
                                                        className={`rounded-lg border p-1.5 cursor-pointer ${secondaryBtn}`}
                                                      >
                                                        <Pencil className="h-3 w-3" />
                                                      </button>
                                                      <button
                                                        type="button"
                                                        onClick={() => handleDeleteChapter(ch)}
                                                        title="Delete chapter"
                                                        className={`rounded-lg border p-1.5 cursor-pointer ${
                                                          isDark
                                                            ? 'border-rose-500/25 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                                                            : 'border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100'
                                                        }`}
                                                      >
                                                        <Trash2 className="h-3 w-3" />
                                                      </button>
                                                      <button
                                                        type="button"
                                                        onClick={() => {
                                                          setReplaceLessonId(null);
                                                          setSelectedCourseId(c.id);
                                                          setSelectedSubjectId(activeSubject.id);
                                                          setSelectedChapterId(ch.id);
                                                          setVideoLectureNumber(ch.lessons.length + 1);
                                                          setTab('r2-upload');
                                                        }}
                                                        style={{ color: '#FFFFFF' }}
                                                        className="ml-1 inline-flex items-center gap-1 rounded-lg bg-[#1570EF] hover:bg-[#175CD3] px-2.5 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                                                      >
                                                        <Video className="h-3 w-3" />
                                                        <span>+ Upload</span>
                                                      </button>
                                                    </div>
                                                  </div>

                                                  {ch.lessons.length > 0 && (
                                                    <div className="space-y-2">
                                                      {ch.lessons.map((l, lIdx) => {
                                                        const isEditingThisLesson = editingLessonId === l.id;
                                                        return (
                                                          <div
                                                            key={l.id}
                                                            className={`rounded-xl border px-3 py-2.5 text-xs space-y-2.5 ${subtleSurface}`}
                                                          >
                                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                                              <div className="flex items-center gap-2 min-w-0">
                                                                <div className="flex flex-col shrink-0">
                                                                  <button
                                                                    type="button"
                                                                    disabled={lIdx === 0}
                                                                    onClick={() =>
                                                                      handleMoveLesson(ch.id, ch.lessons, lIdx, -1)
                                                                    }
                                                                    title="Move lecture up"
                                                                    className={`disabled:opacity-25 cursor-pointer ${
                                                                      isDark
                                                                        ? 'text-slate-400 hover:text-slate-100'
                                                                        : 'text-slate-500 hover:text-slate-900'
                                                                    }`}
                                                                  >
                                                                    <ArrowUp className="h-3 w-3" />
                                                                  </button>
                                                                  <button
                                                                    type="button"
                                                                    disabled={lIdx === ch.lessons.length - 1}
                                                                    onClick={() =>
                                                                      handleMoveLesson(ch.id, ch.lessons, lIdx, 1)
                                                                    }
                                                                    title="Move lecture down"
                                                                    className={`disabled:opacity-25 cursor-pointer ${
                                                                      isDark
                                                                        ? 'text-slate-400 hover:text-slate-100'
                                                                        : 'text-slate-500 hover:text-slate-900'
                                                                    }`}
                                                                  >
                                                                    <ArrowDown className="h-3 w-3" />
                                                                  </button>
                                                                </div>

                                                                <span
                                                                  className={`rounded-md px-2 py-0.5 text-[11px] font-bold shrink-0 ${
                                                                    isDark
                                                                      ? 'bg-sky-500/15 text-sky-300'
                                                                      : 'bg-sky-100 text-[#1570EF]'
                                                                  }`}
                                                                >
                                                                  L-{l.lectureNumber || lIdx + 1}
                                                                </span>

                                                                <div className="min-w-0">
                                                                  <div className={`font-semibold truncate ${headingText}`}>
                                                                    {l.title}
                                                                  </div>
                                                                  {(l.topic || l.durationSec) && (
                                                                    <div className={`text-[11px] truncate ${mutedText}`}>
                                                                      {[
                                                                        l.topic,
                                                                        l.durationSec
                                                                          ? formatDurationShort(l.durationSec)
                                                                          : '',
                                                                      ]
                                                                        .filter(Boolean)
                                                                        .join(' · ')}
                                                                    </div>
                                                                  )}
                                                                </div>
                                                              </div>

                                                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                                                <span
                                                                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                                                                    l.videoAsset
                                                                      ? isDark
                                                                        ? 'bg-emerald-500/15 text-emerald-300'
                                                                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                                      : isDark
                                                                        ? 'bg-amber-500/15 text-amber-300'
                                                                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                                                                  }`}
                                                                >
                                                                  {l.videoAsset
                                                                    ? `Ready${
                                                                        l.videoAsset.fileSizeBytes
                                                                          ? ` · ${formatBytesShort(
                                                                              l.videoAsset.fileSizeBytes
                                                                            )}`
                                                                          : ''
                                                                      }`
                                                                    : 'Pending'}
                                                                </span>

                                                                <button
                                                                  type="button"
                                                                  onClick={() => toggleDemoLesson(l.id, l.isDemo)}
                                                                  className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                                                                    l.isDemo
                                                                      ? isDark
                                                                        ? 'border-sky-500/30 bg-sky-500/15 text-sky-300'
                                                                        : 'border-sky-200 bg-sky-50 text-[#1570EF]'
                                                                      : secondaryBtn
                                                                  }`}
                                                                >
                                                                  {l.isDemo ? 'Free Demo' : 'Paid'}
                                                                </button>

                                                                <button
                                                                  type="button"
                                                                  onClick={() => {
                                                                    setReplaceLessonId(l.id);
                                                                    setSelectedCourseId(c.id);
                                                                    setSelectedSubjectId(activeSubject.id);
                                                                    setSelectedChapterId(ch.id);
                                                                    setVideoTitle(l.title);
                                                                    setVideoTopic(l.topic || '');
                                                                    setVideoLectureNumber(l.lectureNumber || lIdx + 1);
                                                                    setVideoDurationSec(l.durationSec || 0);
                                                                    setVideoDescription(l.description || '');
                                                                    setVideoIsDemo(l.isDemo);
                                                                    setTab('r2-upload');
                                                                  }}
                                                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${secondaryBtn}`}
                                                                >
                                                                  <RefreshCw className="h-2.5 w-2.5" />
                                                                  <span>{l.videoAsset ? 'Replace' : 'Upload'}</span>
                                                                </button>

                                                                {l.videoAsset && (
                                                                  <button
                                                                    type="button"
                                                                    onClick={() => handleRemoveLessonVideo(l)}
                                                                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                                                                      isDark
                                                                        ? 'border-amber-500/25 bg-amber-500/10 text-amber-300'
                                                                        : 'border-amber-200 bg-amber-50 text-amber-700'
                                                                    }`}
                                                                  >
                                                                    Unlink
                                                                  </button>
                                                                )}

                                                                <button
                                                                  type="button"
                                                                  onClick={() =>
                                                                    isEditingThisLesson
                                                                      ? setEditingLessonId(null)
                                                                      : startEditLesson(l)
                                                                  }
                                                                  title="Edit lecture"
                                                                  className={`rounded-md border p-1 cursor-pointer ${secondaryBtn}`}
                                                                >
                                                                  <Pencil className="h-3 w-3" />
                                                                </button>

                                                                <button
                                                                  type="button"
                                                                  onClick={() => handleDeleteLesson(l)}
                                                                  title="Delete lecture"
                                                                  className={`rounded-md border p-1 cursor-pointer ${
                                                                    isDark
                                                                      ? 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                                                                      : 'border-rose-200 bg-rose-50 text-rose-600'
                                                                  }`}
                                                                >
                                                                  <Trash2 className="h-3 w-3" />
                                                                </button>
                                                              </div>
                                                            </div>

                                                            {isEditingThisLesson && (
                                                              <form
                                                                onSubmit={(e) => {
                                                                  e.preventDefault();
                                                                  handleSaveLessonEdit(l.id);
                                                                }}
                                                                className={`rounded-xl border p-3 space-y-2.5 ${nestedSurface}`}
                                                              >
                                                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                                                  <input
                                                                    required
                                                                    placeholder="Lecture Title"
                                                                    value={editLessonForm.title}
                                                                    onChange={(e) =>
                                                                      setEditLessonForm((p) => ({
                                                                        ...p,
                                                                        title: e.target.value,
                                                                      }))
                                                                    }
                                                                    className={`sm:col-span-2 rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inputClass}`}
                                                                  />
                                                                  <input
                                                                    type="number"
                                                                    min={1}
                                                                    placeholder="Lecture #"
                                                                    value={editLessonForm.lectureNumber}
                                                                    onChange={(e) =>
                                                                      setEditLessonForm((p) => ({
                                                                        ...p,
                                                                        lectureNumber: Math.max(
                                                                          1,
                                                                          Number(e.target.value) || 1
                                                                        ),
                                                                      }))
                                                                    }
                                                                    className={`rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inputClass}`}
                                                                  />
                                                                </div>

                                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                                  <input
                                                                    placeholder="Topic"
                                                                    value={editLessonForm.topic}
                                                                    onChange={(e) =>
                                                                      setEditLessonForm((p) => ({
                                                                        ...p,
                                                                        topic: e.target.value,
                                                                      }))
                                                                    }
                                                                    className={`rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inputClass}`}
                                                                  />
                                                                  <input
                                                                    type="number"
                                                                    min={0}
                                                                    placeholder="Duration (seconds)"
                                                                    value={editLessonForm.durationSec}
                                                                    onChange={(e) =>
                                                                      setEditLessonForm((p) => ({
                                                                        ...p,
                                                                        durationSec: Math.max(
                                                                          0,
                                                                          Number(e.target.value) || 0
                                                                        ),
                                                                      }))
                                                                    }
                                                                    className={`rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inputClass}`}
                                                                  />
                                                                </div>

                                                                <textarea
                                                                  rows={2}
                                                                  placeholder="Description"
                                                                  value={editLessonForm.description}
                                                                  onChange={(e) =>
                                                                    setEditLessonForm((p) => ({
                                                                      ...p,
                                                                      description: e.target.value,
                                                                    }))
                                                                  }
                                                                  className={`w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none ${inputClass}`}
                                                                />

                                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                                  <SwitchToggle
                                                                    isDark={isDark}
                                                                    checked={editLessonForm.isDemo}
                                                                    onChange={(v) =>
                                                                      setEditLessonForm((p) => ({ ...p, isDemo: v }))
                                                                    }
                                                                    label="Free Demo Lecture"
                                                                  />
                                                                  <div className="flex items-center gap-1.5">
                                                                    <button
                                                                      type="button"
                                                                      onClick={() => setEditingLessonId(null)}
                                                                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${secondaryBtn}`}
                                                                    >
                                                                      Cancel
                                                                    </button>
                                                                    <button
                                                                      type="submit"
                                                                      style={{ color: '#FFFFFF' }}
                                                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white cursor-pointer"
                                                                    >
                                                                      <Check className="h-3 w-3" />
                                                                      <span>Save</span>
                                                                    </button>
                                                                  </div>
                                                                </div>
                                                              </form>
                                                            )}
                                                          </div>
                                                        );
                                                      })}
                                                    </div>
                                                  )}
                                                </div>
                                              );
                                            })
                                          )}
                                        </div>
                                      )}

                                      {/* SECTION B: STUDY NOTES */}
                                      {activeSec === 'note' && (
                                        <div className="space-y-3">
                                          <form
                                            onSubmit={(e) => handleAddNoteToSubject(e, c.id, activeSubject.id)}
                                            className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border p-3.5 ${nestedSurface}`}
                                          >
                                            <input
                                              required
                                              placeholder="Note Title (e.g. ভেক্টর লেকচার শিট ১)"
                                              value={newNoteForm.title}
                                              onChange={(e) =>
                                                setNewNoteForm((p) => ({ ...p, title: e.target.value }))
                                              }
                                              className={`rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                            />
                                            <select
                                              value={newNoteForm.chapterId}
                                              onChange={(e) =>
                                                setNewNoteForm((p) => ({ ...p, chapterId: e.target.value }))
                                              }
                                              className={`rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                            >
                                              <option value="">All Chapters / General</option>
                                              {activeSubject.chapters.map((ch) => (
                                                <option key={ch.id} value={ch.id}>
                                                  {ch.title}
                                                </option>
                                              ))}
                                            </select>
                                            <input
                                              list="learnix-note-types"
                                              placeholder="Type: Lecture sheet / Practice set / Solution"
                                              value={newNoteForm.topic}
                                              onChange={(e) =>
                                                setNewNoteForm((p) => ({ ...p, topic: e.target.value }))
                                              }
                                              className={`rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                            />
                                            <datalist id="learnix-note-types">
                                              <option value="Lecture sheet" />
                                              <option value="Session note" />
                                              <option value="Practice set" />
                                              <option value="Solution" />
                                              <option value="Notice" />
                                            </datalist>
                                            <div className="flex items-center gap-2">
                                              <label
                                                className={`cursor-pointer shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold ${secondaryBtn}`}
                                              >
                                                {noteFileUploading ? 'Uploading...' : 'Upload PDF'}
                                                <input
                                                  type="file"
                                                  accept=".pdf,image/*"
                                                  className="hidden"
                                                  onChange={(e) =>
                                                    handleNoteFileUpload(e.target.files?.[0] || null, c.id)
                                                  }
                                                />
                                              </label>
                                              <input
                                                placeholder="or PDF / Drive URL"
                                                value={newNoteForm.fileUrl}
                                                onChange={(e) =>
                                                  setNewNoteForm((p) => ({ ...p, fileUrl: e.target.value }))
                                                }
                                                className={`flex-1 min-w-0 rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                              />
                                            </div>
                                            <button
                                              type="submit"
                                              style={{ color: '#FFFFFF' }}
                                              className="sm:col-span-2 rounded-xl bg-[#1570EF] hover:bg-[#175CD3] py-2 text-xs font-semibold text-white cursor-pointer"
                                            >
                                              + Save Note to {activeSubject.name}
                                            </button>
                                          </form>

                                          {activeSubject.notes.length === 0 ? (
                                            <p className={`text-xs ${mutedText}`}>
                                              No notes added for this subject yet.
                                            </p>
                                          ) : (
                                            <div className="space-y-2">
                                              {activeSubject.notes.map((n) => (
                                                <div
                                                  key={n.id}
                                                  className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${nestedSurface}`}
                                                >
                                                  <div className="flex items-center gap-2 min-w-0">
                                                    <FileText className="h-4 w-4 text-emerald-500 shrink-0" />
                                                    <span className={`font-semibold truncate ${headingText}`}>
                                                      {n.title}
                                                    </span>
                                                    {n.topic && (
                                                      <span
                                                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold shrink-0 ${
                                                          isDark
                                                            ? 'bg-indigo-500/15 text-indigo-300'
                                                            : 'bg-indigo-50 text-indigo-700'
                                                        }`}
                                                      >
                                                        {n.topic}
                                                      </span>
                                                    )}
                                                  </div>
                                                  <button
                                                    type="button"
                                                    onClick={() => handleDeleteNote(n.id)}
                                                    className="text-rose-500 hover:text-rose-400 p-1 cursor-pointer"
                                                  >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                  </button>
                                                </div>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      )}

                                      {/* SECTION C: SUBJECT EXAMS */}
                                      {activeSec === 'exam' && (
                                        <div className="space-y-3">
                                          <form
                                            onSubmit={(e) => handleAddSubjectExam(e, c.id, activeSubject)}
                                            className={`grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl border p-3.5 ${nestedSurface}`}
                                          >
                                            <input
                                              required
                                              placeholder={`New Exam Title for ${activeSubject.name}`}
                                              value={quickExamForm.title}
                                              onChange={(e) =>
                                                setQuickExamForm((p) => ({ ...p, title: e.target.value }))
                                              }
                                              className={`sm:col-span-2 rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                            />
                                            <input
                                              type="number"
                                              min={5}
                                              placeholder="Minutes"
                                              value={quickExamForm.durationMinutes}
                                              onChange={(e) =>
                                                setQuickExamForm((p) => ({
                                                  ...p,
                                                  durationMinutes: Number(e.target.value),
                                                }))
                                              }
                                              className={`rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                                            />
                                            <button
                                              type="submit"
                                              style={{ color: '#FFFFFF' }}
                                              className="sm:col-span-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 py-2 text-xs font-semibold text-white cursor-pointer"
                                            >
                                              + Create Subject Exam
                                            </button>
                                          </form>

                                          {activeSubject.exams.length === 0 ? (
                                            <p className={`text-xs ${mutedText}`}>
                                              No exams linked to this subject yet.
                                            </p>
                                          ) : (
                                            <div className="space-y-2">
                                              {activeSubject.exams.map((ex) => (
                                                <div
                                                  key={ex.id}
                                                  className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${nestedSurface}`}
                                                >
                                                  <span className={`font-semibold truncate ${headingText}`}>
                                                    {ex.title}
                                                  </span>
                                                  <div className="flex items-center gap-2.5 shrink-0">
                                                    <span className={`text-[11px] ${mutedText}`}>
                                                      {ex.durationMinutes}m · {ex._count?.questions ?? 0} Qs
                                                    </span>
                                                    <button
                                                      type="button"
                                                      onClick={() => handleDeleteSubjectExam(ex.id, ex.title)}
                                                      className="text-rose-500 hover:text-rose-400 p-1 cursor-pointer"
                                                    >
                                                      <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                  </div>
                                                </div>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <p className={`text-xs ${mutedText}`}>
                                      Add a subject above to organize chapters, lectures, notes, and exams.
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 3: VIDEO UPLOAD */}
                {tab === 'r2-upload' && (
                  <div className="space-y-5">
                    {/* Clean Storage Capacity Card */}
                    {storageUsage && (
                      <div className={`rounded-2xl border p-5 space-y-3.5 ${cardSurface}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                                isDark
                                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                                  : 'bg-emerald-50 border-emerald-200/80 text-emerald-600'
                              }`}
                            >
                              <HardDrive className="h-4 w-4" />
                            </div>
                            <div>
                              <h3 className={`text-sm font-bold ${headingText}`}>Storage Capacity</h3>
                              <p className={`text-[11px] ${mutedText}`}>
                                {storageUsage.objectCount} media files stored
                              </p>
                            </div>
                          </div>

                          <div className={`text-xs font-semibold ${bodyText}`}>
                            {storageUsage.usedGb.toFixed(2)} GB used ·{' '}
                            <span className={isDark ? 'text-emerald-400' : 'text-emerald-600'}>
                              {storageUsage.remainingGb.toFixed(2)} GB available
                            </span>
                          </div>
                        </div>

                        <div
                          className={`h-2.5 w-full rounded-full overflow-hidden ${
                            isDark ? 'bg-slate-800' : 'bg-slate-200'
                          }`}
                        >
                          <div
                            className={`h-full rounded-full transition-all ${
                              storageUsage.usedPercent >= 90
                                ? 'bg-rose-500'
                                : storageUsage.usedPercent >= 75
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                            }`}
                            style={{ width: `${Math.min(100, storageUsage.usedPercent)}%` }}
                          />
                        </div>

                        {storageUsage.buckets && storageUsage.buckets.length > 1 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            {storageUsage.buckets.map((b, idx) => (
                              <div
                                key={b.poolId}
                                className={`rounded-xl border p-3 space-y-1.5 ${subtleSurface}`}
                              >
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className={`font-semibold ${headingText}`}>
                                    Storage Pool {idx + 1}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      b.isFull
                                        ? isDark
                                          ? 'bg-rose-500/15 text-rose-300'
                                          : 'bg-rose-50 text-rose-700'
                                        : b.isActiveTarget
                                          ? isDark
                                            ? 'bg-emerald-500/15 text-emerald-300'
                                            : 'bg-emerald-50 text-emerald-700'
                                          : isDark
                                            ? 'bg-slate-800 text-slate-400'
                                            : 'bg-slate-200/80 text-slate-600'
                                    }`}
                                  >
                                    {b.isFull ? 'Full' : b.isActiveTarget ? 'Active' : 'Standby'}
                                  </span>
                                </div>
                                <div className={`flex items-center justify-between text-[11px] ${mutedText}`}>
                                  <span>{b.objectCount} files</span>
                                  <span>
                                    {b.usedGb.toFixed(2)} / {b.limitGb.toFixed(2)} GB
                                  </span>
                                </div>
                                <div
                                  className={`h-1.5 w-full rounded-full overflow-hidden ${
                                    isDark ? 'bg-slate-800' : 'bg-slate-200'
                                  }`}
                                >
                                  <div
                                    className={`h-full rounded-full transition-all ${
                                      b.usedPercent >= 90
                                        ? 'bg-rose-500'
                                        : b.usedPercent >= 75
                                          ? 'bg-amber-500'
                                          : 'bg-[#1570EF]'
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

                    {/* Main Video Upload Form Card */}
                    <div className={`rounded-2xl border p-5 sm:p-6 space-y-6 ${cardSurface}`}>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                              isDark
                                ? 'bg-sky-500/10 border-sky-500/25 text-sky-400'
                                : 'bg-sky-50 border-sky-200/80 text-[#1570EF]'
                            }`}
                          >
                            <UploadCloud className="h-5 w-5" />
                          </div>
                          <div>
                            <h2 className={`font-display text-base sm:text-lg font-bold ${headingText}`}>
                              Upload Lecture Video
                            </h2>
                            <p className={`text-xs mt-0.5 ${mutedText}`}>
                              Assign course, subject, and chapter, then upload single or multiple lecture files.
                            </p>
                          </div>
                        </div>

                        {selectedCourseObj && (
                          <div
                            className={`inline-flex self-start sm:self-auto items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold ${subtleSurface}`}
                          >
                            <Video className="h-3.5 w-3.5 text-[#1570EF]" />
                            <span className={headingText}>
                              {selectedCourseObj.stats?.uploadedVideos ?? 0} /{' '}
                              {selectedCourseObj.stats?.totalLessons ?? 0} videos in course
                            </span>
                          </div>
                        )}
                      </div>

                      {replaceLessonId && (
                        <div
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                            isDark
                              ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                              : 'border-amber-300 bg-amber-50 text-amber-900'
                          }`}
                        >
                          <span>
                            <strong>Replace Mode:</strong> Uploading a new file will replace the existing video on{' '}
                            <span className="font-semibold">“{videoTitle}”</span>.
                          </span>
                          <button
                            type="button"
                            onClick={() => setReplaceLessonId(null)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold cursor-pointer ${secondaryBtn}`}
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Cancel Replace</span>
                          </button>
                        </div>
                      )}

                      {/* Step 1: Course / Subject / Chapter Destination */}
                      <div className={`rounded-xl border p-4 space-y-4 ${subtleSurface}`}>
                        <div className={`text-xs font-bold uppercase tracking-wider ${mutedText}`}>
                          1. Target Destination
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                          <div>
                            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                              Course
                            </label>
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
                              className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${inputClass}`}
                            >
                              {courses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.title}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                              Class
                            </label>
                            <input
                              readOnly
                              value={selectedCourseObj?.className || 'General'}
                              className={`w-full rounded-xl border px-3 py-2.5 text-xs font-semibold outline-none opacity-80 ${inputClass}`}
                            />
                          </div>

                          <div>
                            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                              Batch
                            </label>
                            <input
                              readOnly
                              value={selectedCourseObj?.batchName || 'All Batch'}
                              className={`w-full rounded-xl border px-3 py-2.5 text-xs font-semibold outline-none opacity-80 ${inputClass}`}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                          <div>
                            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                              Subject
                            </label>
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
                              className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${inputClass}`}
                            >
                              <option value="">-- Select or Create --</option>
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
                                className={`mt-2 w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                              />
                            )}
                          </div>

                          <div>
                            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                              Chapter
                            </label>
                            <select
                              value={selectedChapterId}
                              onChange={(e) => {
                                const chId = e.target.value;
                                setSelectedChapterId(chId);
                                const ch = chaptersForUpload.find((item) => item.id === chId);
                                if (ch) setVideoLectureNumber((ch.lessons?.length || 0) + 1);
                              }}
                              className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${inputClass}`}
                            >
                              <option value="">-- Select or Create --</option>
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
                                className={`mt-2 w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                              />
                            )}
                          </div>

                          <div>
                            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                              Topic (Optional)
                            </label>
                            <input
                              placeholder="e.g. ভেক্টর বিভাজন"
                              value={videoTopic}
                              onChange={(e) => setVideoTopic(e.target.value)}
                              className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${inputClass}`}
                            />
                          </div>

                          <div>
                            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                              Lecture Number
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={videoLectureNumber}
                              onChange={(e) =>
                                setVideoLectureNumber(Math.max(1, Number(e.target.value) || 1))
                              }
                              className={`w-full rounded-xl border px-3 py-2.5 text-xs font-semibold outline-none ${inputClass}`}
                            />
                          </div>
                        </div>
                      </div>

                      {/* Step 2: Lecture Details & Thumbnail */}
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                        <div className="lg:col-span-7 space-y-3.5">
                          <div>
                            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                              Lecture Title
                            </label>
                            <input
                              required
                              placeholder="e.g. অধ্যায় ২: গতি ও সমীকরণ — লেকচার ১"
                              value={videoTitle}
                              onChange={(e) => setVideoTitle(e.target.value)}
                              className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                            />
                          </div>

                          <div>
                            <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                              Description (Optional)
                            </label>
                            <textarea
                              rows={3}
                              placeholder="Key topics covered in this lecture..."
                              value={videoDescription}
                              onChange={(e) => setVideoDescription(e.target.value)}
                              className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                            />
                          </div>

                          <div className="flex flex-wrap items-end justify-between gap-4">
                            <div className="w-44">
                              <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                                Duration (sec)
                              </label>
                              <input
                                type="number"
                                min={0}
                                value={videoDurationSec}
                                onChange={(e) =>
                                  setVideoDurationSec(Math.max(0, Number(e.target.value) || 0))
                                }
                                className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                              />
                            </div>

                            <div className="pb-2">
                              <SwitchToggle
                                isDark={isDark}
                                checked={videoIsDemo}
                                onChange={setVideoIsDemo}
                                label="Allow as Free Demo Lecture"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="lg:col-span-5">
                          <div className={`rounded-xl border p-3.5 space-y-2.5 h-full ${subtleSurface}`}>
                            <label className={`flex items-center gap-1.5 text-xs font-semibold ${labelText}`}>
                              <ImageIcon className="h-3.5 w-3.5 text-[#1570EF]" />
                              <span>Lecture Thumbnail (Optional)</span>
                            </label>

                            <div className="flex items-center gap-2">
                              <label
                                className={`cursor-pointer shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold ${secondaryBtn}`}
                              >
                                {videoThumbUploading ? 'Uploading...' : 'Upload'}
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => handleVideoThumbnailFile(e.target.files?.[0] || null)}
                                />
                              </label>
                              <input
                                placeholder="or paste thumbnail URL"
                                value={videoThumbnailUrl}
                                onChange={(e) => setVideoThumbnailUrl(e.target.value)}
                                className={`flex-1 min-w-0 rounded-xl border px-3 py-2 text-xs outline-none ${inputClass}`}
                              />
                            </div>

                            <div
                              className={`overflow-hidden rounded-xl border h-36 flex items-center justify-center ${nestedSurface}`}
                            >
                              {videoThumbnailUrl ? (
                                <img
                                  src={resolveApiUrl(videoThumbnailUrl)}
                                  alt="Lecture Thumbnail"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <span className={`text-xs ${mutedText}`}>Thumbnail preview</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Step 3: Drag & Drop Video Dropzone */}
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDraggingFile(true);
                        }}
                        onDragLeave={() => setIsDraggingFile(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDraggingFile(false);
                          handlePickUploadFiles(e.dataTransfer.files);
                        }}
                        className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center space-y-3 transition-colors ${
                          isDraggingFile
                            ? 'border-[#1570EF] bg-[#1570EF]/10'
                            : isDark
                              ? 'border-white/[0.12] bg-[#080D19]'
                              : 'border-slate-300 bg-slate-50/80'
                        }`}
                      >
                        <div
                          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border ${
                            isDark
                              ? 'bg-[#131C31] border-white/[0.08] text-sky-400'
                              : 'bg-white border-slate-200 text-[#1570EF]'
                          }`}
                        >
                          <UploadCloud className="h-6 w-6" />
                        </div>

                        <div className="space-y-1">
                          <p className={`text-xs sm:text-sm font-bold ${headingText}`}>
                            Drag and drop video file(s) here, or browse from device
                          </p>
                          <p className={`text-[11px] ${mutedText}`}>
                            Supports MP4, WebM, MOV, and HLS (.m3u8). Selecting multiple files auto-increments lecture numbers.
                          </p>
                        </div>

                        <div>
                          <input
                            ref={videoFileInputRef}
                            type="file"
                            multiple={!replaceLessonId}
                            accept="video/*,.m3u8,.mp4,.webm,.mov"
                            onChange={(e) => handlePickUploadFiles(e.target.files)}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => videoFileInputRef.current?.click()}
                            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${secondaryBtn}`}
                          >
                            <Video className="h-3.5 w-3.5 text-[#1570EF]" />
                            <span>Choose Video File{replaceLessonId ? '' : '(s)'}</span>
                          </button>
                        </div>

                        {allSelectedFiles.length > 0 && (
                          <div className="pt-3 space-y-2 text-left max-w-2xl mx-auto">
                            {allSelectedFiles.map((qf, qIdx) => (
                              <div
                                key={`${qf.name}-${qIdx}`}
                                className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${nestedSurface}`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                                      isDark
                                        ? 'bg-sky-500/15 text-sky-300'
                                        : 'bg-sky-50 text-[#1570EF]'
                                    }`}
                                  >
                                    L-{videoLectureNumber + qIdx}
                                  </span>
                                  <span className={`font-medium truncate ${headingText}`}>{qf.name}</span>
                                  <span className={`shrink-0 ${mutedText}`}>
                                    ({formatBytesShort(qf.size)})
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const remaining = allSelectedFiles.filter((_, idx) => idx !== qIdx);
                                    setUploadFile(remaining[0] || null);
                                    setUploadQueue(remaining.slice(1));
                                  }}
                                  className="text-rose-500 hover:text-rose-400 p-1 shrink-0 cursor-pointer"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Upload Progress Bar */}
                      {uploadStatus === 'uploading' && (
                        <div className={`rounded-2xl border p-4 space-y-2.5 ${subtleSurface}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className={`font-semibold ${headingText}`}>
                              {uploadStageText || 'Uploading video...'}
                            </span>
                            <div className="flex items-center gap-3 font-mono text-[11px]">
                              {uploadSpeedMbps > 0 && (
                                <span className={isDark ? 'text-emerald-400' : 'text-emerald-600'}>
                                  {uploadSpeedMbps.toFixed(1)} MB/s
                                </span>
                              )}
                              {uploadEtaSec !== null && uploadEtaSec > 0 && (
                                <span className={mutedText}>ETA {formatDurationShort(uploadEtaSec)}</span>
                              )}
                              <span className={`font-bold ${headingText}`}>{uploadProgress}%</span>
                            </div>
                          </div>

                          <div
                            className={`h-2.5 w-full rounded-full overflow-hidden ${
                              isDark ? 'bg-slate-800' : 'bg-slate-200'
                            }`}
                          >
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#1570EF] via-indigo-500 to-emerald-500 transition-all duration-150"
                              style={{ width: `${uploadProgress}%` }}
                            />
                          </div>

                          <div className={`flex items-center justify-between text-[11px] ${mutedText}`}>
                            <span>
                              {formatBytesShort(uploadLoadedBytes)}
                              {uploadFile ? ` / ${formatBytesShort(uploadFile.size)}` : ''}
                            </span>
                            <button
                              type="button"
                              onClick={handleCancelUpload}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold cursor-pointer ${
                                isDark
                                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                                  : 'border-rose-200 bg-rose-50 text-rose-600'
                              }`}
                            >
                              <X className="h-3 w-3" />
                              <span>Cancel</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {uploadStatus === 'error' && (
                        <div
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3.5 text-xs ${
                            isDark
                              ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                              : 'border-rose-200 bg-rose-50 text-rose-700'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            <span>{uploadError}</span>
                          </span>
                          <button
                            type="button"
                            onClick={handleR2Upload}
                            style={{ color: '#FFFFFF' }}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white cursor-pointer"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Retry</span>
                          </button>
                        </div>
                      )}

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleR2Upload}
                          disabled={
                            allSelectedFiles.length === 0 ||
                            !selectedCourseId ||
                            (!videoTitle.trim() && allSelectedFiles.length <= 1) ||
                            uploadStatus === 'uploading' ||
                            exceedsQuota
                          }
                          style={{ color: '#FFFFFF' }}
                          className="w-full sm:w-auto rounded-xl bg-[#1570EF] hover:bg-[#175CD3] px-6 py-3 text-xs sm:text-sm font-semibold text-white shadow-sm transition-colors disabled:opacity-40 cursor-pointer"
                        >
                          {exceedsQuota
                            ? 'Storage Limit Reached'
                            : uploadStatus === 'uploading'
                              ? 'Uploading...'
                              : replaceLessonId
                                ? `Replace Video on Lecture #${videoLectureNumber}`
                                : allSelectedFiles.length > 1
                                  ? `Upload & Publish ${allSelectedFiles.length} Videos (L-${videoLectureNumber} to L-${
                                      videoLectureNumber + allSelectedFiles.length - 1
                                    })`
                                  : `Upload & Publish Lecture #${videoLectureNumber}`}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 4: EXAMS */}
                {tab === 'exams' && (
                  <form
                    onSubmit={handleCreateExam}
                    className={`rounded-2xl border p-5 sm:p-6 space-y-5 max-w-3xl ${cardSurface}`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                          isDark
                            ? 'bg-indigo-500/10 border-indigo-500/25 text-indigo-400'
                            : 'bg-indigo-50 border-indigo-200/80 text-indigo-600'
                        }`}
                      >
                        <ClipboardList className="h-5 w-5" />
                      </div>
                      <div>
                        <h2 className={`font-display text-base sm:text-lg font-bold ${headingText}`}>
                          Create Exam &amp; Question Set
                        </h2>
                        <p className={`text-xs mt-0.5 ${mutedText}`}>
                          Publish chapter tests, board sets, or live model exams for students.
                        </p>
                      </div>
                    </div>

                    <div>
                      <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                        Exam Title
                      </label>
                      <input
                        required
                        placeholder="e.g. ঢাকা বোর্ড ২০২৬ / অধ্যায় ৩: বল"
                        value={newExam.title}
                        onChange={(e) => setNewExam({ ...newExam, title: e.target.value })}
                        className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>Class</label>
                        <input
                          required
                          placeholder="e.g. Class 10"
                          value={newExam.className}
                          onChange={(e) => setNewExam({ ...newExam, className: e.target.value })}
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                        />
                      </div>
                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                          Group / Section
                        </label>
                        <input
                          required
                          placeholder="e.g. Science"
                          value={newExam.groupName}
                          onChange={(e) => setNewExam({ ...newExam, groupName: e.target.value })}
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                        />
                      </div>
                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>Batch</label>
                        <input
                          required
                          placeholder="e.g. SSC 27"
                          value={newExam.batchName}
                          onChange={(e) => setNewExam({ ...newExam, batchName: e.target.value })}
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>Subject</label>
                        <input
                          required
                          placeholder="e.g. Physics, Biology, Chemistry"
                          value={newExam.subject}
                          onChange={(e) => setNewExam({ ...newExam, subject: e.target.value })}
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                        />
                      </div>
                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                          Chapter / Topic (Optional)
                        </label>
                        <input
                          placeholder="e.g. Chapter 3"
                          value={newExam.chapterName}
                          onChange={(e) => setNewExam({ ...newExam, chapterName: e.target.value })}
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                        />
                      </div>
                    </div>

                    <div>
                      <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                        Instructions &amp; Description
                      </label>
                      <textarea
                        required
                        rows={2}
                        placeholder="Exam guidelines, syllabus scope, and instructions..."
                        value={newExam.description}
                        onChange={(e) => setNewExam({ ...newExam, description: e.target.value })}
                        className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                          Exam Type
                        </label>
                        <select
                          value={newExam.examType}
                          onChange={(e) =>
                            setNewExam({
                              ...newExam,
                              examType: e.target.value as typeof newExam.examType,
                            })
                          }
                          className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${inputClass}`}
                        >
                          <option value="CHAPTER">Chapter-wise</option>
                          <option value="MODEL">Model Test</option>
                          <option value="SUBJECT">Subject-wise</option>
                          <option value="PRACTICE">Practice</option>
                          <option value="FULL_LENGTH">Full-Length</option>
                        </select>
                      </div>

                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                          Question Format
                        </label>
                        <select
                          value={newExam.questionFormat}
                          onChange={(e) =>
                            setNewExam({
                              ...newExam,
                              questionFormat: e.target.value as typeof newExam.questionFormat,
                            })
                          }
                          className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${inputClass}`}
                        >
                          <option value="MCQ">MCQ</option>
                          <option value="CQ">CQ</option>
                          <option value="KA_VANDAR">ক ভাণ্ডার</option>
                          <option value="KHA_VANDAR">খ ভাণ্ডার</option>
                          <option value="WRITTEN">Written</option>
                        </select>
                      </div>

                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                          Source Tag
                        </label>
                        <select
                          value={newExam.sourceTag}
                          onChange={(e) =>
                            setNewExam({
                              ...newExam,
                              sourceTag: e.target.value as typeof newExam.sourceTag,
                            })
                          }
                          className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${inputClass}`}
                        >
                          <option value="BOARD">বোর্ড (Board)</option>
                          <option value="SCHOOL">স্কুল (School)</option>
                          <option value="MADRASA">মাদ্রাসা (Madrasa)</option>
                          <option value="TEST_PAPER">টেস্ট পেপার (Test Paper)</option>
                          <option value="MODEL">মডেল টেস্ট (Model)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end">
                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                          Duration (Minutes)
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={newExam.durationMinutes}
                          onChange={(e) =>
                            setNewExam({ ...newExam, durationMinutes: Number(e.target.value) })
                          }
                          className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${inputClass}`}
                        />
                      </div>

                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                          Negative Marking
                        </label>
                        <input
                          type="number"
                          step={0.25}
                          min={0}
                          value={newExam.negativeMarking}
                          onChange={(e) =>
                            setNewExam({ ...newExam, negativeMarking: Number(e.target.value) })
                          }
                          className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${inputClass}`}
                        />
                      </div>

                      <div className="pb-2">
                        <SwitchToggle
                          isDark={isDark}
                          accent="rose"
                          checked={newExam.isLive}
                          onChange={(v) => setNewExam({ ...newExam, isLive: v })}
                          label="Live Model Test"
                        />
                      </div>
                    </div>

                    <div className={`pt-3 border-t flex justify-end ${dividerBorder}`}>
                      <button
                        type="submit"
                        style={{ color: '#FFFFFF' }}
                        className="w-full sm:w-auto rounded-xl bg-[#1570EF] hover:bg-[#175CD3] px-6 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition-colors cursor-pointer"
                      >
                        Create &amp; Publish Exam
                      </button>
                    </div>
                  </form>
                )}

                {/* TAB 5: COUPONS */}
                {tab === 'coupons' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    <form
                      onSubmit={handleCreateCoupon}
                      className={`lg:col-span-5 rounded-2xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                            isDark
                              ? 'bg-sky-500/10 border-sky-500/25 text-sky-400'
                              : 'bg-sky-50 border-sky-200/80 text-[#1570EF]'
                          }`}
                        >
                          <Tag className="h-4 w-4" />
                        </div>
                        <div>
                          <h2 className={`font-display text-base font-bold ${headingText}`}>
                            Create Promo Coupon
                          </h2>
                          <p className={`text-xs ${mutedText}`}>Set discount code and usage cap</p>
                        </div>
                      </div>

                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                          Coupon Code
                        </label>
                        <input
                          required
                          placeholder="e.g. LAUNCH40"
                          value={newCoupon.code}
                          onChange={(e) =>
                            setNewCoupon({ ...newCoupon, code: e.target.value.toUpperCase() })
                          }
                          className={`w-full rounded-xl border px-3.5 py-2.5 font-mono text-xs sm:text-sm uppercase outline-none ${inputClass}`}
                        />
                      </div>

                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                          Description (Optional)
                        </label>
                        <input
                          placeholder="Special batch discount"
                          value={newCoupon.description}
                          onChange={(e) =>
                            setNewCoupon({ ...newCoupon, description: e.target.value })
                          }
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-xs outline-none ${inputClass}`}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                            Discount Type
                          </label>
                          <select
                            value={newCoupon.discountType}
                            onChange={(e) =>
                              setNewCoupon({
                                ...newCoupon,
                                discountType: e.target.value as 'PERCENTAGE' | 'FIXED',
                              })
                            }
                            className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${inputClass}`}
                          >
                            <option value="PERCENTAGE">Percentage (%)</option>
                            <option value="FIXED">Fixed (৳ BDT)</option>
                          </select>
                        </div>

                        <div>
                          <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                            Value
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={newCoupon.discountValue}
                            onChange={(e) =>
                              setNewCoupon({ ...newCoupon, discountValue: Number(e.target.value) })
                            }
                            className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${inputClass}`}
                          />
                        </div>
                      </div>

                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                          Max Redemptions
                        </label>
                        <input
                          type="number"
                          min={0}
                          placeholder="100 (0 for unlimited)"
                          value={newCoupon.maxUses}
                          onChange={(e) =>
                            setNewCoupon({ ...newCoupon, maxUses: Number(e.target.value) })
                          }
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-xs outline-none ${inputClass}`}
                        />
                      </div>

                      <button
                        type="submit"
                        style={{ color: '#FFFFFF' }}
                        className="w-full rounded-xl bg-[#1570EF] hover:bg-[#175CD3] py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition-colors cursor-pointer"
                      >
                        Create Coupon
                      </button>
                    </form>

                    <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {coupons.length === 0 ? (
                        <div
                          className={`sm:col-span-2 rounded-2xl border p-10 text-center text-xs ${cardSurface} ${mutedText}`}
                        >
                          No coupons created yet.
                        </div>
                      ) : (
                        coupons.map((cp) => {
                          const usagePct =
                            cp.maxUses && cp.maxUses > 0
                              ? Math.min(100, Math.round((cp.usedCount / cp.maxUses) * 100))
                              : 0;
                          return (
                            <div
                              key={cp.id}
                              className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${cardSurface}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <span
                                    className={`inline-block rounded-lg border border-dashed px-2.5 py-1 font-mono text-sm font-bold ${
                                      isDark
                                        ? 'border-sky-400/40 bg-sky-500/10 text-sky-300'
                                        : 'border-sky-300 bg-sky-50 text-[#1570EF]'
                                    }`}
                                  >
                                    {cp.code}
                                  </span>
                                  <div className={`text-sm font-bold mt-2 ${headingText}`}>
                                    {cp.discountType === 'PERCENTAGE'
                                      ? `${cp.discountValue}% Discount`
                                      : `${formatPrice(cp.discountValue)} Discount`}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => toggleCouponActive(cp)}
                                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                                    cp.isActive
                                      ? isDark
                                        ? 'bg-emerald-500/15 text-emerald-300'
                                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : isDark
                                        ? 'bg-rose-500/15 text-rose-300'
                                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                                  }`}
                                >
                                  {cp.isActive ? 'Active' : 'Paused'}
                                </button>
                              </div>

                              <div className="space-y-1.5">
                                <div className={`flex items-center justify-between text-[11px] ${mutedText}`}>
                                  <span>Redemptions</span>
                                  <span className={`font-semibold ${bodyText}`}>
                                    {cp.usedCount} / {cp.maxUses ?? 'Unlimited'}
                                  </span>
                                </div>
                                {cp.maxUses ? (
                                  <div
                                    className={`h-1.5 w-full rounded-full overflow-hidden ${
                                      isDark ? 'bg-slate-800' : 'bg-slate-200'
                                    }`}
                                  >
                                    <div
                                      className="h-full rounded-full bg-[#1570EF]"
                                      style={{ width: `${usagePct}%` }}
                                    />
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 6: STUDENTS (Desktop Table + Mobile Responsive Cards) */}
                {tab === 'students' && (
                  <div className={`rounded-2xl border p-4 sm:p-6 space-y-4 ${cardSurface}`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h2 className={`font-display text-base sm:text-lg font-bold ${headingText}`}>
                          Students Directory
                        </h2>
                        <p className={`text-xs mt-0.5 ${mutedText}`}>
                          {filteredStudents.length} of {students.length} accounts shown
                        </p>
                      </div>

                      <div className="relative w-full sm:w-72">
                        <Search
                          className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 ${mutedText}`}
                        />
                        <input
                          value={studentQuery}
                          onChange={(e) => setStudentQuery(e.target.value)}
                          placeholder="Search name or email..."
                          className={`w-full rounded-xl border py-2 pl-9 pr-3.5 text-xs sm:text-sm outline-none ${inputClass}`}
                        />
                      </div>
                    </div>

                    {filteredStudents.length === 0 ? (
                      <div
                        className={`rounded-xl border p-8 text-center text-xs ${subtleSurface} ${mutedText}`}
                      >
                        No matching student accounts found.
                      </div>
                    ) : (
                      <>
                        {/* Desktop Table View */}
                        <div className="hidden md:block overflow-x-auto">
                          <table className="w-full text-left text-xs sm:text-sm">
                            <thead className={`border-b text-[11px] uppercase tracking-wider ${dividerBorder} ${mutedText}`}>
                              <tr>
                                <th className="py-3 pr-4 font-semibold">Student</th>
                                <th className="py-3 pr-4 font-semibold">Role</th>
                                <th className="py-3 pr-4 font-semibold">Active Session</th>
                                <th className="py-3 pr-4 font-semibold">Enrollments</th>
                                <th className="py-3 pr-4 font-semibold">Exams</th>
                                <th className="py-3 text-right font-semibold">Action</th>
                              </tr>
                            </thead>
                            <tbody className={`divide-y ${isDark ? 'divide-white/[0.06]' : 'divide-slate-200/80'}`}>
                              {filteredStudents.map((s) => (
                                <tr key={s.id}>
                                  <td className="py-3.5 pr-4">
                                    <div className="flex items-center gap-3">
                                      <div
                                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold text-xs ${
                                          isDark
                                            ? 'bg-[#1570EF]/20 text-sky-300'
                                            : 'bg-sky-100 text-[#1570EF]'
                                        }`}
                                      >
                                        {(s.fullName || s.email || 'U').charAt(0).toUpperCase()}
                                      </div>
                                      <div className="min-w-0">
                                        <div className={`font-semibold truncate ${headingText}`}>
                                          {s.fullName}
                                        </div>
                                        <div className={`text-xs truncate ${mutedText}`}>{s.email}</div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-3.5 pr-4">
                                    <span
                                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                        s.role === 'ADMIN'
                                          ? isDark
                                            ? 'bg-indigo-500/20 text-indigo-300'
                                            : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                          : isDark
                                            ? 'bg-white/[0.07] text-slate-300'
                                            : 'bg-slate-100 text-slate-700'
                                      }`}
                                    >
                                      {s.role}
                                    </span>
                                  </td>
                                  <td className="py-3.5 pr-4">
                                    {s.deviceLock?.locked ? (
                                      <div className="space-y-0.5">
                                        <span
                                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                            isDark
                                              ? 'bg-emerald-500/15 text-emerald-300'
                                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                          }`}
                                        >
                                          {s.deviceLock.platform === 'APK' ? 'Mobile App' : 'Web Browser'}
                                        </span>
                                      </div>
                                    ) : (
                                      <span className={`text-xs ${mutedText}`}>Inactive</span>
                                    )}
                                  </td>
                                  <td className={`py-3.5 pr-4 font-semibold ${bodyText}`}>
                                    {s.enrollments.length}
                                  </td>
                                  <td className={`py-3.5 pr-4 font-semibold ${bodyText}`}>{s.examCount}</td>
                                  <td className="py-3.5 text-right">
                                    {s.deviceLock?.locked ? (
                                      <button
                                        type="button"
                                        onClick={() => handleResetDeviceLock(s)}
                                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${secondaryBtn}`}
                                      >
                                        <RotateCcw className="h-3 w-3" />
                                        <span>Reset Session</span>
                                      </button>
                                    ) : (
                                      <span className={`text-xs ${mutedText}`}>—</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {/* Mobile Card View (Zero Horizontal Overflow) */}
                        <div className="md:hidden space-y-3">
                          {filteredStudents.map((s) => (
                            <div
                              key={s.id}
                              className={`rounded-xl border p-3.5 space-y-3 ${subtleSurface}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div
                                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-bold text-xs ${
                                      isDark
                                        ? 'bg-[#1570EF]/20 text-sky-300'
                                        : 'bg-sky-100 text-[#1570EF]'
                                    }`}
                                  >
                                    {(s.fullName || s.email || 'U').charAt(0).toUpperCase()}
                                  </div>
                                  <div className="min-w-0">
                                    <div className={`text-sm font-bold truncate ${headingText}`}>
                                      {s.fullName}
                                    </div>
                                    <div className={`text-xs truncate ${mutedText}`}>{s.email}</div>
                                  </div>
                                </div>

                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    s.role === 'ADMIN'
                                      ? isDark
                                        ? 'bg-indigo-500/20 text-indigo-300'
                                        : 'bg-indigo-50 text-indigo-700'
                                      : isDark
                                        ? 'bg-white/[0.08] text-slate-300'
                                        : 'bg-slate-200/80 text-slate-700'
                                  }`}
                                >
                                  {s.role}
                                </span>
                              </div>

                              <div className={`flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-xs ${dividerBorder}`}>
                                <div className="flex items-center gap-3">
                                  <span className={mutedText}>
                                    Courses: <strong className={headingText}>{s.enrollments.length}</strong>
                                  </span>
                                  <span className={mutedText}>
                                    Exams: <strong className={headingText}>{s.examCount}</strong>
                                  </span>
                                  {s.deviceLock?.locked && (
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                        isDark
                                          ? 'bg-emerald-500/15 text-emerald-300'
                                          : 'bg-emerald-50 text-emerald-700'
                                      }`}
                                    >
                                      {s.deviceLock.platform === 'APK' ? 'App' : 'Web'}
                                    </span>
                                  )}
                                </div>

                                {s.deviceLock?.locked && (
                                  <button
                                    type="button"
                                    onClick={() => handleResetDeviceLock(s)}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${secondaryBtn}`}
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    <span>Reset</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* TAB 7: APP & COMMUNITY LINKS */}
                {tab === 'app-updates' && (
                  <div className="space-y-5">
                    <AdminCommunitySettingsCard />

                    <form
                      onSubmit={handleSaveAppRelease}
                      className={`rounded-2xl border p-5 sm:p-6 space-y-5 ${cardSurface}`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3.5">
                          <div
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                              isDark
                                ? 'bg-sky-500/10 border-sky-500/25 text-sky-400'
                                : 'bg-sky-50 border-sky-200/80 text-[#1570EF]'
                            }`}
                          >
                            <Smartphone className="h-5 w-5" />
                          </div>
                          <div>
                            <h2 className={`font-display text-base sm:text-lg font-bold ${headingText}`}>
                              Mobile App Release &amp; Changelog
                            </h2>
                            <p className={`text-xs mt-0.5 leading-relaxed ${mutedText}`}>
                              Publish new Android app versions, download links, and release notes for the Get App page.
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleBumpNextPatch}
                          className={`self-start sm:self-auto rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${secondaryBtn}`}
                        >
                          + Prepare v
                          {(() => {
                            const p = (appRelease.latestVersionName || '1.0.0')
                              .replace(/^v/i, '')
                              .split('.')
                              .map((n) => Number.parseInt(n, 10));
                            return `${Number.isFinite(p[0]) ? p[0] : 1}.${Number.isFinite(p[1]) ? p[1] : 0}.${
                              (Number.isFinite(p[2]) ? p[2] : 0) + 1
                            }`;
                          })()}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                          <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                            Version Name
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="1.0.35"
                            value={appRelease.latestVersionName}
                            onChange={(e) =>
                              setAppRelease((p) => ({ ...p, latestVersionName: e.target.value }))
                            }
                            className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                          />
                        </div>

                        <div>
                          <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                            Build Number
                          </label>
                          <input
                            type="number"
                            min={1}
                            required
                            value={appRelease.latestVersionCode}
                            onChange={(e) =>
                              setAppRelease((p) => ({ ...p, latestVersionCode: Number(e.target.value) }))
                            }
                            className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                          />
                        </div>

                        <div>
                          <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                            Min Supported Build
                          </label>
                          <input
                            type="number"
                            min={1}
                            required
                            value={appRelease.minSupportedVersionCode}
                            onChange={(e) =>
                              setAppRelease((p) => ({
                                ...p,
                                minSupportedVersionCode: Number(e.target.value),
                              }))
                            }
                            className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                          />
                        </div>

                        <div>
                          <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                            File Size (MB)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            min={0}
                            placeholder="14.5"
                            value={appRelease.fileSizeMb}
                            onChange={(e) =>
                              setAppRelease((p) => ({ ...p, fileSizeMb: e.target.value }))
                            }
                            className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                            App Download Page URL
                          </label>
                          <input
                            type="url"
                            required
                            placeholder="https://.../download-app"
                            value={appRelease.websiteDownloadUrl}
                            onChange={(e) =>
                              setAppRelease((p) => ({ ...p, websiteDownloadUrl: e.target.value }))
                            }
                            className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                          />
                        </div>

                        <div>
                          <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                            Direct APK File URL
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="https://.../Learnix-latest.apk"
                            value={appRelease.apkDownloadUrl}
                            onChange={(e) =>
                              setAppRelease((p) => ({ ...p, apkDownloadUrl: e.target.value }))
                            }
                            className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                          />
                        </div>
                      </div>

                      <div>
                        <label className={`block text-xs font-semibold mb-1.5 ${labelText}`}>
                          Release Notes
                        </label>
                        <textarea
                          rows={3}
                          required
                          placeholder="- Performance improvements and UI polish"
                          value={appRelease.releaseNotes}
                          onChange={(e) =>
                            setAppRelease((p) => ({ ...p, releaseNotes: e.target.value }))
                          }
                          className={`w-full rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm outline-none ${inputClass}`}
                        />
                      </div>

                      <div
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border p-4 ${subtleSurface}`}
                      >
                        <div className="space-y-0.5">
                          <div className={`text-xs font-bold ${headingText}`}>Require App Update</div>
                          <div className={`text-xs ${mutedText}`}>
                            Prompt users on older mobile app versions to update to the latest release.
                          </div>
                        </div>

                        <SwitchToggle
                          isDark={isDark}
                          checked={appRelease.forceUpdate}
                          onChange={(v) => setAppRelease((p) => ({ ...p, forceUpdate: v }))}
                          label={appRelease.forceUpdate ? 'Required' : 'Optional'}
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={savingRelease}
                          style={{ color: '#FFFFFF' }}
                          className="w-full sm:w-auto rounded-xl bg-[#1570EF] hover:bg-[#175CD3] px-6 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          {savingRelease ? 'Publishing...' : 'Publish App Update'}
                        </button>
                      </div>
                    </form>

                    {releaseHistory.length > 0 && (
                      <div className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${cardSurface}`}>
                        <h3 className={`font-display text-base font-bold ${headingText}`}>
                          Release History
                        </h3>
                        <div className="space-y-3">
                          {releaseHistory.map((item) => (
                            <div
                              key={item.id}
                              className={`rounded-xl border p-4 space-y-2 ${subtleSurface}`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`rounded-lg px-2.5 py-0.5 text-xs font-bold ${
                                      isDark
                                        ? 'bg-sky-500/15 text-sky-300'
                                        : 'bg-sky-50 text-[#1570EF] border border-sky-200/70'
                                    }`}
                                  >
                                    v{item.versionName}
                                  </span>
                                  <span className={`text-xs ${mutedText}`}>Build {item.versionCode}</span>
                                  {item.fileSizeMb ? (
                                    <span className={`text-xs ${mutedText}`}>· {item.fileSizeMb} MB</span>
                                  ) : null}
                                </div>
                                <span className={`text-xs ${mutedText}`}>
                                  {new Date(item.publishedAt).toLocaleDateString()}
                                </span>
                              </div>
                              <p className={`text-xs whitespace-pre-line leading-relaxed ${bodyText}`}>
                                {item.releaseNotes}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
};
