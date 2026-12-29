import React, { useMemo, useState } from 'react';
import { addDays, differenceInCalendarDays, format } from 'date-fns';
import {
  BookMarked,
  CalendarPlus,
  Check,
  CheckCircle2,
  Circle,
  ExternalLink,
  Globe,
  GraduationCap,
  Link2,
  Loader2,
  PlayCircle,
  Plus,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  COURSE_SOURCES,
  formatMinutesAsHours,
  parseCourseSyllabus,
  SCHEMA_LIMITS,
  type AICourseEstimateResponse,
  type AICoursePlanResponse,
  type AIMaterialsExtractResponse,
  type AIYouTubeUnlockResponse,
  type CourseDraft,
  type CourseItem,
  type CourseMaterial,
  type CourseMaterialDraft,
  type CourseModule,
  type CourseNotebookLink,
  type CourseSourceType,
  type ModuleStatus,
  type Notebook,
  type NotebookAccent,
  type NotePage,
} from '../lib/schema';
import { extractUrlsFromText, parseYouTubeEmbedUrl } from '../lib/mediaLinks';
import { CourseNotesPanel } from './CourseNotesPanel';
import { CourseWatchStudio } from './CourseWatchStudio';
import { CourseMaterialsPanel } from './CourseMaterialsPanel';

interface Props {
  courses: CourseItem[];
  modules: CourseModule[];
  notebooks: Notebook[];
  notes: NotePage[];
  courseLinks: CourseNotebookLink[];
  courseMaterials: CourseMaterial[];
  todayStr: string;
  onCreateCourse: (draft: CourseDraft) => Promise<string>;
  onUpdateCourse: (
    courseId: string,
    draft: Partial<CourseDraft> & { completedLessons?: number }
  ) => Promise<void>;
  onDeleteCourse: (
    courseId: string,
    moduleIds: string[],
    materialIds: string[],
    hasLink: boolean
  ) => Promise<void>;
  onSaveRoadmap: (
    courseId: string,
    oldModuleIds: string[],
    plan: AICoursePlanResponse
  ) => Promise<void>;
  onToggleModuleStatus: (moduleId: string, nextStatus: ModuleStatus) => Promise<void>;
  onAddTargetToTasks: (courseTitle: string, mod: CourseModule) => Promise<void>;
  onCreateCourseFromYouTube: (data: AIYouTubeUnlockResponse) => Promise<string>;
  onCreateCourseFromMaterials: (data: AIMaterialsExtractResponse) => Promise<string>;
  onDistributeMaterialsIntoCourse: (
    courseId: string,
    oldModuleIds: string[],
    existingMaterialUrls: string[],
    result: AIMaterialsExtractResponse
  ) => Promise<void>;
  onLinkNotebook: (courseId: string, notebookId: string) => Promise<void>;
  onUnlinkNotebook: (courseId: string) => Promise<void>;
  onCreateNotebookForCourse: (
    courseId: string,
    data: { title: string; subject: string; description: string; accentColor: NotebookAccent }
  ) => Promise<string>;
  onCreateNote: (
    notebookId: string,
    initial?: { title?: string; content?: string; tags?: string[] }
  ) => Promise<string>;
  onUpdateNote: (
    noteId: string,
    updates: Partial<Pick<NotePage, 'notebookId' | 'title' | 'content' | 'tags' | 'isPinned'>>
  ) => Promise<void>;
  onDeleteNote: (noteId: string) => Promise<void>;
  onAddCourseMaterial: (courseId: string, draft: CourseMaterialDraft) => Promise<void>;
  onToggleCourseMaterial: (material: CourseMaterial) => Promise<void>;
  onDeleteCourseMaterial: (materialId: string) => Promise<void>;
}

const SOURCE_LABEL: Record<CourseSourceType, string> = {
  youtube: 'YouTube Playlist',
  syllabus: 'Course Syllabus',
  book: 'Book / Reading',
  other: 'Other',
};

export const CoursesView: React.FC<Props> = ({
  courses,
  modules,
  notebooks,
  notes,
  courseLinks,
  courseMaterials,
  todayStr,
  onCreateCourse,
  onUpdateCourse,
  onDeleteCourse,
  onSaveRoadmap,
  onToggleModuleStatus,
  onAddTargetToTasks,
  onCreateCourseFromYouTube,
  onCreateCourseFromMaterials,
  onDistributeMaterialsIntoCourse,
  onLinkNotebook,
  onUnlinkNotebook,
  onCreateNotebookForCourse,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
  onAddCourseMaterial,
  onToggleCourseMaterial,
  onDeleteCourseMaterial,
}) => {
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(
    courses[0]?.id || null
  );
  const [courseViewTab, setCourseViewTab] = useState<'targets' | 'watch' | 'materials' | 'notes'>('watch');
  const [selectedVideoUrl, setSelectedVideoUrl] = useState('');
  const [periodTab, setPeriodTab] = useState<'day' | 'week' | 'month'>('day');
  const [studyDaysPerWeek, setStudyDaysPerWeek] = useState(5);

  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<CourseItem | null>(null);
  const [title, setTitle] = useState('');
  const [sourceType, setSourceType] = useState<CourseSourceType>('youtube');
  const [sourceUrl, setSourceUrl] = useState('');
  const [rawSyllabus, setRawSyllabus] = useState('');
  const [totalLessons, setTotalLessons] = useState(20);
  const [totalHours, setTotalHours] = useState(12);
  const [targetCompletionDate, setTargetCompletionDate] = useState(() =>
    format(addDays(new Date(), 30), 'yyyy-MM-dd')
  );
  const [hoursPerWeek, setHoursPerWeek] = useState(6);
  const [availableMinsPerDay, setAvailableMinsPerDay] = useState(60);
  const [availableDaysPerWeek, setAvailableDaysPerWeek] = useState(5);
  const [planningMode, setPlanningMode] = useState<'by_time' | 'by_date'>('by_time');
  const [manualDuration, setManualDuration] = useState(false);
  const [estimatingDuration, setEstimatingDuration] = useState(false);
  const [estimateMeta, setEstimateMeta] = useState<AICourseEstimateResponse | null>(null);
  const [estimateError, setEstimateError] = useState('');
  const [formError, setFormError] = useState('');
  const [savingCourse, setSavingCourse] = useState(false);

  const parsedSyllabus = useMemo(
    () => parseCourseSyllabus(rawSyllabus, sourceType),
    [rawSyllabus, sourceType]
  );

  const effectiveLessons = useMemo(() => {
    if (manualDuration) return Math.max(1, totalLessons || 1);
    if (estimateMeta) return estimateMeta.totalLessons;
    if (parsedSyllabus.lessonCount > 0) return parsedSyllabus.lessonCount;
    return totalLessons || 12;
  }, [manualDuration, totalLessons, estimateMeta, parsedSyllabus]);

  const effectiveHours = useMemo(() => {
    if (manualDuration) return Math.max(0.5, totalHours || 0.5);
    if (estimateMeta) return estimateMeta.totalHours;
    if (parsedSyllabus.estimatedTotalHours > 0) return parsedSyllabus.estimatedTotalHours;
    return totalHours || 6;
  }, [manualDuration, totalHours, estimateMeta, parsedSyllabus]);

  const computedWeeklyHours = useMemo(() => {
    if (planningMode === 'by_time') {
      return Math.max(0.5, Math.round(((availableMinsPerDay * availableDaysPerWeek) / 60) * 10) / 10);
    }
    const daysLeft = Math.max(
      1,
      differenceInCalendarDays(
        new Date(`${targetCompletionDate}T12:00:00`),
        new Date(`${todayStr}T12:00:00`)
      )
    );
    return Math.max(0.5, Math.round((effectiveHours / Math.max(0.5, daysLeft / 7)) * 10) / 10);
  }, [planningMode, availableMinsPerDay, availableDaysPerWeek, targetCompletionDate, todayStr, effectiveHours]);

  const computedTargetDate = useMemo(() => {
    if (planningMode === 'by_date') return targetCompletionDate;
    const weeksNeeded = effectiveHours / Math.max(0.5, computedWeeklyHours);
    const calendarDays = Math.max(1, Math.ceil(weeksNeeded * 7));
    return format(addDays(new Date(`${todayStr}T12:00:00`), calendarDays), 'yyyy-MM-dd');
  }, [planningMode, targetCompletionDate, effectiveHours, computedWeeklyHours, todayStr]);

  const computedDailyNeeded = useMemo(() => {
    if (planningMode === 'by_time') return availableMinsPerDay;
    return Math.max(5, Math.round((computedWeeklyHours * 60) / Math.max(1, availableDaysPerWeek)));
  }, [planningMode, availableMinsPerDay, computedWeeklyHours, availableDaysPerWeek]);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [pendingPlan, setPendingPlan] = useState<AICoursePlanResponse | null>(null);
  const [applyingPlan, setApplyingPlan] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // YouTube link auto-unlock state
  const [ytPanelOpen, setYtPanelOpen] = useState(false);
  const [ytUrl, setYtUrl] = useState('');
  const [ytTitleHint, setYtTitleHint] = useState('');
  const [ytDailyMins, setYtDailyMins] = useState(60);
  const [ytDaysPerWeek, setYtDaysPerWeek] = useState(5);
  const [ytUnlocking, setYtUnlocking] = useState(false);
  const [ytError, setYtError] = useState('');
  const [ytNotice, setYtNotice] = useState<{ courseId: string; text: string } | null>(null);

  const activeCourse = useMemo(() => {
    if (!courses.length) return null;
    return courses.find((c) => c.id === selectedCourseId) || courses[0];
  }, [courses, selectedCourseId]);

  const courseModules = useMemo(() => {
    if (!activeCourse) return [];
    return modules.filter((m) => m.courseId === activeCourse.id);
  }, [modules, activeCourse]);

  const activeCourseMaterials = useMemo(() => {
    if (!activeCourse) return [];
    return courseMaterials.filter((m) => m.courseId === activeCourse.id);
  }, [courseMaterials, activeCourse]);

  const activeCourseLink = useMemo(() => {
    if (!activeCourse) return null;
    return courseLinks.find((l) => l.courseId === activeCourse.id) || null;
  }, [courseLinks, activeCourse]);

  const activeCourseHasYouTube = useMemo(() => {
    if (!activeCourse) return false;
    if (activeCourse.sourceUrl && parseYouTubeEmbedUrl(activeCourse.sourceUrl)) return true;
    return activeCourseMaterials.some((m) => m.kind === 'youtube' && parseYouTubeEmbedUrl(m.url));
  }, [activeCourse, activeCourseMaterials]);

  const linkedNotebookNotesCount = useMemo(() => {
    if (!activeCourseLink) return 0;
    return notes.filter((n) => n.notebookId === activeCourseLink.notebookId).length;
  }, [activeCourseLink, notes]);

  const dailyModules = useMemo(
    () =>
      courseModules
        .filter((m) => m.periodType === 'day')
        .sort((a, b) => a.periodIndex - b.periodIndex),
    [courseModules]
  );
  const weeklyModules = useMemo(
    () =>
      courseModules
        .filter((m) => m.periodType === 'week')
        .sort((a, b) => a.periodIndex - b.periodIndex),
    [courseModules]
  );
  const monthlyModules = useMemo(
    () =>
      courseModules
        .filter((m) => m.periodType === 'month')
        .sort((a, b) => a.periodIndex - b.periodIndex),
    [courseModules]
  );

  const displayedModules =
    periodTab === 'day'
      ? dailyModules
      : periodTab === 'week'
        ? weeklyModules
        : monthlyModules;

  const progressStats = useMemo(() => {
    if (!activeCourse) return null;
    const daysLeft = Math.max(
      1,
      differenceInCalendarDays(
        new Date(`${activeCourse.targetCompletionDate}T12:00:00`),
        new Date(`${todayStr}T12:00:00`)
      )
    );
    const weeksLeft = Math.max(0.5, daysLeft / 7);
    const completedDaily = dailyModules.filter((m) => m.status === 'completed').length;
    const totalDaily = dailyModules.length;
    const completedWeekly = weeklyModules.filter((m) => m.status === 'completed').length;
    const totalWeekly = weeklyModules.length;
    const pct =
      activeCourse.totalLessons > 0
        ? Math.min(100, Math.round((activeCourse.completedLessons / activeCourse.totalLessons) * 100))
        : totalWeekly > 0
          ? Math.round((completedWeekly / totalWeekly) * 100)
          : 0;

    const remainingRatio = Math.max(0, 1 - pct / 100);
    const remainingHours = Math.max(0, activeCourse.totalHours * remainingRatio);
    const neededHrsPerWeek = remainingHours / weeksLeft;
    const neededMinsPerDay = Math.round((neededHrsPerWeek * 60) / studyDaysPerWeek);
    const remainingLessons = Math.max(0, activeCourse.totalLessons - activeCourse.completedLessons);
    const studyDaysLeft = Math.max(1, Math.round(weeksLeft * studyDaysPerWeek));
    const lessonsPerStudyDay = Math.max(
      0.5,
      Math.round((remainingLessons / studyDaysLeft) * 10) / 10
    );

    return {
      daysLeft,
      pct,
      remainingHours: Math.round(remainingHours * 10) / 10,
      neededHrsPerWeek: Math.round(neededHrsPerWeek * 10) / 10,
      neededMinsPerDay,
      lessonsPerStudyDay,
      completedDaily,
      totalDaily,
      completedWeekly,
      totalWeekly,
    };
  }, [activeCourse, dailyModules, weeklyModules, todayStr, studyDaysPerWeek]);

  const openNewCourseModal = () => {
    setEditingCourse(null);
    setTitle('');
    setSourceType('youtube');
    setSourceUrl('');
    setRawSyllabus('');
    setTotalLessons(12);
    setTotalHours(6);
    setTargetCompletionDate(format(addDays(new Date(), 30), 'yyyy-MM-dd'));
    setHoursPerWeek(5);
    setAvailableMinsPerDay(60);
    setAvailableDaysPerWeek(5);
    setPlanningMode('by_time');
    setManualDuration(false);
    setEstimateMeta(null);
    setEstimateError('');
    setFormError('');
    setCourseModalOpen(true);
  };

  const openEditCourseModal = (course: CourseItem) => {
    setEditingCourse(course);
    setTitle(course.title);
    setSourceType(course.sourceType);
    setSourceUrl(course.sourceUrl);
    setRawSyllabus(course.rawSyllabus);
    setTotalLessons(course.totalLessons);
    setTotalHours(course.totalHours);
    setTargetCompletionDate(course.targetCompletionDate);
    setHoursPerWeek(course.hoursPerWeek);
    const inferredDaily = Math.max(
      15,
      Math.min(240, Math.round(((course.hoursPerWeek || 5) * 60) / Math.max(1, studyDaysPerWeek)))
    );
    setAvailableMinsPerDay(inferredDaily);
    setAvailableDaysPerWeek(studyDaysPerWeek);
    setPlanningMode('by_time');
    setManualDuration(false);
    setEstimateMeta(null);
    setEstimateError('');
    setFormError('');
    setCourseModalOpen(true);
  };

  const handleEstimateDurationAI = async () => {
    if (!title.trim() && !rawSyllabus.trim()) {
      setEstimateError('Enter a course title or paste syllabus items first.');
      return;
    }
    setEstimatingDuration(true);
    setEstimateError('');
    try {
      const res = await fetch('/api/ai/course-estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          sourceType,
          sourceUrl: sourceUrl.trim(),
          rawSyllabus,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not estimate duration.');
      const estimate = data as AICourseEstimateResponse;
      setEstimateMeta(estimate);
      setTotalLessons(estimate.totalLessons);
      setTotalHours(estimate.totalHours);
      setManualDuration(false);
    } catch (err) {
      setEstimateError(err instanceof Error ? err.message : 'Unable to estimate duration.');
    } finally {
      setEstimatingDuration(false);
    }
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Enter a course or playlist title.');
      return;
    }
    setSavingCourse(true);
    setFormError('');
    try {
      const draft: CourseDraft = {
        title: title.trim(),
        sourceType,
        sourceUrl: sourceUrl.trim(),
        rawSyllabus,
        totalLessons: effectiveLessons,
        totalHours: effectiveHours,
        targetCompletionDate: computedTargetDate,
        hoursPerWeek: computedWeeklyHours,
      };
      if (editingCourse) {
        await onUpdateCourse(editingCourse.id, draft);
      } else {
        const newId = await onCreateCourse(draft);
        setSelectedCourseId(newId);
        setPendingPlan(null);
      }
      setStudyDaysPerWeek(availableDaysPerWeek);
      setCourseModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save course.');
    } finally {
      setSavingCourse(false);
    }
  };

  const handleGenerateRoadmap = async () => {
    if (!activeCourse) return;
    setAiLoading(true);
    setAiError('');
    setPendingPlan(null);
    try {
      const res = await fetch('/api/ai/course-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeCourse.title,
          sourceType: activeCourse.sourceType,
          sourceUrl: activeCourse.sourceUrl,
          rawSyllabus: activeCourse.rawSyllabus,
          totalLessons: activeCourse.totalLessons,
          totalHours: activeCourse.totalHours,
          startDate: todayStr,
          targetCompletionDate: activeCourse.targetCompletionDate,
          hoursPerWeek: activeCourse.hoursPerWeek,
          studyDaysPerWeek,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not generate roadmap.');
      setPendingPlan(data as AICoursePlanResponse);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI planner.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveRoadmap = async () => {
    if (!activeCourse || !pendingPlan) return;
    setApplyingPlan(true);
    setAiError('');
    try {
      const oldIds = courseModules.map((m) => m.id);
      await onSaveRoadmap(activeCourse.id, oldIds, pendingPlan);
      setPendingPlan(null);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not save roadmap.');
    } finally {
      setApplyingPlan(false);
    }
  };

  const handleDeleteCourse = async () => {
    if (!activeCourse) return;
    const oldIds = courseModules.map((m) => m.id);
    const matIds = activeCourseMaterials.map((m) => m.id);
    await onDeleteCourse(activeCourse.id, oldIds, matIds, Boolean(activeCourseLink));
    setConfirmDelete(false);
    setSelectedCourseId(null);
    setPendingPlan(null);
  };

  const handleUnlockYouTube = async (overrideUrl?: string, overrideHint?: string, overrideMins?: number, overrideDays?: number) => {
    const rawInput = (overrideUrl ?? ytUrl).trim();
    const urls = extractUrlsFromText(rawInput, 12);
    if (urls.length === 0) {
      setYtError('Paste one or more valid YouTube, article, documentation, or PDF links.');
      return;
    }
    setYtUnlocking(true);
    setYtError('');
    try {
      const isSingleYouTube = urls.length === 1 && Boolean(parseYouTubeEmbedUrl(urls[0]));
      if (isSingleYouTube) {
        const res = await fetch('/api/ai/youtube-extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: urls[0],
            titleHint: (overrideHint ?? ytTitleHint).trim(),
            availableMinsPerDay: overrideMins ?? ytDailyMins,
            studyDaysPerWeek: overrideDays ?? ytDaysPerWeek,
            startDate: todayStr,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Could not unlock this YouTube link.');
        const unlocked = data as AIYouTubeUnlockResponse;
        const newId = await onCreateCourseFromYouTube(unlocked);
        setSelectedCourseId(newId);
        setSelectedVideoUrl(unlocked.sourceUrl);
        setStudyDaysPerWeek(overrideDays ?? ytDaysPerWeek);
        setPendingPlan(null);
        setYtNotice({ courseId: newId, text: unlocked.extractionNote });
        setCourseViewTab('watch');
      } else {
        const res = await fetch('/api/ai/materials-extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            urls,
            titleHint: (overrideHint ?? ytTitleHint).trim(),
            availableMinsPerDay: overrideMins ?? ytDailyMins,
            studyDaysPerWeek: overrideDays ?? ytDaysPerWeek,
            startDate: todayStr,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Could not break down these study links.');
        const extracted = data as AIMaterialsExtractResponse;
        const newId = await onCreateCourseFromMaterials(extracted);
        setSelectedCourseId(newId);
        const firstYt = extracted.materials.find((m) => m.kind === 'youtube');
        if (firstYt) setSelectedVideoUrl(firstYt.url);
        setStudyDaysPerWeek(overrideDays ?? ytDaysPerWeek);
        setPendingPlan(null);
        setYtNotice({ courseId: newId, text: extracted.extractionNote });
        setCourseViewTab(firstYt ? 'watch' : 'targets');
      }
      setYtUrl('');
      setYtTitleHint('');
      setYtPanelOpen(false);
      setCourseModalOpen(false);
      setPeriodTab('day');
    } catch (err) {
      setYtError(err instanceof Error ? err.message : 'Unable to unlock links right now.');
    } finally {
      setYtUnlocking(false);
    }
  };

  const renderYouTubeUnlockCard = (compact = false) => (
    <div className="rounded-xl border border-[#1E3A5F]/20 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <Link2 className="h-4 w-4 text-[#1E3A5F]" />
            <span>Paste YouTube or Web Study Links</span>
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
            Drop a YouTube playlist, video, article, documentation, or PDF link (one or multiple lines). Daybook unlocks the topics, embeds videos, and distributes daily targets.
          </p>
        </div>
        {compact && (
          <button
            type="button"
            onClick={() => setYtPanelOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="Close link import"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
        <div className="sm:col-span-8">
          <label htmlFor="yt-url-input" className="sr-only">
            YouTube or web material URLs
          </label>
          <textarea
            id="yt-url-input"
            rows={2}
            value={ytUrl}
            onChange={(e) => setYtUrl(e.target.value)}
            placeholder={'https://www.youtube.com/playlist?list=...\nhttps://developer.mozilla.org/en-US/docs/... (paste one or more links)'}
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none resize-y"
          />
        </div>
        <div className="sm:col-span-4">
          <label htmlFor="yt-hint-input" className="sr-only">
            Optional course title
          </label>
          <input
            id="yt-hint-input"
            type="text"
            maxLength={SCHEMA_LIMITS.courseTitleMax}
            value={ytTitleHint}
            onChange={(e) => setYtTitleHint(e.target.value)}
            placeholder="Optional course title"
            className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-600">Daily time:</span>
          <div className="flex flex-wrap gap-1.5">
            {[30, 45, 60, 90, 120].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => setYtDailyMins(mins)}
                className={`min-h-[32px] rounded-md px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  ytDailyMins === mins
                    ? 'bg-[#1E3A5F] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                }`}
              >
                {formatMinutesAsHours(mins)}
              </button>
            ))}
          </div>
          <select
            aria-label="Study days per week"
            value={ytDaysPerWeek}
            onChange={(e) => setYtDaysPerWeek(Number(e.target.value))}
            className="min-h-[32px] rounded-md border border-slate-300 bg-white px-2 text-xs tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
          >
            {[2, 3, 4, 5, 6, 7].map((d) => (
              <option key={d} value={d}>
                {d}d/wk
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => void handleUnlockYouTube()}
          disabled={ytUnlocking || !ytUrl.trim()}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-55 cursor-pointer whitespace-nowrap"
        >
          {ytUnlocking ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Unlocking playlist...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              <span>Auto-Unlock Syllabus &amp; Build Plan</span>
            </>
          )}
        </button>
      </div>

      {ytError && <p className="text-xs text-red-700">{ytError}</p>}
    </div>
  );

  const isFullWidthWatch = Boolean(activeCourse && courseViewTab === 'watch');

  return (
    <div
      className={
        isFullWidthWatch
          ? 'space-y-4'
          : 'grid grid-cols-1 gap-8 lg:grid-cols-12'
      }
    >
      {/* Compact Horizontal Course Switcher Bar when Watch & Notes uses full MacBook width */}
      {isFullWidthWatch && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1 overflow-x-auto">
            {courses.map((course) => {
              const active = activeCourse?.id === course.id;
              const pct =
                course.totalLessons > 0
                  ? Math.min(100, Math.round((course.completedLessons / course.totalLessons) * 100))
                  : 0;
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => {
                    setSelectedCourseId(course.id);
                    setSelectedVideoUrl('');
                    setPendingPlan(null);
                    setAiError('');
                    setConfirmDelete(false);
                  }}
                  className={`inline-flex min-h-[34px] shrink-0 items-center gap-2 rounded-lg px-3 py-1 text-xs transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 font-semibold text-white'
                      : 'bg-slate-100 font-medium text-slate-700 hover:bg-slate-200/80'
                  }`}
                >
                  <span className="max-w-[180px] truncate">{course.title}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-white/75' : 'text-slate-500'
                    }`}
                  >
                    {pct}%
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={openNewCourseModal}
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-[#1E3A5F] px-3 py-1 text-xs font-medium text-white hover:bg-[#162D4A] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Course</span>
          </button>
        </div>
      )}

      {/* Left Rail: Course List (shown on Targets, Web Links, Notes, or empty state) */}
      <aside className={isFullWidthWatch ? 'hidden' : 'lg:col-span-4 xl:col-span-3 space-y-4'}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Your Courses</h2>
          <button
            type="button"
            onClick={openNewCourseModal}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#1E3A5F] px-3 py-1 text-xs font-medium text-white hover:bg-[#162D4A] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Course</span>
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
          {courses.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <GraduationCap className="mx-auto h-6 w-6 text-slate-300" />
              <p className="mt-2 text-xs leading-relaxed text-slate-500">
                Add a YouTube playlist or syllabus and let AI split it into realistic weekly and monthly targets.
              </p>
            </div>
          ) : (
            courses.map((course) => {
              const active = activeCourse?.id === course.id;
              const pct =
                course.totalLessons > 0
                  ? Math.min(100, Math.round((course.completedLessons / course.totalLessons) * 100))
                  : 0;
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => {
                    setSelectedCourseId(course.id);
                    setSelectedVideoUrl('');
                    setPendingPlan(null);
                    setAiError('');
                    setConfirmDelete(false);
                  }}
                  className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                    active ? 'bg-slate-100' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={`truncate text-sm ${
                        active ? 'font-semibold text-slate-900' : 'font-medium text-slate-800'
                      }`}
                    >
                      {course.title}
                    </span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                      {pct}%
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {SOURCE_LABEL[course.sourceType]} · Due{' '}
                    {format(new Date(`${course.targetCompletionDate}T12:00:00`), 'MMM d')}
                  </p>
                  <div className="mt-2 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-[#1E3A5F] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Course Detail & AI Split Planner */}
      <section className={isFullWidthWatch ? 'space-y-4' : 'lg:col-span-8 xl:col-span-9 space-y-6'}>
        {!activeCourse || !progressStats ? (
          <div className="space-y-5">
            {renderYouTubeUnlockCard(false)}

            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-6 py-10 text-center">
              <GraduationCap className="h-8 w-8 text-slate-300" />
              <h3 className="mt-3 text-base font-semibold text-slate-900">
                Or add a course syllabus manually
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-600">
                Have a PDF outline, book chapters, or custom topics? Add them manually and let Daybook compute your daily, weekly, and monthly pace.
              </p>
              <button
                type="button"
                onClick={openNewCourseModal}
                className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Add Manual Course</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {ytPanelOpen ? (
              renderYouTubeUnlockCard(true)
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Link2 className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
                  <span className="text-xs text-slate-600 truncate">
                    Paste YouTube playlists, videos, articles, or PDF links to auto-build daily targets.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setYtError('');
                    setYtPanelOpen(true);
                  }}
                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#1E3A5F]" />
                  <span>Paste Links</span>
                </button>
              </div>
            )}

            {ytNotice && ytNotice.courseId === activeCourse.id && (
              <div className="flex items-start justify-between gap-3 rounded-lg border border-[#1E3A5F]/20 bg-[#1E3A5F]/5 px-4 py-3 text-xs text-slate-800">
                <span>{ytNotice.text}</span>
                <button
                  type="button"
                  aria-label="Dismiss notice"
                  onClick={() => setYtNotice(null)}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Course Overview Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-500">
                    {SOURCE_LABEL[activeCourse.sourceType]} · Target{' '}
                    {format(new Date(`${activeCourse.targetCompletionDate}T12:00:00`), 'MMMM d, yyyy')}
                  </p>
                  <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
                    {activeCourse.title}
                  </h2>
                  {activeCourse.sourceUrl && (
                    <a
                      href={activeCourse.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[#1E3A5F] hover:underline"
                    >
                      <span>Open playlist / syllabus link</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {activeCourseHasYouTube && courseViewTab !== 'watch' && (
                    <button
                      type="button"
                      onClick={() => setCourseViewTab('watch')}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#162D4A] cursor-pointer whitespace-nowrap"
                    >
                      <PlayCircle className="h-3.5 w-3.5" />
                      <span>Watch &amp; Notes</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditCourseModal(activeCourse)}
                    className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Edit Details
                  </button>
                  {!confirmDelete ? (
                    <button
                      type="button"
                      aria-label="Delete course"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCourse()}
                        className="rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Pace Metrics Row */}
              <div className="grid grid-cols-2 gap-5 border-t border-b border-slate-100 py-4 sm:grid-cols-4 tabular-nums">
                <div>
                  <div className="text-xl font-semibold text-slate-900">{progressStats.pct}%</div>
                  <div className="text-xs text-slate-500">
                    {activeCourse.completedLessons} / {activeCourse.totalLessons} lessons
                  </div>
                </div>
                <div>
                  <div className="text-xl font-semibold text-slate-900">
                    {progressStats.neededMinsPerDay} min/day
                  </div>
                  <div className="text-xs text-slate-500">
                    To finish ({studyDaysPerWeek}d/week)
                  </div>
                </div>
                <div>
                  <div className="text-xl font-semibold text-slate-900">
                    {progressStats.neededHrsPerWeek} hrs/wk
                  </div>
                  <div className="text-xs text-slate-500">
                    {progressStats.remainingHours} hrs remaining
                  </div>
                </div>
                <div>
                  <div className="text-xl font-semibold text-slate-900">
                    {progressStats.daysLeft}d
                  </div>
                  <div className="text-xs text-slate-500">Until target date</div>
                </div>
              </div>

              {/* Daily Target Highlight Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="flex items-center gap-2.5 text-sm font-medium text-slate-900 tabular-nums">
                  <Target className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
                  <span>
                    Daily Target: <span className="text-[#1E3A5F]">{progressStats.neededMinsPerDay} min/day</span> · ~{progressStats.lessonsPerStudyDay}{' '}
                    {progressStats.lessonsPerStudyDay === 1 ? 'lesson' : 'lessons'}/day · {studyDaysPerWeek} days/wk
                  </span>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  {activeCourse.totalHours}h total course
                </span>
              </div>

              {/* Progress stepper & AI trigger */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-xs font-medium text-slate-600">
                    Completed lessons:
                    <input
                      type="number"
                      min={0}
                      max={activeCourse.totalLessons || 500}
                      value={activeCourse.completedLessons}
                      onChange={(e) =>
                        void onUpdateCourse(activeCourse.id, {
                          completedLessons: Math.max(
                            0,
                            Math.min(activeCourse.totalLessons || 500, Number(e.target.value) || 0)
                          ),
                        })
                      }
                      className="ml-2 w-20 min-h-[36px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                    />
                  </label>

                  <label className="text-xs font-medium text-slate-600">
                    Study days/wk:
                    <select
                      value={studyDaysPerWeek}
                      onChange={(e) => setStudyDaysPerWeek(Number(e.target.value))}
                      className="ml-2 min-h-[36px] rounded-md border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                    >
                      {[2, 3, 4, 5, 6, 7].map((d) => (
                        <option key={d} value={d}>
                          {d} days
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => void handleGenerateRoadmap()}
                  disabled={aiLoading}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#1E3A5F] px-4 py-2 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  {aiLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Splitting course...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>
                        {courseModules.length > 0 ? 'Rebuild AI Roadmap' : 'Split into Daily, Weekly & Monthly'}
                      </span>
                    </>
                  )}
                </button>
              </div>

              {(activeCourse.aiSummary || activeCourse.aiPaceNote) && !pendingPlan && (
                <div className="rounded-lg bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700 space-y-1">
                  {activeCourse.aiSummary && <p>{activeCourse.aiSummary}</p>}
                  {activeCourse.aiPaceNote && (
                    <p className="text-xs font-medium text-[#1E3A5F]">{activeCourse.aiPaceNote}</p>
                  )}
                </div>
              )}

              {aiError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  {aiError}
                </div>
              )}
            </div>

            {/* Course Workspace Tabs */}
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1.5">
              {[
                { id: 'watch' as const, label: 'Watch & Notes', icon: PlayCircle },
                { id: 'targets' as const, label: `Targets (${dailyModules.length + weeklyModules.length + monthlyModules.length})`, icon: Target },
                { id: 'materials' as const, label: `Web Links (${activeCourseMaterials.length})`, icon: Globe },
                {
                  id: 'notes' as const,
                  label: activeCourseLink ? `Notes (${linkedNotebookNotesCount})` : 'Connect Notes',
                  icon: BookMarked,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = courseViewTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCourseViewTab(tab.id)}
                    className={`inline-flex min-h-[36px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#1E3A5F] text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {courseViewTab === 'watch' && (
              <CourseWatchStudio
                course={activeCourse}
                materials={activeCourseMaterials}
                notebooks={notebooks}
                notes={notes}
                linkedNotebookId={activeCourseLink?.notebookId || null}
                selectedVideoUrl={selectedVideoUrl}
                onSelectVideoUrl={setSelectedVideoUrl}
                onQuickAddVideo={(draft) => onAddCourseMaterial(activeCourse.id, draft)}
                onLinkNotebook={onLinkNotebook}
                onUnlinkNotebook={onUnlinkNotebook}
                onCreateNotebookForCourse={onCreateNotebookForCourse}
                onCreateNote={onCreateNote}
                onUpdateNote={onUpdateNote}
                onDeleteNote={onDeleteNote}
              />
            )}

            {courseViewTab === 'materials' && (
              <CourseMaterialsPanel
                course={activeCourse}
                materials={activeCourseMaterials}
                todayStr={todayStr}
                studyDaysPerWeek={studyDaysPerWeek}
                dailyMinutesBudget={progressStats.neededMinsPerDay || 60}
                onAddMaterial={(draft) => onAddCourseMaterial(activeCourse.id, draft)}
                onToggleMaterial={onToggleCourseMaterial}
                onDeleteMaterial={onDeleteCourseMaterial}
                onWatchYouTube={(url) => {
                  setSelectedVideoUrl(url);
                  setCourseViewTab('watch');
                }}
                onDistributeIntoCourse={async (result) => {
                  const oldIds = courseModules.map((m) => m.id);
                  const existingUrls = activeCourseMaterials.map((m) => m.url);
                  await onDistributeMaterialsIntoCourse(
                    activeCourse.id,
                    oldIds,
                    existingUrls,
                    result
                  );
                  setPeriodTab('day');
                  setCourseViewTab('targets');
                }}
              />
            )}

            {courseViewTab === 'notes' && (
              <CourseNotesPanel
                courseId={activeCourse.id}
                courseTitle={activeCourse.title}
                notebooks={notebooks}
                notes={notes}
                linkedNotebookId={activeCourseLink?.notebookId || null}
                onLinkNotebook={onLinkNotebook}
                onUnlinkNotebook={onUnlinkNotebook}
                onCreateNotebookForCourse={onCreateNotebookForCourse}
                onCreateNote={onCreateNote}
                onUpdateNote={onUpdateNote}
                onDeleteNote={onDeleteNote}
              />
            )}

            {/* Unsaved AI Proposal Preview */}
            {courseViewTab === 'targets' && pendingPlan && (
              <div className="rounded-xl border border-[#1E3A5F]/30 bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Proposed AI Study Roadmap
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                      Requires {pendingPlan.requiredDailyMinutes} min/day ·{' '}
                      {pendingPlan.requiredWeeklyHours} hrs/week ·{' '}
                      {pendingPlan.isRealistic ? 'Fits your availability' : 'Tighter than your weekly goal'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingPlan(null)}
                      className="min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200/70 cursor-pointer"
                    >
                      Discard
                    </button>
                    <button
                      type="button"
                      disabled={applyingPlan}
                      onClick={() => void handleSaveRoadmap()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>{applyingPlan ? 'Saving...' : 'Save Roadmap'}</span>
                    </button>
                  </div>
                </div>

                <div className="p-6 space-y-5">
                  <div className="space-y-1.5 text-sm leading-relaxed text-slate-700">
                    <p>{pendingPlan.summary}</p>
                    <p className="font-medium text-[#1E3A5F]">{pendingPlan.paceRecommendation}</p>
                    {pendingPlan.adjustmentTip && (
                      <p className="text-xs text-slate-500">{pendingPlan.adjustmentTip}</p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                    <div>
                      <h4 className="text-xs font-semibold text-slate-500 mb-2">
                        Daily Targets ({pendingPlan.dailyTargets?.length || 0})
                      </h4>
                      <div className="divide-y divide-slate-100 border-t border-b border-slate-200 max-h-72 overflow-y-auto">
                        {(pendingPlan.dailyTargets || []).length === 0 ? (
                          <p className="py-4 text-xs text-slate-500">
                            No daily breakdown included in this preview.
                          </p>
                        ) : (
                          (pendingPlan.dailyTargets || []).map((d, idx) => (
                            <div key={idx} className="py-3">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-xs font-medium text-slate-500">
                                  {d.periodLabel}
                                </span>
                                <span className="font-mono text-xs text-slate-500 tabular-nums">
                                  {d.estimatedMinutes}m
                                </span>
                              </div>
                              <p className="mt-0.5 text-sm font-medium text-slate-900">{d.title}</p>
                              <p className="mt-0.5 text-xs text-[#1E3A5F]">{d.dailyEffort}</p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div>
                      <h4 className="text-xs font-semibold text-slate-500 mb-2">
                        Weekly Targets ({pendingPlan.weeklyTargets.length})
                      </h4>
                      <div className="divide-y divide-slate-100 border-t border-b border-slate-200 max-h-72 overflow-y-auto">
                        {pendingPlan.weeklyTargets.map((w, idx) => (
                          <div key={idx} className="py-3">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-xs font-medium text-slate-500">
                                {w.periodLabel}
                              </span>
                              <span className="font-mono text-xs text-slate-500 tabular-nums">
                                {Math.round((w.estimatedMinutes / 60) * 10) / 10}h
                              </span>
                            </div>
                            <p className="mt-0.5 text-sm font-medium text-slate-900">{w.title}</p>
                            <p className="mt-0.5 text-xs text-[#1E3A5F]">{w.dailyEffort}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <h4 className="text-xs font-semibold text-slate-500 mb-2">
                        Monthly Targets ({pendingPlan.monthlyTargets.length})
                      </h4>
                      <div className="divide-y divide-slate-100 border-t border-b border-slate-200 max-h-72 overflow-y-auto">
                        {pendingPlan.monthlyTargets.map((m, idx) => (
                          <div key={idx} className="py-3">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-xs font-medium text-slate-500">
                                {m.periodLabel}
                              </span>
                              <span className="font-mono text-xs text-slate-500 tabular-nums">
                                {m.lessonsCount} lessons
                              </span>
                            </div>
                            <p className="mt-0.5 text-sm font-medium text-slate-900">{m.title}</p>
                            <p className="mt-0.5 text-xs text-[#1E3A5F]">{m.dailyEffort}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Saved Roadmap Targets */}
            {courseViewTab === 'targets' && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-3.5">
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setPeriodTab('day')}
                    className={`min-h-[32px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      periodTab === 'day'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Daily ({dailyModules.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeriodTab('week')}
                    className={`min-h-[32px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      periodTab === 'week'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Weekly ({weeklyModules.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeriodTab('month')}
                    className={`min-h-[32px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      periodTab === 'month'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Monthly ({monthlyModules.length})
                  </button>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  {periodTab === 'day'
                    ? `${progressStats.completedDaily} / ${progressStats.totalDaily} days done`
                    : `${progressStats.completedWeekly} / ${progressStats.totalWeekly} weeks done`}
                </span>
              </div>

              {displayedModules.length === 0 ? (
                <div className="px-6 py-12 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-800">
                    No {periodTab === 'day' ? 'daily' : periodTab === 'week' ? 'weekly' : 'monthly'} targets saved yet.
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {periodTab === 'day' && progressStats.remainingHours > 0
                      ? `Based on your deadline, aim for ~${progressStats.neededMinsPerDay} min/day (~${progressStats.lessonsPerStudyDay} lessons/day). Click "${courseModules.length > 0 ? 'Rebuild AI Roadmap' : 'Split into Daily, Weekly & Monthly'}" above for exact day-by-day milestones.`
                      : 'Click "Split into Daily, Weekly & Monthly" above to generate a structured study plan.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {displayedModules.map((mod) => {
                    const done = mod.status === 'completed';
                    return (
                      <div key={mod.id} className="flex items-start gap-3 px-6 py-4">
                        <button
                          type="button"
                          aria-label={done ? 'Mark incomplete' : 'Mark complete'}
                          onClick={() =>
                            void onToggleModuleStatus(mod.id, done ? 'pending' : 'completed')
                          }
                          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-[#1E3A5F] cursor-pointer"
                        >
                          {done ? (
                            <CheckCircle2 className="h-5 w-5 text-[#1E3A5F]" />
                          ) : (
                            <Circle className="h-5 w-5" />
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-xs font-medium text-slate-500">
                              {mod.periodLabel}
                            </span>
                            <span className="font-mono text-xs text-slate-500 tabular-nums">
                              {mod.lessonsCount} {mod.lessonsCount === 1 ? 'lesson' : 'lessons'} ·{' '}
                              {mod.periodType === 'day'
                                ? `${mod.estimatedMinutes} min`
                                : `${Math.round((mod.estimatedMinutes / 60) * 10) / 10} hrs`}
                            </span>
                          </div>
                          <h4
                            className={`mt-0.5 text-sm font-semibold ${
                              done ? 'text-slate-400 line-through' : 'text-slate-900'
                            }`}
                          >
                            {mod.title}
                          </h4>
                          {mod.dailyEffort && (
                            <p className="mt-1 text-xs font-medium text-[#1E3A5F]">
                              Pace: {mod.dailyEffort}
                            </p>
                          )}
                          {mod.topics && (
                            <ul className="mt-2 space-y-1 text-xs leading-relaxed text-slate-600">
                              {mod.topics
                                .split('\n')
                                .map((line) => line.replace(/^[-•*]\s*/, '').trim())
                                .filter(Boolean)
                                .map((line, i) => (
                                  <li key={i}>{line}</li>
                                ))}
                            </ul>
                          )}
                        </div>

                        {(mod.periodType === 'day' || mod.periodType === 'week') && !done && (
                          <button
                            type="button"
                            onClick={() => void onAddTargetToTasks(activeCourse.title, mod)}
                            className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                            title={
                              mod.periodType === 'day'
                                ? "Add this day's target to your daily task planner"
                                : "Add this week's target to your daily task planner"
                            }
                          >
                            <CalendarPlus className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Add Task</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            )}
          </>
        )}
      </section>

      {/* Add / Edit Course Modal */}
      {courseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-0 sm:p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl sm:rounded-xl border border-slate-200 bg-white overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingCourse ? 'Edit Course' : 'Add Course or Playlist'}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setCourseModalOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCourse} className="flex flex-1 flex-col overflow-hidden">
              <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
                {!editingCourse && (
                  <div className="rounded-xl border border-[#1E3A5F]/20 bg-slate-50/70 p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                        <Link2 className="h-3.5 w-3.5 text-[#1E3A5F]" />
                        <span>Quick YouTube Auto-Unlock</span>
                      </span>
                      <span className="text-[11px] text-slate-500">Skips typing syllabus</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="url"
                        value={sourceUrl}
                        onChange={(e) => setSourceUrl(e.target.value)}
                        placeholder="Paste YouTube playlist or video URL..."
                        className="flex-1 min-w-[200px] min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={ytUnlocking || !sourceUrl.trim()}
                        onClick={() =>
                          void handleUnlockYouTube(
                            sourceUrl,
                            title,
                            availableMinsPerDay,
                            availableDaysPerWeek
                          )
                        }
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {ytUnlocking ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Unlocking...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>Auto-Unlock</span>
                          </>
                        )}
                      </button>
                    </div>
                    {ytError && <p className="text-xs text-red-700">{ytError}</p>}
                  </div>
                )}

                <div>
                  <label htmlFor="c-title" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Course or playlist name
                  </label>
                  <input
                    id="c-title"
                    type="text"
                    autoFocus
                    maxLength={SCHEMA_LIMITS.courseTitleMax}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., CS50 Introduction to Python"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="c-source" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Format
                  </label>
                  <select
                    id="c-source"
                    value={sourceType}
                    onChange={(e) => setSourceType(e.target.value as CourseSourceType)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  >
                    {COURSE_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {SOURCE_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="c-syllabus" className="block text-xs font-medium text-slate-600 mb-1.5">
                    Paste playlist video titles or syllabus (include durations if known)
                  </label>
                  <textarea
                    id="c-syllabus"
                    rows={5}
                    maxLength={SCHEMA_LIMITS.courseSyllabusMax}
                    value={rawSyllabus}
                    onChange={(e) => {
                      setRawSyllabus(e.target.value);
                      if (estimateMeta) setEstimateMeta(null);
                    }}
                    placeholder={'1. Variables and Data Types (35m)\n2. Conditionals and Loops 45:20\n3. Functions and Modules (1h 10m)\n...'}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none resize-y"
                  />
                </div>

                {/* Auto-calculated course duration block */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Auto-calculated Course Duration
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                        {effectiveLessons} {effectiveLessons === 1 ? 'lesson' : 'lessons'} ·{' '}
                        {formatMinutesAsHours(effectiveHours * 60)} total
                        {estimateMeta
                          ? ` (${estimateMeta.confidence} AI estimate)`
                          : parsedSyllabus.source === 'exact'
                            ? ' (summed from durations)'
                            : parsedSyllabus.source === 'mixed'
                              ? ' (detected + estimated)'
                              : parsedSyllabus.source === 'inferred'
                                ? ' (auto-estimated)'
                                : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleEstimateDurationAI()}
                        disabled={estimatingDuration || (!title.trim() && !rawSyllabus.trim())}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#162D4A] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        {estimatingDuration ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Calculating...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>Estimate with AI</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!manualDuration) {
                            setTotalLessons(effectiveLessons);
                            setTotalHours(effectiveHours);
                          }
                          setManualDuration((prev) => !prev);
                        }}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                      >
                        {manualDuration ? 'Use Auto' : 'Adjust'}
                      </button>
                    </div>
                  </div>

                  {estimateMeta?.reasoning && (
                    <p className="text-xs leading-relaxed text-slate-600 border-t border-slate-200 pt-2">
                      {estimateMeta.reasoning}
                    </p>
                  )}
                  {estimateError && <p className="text-xs text-red-700">{estimateError}</p>}

                  {manualDuration && (
                    <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3">
                      <div>
                        <label htmlFor="c-lessons" className="block text-[11px] font-medium text-slate-600 mb-1">
                          Lessons/videos
                        </label>
                        <input
                          id="c-lessons"
                          type="number"
                          min={1}
                          max={500}
                          value={totalLessons}
                          onChange={(e) => setTotalLessons(Number(e.target.value) || 1)}
                          className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="c-hours" className="block text-[11px] font-medium text-slate-600 mb-1">
                          Total hours
                        </label>
                        <input
                          id="c-hours"
                          type="number"
                          step="0.5"
                          min={0.5}
                          max={1000}
                          value={totalHours}
                          onChange={(e) => setTotalHours(Number(e.target.value) || 0.5)}
                          className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Ask how much time the user can give */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-900">
                      How much time can you give to this?
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setPlanningMode((prev) => (prev === 'by_time' ? 'by_date' : 'by_time'))
                      }
                      className="text-xs font-medium text-[#1E3A5F] hover:underline cursor-pointer"
                    >
                      {planningMode === 'by_time' ? 'Pick a deadline instead' : 'Set daily time instead'}
                    </button>
                  </div>

                  {planningMode === 'by_time' ? (
                    <>
                      <div className="flex flex-wrap gap-1.5">
                        {[30, 45, 60, 90, 120].map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => setAvailableMinsPerDay(mins)}
                            className={`min-h-[34px] rounded-md px-3 text-xs font-medium transition-colors cursor-pointer ${
                              availableMinsPerDay === mins
                                ? 'bg-[#1E3A5F] text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                            }`}
                          >
                            {formatMinutesAsHours(mins)}/day
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="c-daily-mins" className="block text-[11px] font-medium text-slate-600 mb-1">
                            Custom minutes / day
                          </label>
                          <input
                            id="c-daily-mins"
                            type="number"
                            min={15}
                            max={480}
                            step={15}
                            value={availableMinsPerDay}
                            onChange={(e) => setAvailableMinsPerDay(Math.max(15, Number(e.target.value) || 30))}
                            className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label htmlFor="c-days-wk" className="block text-[11px] font-medium text-slate-600 mb-1">
                            Study days / week
                          </label>
                          <select
                            id="c-days-wk"
                            value={availableDaysPerWeek}
                            onChange={(e) => setAvailableDaysPerWeek(Number(e.target.value))}
                            className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                          >
                            {[2, 3, 4, 5, 6, 7].map((d) => (
                              <option key={d} value={d}>
                                {d} days / week
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 tabular-nums">
                        At <strong className="font-semibold text-slate-900">{formatMinutesAsHours(availableMinsPerDay)}/day</strong> ({computedWeeklyHours} hrs/week), you&apos;ll finish around{' '}
                        <strong className="font-semibold text-[#1E3A5F]">
                          {format(new Date(`${computedTargetDate}T12:00:00`), 'MMMM d, yyyy')}
                        </strong>
                        .
                      </p>
                    </>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="c-date" className="block text-[11px] font-medium text-slate-600 mb-1">
                            Target finish date
                          </label>
                          <input
                            id="c-date"
                            type="date"
                            value={targetCompletionDate}
                            onChange={(e) => setTargetCompletionDate(e.target.value)}
                            className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label htmlFor="c-days-wk2" className="block text-[11px] font-medium text-slate-600 mb-1">
                            Study days / week
                          </label>
                          <select
                            id="c-days-wk2"
                            value={availableDaysPerWeek}
                            onChange={(e) => setAvailableDaysPerWeek(Number(e.target.value))}
                            className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                          >
                            {[2, 3, 4, 5, 6, 7].map((d) => (
                              <option key={d} value={d}>
                                {d} days / week
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 tabular-nums">
                        To finish by that date, plan about{' '}
                        <strong className="font-semibold text-[#1E3A5F]">
                          {formatMinutesAsHours(computedDailyNeeded)}/day
                        </strong>{' '}
                        ({computedWeeklyHours} hrs/week).
                      </p>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="c-url" className="block text-xs font-medium text-slate-600 mb-1.5">
                    YouTube playlist or course URL (optional)
                  </label>
                  <input
                    id="c-url"
                    type="url"
                    maxLength={SCHEMA_LIMITS.courseUrlMax}
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://www.youtube.com/playlist?list=..."
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#1E3A5F] focus:outline-none"
                  />
                </div>

                {formError && <p className="text-sm text-red-700">{formError}</p>}
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
                <button
                  type="button"
                  onClick={() => setCourseModalOpen(false)}
                  className="min-h-[42px] rounded-lg px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingCourse}
                  className="min-h-[42px] rounded-lg bg-[#1E3A5F] px-5 py-2 text-sm font-medium text-white hover:bg-[#162D4A] disabled:opacity-60 cursor-pointer"
                >
                  {savingCourse ? 'Saving...' : editingCourse ? 'Save Changes' : 'Create Course'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
