package com.learnix.app.data;

import com.google.gson.annotations.SerializedName;

import java.util.List;

/**
 * Strongly typed API response & request models matching Learnix Express/Prisma backend.
 */
public final class Models {
    private Models() {}

    public static class AppVersionResponse {
        public AppReleaseInfo release;
    }

    public static class AppReleaseInfo {
        public String platform;
        public int latestVersionCode;
        public String latestVersionName;
        public int minSupportedVersionCode;
        public boolean forceUpdate;
        public String releaseNotes;
        public String websiteDownloadUrl;
        public String apkDownloadUrl;
        public String apkSha256;
        public Double fileSizeMb;
    }

    public static class AuthConfigResponse {
        @SerializedName(value = "googleSignInEnabled", alternate = {"googleEnabled"})
        public boolean googleEnabled;
        @SerializedName(value = "googleWebClientId", alternate = {"googleClientId"})
        public String googleClientId;
    }

    public static class DeviceChallengeResponse {
        public String challengeId;
        public String challenge;
        public int expiresInSeconds;
        public long serverTimeMs;
        public String cloudProjectNumber;
    }

    public static class AuthResponse {
        public User user;
        public String accessToken;
        public String refreshToken;
        public String message;
    }

    public static class MeResponse {
        public User user;
    }

    public static class MessageResponse {
        public boolean ok;
        public String message;
    }

    public static class AcademicProfile {
        public String stream;
        public String level;
        public String version;
        public String batch;
        public String group;
    }

    public static class User {
        public String id;
        public String email;
        public String fullName;
        public String avatarUrl;
        public String bio;
        public Boolean onboardingCompleted;
        public AcademicProfile academicProfile;
        public Boolean googleLinked;
        public String googleId;
        public Boolean hasPassword;
        public String authProvider;
        public String role;
        public Boolean communityJoined;
        public String boundPlatform;
        public String boundExpiresAt;

        public boolean needsOnboarding() {
            return !"ADMIN".equalsIgnoreCase(role) && Boolean.FALSE.equals(onboardingCompleted);
        }
    }

    public static class Category {
        public String id;
        public String name;
        public String slug;
        public String icon;
    }

    public static class CourseTeacher {
        public String id;
        public String slug;
        public String name;
        public String subtitle;
        public String avatarUrl;
    }

    public static class CourseCard {
        public String id;
        public String slug;
        public String title;
        public String subtitle;
        public String thumbnailUrl;
        public String coverUrl;
        public String instructorName;
        public String instructorTitle;
        public List<CourseTeacher> teachers;
        public String className;
        public String batchName;
        public String level;
        public int priceCents;
        public int paidPriceCents;
        public boolean allowFreeEnrollment;
        public Integer originalCents;
        public int discountPercent;
        public int enrollmentCount;
        public boolean isPremium;
        public boolean isFeatured;
        public boolean isPopular;
        public int totalDurationSec;
        public int totalLessons;
        public int demoLessons;
        public double ratingAvg;
        public int ratingCount;
        public Category category;
        public boolean isEnrolled;
        public String enrollmentTier;
        public int progressPercent;
        public int completedLessons;
        public String lastLessonId;
        public String lastLessonTitle;
        public String lastWatchedAt;
    }

    public static class PlatformSection {
        public String slug;
        public String title;
        public String subtitle;
        public List<CourseCard> courses;
    }

    public static class HomeResponse {
        public List<Category> categories;
        public List<CourseCard> featured;
        public List<CourseCard> continueLearning;
        public List<CourseCard> popular;
        public List<CourseCard> recentlyAdded;
        public List<CourseCard> recommended;
        public List<CourseCard> freeDemo;
        public List<CourseCard> premium;
        public List<PlatformSection> platformSections;
        public List<ExamSummary> upcomingExams;
    }

    public static class CoursesSearchResponse {
        public List<CourseCard> courses;
    }

    public static class CourseDetailResponse {
        public CourseDetail course;
    }

    public static class CourseDetail {
        public String id;
        public String slug;
        public String title;
        public String subtitle;
        public String description;
        public String thumbnailUrl;
        public String coverUrl;
        public String instructorName;
        public String instructorTitle;
        public String instructorAvatar;
        public String instructorBio;
        public List<CourseTeacher> teachers;
        public String className;
        public String batchName;
        public String level;
        public int priceCents;
        public int paidPriceCents;
        public boolean allowFreeEnrollment;
        public Integer originalCents;
        public int discountPercent;
        public int enrollmentCount;
        public boolean isPremium;
        public int totalDurationSec;
        public int totalLessons;
        public double ratingAvg;
        public int ratingCount;
        public Category category;
        public boolean isEnrolled;
        public String enrollmentTier;
        public int progressPercent;
        public List<String> features;
        public List<CourseSubject> subjects;
        public List<Chapter> chapters;
        public List<CourseNote> notes;
        public List<ExamSummary> exams;
    }

    public static class CourseSubject {
        public String id;
        public String name;
        public int sortOrder;
        public List<Chapter> chapters;
        public List<CourseNote> notes;
        public List<ExamSummary> exams;
    }

    public static class CourseNote {
        public String id;
        public String title;
        public String topic;
        public String description;
        public String fileUrl;
        public String docFormat;
        public String content;
        public boolean locked;
    }

    public static class Chapter {
        public String id;
        public String subjectId;
        public String title;
        public int sortOrder;
        public List<Lesson> lessons;
    }

    public static class Lesson {
        public String id;
        public String title;
        public String description;
        public String topic;
        public int lectureNumber;
        public String thumbnailUrl;
        public int durationSec;
        public boolean isDemo;
        public boolean allowDownload;
        public boolean canWatch;
        public boolean completed;
        public int watchedSec;
    }

    public static class CouponValidateResponse {
        public boolean valid;
        public String code;
        public int originalCents;
        public int discountCents;
        public int finalCents;
        public String message;
    }

    public static class CheckoutPaymentRef {
        public String id;
        public String provider;
        public String providerPaymentRef;
        public int finalCents;
    }

    public static class CheckoutResponse {
        public String message;
        public boolean enrolled;
        public boolean upgraded;
        public String enrollmentTier;
        public int walletUsedTk;
        public int gatewayPaidTk;
        public int walletBalanceCents;
        public int walletBalanceTk;
        public CheckoutPaymentRef payment;
    }

    public static class CreatorProfile {
        public String slug;
        public String name;
        public String kind; // CREATOR | TEACHER
        public String avatarUrl;
        public String badgeBg;
        public String accentColor;
        public int courseCount;
        public int totalLessons;
        public List<String> batches;
    }

    public static class CreatorsDirectoryResponse {
        public List<CreatorProfile> creators;
        public List<CreatorProfile> teachers;
    }

    public static class CreatorDetailResponse {
        public CreatorProfile creator;
        public List<CourseCard> courses;
    }

    public static class WalletGateways {
        public String bkashNumber;
        public String nagadNumber;
        public Boolean paymentsEnabled;
        public Boolean bkashEnabled;
        public Boolean nagadEnabled;
        public Boolean walletEnabled;
        public Boolean checkoutTimerEnabled;
        public Integer checkoutOfferHours;
    }

    public static class WalletReferralItem {
        public String id;
        public String friendName;
        public int rewardTk;
        public String platform;
        public String createdAt;
    }

    public static class WalletTransactionItem {
        public String id;
        public String type;
        public int amountCents;
        public double amountTk;
        public int balanceAfterTk;
        public String provider;
        public String reference;
        public String senderPhone;
        public String note;
        public String createdAt;
    }

    public static class WalletSummaryResponse {
        public int balanceCents;
        public int balanceTk;
        public String referralCode;
        public int referralRewardTk;
        public Boolean referralEnabled;
        public int totalReferrals;
        public int totalReferralEarnedTk;
        public boolean hasClaimedReferral;
        public String verifiedPhone;
        public WalletGateways paymentGateways;
        public List<WalletReferralItem> referrals;
        public List<WalletTransactionItem> transactions;
    }

    public static class WalletQuickSummary {
        public int balanceCents;
        public int balanceTk;
        public String referralCode;
        public int referralRewardTk;
        public Boolean referralEnabled;
        public int totalReferrals;
        public int totalReferralEarnedTk;
        public boolean hasClaimedReferral;
        public String verifiedPhone;
        public String bkashNumber;
        public String nagadNumber;
    }

    public static class WalletActionResponse {
        public boolean success;
        public String message;
        public int balanceCents;
        public int balanceTk;
        public int rewardTk;
    }

    public static class TrialChallengeResponse {
        public String challengeId;
        public String challenge;
        public int expiresInSeconds;
        public long serverTimeMs;
        public String cloudProjectNumber;
    }

    public static class LessonMaterialItem {
        public String id;
        public String title;
        public String subtitle;
        public String kind;
        public String fileUrl;
        public String docFormat;
        public String content;
    }

    public static class VideoAuthorizeResponse {
        public AuthorizedLesson lesson;
        public PlaybackInfo playback;
        public int resumePositionSec;
        public float savedPlaybackRate;
        public String enrollmentTier;
        public int paidPriceCents;
        public NavigationInfo navigation;
        public PlaylistInfo playlist;
        public List<LessonMaterialItem> materials;
    }

    public static class PlaylistInfo {
        public String title;
        public String courseTitle;
        public String chapterTitle;
        public String courseThumbnailUrl;
        public int currentIndex;
        public int totalLessons;
        public boolean hasMultipleChapters;
        public List<PlaylistLesson> lessons;
        public List<PlaylistLesson> allLessons;
    }

    public static class PlaylistLesson {
        public String id;
        public String title;
        public int durationSec;
        public boolean isDemo;
        public String thumbnailUrl;
        public int lectureNumber;
        public String topic;
        public String chapterId;
        public String chapterTitle;
        public boolean isLocked;
    }

    public static class LessonCommentItem {
        public String id;
        public String content;
        public String createdAt;
        public String userId;
        public String authorName;
        public String authorAvatar;
        public String authorRole;
        public boolean canDelete;
    }

    public static class LessonTeacher {
        public String id;
        public String name;
        public String title;
        public String avatarUrl;
        public String slug;
    }

    public static class LessonMetadataResponse {
        public String lessonId;
        public String teacherProfileId;
        public LessonTeacher teacher;
    }

    public static class AuthorizedLesson {
        public String id;
        public String title;
        public String description;
        public int durationSec;
        public boolean isDemo;
        public boolean allowDownload;
        public String courseId;
        public String courseSlug;
        public String courseTitle;
        public String teacherProfileId;
        public LessonTeacher teacher;
        public String chapterTitle;
        public String thumbnailUrl;
        public String createdAt;
        public int viewCount;
        public int likesCount;
        public boolean likedByMe;
        public int commentsCount;
        public long fileSizeBytes;
        public LessonCommentItem latestComment;
    }

    public static class PlaybackInfo {
        public String bsaHash;
        public String proofSeed;
        public String unlockEndpoint;
        public String streamType;
        public String directDeliveryMode;
        public String directStreamUrl;
        public String directGatewayPath;
        public int expiresInSeconds;
        public List<String> qualities;
        public ProtectionPolicy protectionPolicy;
    }

    public static class ProtectionPolicy {
        public String watermarkText;
        public boolean blockScreenshotsOnNative;
    }

    public static class NavigationInfo {
        public NavLesson prevLesson;
        public NavLesson nextLesson;
    }

    public static class NavLesson {
        public String id;
        public String title;
        public int durationSec;
    }

    public static class BsaUnlockResponse {
        public String deliveryMode; // DRM_SEALED | CDN_EDGE | BSA_PROXY
        public String drmEnvelope;
        public String cdnStreamUrl;
        public String gatewayPath;
        public String streamType;
    }

    public static class NativeDownloadResponse {
        public String downloadId;
        public String lessonId;
        public String lessonTitle;
        public String courseTitle;
        public String courseSlug;
        public String thumbnailUrl;
        public int durationSec;
        public String streamType;
        public String selectedQuality;
        public String downloadUrl;
        public String bsaHash;
        public String proofSeed;
        public long expiresAtMs;
        public long fileSizeBytes;
        public String enrollmentTier;
        public int paidPriceCents;
    }

    public static class LessonLikeResponse {
        public boolean liked;
        public int likesCount;
    }

    public static class LessonCommentsResponse {
        public List<LessonCommentItem> comments;
        public int totalCount;
    }

    public static class SecureDocInitResponse {
        public String mode;
        public String kind;
        public String title;
        public String watermark;
        public long fileSize;
        public int pageCount;
        public float defaultAspectRatio;
        public String seedHex;
        public String streamToken;
        public int chunkSize;
    }

    public static class PostCommentResponse {
        public LessonCommentItem comment;
        public int commentsCount;
    }

    public static class DeleteCommentResponse {
        public boolean deleted;
        public int commentsCount;
    }

    public static class ExamsListResponse {
        public List<ExamSummary> exams;
    }

    public static class ExamSummary {
        public String id;
        public String title;
        public String description;
        public String examType;
        public String subject;
        public String chapterName;
        public String questionFormat;
        public String sourceTag;
        public int durationMinutes;
        public double totalMarks;
        public double negativeMarking;
        public double passingPercent;
        public int questionCount;
    }

    public static class QuestionBankStudyResponse {
        public ExamSummary exam;
        public List<StudyQuestion> questions;
    }

    public static class StudyQuestion {
        public String id;
        public int number;
        public String prompt;
        public List<ExamOption> options;
        public String correctOption;
        public String correctAnswerText;
        public String explanation;
        public double marks;
        public String chapterName;
        public String topic;
        public String questionType;
        public String difficulty;
    }

    public static class ExamStartResponse {
        public String attemptId;
        public ExamSummary exam;
        public String startedAt;
        public String expiresAt;
        public int remainingSeconds;
        public List<ExamQuestion> questions;
    }

    public static class ExamQuestion {
        public String id;
        public String prompt;
        public List<ExamOption> options;
        public double marks;
        public String topic;
        public String selectedOption;
        public boolean markedForReview;
    }

    public static class ExamOption {
        @SerializedName(value = "id", alternate = {"key"})
        public String key;
        public String text;
    }

    public static class ExamSubmitResponse {
        public String attemptId;
        public double score;
        public double maxScore;
        public double accuracyPercent;
        public boolean passed;
    }

    public static class ExamResultResponse {
        public ExamResultAttempt attempt;
        public List<ExamReviewItem> review;
    }

    public static class ExamResultAttempt {
        public String id;
        public double score;
        public double maxScore;
        public double accuracyPercent;
        public int correctCount;
        public int incorrectCount;
        public int unansweredCount;
        public double negativeDeducted;
        public boolean passed;
        public ExamSummary exam;
    }

    public static class ExamReviewItem {
        @SerializedName(value = "id", alternate = {"questionId"})
        public String questionId;
        public String prompt;
        public List<ExamOption> options;
        public String selectedOption;
        public String correctOption;
        public boolean isCorrect;
        public double marksAwarded;
        public double maxMarks;
        public String topic;
        public String explanation;
    }

    public static class SubscriptionHistoryItem {
        public String id;
        public String courseId;
        public String courseSlug;
        public String title;
        public String badge;
        public double amountTaka;
        public String orderRef;
        public String purchasedAt;
    }

    public static class SubscriptionSummary {
        public String activeTier;
        public String badge;
        public String planTitle;
        public Integer remainingDays;
        public boolean isLifetime;
        public String dateISO;
        public int paidCount;
        public List<SubscriptionHistoryItem> history;
    }

    public static class DashboardResponse {
        public WalletQuickSummary wallet;
        public DashboardStats stats;
        public SubscriptionSummary subscription;
        public List<EnrolledCourseItem> enrolledCourses;
        public List<ExamHistoryItem> examHistory;
        public List<NotificationItem> notifications;
    }

    public static class DashboardStats {
        public int enrolledCourses;
        public int completedLessons;
        public int downloadedLessons;
        public int examsTaken;
        public double averageExamScore;
        public int averageCourseProgress;
        public int certificatesEarned;
    }

    public static class EnrolledCourseItem {
        public String courseId;
        public String slug;
        public String title;
        public String thumbnailUrl;
        public String instructorName;
        public String categoryName;
        public int progressPercent;
        public int completedLessons;
        public int totalLessons;
    }

    public static class ExamHistoryItem {
        public String id;
        public String examTitle;
        public double score;
        public double maxScore;
        public double accuracyPercent;
        public boolean passed;
    }

    public static class NotificationItem {
        public String id;
        public String title;
        public String message;
        public String type;
        public String linkUrl;
        public boolean isRead;
        public String createdAt;
    }

    public static class NotificationsResponse {
        public List<NotificationItem> notifications;
        public int unreadCount;
    }

    public static class QuestionBankResponse {
        public QbClassification classification;
        public QbUserSummary userSummary;
        public List<QbModelTestItem> modelTests;
        public List<QbSubjectNode> subjects;
    }

    public static class QbClassification {
        public String className;
        public String groupName;
        public String batchName;
    }

    public static class QbUserSummary {
        public int streakDays;
        public int points;
        public int totalSolved;
        public int totalAttempts;
    }

    public static class QbModelTestItem {
        public String id;
        public String title;
        public String description;
        public String subject;
        public boolean isLive;
        public int durationMinutes;
        public int questionCount;
        public double totalMarks;
    }

    public static class QbSubjectNode {
        public String name;
        public int totalQuestions;
        public int solvedQuestions;
        public int wrongQuestions;
        public java.util.Map<String, Integer> formats;
        public List<QbChapterNode> chapters;
        public List<ExamSummary> exams;
    }

    public static class QbChapterNode {
        public String name;
        public int totalQuestions;
        public int solvedQuestions;
        public int wrongQuestions;
        public List<QbTopicNode> topics;
    }

    public static class QbTopicNode {
        public String name;
        public int totalQuestions;
        public int solvedQuestions;
        public int wrongQuestions;
    }

    public static class CustomExamStartResponse {
        public String examId;
        public String attemptId;
        public String title;
    }

    public static class CommunityConfigResponse {
        public boolean enabled = true;
        public String whatsappChannelUrl;
        public String telegramChannelUrl;
        public String telegramGroupUrl;
    }

    public static class CommunityJoinedResponse {
        public boolean ok;
        public boolean communityJoined;
    }

    public static class PlatformConfig {
        public boolean paymentsEnabled = true;
        public boolean bkashEnabled = true;
        public boolean nagadEnabled = true;
        public boolean walletEnabled = true;
        public boolean checkoutTimerEnabled = true;
        public int checkoutOfferHours = 192;
        public boolean referralEnabled = true;
        public int referralRewardTk = 30;
        public boolean announcementEnabled = false;
        public String announcementTitle;
        public String announcementSubtitle;
        public String announcementCtaLabel;
        public String announcementCtaUrl;
        public String announcementAccent;
        public boolean heroCarouselEnabled = true;
        public int heroAutoSlideSec = 6;
        public boolean creatorsRowEnabled = true;
        public boolean teachersRowEnabled = true;
        public boolean continueLearningEnabled = true;
        public boolean recentlyAddedEnabled = true;
        public List<String> batchFilterPills;
        public String supportWhatsappUrl;
        public String supportTelegramUrl;
        public String supportEmail;
        public String footerDisclaimer;
        public String copyrightText;
    }

    public static class PlatformConfigResponse {
        public PlatformConfig config;
        public WalletGateways paymentGateways;
    }

    public static int resolvePaidCents(int paidPriceCents, int priceCents, Integer originalCents) {
        if (paidPriceCents > 0) return paidPriceCents;
        if (priceCents > 0) return priceCents;
        if (originalCents != null && originalCents > 0) return originalCents;
        return 49900;
    }

    public static int resolveOriginalCents(Integer originalCents, int paidCents) {
        int realPaid = paidCents > 0 ? paidCents : 49900;
        if (originalCents != null && originalCents > realPaid) {
            return originalCents;
        }
        int computed = ((int) Math.ceil((realPaid * 1.65) / 5000.0)) * 5000;
        return Math.max(realPaid + 10000, computed);
    }

    public static int resolveDiscountPercent(int serverDiscountPct, int paidCents, int origCents) {
        if (serverDiscountPct > 0) return serverDiscountPct;
        if (origCents <= 0 || paidCents >= origCents) return 0;
        return Math.max(1, Math.min(95, (int) Math.round(((origCents - paidCents) * 100.0) / origCents)));
    }

    public static String formatPrice(int cents) {
        if (cents <= 0) return "Free";
        if (cents % 100 == 0) {
            return "৳" + (cents / 100);
        }
        return String.format(java.util.Locale.US, "৳%.2f", cents / 100.0);
    }

    public static String formatDuration(int totalSec) {
        if (totalSec <= 0) return "0m";
        int hrs = totalSec / 3600;
        int mins = (totalSec % 3600) / 60;
        if (hrs > 0) return hrs + "h " + mins + "m";
        return Math.max(1, mins) + "m";
    }
}
