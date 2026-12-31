package com.learnix.app.ui.player;

import com.learnix.app.data.Models;

/** Resolves the teacher independently from course and video branding. */
public final class LessonTeacherPresentation {
    private LessonTeacherPresentation() {}

    public static String displayName(Models.LessonTeacher teacher, String fallback) {
        String name = teacher == null ? null : clean(teacher.name);
        return name == null ? fallback : name;
    }

    public static String avatarUrl(Models.LessonTeacher teacher) {
        return teacher == null ? null : clean(teacher.avatarUrl);
    }

    public static String slug(Models.LessonTeacher teacher) {
        return teacher == null ? null : clean(teacher.slug);
    }

    private static String clean(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
