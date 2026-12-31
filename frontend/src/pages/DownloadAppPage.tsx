import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, resolveApiUrl } from '../lib/api';

interface AppReleaseInfo {
  latestVersionCode: number;
  latestVersionName: string;
  apkDownloadUrl: string;
  fileSizeMb?: string;
}

const SHOTS: ReadonlyArray<readonly [string, string]> = [
  ['/download-shots/shot-0.jpg', 'Splash screen'],
  ['/download-shots/shot-1.jpg', 'Home ও Continue Learning'],
  ['/download-shots/shot-2.jpg', 'প্রশ্নব্যাংক ও আর্কাইভ'],
  ['/download-shots/shot-3.jpg', 'Live Model Test ও Mock Test'],
  ['/download-shots/shot-4.jpg', 'বিষয় বাছাই'],
  ['/download-shots/shot-5.jpg', 'MCQ, CQ ও ভাণ্ডার'],
  ['/download-shots/shot-6.jpg', 'Leaderboard'],
  ['/download-shots/shot-7.jpg', 'Courses'],
  ['/download-shots/shot-8.jpg', 'Creators ও Teachers'],
];

const HERO_LOOP = [1, 3, 4, 5, 7] as const;

const FEATURES: ReadonlyArray<readonly [string, string, string]> = [
  [
    '\u{1F4D6}',
    'All Classes & Top Platforms',
    'Class 6 থেকে HSC & Admission — top educators-দের structured subjects, chapters আর lectures।',
  ],
  [
    '\u26A1',
    'Flagship HD Video Player',
    'Adaptive 144p–1080p streaming, 0.25x–4x speed, glass settings menu, আর double-tap 10s seek।',
  ],
  [
    '\u{1F4E5}',
    'Background Offline Vault',
    'Screen off থাকলেও thumbnails সহ lectures download করো, আর সাথে সাথে offline-এ play করো।',
  ],
  [
    '\u{1F4C4}',
    'LaTeX Question Bank',
    'Board & admission MCQ, ঝকঝকে mathematical LaTeX formula আর step-by-step solution সহ।',
  ],
  [
    '\u{1F4CB}',
    'Timed MCQ Model Tests',
    'Exam-hall countdown timer, instant scorecards, accuracy analytics আর chapter mastery।',
  ],
  [
    '\u{1F319}',
    'Instant Light & Dark Mode',
    'Zero-lag theme switching — দিনে আরামে পড়া আর রাতে revision-এর জন্য।',
  ],
];

const FAQS: ReadonlyArray<readonly [string, string]> = [
  [
    'Course enrollment আর Refer & Earn কীভাবে কাজ করে?',
    'bKash, Nagad বা Learnix Wallet balance দিয়ে (coupon support সহ) যেকোনো course-এ সাথে সাথে enroll করো। তোমার referral code দিয়ে join করা প্রতিটা verified friend-এর জন্য ৳30 wallet balance পাবে।',
  ],
  ['কোন কোন Class আর Batch আছে?', 'Class 6–10, SSC, HSC আর University Admission।'],
  [
    'Internet ছাড়া downloaded video দেখা যাবে?',
    'হ্যাঁ। Offline Vault-এ save করা lectures mobile data ছাড়াই দেখা যায়।',
  ],
  [
    'Learnix কেন direct APK হিসেবে দেওয়া হয়?',
    'Play Store-এর বদলে সরাসরি official server থেকে দেওয়া হয়, তাই Android একবার install permission চায়।',
  ],
  [
    'Website আর Android app-এ progress কি sync হবে?',
    'একই Google account দিয়ে sign in করলে automatically sync হয়।',
  ],
];

const DOWNLOAD_PAGE_CSS = `
.lx-dl-root {
  --ink: #1f2130;
  --mute: #5d6175;
  --pop: #6d35f5;
  --line: #e6e4f0;
  --soft: #f6f4ff;
  --green: #087f4a;
  background: #fff;
  color: var(--ink);
  font: 400 17px/1.7 "Hind Siliguri", sans-serif;
  overflow-x: hidden;
  min-height: 100vh;
}
.lx-dl-root *, .lx-dl-root *::before, .lx-dl-root *::after {
  box-sizing: border-box;
}
.lx-dl-root h1,
.lx-dl-root h2,
.lx-dl-root h3,
.lx-dl-root .big {
  font-family: "Baloo Da 2", sans-serif;
  line-height: 1.25;
  color: var(--ink);
  margin: 0;
}
.lx-dl-root h3 {
  font-size: 1.17em;
  font-weight: 700;
}
.lx-dl-root p {
  margin: 0;
}
.lx-dl-root .w {
  max-width: 1100px;
  margin: auto;
  padding: 0 22px;
}
.lx-dl-root .hero {
  display: grid;
  grid-template-columns: 1.25fr 0.75fr;
  gap: 40px;
  align-items: center;
  padding-top: 56px;
  padding-bottom: 64px;
}
.lx-dl-root .hero > div {
  min-width: 0;
}
.lx-dl-root .pill {
  display: inline-block;
  background: var(--soft);
  border: 1px solid var(--line);
  border-radius: 99px;
  padding: 5px 16px;
  font-weight: 600;
  font-size: 14px;
}
.lx-dl-root h1 {
  font-size: clamp(34px, 5.4vw, 60px);
  font-weight: 700;
  margin: 18px 0;
  animation: lxDlUp 0.7s both;
}
.lx-dl-root h1 span {
  color: var(--pop);
}
.lx-dl-root h2 {
  font-size: clamp(28px, 4vw, 42px);
  font-weight: 700;
}
.lx-dl-root p,
.lx-dl-root .sub {
  color: var(--mute);
}
.lx-dl-root .btn {
  display: inline-block;
  text-decoration: none;
  padding: 14px 26px;
  border-radius: 14px;
  font-weight: 600;
  border: 2px solid var(--line);
  color: var(--ink);
  background: #fff;
  box-shadow: 0 4px 0 var(--line);
  margin: 22px 8px 10px 0;
  transition: transform 0.15s;
}
.lx-dl-root .btn.go {
  background: var(--green);
  border-color: var(--green);
  color: #fff;
  box-shadow: 0 4px 0 #055a34;
}
.lx-dl-root .btn:hover {
  transform: translateY(-2px);
}
.lx-dl-root .btn:active {
  transform: translateY(3px);
  box-shadow: none;
}
.lx-dl-root .stats,
.lx-dl-root .grid-cards {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px;
  margin-top: 26px;
}
.lx-dl-root .card {
  border: 2px solid var(--line);
  border-radius: 20px;
  padding: 22px;
  background: #fff;
  box-shadow: 0 5px 0 var(--line);
}
.lx-dl-root .stats .card {
  padding: 12px 14px;
  font-size: 14px;
  line-height: 1.4;
}
.lx-dl-root .big {
  display: block;
  font-size: 30px;
  font-weight: 800;
}
.lx-dl-root .phone {
  width: 320px;
  max-width: 290px;
  margin: auto;
  border: 9px solid #10121c;
  outline: 2px solid #c9cbd8;
  border-radius: 42px;
  padding: 6px;
  background: #10121c;
  color: #fff;
  font-size: 12px;
  line-height: 1.5;
  box-shadow: 0 40px 70px -20px #2a176655;
}
.lx-dl-root .phone img {
  width: 100%;
  display: block;
  aspect-ratio: 540 / 1100;
  height: auto;
  border-radius: 30px;
  transition: opacity 0.4s;
}
.lx-dl-root section {
  padding: 64px 0;
  border-top: 1px solid var(--line);
}
.lx-dl-root .ico {
  font-size: 30px;
}
.lx-dl-root ol {
  list-style: none;
  display: grid;
  gap: 14px;
  margin: 0;
  padding: 0;
}
.lx-dl-root ol li {
  display: flex;
  gap: 14px;
  align-items: center;
  padding: 16px 20px;
}
.lx-dl-root ol b {
  flex: none;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: var(--pop);
  color: #fff;
  display: grid;
  place-items: center;
}
.lx-dl-root .split {
  display: grid;
  grid-template-columns: 1fr 1.3fr;
  gap: 36px;
}
.lx-dl-root details {
  border-bottom: 1px solid var(--line);
  padding: 18px 0;
}
.lx-dl-root summary {
  cursor: pointer;
  font-weight: 600;
  font-size: 18px;
  color: var(--ink);
}
.lx-dl-root details[open] p {
  animation: lxDlUp 0.35s;
  margin-top: 6px;
}
.lx-dl-root footer {
  border-top: 1px solid var(--line);
  padding: 32px 0;
  font-size: 14px;
}
.lx-dl-root footer a {
  color: var(--ink);
  font-weight: 600;
  margin-right: 18px;
  text-decoration: none;
  display: inline-block;
}
.lx-dl-root footer p {
  margin-top: 8px;
}
.lx-dl-root .rv {
  opacity: 0;
  transform: translateY(24px);
  transition: 0.6s;
}
.lx-dl-root .rv.in {
  opacity: 1;
  transform: none;
}
.lx-dl-root .howto {
  margin-top: 44px;
  text-align: center;
}
.lx-dl-root .howto h3 {
  font-size: 26px;
  margin-bottom: 16px;
}
.lx-dl-root .lx-install-player {
  max-width: 860px;
  margin: auto;
  aspect-ratio: 16 / 9;
  background: var(--soft);
  border: 2px solid var(--line);
  border-radius: 22px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.lx-dl-root .play {
  width: 68px;
  height: 68px;
  border-radius: 50%;
  background: var(--pop);
  color: #fff;
  display: grid;
  place-items: center;
  margin: 0 auto 16px;
  font-size: 22px;
  animation: lxDlRing 2s infinite;
}
.lx-dl-root .lx-shots {
  display: flex;
  gap: 18px;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  padding: 26px 2px 16px;
}
.lx-dl-root .lx-shots figure {
  flex: 0 0 min(240px, 70vw);
  scroll-snap-align: start;
  text-align: center;
  font-weight: 600;
  margin: 0;
  color: var(--ink);
}
.lx-dl-root .lx-shots img {
  width: 100%;
  height: auto;
  border-radius: 24px;
  border: 6px solid var(--ink);
  margin-bottom: 8px;
  display: block;
}
@keyframes lxDlUp {
  from {
    opacity: 0;
    transform: translateY(18px);
  }
}
@keyframes lxDlRing {
  0% {
    box-shadow: 0 0 0 0 #6d35f566;
  }
  100% {
    box-shadow: 0 0 0 22px #6d35f500;
  }
}
@media (max-width: 800px) {
  .lx-dl-root .hero,
  .lx-dl-root .grid-cards,
  .lx-dl-root .split {
    grid-template-columns: minmax(0, 1fr);
  }
  .lx-dl-root .hero {
    padding-top: 32px;
  }
  .lx-dl-root h1 {
    font-size: 32px;
  }
  .lx-dl-root .btn {
    display: block;
    text-align: center;
    margin-right: 0;
  }
  .lx-dl-root .stats {
    gap: 8px;
  }
  .lx-dl-root .phone {
    max-width: 100%;
  }
}
@media (prefers-reduced-motion: reduce) {
  .lx-dl-root *,
  .lx-dl-root *::before,
  .lx-dl-root *::after {
    animation: none !important;
    transition: none !important;
  }
  .lx-dl-root .rv {
    opacity: 1;
    transform: none;
  }
}
`;

export const DownloadAppPage: React.FC = () => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [release, setRelease] = useState<AppReleaseInfo | null>(null);
  const [heroShotIdx, setHeroShotIdx] = useState<number>(HERO_LOOP[0]);
  const [heroFading, setHeroFading] = useState(false);
  const [openFaqs, setOpenFaqs] = useState<boolean[]>(() => FAQS.map((_, i) => i === 0));

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Learnix App Download';

    const fontId = 'lx-dl-google-fonts';
    if (!document.getElementById(fontId)) {
      const link = document.createElement('link');
      link.id = fontId;
      link.rel = 'stylesheet';
      link.href =
        'https://fonts.googleapis.com/css2?family=Baloo+Da+2:wght@600;700;800&family=Hind+Siliguri:wght@400;500;600&display=swap';
      document.head.appendChild(link);
    }

    apiFetch<{ release: AppReleaseInfo }>('/app/version')
      .then((res) => {
        if (res?.release) {
          setRelease(res.release);
        }
      })
      .catch(() => {
        // Fallback to default official APK download endpoint
      });

    return () => {
      document.title = prevTitle;
    };
  }, []);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    let step = 0;
    let fadeTimer: number | null = null;
    const intervalId = window.setInterval(() => {
      setHeroFading(true);
      fadeTimer = window.setTimeout(() => {
        step = (step + 1) % HERO_LOOP.length;
        setHeroShotIdx(HERO_LOOP[step]);
        setHeroFading(false);
      }, 400);
    }, 3500);

    return () => {
      window.clearInterval(intervalId);
      if (fadeTimer !== null) {
        window.clearTimeout(fadeTimer);
      }
    };
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const targets = Array.from(root.querySelectorAll('.rv'));
    if (typeof IntersectionObserver === 'undefined') {
      targets.forEach((el) => el.classList.add('in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
          }
        });
      },
      { threshold: 0.05 }
    );
    targets.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const apkUrl = resolveApiUrl(release?.apkDownloadUrl || '/app/download');
  const versionName = release?.latestVersionName || '1.0.58';
  const fileSizeLabel = release?.fileSizeMb ? `${release.fileSizeMb} MB` : '8.3 MB';

  return (
    <div ref={rootRef} className="lx-dl-root" lang="bn">
      <style>{DOWNLOAD_PAGE_CSS}</style>
      <main>
        <div className="w hero">
          <div>
            <h1>
              <span>Learnix</span> — Class 6 থেকে Admission, সব Classes, Notes &amp; Exams{' '}
              <span>এক Flagship App-এ</span>
            </h1>
            <p>
              Class 6–10 আর SSC/HSC batch থেকে University Admission পর্যন্ত — adaptive HD lectures
              stream করো, encrypted offline videos save করো, আর LaTeX MCQ exam practice করো একটাই
              ultra-fast native Android app-এ।
            </p>
            <a className="btn go apk" href={apkUrl}>
              {'\u2B07'} Download Official APK · v{versionName}
            </a>
            <Link className="btn" to="/courses">
              {'\u{1F4D6}'} Explore Web Catalog
            </Link>
            <p style={{ fontSize: '14px' }}>
              Android 5.0+ · Direct Official APK · Instant Offline Vault · {fileSizeLabel}
            </p>
            <div className="stats">
              <div className="card">
                <span className="big">6–12+</span>
                Classes &amp; Batches
              </div>
              <div className="card">
                <span className="big">1080p</span>
                Adaptive HD &amp; Offline
              </div>
              <div className="card">
                <span className="big">৳30</span>
                Refer &amp; Wallet Bonus
              </div>
            </div>
          </div>
          <div className="phone" id="phone">
            <img
              id="screen"
              src={SHOTS[heroShotIdx][0]}
              alt="Learnix app screen"
              width={540}
              height={1100}
              style={{ opacity: heroFading ? 0 : 1 }}
            />
          </div>
        </div>

        <section>
          <div className="w rv">
            <h2>App-এর ভেতরটা দেখো</h2>
            <p>পাশে swipe করে সবগুলো screen দেখো।</p>
            <div id="shots" className="lx-shots">
              {SHOTS.map(([src, caption]) => (
                <figure key={caption}>
                  <img src={src} alt={caption} width={540} height={1100} loading="lazy" />
                  {caption}
                </figure>
              ))}
            </div>
          </div>
        </section>

        <section>
          <div className="w rv">
            <b style={{ color: 'var(--pop)' }}>App Capabilities</b>
            <h2>Learnix-এ যা যা Built-in আছে</h2>
            <p>বাংলাদেশি board, batch আর admission students-দের জন্য বিশেষভাবে তৈরি।</p>
            <div className="grid-cards" id="features">
              {FEATURES.map(([icon, title, desc]) => (
                <div className="card" key={title}>
                  <div className="ico">{icon}</div>
                  <h3>{title}</h3>
                  <p>{desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section>
          <div className="w rv">
            <b style={{ color: 'var(--pop)' }}>Quick Start</b>
            <h2>মাত্র তিনটা Simple Step-এ Ready</h2>
            <p>
              এক মিনিটের কমে install করো, আর তোমার Google account-এর সাথে automatically sync হবে।
            </p>
            <div className="grid-cards">
              <div className="card">
                <span className="big">01</span>
                <h3>APK Download &amp; Install</h3>
                <p>
                  উপরের download button-এ tap করে verified official Learnix Android package নাও।
                </p>
              </div>
              <div className="card">
                <span className="big">02</span>
                <h3>Google দিয়ে Sign In</h3>
                <p>
                  Google দিয়ে one tap-এ sign in করো, তোমার academic batch select করো, আর course-এ
                  enroll করো।
                </p>
              </div>
              <div className="card">
                <span className="big">03</span>
                <h3>Stream, Download &amp; Ace Exams</h3>
                <p>
                  HD classes দেখো, offline study-র জন্য lessons save করো, আর timed chapter MCQ
                  practice করো।
                </p>
              </div>
            </div>
          </div>
        </section>

        <section>
          <div className="w rv split">
            <div>
              <b style={{ color: 'var(--pop)' }}>Installation Guide</b>
              <h2>প্রথমবার Install করছো?</h2>
              <p>
                Learnix Play Store-এর বদলে সরাসরি আমাদের official server থেকে দেওয়া হয়, তাই Android
                একবার install permission চায়। এটা একদম normal।
              </p>
              <div className="card" style={{ marginTop: '18px' }}>
                {'\u{1F6E1}\uFE0F'} Official Direct Release: এই APK সরাসরি Learnix server থেকে আসে।
                Update সবসময় শুধু এই page থেকেই download করবে।
              </div>
            </div>
            <ol>
              <li className="card">
                <b>1</b>উপরের “Download Official APK” button-এ tap করে package-টা phone-এ save করো।
              </li>
              <li className="card">
                <b>2</b>Downloaded APK file open করো। Android prompt দিলে Settings-এ tap করো।
              </li>
              <li className="card">
                <b>3</b>“Allow from this source” enable করে installer-এ ফিরে যাও।
              </li>
              <li className="card">
                <b>4</b>Install-এ tap করো (Play Protect prompt দিলে “Install anyway” select করো) আর
                Learnix launch করো।
              </li>
            </ol>
          </div>
          <div className="w rv howto">
            <h3>কীভাবে Install করবে, Video দেখো</h3>
            <div id="player" className="lx-install-player">
              <div className="play">{'\u25B6'}</div>
              <p>Install video শীঘ্রই আসছে</p>
            </div>
          </div>
        </section>

        <section>
          <div className="w rv">
            <b style={{ color: 'var(--pop)' }}>Questions &amp; Answers</b>
            <h2>Frequently Asked Questions</h2>
            <p>Install করার আগে সবচেয়ে common প্রশ্নগুলোর পরিষ্কার উত্তর।</p>
            <div id="faq">
              {FAQS.map(([question, answer], idx) => (
                <details
                  key={question}
                  open={openFaqs[idx]}
                  onToggle={(e) => {
                    const nextOpen = e.currentTarget.open;
                    setOpenFaqs((prev) =>
                      prev[idx] === nextOpen ? prev : prev.map((v, i) => (i === idx ? nextOpen : v))
                    );
                  }}
                >
                  <summary>{question}</summary>
                  <p>{answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div className="w">
          <Link to="/help">Help</Link>
          <Link to="/contact">Contact</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/cookies">Cookies</Link>
          <Link to="/dmca">DMCA &amp; Copyright</Link>
          <p>
            Learnix কোনো video বা note host করে না, সেগুলোর মালিকও না। সবই external provider থেকে
            আসে। আমরা শুধু গুছিয়ে দিই। এখানে আপনার কিছু থাকলে, বললেই আমরা সরিয়ে নিই।
          </p>
          <p>© 2026 Learnix</p>
        </div>
      </footer>
    </div>
  );
};
