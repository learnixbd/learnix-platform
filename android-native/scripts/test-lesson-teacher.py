import os
import subprocess
import shutil
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
java_home = os.environ.get('JAVA_HOME')
suffix = '.exe' if os.name == 'nt' else ''
javac = str(Path(java_home) / ('bin/javac' + suffix)) if java_home else shutil.which('javac')
java = str(Path(java_home) / ('bin/java' + suffix)) if java_home else shutil.which('java')
if not javac or not java:
    raise SystemExit('Set JAVA_HOME to a JDK or add java and javac to PATH.')
gson_candidates = list((Path.home() / '.gradle/caches/modules-2/files-2.1/com.google.code.gson/gson').glob('*/*/gson-*.jar'))
if not gson_candidates:
    raise SystemExit('Run the Android dependency setup first so Gson is available in the Gradle cache.')
gson = sorted(gson_candidates)[-1]
with tempfile.TemporaryDirectory(prefix='learnix-teacher-') as temporary:
    folder = Path(temporary)
    source = folder / 'TeacherRegression.java'
    source.write_text(r'''
import com.google.gson.Gson;
import com.learnix.app.data.Models;
import com.learnix.app.ui.player.LessonTeacherPresentation;
import java.util.Objects;
public class TeacherRegression {
    static void equal(Object expected, Object actual) {
        if (!Objects.equals(expected, actual)) throw new AssertionError(expected + " != " + actual);
    }
    public static void main(String[] args) {
        Gson gson = new Gson();
        Models.VideoAuthorizeResponse auth = gson.fromJson(
            "{\"lesson\":{\"id\":\"lesson-1\",\"courseTitle\":\"Physics Course\",\"teacherProfileId\":\"a\",\"teacher\":{\"id\":\"a\",\"name\":\" Teacher A \",\"title\":\"Physics\",\"avatarUrl\":\" /a.jpg \",\"slug\":\"teacher-a\"}}}",
            Models.VideoAuthorizeResponse.class);
        equal("a", auth.lesson.teacherProfileId);
        equal("Teacher A", LessonTeacherPresentation.displayName(auth.lesson.teacher, "Instructor"));
        equal("/a.jpg", LessonTeacherPresentation.avatarUrl(auth.lesson.teacher));
        equal("teacher-a", LessonTeacherPresentation.slug(auth.lesson.teacher));
        Models.LessonMetadataResponse update = gson.fromJson(
            "{\"lessonId\":\"lesson-1\",\"teacherProfileId\":\"b\",\"teacher\":{\"id\":\"b\",\"name\":\"Teacher B\",\"avatarUrl\":null,\"slug\":\"teacher-b\"}}",
            Models.LessonMetadataResponse.class);
        equal("Teacher B", LessonTeacherPresentation.displayName(update.teacher, "Instructor"));
        equal(null, LessonTeacherPresentation.avatarUrl(update.teacher));
        equal("teacher-b", LessonTeacherPresentation.slug(update.teacher));
        Models.LessonMetadataResponse removed = gson.fromJson(
            "{\"lessonId\":\"lesson-1\",\"teacherProfileId\":null,\"teacher\":null}", Models.LessonMetadataResponse.class);
        equal("Instructor", LessonTeacherPresentation.displayName(removed.teacher, "Instructor"));
        equal(null, LessonTeacherPresentation.avatarUrl(removed.teacher));
        equal(null, LessonTeacherPresentation.slug(removed.teacher));
        Models.LessonTeacher blank = gson.fromJson("{\"name\":\"  \",\"avatarUrl\":\"  \",\"slug\":\"  \"}", Models.LessonTeacher.class);
        equal("Instructor", LessonTeacherPresentation.displayName(blank, "Instructor"));
        equal(null, LessonTeacherPresentation.avatarUrl(blank));
        equal(null, LessonTeacherPresentation.slug(blank));
        Models.VideoAuthorizeResponse legacy = gson.fromJson("{\"lesson\":{\"courseTitle\":\"Course title\"}}", Models.VideoAuthorizeResponse.class);
        equal("Instructor", LessonTeacherPresentation.displayName(legacy.lesson.teacher, "Instructor"));
        System.out.println("Android teacher models: real Gson mapping, reassignment, photo reset, removal, blank fields, and legacy payload passed.");
    }
}
''', encoding='utf-8')
    subprocess.run([javac, '-cp', str(gson), '-d', str(folder),
        str(root / 'app/src/main/java/com/learnix/app/data/Models.java'),
        str(root / 'app/src/main/java/com/learnix/app/ui/player/LessonTeacherPresentation.java'),
        str(source)], check=True)
    subprocess.run([java, '-cp', str(folder) + os.pathsep + str(gson), 'TeacherRegression'], check=True)
