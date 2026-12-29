import React, { useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  ArrowDown,
  ArrowRight,
  BookMarked,
  BookOpen,
  CalendarClock,
  Check,
  Laptop,
  Lock,
  Pause,
  Play,
  PlayCircle,
  Smartphone,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

interface WallpaperScene {
  id: 'dawn' | 'focus' | 'dusk';
  label: string;
  caption: string;
  src: string;
  alt: string;
  fallbackGradient: string;
}

const WALLPAPER_SCENES: WallpaperScene[] = [
  {
    id: 'dawn',
    label: 'Dawn',
    caption: 'Calm horizon light for morning planning',
    src: '/src/assets/images/welcome_dawn_horizon_1798534074054.jpg',
    alt: 'Minimalist lakeside pavilion and misty mountains glowing at calm dawn twilight',
    fallbackGradient: 'from-[#0B1626] via-[#1A2F4A] to-[#2B3E54]',
  },
  {
    id: 'focus',
    label: 'Focus',
    caption: 'Warm studio desk light for deep study',
    src: '/src/assets/images/welcome_focus_studio_1798533926933.jpg',
    alt: 'Minimalist walnut study desk bathed in slanted morning window light beside a linen notebook and brass lamp',
    fallbackGradient: 'from-[#0E1724] via-[#1F2D3F] to-[#342A20]',
  },
  {
    id: 'dusk',
    label: 'Dusk',
    caption: 'Quiet blue hour for evening reflection',
    src: '/src/assets/images/welcome_dusk_sanctuary_1798533925013.jpg',
    alt: 'Alpine lake reflecting deep blue twilight mountains and a quiet amber horizon',
    fallbackGradient: 'from-[#091220] via-[#162742] to-[#25324A]',
  },
];

const SHOWCASE_PLANNING_IMG = '/src/assets/images/showcase_ai_planning_1798533924556.jpg';
const SHOWCASE_STUDY_IMG = '/src/assets/images/showcase_study_notes_1798533925594.jpg';

interface AuthGateProps {
  isSignedInPreview?: boolean;
  justSignedOut?: boolean;
  onBackToApp?: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  isSignedInPreview = false,
  justSignedOut = false,
  onBackToApp,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState('');
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);
  const [autoCycle, setAutoCycle] = useState(true);
  const [scrolled, setScrolled] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!isSignedInPreview) {
      window.scrollTo({ top: 0 });
    }
  }, [isSignedInPreview]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!autoCycle) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveSceneIndex((prev) => (prev + 1) % WALLPAPER_SCENES.length);
    }, 8500);
    return () => window.clearInterval(timer);
  }, [autoCycle]);

  const handleImageError = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const handlePrimaryAction = async () => {
    if (isSignedInPreview && onBackToApp) {
      onBackToApp();
      return;
    }
    setError('');
    setSigningIn(true);
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in was canceled. Choose any Google account whenever you are ready.');
      } else if (code === 'auth/popup-blocked') {
        setError('Your browser blocked the Google sign-in window. Please allow pop-ups and try again.');
      } else if (code === 'auth/network-request-failed') {
        setError('Network connection interrupted. Please check your connection and try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in right now.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const activeScene = WALLPAPER_SCENES[activeSceneIndex];

  return (
    <div className="min-h-screen bg-[#F8F9FB] text-slate-900">
      {/* Sticky Top Bar — strict 3-zone contract */}
      <header
        className={`fixed inset-x-0 top-0 z-40 transition-colors duration-200 ${
          scrolled
            ? 'border-b border-slate-200/90 bg-white/95 text-slate-900 backdrop-blur-md'
            : 'border-b border-white/10 bg-[#08101C]/25 text-white backdrop-blur-sm'
        }`}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#top"
            className="text-lg font-bold tracking-tight whitespace-nowrap shrink-0"
          >
            Daybook
          </a>

          {/* Zone 2: 4 concise single-line text links */}
          <nav
            aria-label="Primary navigation"
            className={`hidden md:flex items-center gap-7 text-sm font-medium ${
              scrolled ? 'text-slate-600' : 'text-white/85'
            }`}
          >
            <a
              href="#ai-studio"
              className={`whitespace-nowrap shrink-0 transition-colors ${
                scrolled ? 'hover:text-slate-900' : 'hover:text-white'
              }`}
            >
              AI Studio
            </a>
            <a
              href="#courses"
              className={`whitespace-nowrap shrink-0 transition-colors ${
                scrolled ? 'hover:text-slate-900' : 'hover:text-white'
              }`}
            >
              Study &amp; Notes
            </a>
            <a
              href="#privacy"
              className={`whitespace-nowrap shrink-0 transition-colors ${
                scrolled ? 'hover:text-slate-900' : 'hover:text-white'
              }`}
            >
              Privacy
            </a>
            <a
              href="#devices"
              className={`whitespace-nowrap shrink-0 transition-colors ${
                scrolled ? 'hover:text-slate-900' : 'hover:text-white'
              }`}
            >
              Devices
            </a>
          </nav>

          {/* Zone 3: 1 primary action */}
          <button
            type="button"
            onClick={() => void handlePrimaryAction()}
            disabled={signingIn}
            className={`min-h-[38px] rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
              scrolled
                ? 'bg-[#1E3A5F] text-white hover:bg-[#162D4A]'
                : 'bg-white text-slate-900 hover:bg-slate-100'
            }`}
          >
            {isSignedInPreview
              ? 'Open Planner'
              : signingIn
                ? 'Signing in...'
                : 'Sign in'}
          </button>
        </div>
      </header>

      {/* Full-Bleed Dynamic Wallpaper Hero */}
      <section
        id="top"
        className="relative flex min-h-[100svh] sm:min-h-[90vh] flex-col justify-between overflow-hidden bg-[#08101C] pt-16 text-white"
      >
        {/* Crossfading Dynamic Wallpaper Layers */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {WALLPAPER_SCENES.map((scene, idx) => {
            const isActive = idx === activeSceneIndex;
            const imgFailed = failedImages[scene.id];
            return (
              <div
                key={scene.id}
                className={`absolute inset-0 transition-opacity duration-[1100ms] ease-out ${
                  isActive ? 'opacity-100' : 'opacity-0'
                }`}
              >
                {!imgFailed ? (
                  <img
                    src={scene.src}
                    alt={scene.alt}
                    referrerPolicy="no-referrer"
                    onError={() => handleImageError(scene.id)}
                    className={`h-full w-full object-cover object-center ${
                      isActive ? 'animate-wallpaper-pan' : ''
                    }`}
                  />
                ) : (
                  <div className={`h-full w-full bg-gradient-to-br ${scene.fallbackGradient}`} />
                )}
              </div>
            );
          })}

          {/* Subtle warm atmospheric light sweep (tasteful, compositor-only) */}
          <div
            className="animate-ambient-drift absolute -top-24 left-1/4 h-[460px] w-[620px] rounded-full blur-3xl"
            style={{
              background:
                'radial-gradient(circle, rgba(217,119,6,0.20) 0%, rgba(30,58,95,0.16) 45%, rgba(8,16,28,0) 75%)',
            }}
          />

          {/* Measured contrast scrims guaranteeing crisp text readability over every scene */}
          <div className="absolute inset-0 bg-gradient-to-r from-[#070E19]/90 via-[#070E19]/64 to-[#070E19]/24" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#070E19]/85 via-transparent to-[#070E19]/35" />
        </div>

        {/* Hero Copy */}
        <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-16 lg:py-24">
          <div className="max-w-2xl">
            <p className="inline-flex items-center gap-2 text-sm font-medium tracking-[0.01em] text-amber-200/95">
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>AI-assisted planner, study studio, and private vault</span>
            </p>

            <h1 className="mt-5 text-[clamp(2.5rem,5.4vw,4.35rem)] font-semibold tracking-tight leading-[1.06] text-white [text-wrap:balance]">
              Clear days, shaped by thoughtful AI.
            </h1>

            <p className="mt-6 max-w-xl text-base leading-relaxed text-slate-100/90 sm:text-lg">
              Plan realistic schedules around fixed classes and sleep, watch course videos beside
              linked notes, turn syllabi into checklists, and keep your diary and expenses locked
              automatically across laptop and phone.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => void handlePrimaryAction()}
                disabled={signingIn}
                className="inline-flex min-h-[48px] items-center justify-center gap-3 rounded-lg bg-white px-6 py-3 text-sm font-semibold text-slate-950 transition-colors duration-200 hover:bg-amber-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {isSignedInPreview ? (
                  <>
                    <span>Open My Planner</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </>
                ) : (
                  <>
                    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="currentColor"
                        d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                      />
                    </svg>
                    <span>{signingIn ? 'Connecting...' : 'Continue with Google'}</span>
                  </>
                )}
              </button>

              <a
                href="#ai-studio"
                className="inline-flex min-h-[48px] items-center gap-2 px-3 py-3 text-sm font-medium text-white/90 transition-colors hover:text-white whitespace-nowrap"
              >
                <span>Explore features</span>
                <ArrowDown className="h-4 w-4 shrink-0" />
              </a>
            </div>

            {justSignedOut && !error && !isSignedInPreview && (
              <p className="mt-4 max-w-md rounded-lg border border-emerald-300/35 bg-emerald-950/45 px-4 py-2.5 text-sm text-emerald-50 backdrop-blur-sm">
                Signed out safely. Select Continue with Google to choose any account.
              </p>
            )}

            {error && (
              <p className="mt-4 max-w-md rounded-lg border border-red-400/40 bg-red-950/60 px-4 py-2.5 text-sm text-red-100 backdrop-blur-sm">
                {error}
              </p>
            )}

            <p className="mt-8 text-xs font-medium text-slate-200/80 tracking-[0.01em]">
              <span>Laptop &amp; mobile</span>
              <span aria-hidden="true" className="mx-2 text-white/40">·</span>
              <span>Real-time cloud sync</span>
              <span aria-hidden="true" className="mx-2 text-white/40">·</span>
              <span>Auto-lock privacy</span>
              <span aria-hidden="true" className="mx-2 text-white/40">·</span>
              <span>Installable home-screen app</span>
            </p>
          </div>
        </div>

        {/* Bottom Dynamic Wallpaper Control Bar */}
        <div className="relative z-10 border-t border-white/10 bg-[#070E19]/40 backdrop-blur-sm">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="inline-flex items-center gap-1 rounded-lg bg-white/10 p-1"
                role="group"
                aria-label="Choose welcome wallpaper scene"
              >
                {WALLPAPER_SCENES.map((scene, idx) => {
                  const active = idx === activeSceneIndex;
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setActiveSceneIndex(idx)}
                      className={`min-h-[30px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-white text-slate-950'
                          : 'text-white/80 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {scene.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-label={autoCycle ? 'Pause wallpaper rotation' : 'Resume wallpaper rotation'}
                onClick={() => setAutoCycle((prev) => !prev)}
                className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-white/85 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
              >
                {autoCycle ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>
            </div>

            <p className="hidden sm:block text-xs text-slate-200/80">
              {activeScene.caption}
            </p>
          </div>
        </div>
      </section>

      {/* Section 2: Asymmetric Bento — Core AI Capabilities */}
      <section id="ai-studio" className="mx-auto max-w-6xl px-6 py-20 lg:py-24">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-[#1E3A5F]">Built for calm momentum</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
            AI handles the organizing so you can focus on doing the work.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-600">
            Every view stays connected without feeling cluttered — from morning task planning and
            school timetable imports to course video notes and private end-of-day reflection.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-12">
          {/* Card 01: Wide editorial image card */}
          <article className="md:col-span-7 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-900">
              {!failedImages.planning ? (
                <img
                  src={SHOWCASE_PLANNING_IMG}
                  alt="Overhead view of an open blank paper planner notebook and brass ruler on dark slate"
                  referrerPolicy="no-referrer"
                  onError={() => handleImageError('planning')}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950">
                  <CalendarClock className="h-10 w-10 text-slate-400" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent" />
            </div>
            <div className="flex flex-1 flex-col p-6 sm:p-7">
              <p className="text-xs font-medium text-[#1E3A5F] tabular-nums">01. AI Day Planning</p>
              <h3 className="mt-2 text-xl font-semibold tracking-tight text-slate-900">
                Conflict-free daily schedules around real life
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                Upload an existing school or college timetable, set your sleep window, and let AI
                rank tasks and build realistic time blocks that avoid every existing commitment.
              </p>
            </div>
          </article>

          {/* Card 02: Study & Notes Studio */}
          <article id="courses" className="md:col-span-5 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-900">
              {!failedImages.study ? (
                <img
                  src={SHOWCASE_STUDY_IMG}
                  alt="Quiet wooden study desk beside a tall window with stacked books and warm brass reading lamp"
                  referrerPolicy="no-referrer"
                  onError={() => handleImageError('study')}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-700 to-slate-900">
                  <PlayCircle className="h-10 w-10 text-slate-300" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/55 via-transparent to-transparent" />
            </div>
            <div className="flex flex-1 flex-col p-6 sm:p-7">
              <p className="text-xs font-medium text-[#1E3A5F] tabular-nums">02. Watch &amp; Notes</p>
              <h3 className="mt-2 text-xl font-semibold tracking-tight text-slate-900">
                Videos and linked notes that adapt to your screen
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                Paste YouTube lectures or web study links directly into your course. On laptop,
                playing automatically expands video and notes side by side. On phone, notes open as
                a tidy dropdown below the video.
              </p>
            </div>
          </article>

          {/* Card 03: Syllabus & AI Notes */}
          <article className="md:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 sm:p-7">
            <div>
              <p className="text-xs font-medium text-[#1E3A5F] tabular-nums">
                03. Subject Syllabus &amp; AI Explanations
              </p>
              <h3 className="mt-2 text-xl font-semibold tracking-tight text-slate-900">
                Break any syllabus into clear steps
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                Keep track of every subject chapter with an interactive completion checklist, and
                ask AI to explain tough notes clearly — then insert or save them right into your
                notebook.
              </p>
            </div>

            <div className="mt-6 divide-y divide-slate-100 border-t border-slate-100 pt-2">
              <div className="flex items-center gap-3 py-2.5 text-sm text-slate-700">
                <Check className="h-4 w-4 shrink-0 text-[#1E3A5F]" aria-hidden="true" />
                <span>AI syllabus checklist breakdown by topic</span>
              </div>
              <div className="flex items-center gap-3 py-2.5 text-sm text-slate-700">
                <BookMarked className="h-4 w-4 shrink-0 text-[#1E3A5F]" aria-hidden="true" />
                <span>Course-linked notebooks synced with Notes</span>
              </div>
              <div className="flex items-center gap-3 py-2.5 text-sm text-slate-700">
                <Sparkles className="h-4 w-4 shrink-0 text-[#1E3A5F]" aria-hidden="true" />
                <span>One-tap AI study explanations saved in place</span>
              </div>
            </div>
          </article>

          {/* Card 04: Calm Daily Summary */}
          <article className="md:col-span-7 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 sm:p-7">
            <div>
              <p className="text-xs font-medium text-[#1E3A5F] tabular-nums">04. Daily Summary Home</p>
              <h3 className="mt-2 text-xl font-semibold tracking-tight text-slate-900">
                Everything due today on a single quiet screen
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                Open Daybook and immediately see your remaining daily, weekly, and monthly course
                targets, today&apos;s to-do list, and only the recharge or bill reminders you chose
                to set — keeping full expense details tucked safely behind your lock.
              </p>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-3">
              <div>
                <p className="text-xs text-slate-500">Course pace</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  Daily, weekly &amp; monthly targets
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Today&apos;s list</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  Prioritized tasks &amp; alerts
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Expense alerts</p>
                <p className="mt-1 text-sm font-semibold text-slate-900">
                  Only reminders you set
                </p>
              </div>
            </div>
          </article>
        </div>
      </section>

      {/* Section 3: Dark Navy Privacy Band */}
      <section id="privacy" className="bg-[#0E1A2B] py-20 text-white lg:py-24">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 px-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <p className="inline-flex items-center gap-2 text-sm font-medium text-amber-200/90">
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Automatic privacy locks</span>
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight leading-tight sm:text-4xl [text-wrap:balance]">
              Locked the moment you step away.
            </h2>
            <p className="mt-4 font-diary text-lg italic leading-relaxed text-slate-300 max-w-lg">
              &ldquo;Keep personal reflections and monthly spending completely separate from your
              daily planner — each protected by its own independent password.&rdquo;
            </p>
          </div>

          <div className="lg:col-span-6 divide-y divide-white/10 border-t border-b border-white/10">
            <div className="flex items-start gap-4 py-6">
              <BookOpen className="mt-1 h-5 w-5 shrink-0 text-amber-200" aria-hidden="true" />
              <div>
                <h3 className="text-base font-semibold text-white">
                  Personal Diary &amp; AI Reflection Companion
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                  Write freely in a serene serif journal with optional AI reflection prompts. It
                  locks automatically every time you switch sections or close the page.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4 py-6">
              <Wallet className="mt-1 h-5 w-5 shrink-0 text-amber-200" aria-hidden="true" />
              <div>
                <h3 className="text-base font-semibold text-white">
                  Monthly Expenses &amp; World Currencies
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                  Track budgets in global currencies with recharge and bill alerts that surface on
                  Home, protected behind a separate password lock that asks every time you return.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Laptop & Mobile Conversion Section */}
      <section id="devices" className="border-t border-slate-200 bg-white py-20 lg:py-24">
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <p className="text-sm font-medium text-[#1E3A5F]">Always in sync</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
                Seamless on both laptop and mobile.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-slate-600 max-w-lg">
                Start planning at your desk and check off targets from your phone. Install Daybook
                directly to your home screen for fast access and reminder notifications.
              </p>

              <div className="mt-8">
                <button
                  type="button"
                  onClick={() => void handlePrimaryAction()}
                  disabled={signingIn}
                  className="inline-flex min-h-[48px] items-center justify-center gap-3 rounded-lg bg-[#1E3A5F] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  {isSignedInPreview ? (
                    <>
                      <span>Return to Planner</span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </>
                  ) : (
                    <>
                      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="currentColor"
                          d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                        />
                      </svg>
                      <span>{signingIn ? 'Connecting...' : 'Start free with Google'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:col-span-6">
              <div className="rounded-xl border border-slate-200 bg-[#F8F9FB] p-6">
                <Laptop className="h-5 w-5 text-[#1E3A5F]" aria-hidden="true" />
                <h3 className="mt-4 text-base font-semibold text-slate-900">On laptop</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Full weekly timetable view, side-by-side Watch &amp; Notes that auto-expands on
                  play, and spacious syllabus note editing.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-[#F8F9FB] p-6">
                <Smartphone className="h-5 w-5 text-[#1E3A5F]" aria-hidden="true" />
                <h3 className="mt-4 text-base font-semibold text-slate-900">On phone</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Installable home-screen app, thumb-friendly navigation, quick reminders, and
                  collapsible Notes right below your course video.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-[#F8F9FB] py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-6 sm:flex-row sm:items-center">
          <span className="text-base font-bold tracking-tight text-slate-900">Daybook</span>
          <div className="flex flex-wrap items-center gap-6 text-xs font-medium text-slate-500">
            <a href="#ai-studio" className="hover:text-slate-900 whitespace-nowrap">
              AI Studio
            </a>
            <a href="#courses" className="hover:text-slate-900 whitespace-nowrap">
              Study &amp; Notes
            </a>
            <a href="#privacy" className="hover:text-slate-900 whitespace-nowrap">
              Privacy
            </a>
            <a href="#devices" className="hover:text-slate-900 whitespace-nowrap">
              Devices
            </a>
          </div>
          <p className="text-xs text-slate-500">
            Calm planning for laptop &amp; mobile
          </p>
        </div>
      </footer>
    </div>
  );
};
