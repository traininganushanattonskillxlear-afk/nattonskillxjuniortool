import { useMemo, useState } from 'react';
import { BookOpen, Film, Plus, Search, Trash2 } from 'lucide-react';
import {
  GRADE_BY_TYPE,
  type GradeType,
  type LessonRecord,
} from '../types/lesson';

interface LibraryViewProps {
  lessons: LessonRecord[];
  isSignedIn: boolean;
  loading: boolean;
  filter: GradeType | 'ALL';
  onFilterChange: (next: GradeType | 'ALL') => void;
  onOpenLesson: (lesson: LessonRecord) => void;
  onDeleteLesson: (lessonId: string) => Promise<void>;
  onCreateNew: () => void;
  onOpenPreview: () => void;
  onLoadStarterCurriculum: () => Promise<void>;
  seeding: boolean;
}

const FILTER_TABS: { value: GradeType | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'All Classes' },
  { value: 'CLASS_4', label: 'Class 4' },
  { value: 'CLASS_5', label: 'Class 5' },
  { value: 'CLASS_6', label: 'Class 6' },
  { value: 'CLASS_7', label: 'Class 7' },
  { value: 'CLASS_8', label: 'Class 8' },
  { value: 'CLASS_9', label: 'Class 9' },
  { value: 'CLASS_4_TO_9', label: 'Class 4–9' },
];

export function LibraryView({
  lessons,
  isSignedIn,
  loading,
  filter,
  onFilterChange,
  onOpenLesson,
  onDeleteLesson,
  onCreateNew,
  onOpenPreview,
  onLoadStarterCurriculum,
  seeding,
}: LibraryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [trackFilter, setTrackFilter] = useState<
    'ALL' | 'ai_tools' | 'world_of_ai' | 'genai_prompts'
  >('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const trackCounts = useMemo(() => {
    let aiTools = 0;
    let worldOfAi = 0;
    let genaiPrompts = 0;
    for (const l of lessons) {
      if (l.curriculumTrack === 'world_of_ai') worldOfAi++;
      else if (l.curriculumTrack === 'genai_prompts') genaiPrompts++;
      else if (
        l.curriculumTrack === 'ai_tools' ||
        l.category === 'ai_tool' ||
        l.scenes.some((s) => Boolean(s.liveDemo))
      ) {
        aiTools++;
      }
    }
    return { aiTools, worldOfAi, genaiPrompts };
  }, [lessons]);

  const filteredLessons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = lessons.filter((lesson) => {
      if (filter !== 'ALL' && lesson.grade_type !== filter) return false;
      if (trackFilter === 'world_of_ai' && lesson.curriculumTrack !== 'world_of_ai') {
        return false;
      }
      if (trackFilter === 'genai_prompts' && lesson.curriculumTrack !== 'genai_prompts') {
        return false;
      }
      if (trackFilter === 'ai_tools') {
        const isTool =
          lesson.curriculumTrack === 'ai_tools' ||
          (!lesson.curriculumTrack &&
            (lesson.category === 'ai_tool' ||
              lesson.scenes.some((s) => Boolean(s.liveDemo))));
        if (!isTool) return false;
      }
      if (!q) return true;
      return (
        lesson.title.toLowerCase().includes(q) ||
        lesson.subject.toLowerCase().includes(q) ||
        lesson.mainTopic.toLowerCase().includes(q)
      );
    });
    if (trackFilter !== 'ALL') {
      return [...list].sort(
        (a, b) => (a.trackOrder ?? 999) - (b.trackOrder ?? 999),
      );
    }
    return list;
  }, [lessons, filter, trackFilter, searchQuery]);

  async function handleConfirmDelete(id: string) {
    setDeletingId(id);
    try {
      await onDeleteLesson(id);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#0F1D36] tracking-tight">
            Lesson Library
          </h1>
          <p className="text-sm text-[#526075] mt-1">
            Filter lessons by individual class, combined Class 4–9 track, or AI curriculum path.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0B8A94] hover:bg-[#076D75] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Lesson
        </button>
      </div>

      {/* Filter Bar & Search */}
      <div className="bg-white border border-[#E2E6EC] rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.value;
            const count =
              tab.value === 'ALL'
                ? lessons.length
                : lessons.filter((l) => l.grade_type === tab.value).length;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => onFilterChange(tab.value)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  active
                    ? 'bg-[#0F1D36] text-white'
                    : 'bg-[#F7F8FA] text-[#526075] hover:text-[#0F1D36] hover:bg-[#EDF2F7]'
                }`}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>

        {(trackCounts.aiTools > 0 ||
          trackCounts.worldOfAi > 0 ||
          trackCounts.genaiPrompts > 0) && (
          <div className="flex items-center gap-2 overflow-x-auto pt-2 border-t border-[#E2E6EC]">
            {(
              [
                { value: 'ALL', label: 'All Tracks', count: lessons.length },
                { value: 'ai_tools', label: 'AI Tools Live', count: trackCounts.aiTools },
                { value: 'world_of_ai', label: 'World of AI', count: trackCounts.worldOfAi },
                {
                  value: 'genai_prompts',
                  label: 'GenAI & Prompts',
                  count: trackCounts.genaiPrompts,
                },
              ] as const
            )
              .filter((t) => t.value === 'ALL' || t.count > 0)
              .map((t) => {
                const active = trackFilter === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setTrackFilter(t.value)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#0B8A94] border-[#0B8A94] text-white'
                        : 'bg-[#EAF6F7] border-[#0B8A94]/25 text-[#076D75] hover:bg-[#D8EEF0]'
                    }`}
                  >
                    {t.label} ({t.count})
                  </button>
                );
              })}
          </div>
        )}

        <div className="relative">
          <Search
            className="w-4 h-4 text-[#788699] absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, subject, or topic..."
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#F7F8FA] border border-[#E2E6EC] rounded-xl text-[#0F1D36] placeholder:text-[#788699] focus:outline-none focus:ring-2 focus:ring-[#0B8A94] focus:bg-white"
          />
        </div>
      </div>

      {/* States */}
      {loading ? (
        <div className="bg-white border border-[#E2E6EC] rounded-2xl p-12 text-center text-sm text-[#526075]">
          Loading your lesson library...
        </div>
      ) : !isSignedIn ? (
        <div className="bg-white border border-[#E2E6EC] rounded-2xl p-10 text-center space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#0F1D36]">
            Sign in to save and manage your library
          </h2>
          <p className="text-sm text-[#526075] max-w-md mx-auto">
            Your lessons store <code className="font-mono text-xs">grade_type</code> and{' '}
            <code className="font-mono text-xs">target_grades</code> securely in your private studio library.
          </p>
          <button
            type="button"
            onClick={onOpenPreview}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#076D75] bg-[#EAF6F7] hover:bg-[#D8EEF0] rounded-lg transition-colors cursor-pointer"
          >
            <Film className="w-4 h-4" />
            Open Photosynthesis Class 4–9 Preview
          </button>
        </div>
      ) : filteredLessons.length === 0 ? (
        <div className="bg-white border border-[#E2E6EC] rounded-2xl p-10 text-center space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#0F1D36]">
            {lessons.length === 0
              ? 'Your lesson library is empty'
              : 'No lessons match this filter'}
          </h2>
          <p className="text-sm text-[#526075] max-w-md mx-auto">
            {lessons.length === 0
              ? 'Generate your first class-aware lesson or load starter lessons spanning Class 4, Class 6, Class 9, and Class 4–9 Combined.'
              : 'Try choosing All Classes or clearing your search query.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {lessons.length === 0 && (
              <button
                type="button"
                disabled={seeding}
                onClick={onLoadStarterCurriculum}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#076D75] bg-[#EAF6F7] hover:bg-[#D8EEF0] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                <BookOpen className="w-4 h-4" />
                {seeding ? 'Loading...' : 'Load Starter Curriculum'}
              </button>
            )}
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0B8A94] hover:bg-[#076D75] rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create Lesson
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredLessons.map((lesson) => {
            const gradeMeta = GRADE_BY_TYPE[lesson.grade_type];
            const totalQuestions =
              lesson.questions.easy.length +
              lesson.questions.intermediate.length +
              lesson.questions.advanced.length +
              lesson.questions.challenge.length;
            const confirming = confirmDeleteId === lesson.id;

            return (
              <article
                key={lesson.id}
                className="bg-white border border-[#E2E6EC] rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-[#B6C2D2] transition-colors"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#526075] tabular-nums">
                    <span>{lesson.subject}</span>
                    {lesson.trackOrder &&
                      (lesson.curriculumTrack === 'world_of_ai' ||
                        lesson.curriculumTrack === 'genai_prompts') && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Topic {lesson.trackOrder}</span>
                        </>
                      )}
                    <span aria-hidden="true">·</span>
                    <span className={lesson.isCombined ? 'text-[#0B8A94] font-semibold' : ''}>
                      {gradeMeta.shortLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{totalQuestions} Questions</span>
                    {lesson.scenes.some((s) => Boolean(s.liveDemo)) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#0B8A94]">Live Demo</span>
                      </>
                    )}
                  </div>

                  <h3 className="font-display text-lg font-semibold text-[#0F1D36] mt-2 leading-snug line-clamp-2">
                    {lesson.title}
                  </h3>

                  <p className="text-xs text-[#526075] mt-2 font-mono truncate">
                    {lesson.toolUrl
                      ? lesson.toolUrl.replace(/^https?:\/\//, '')
                      : `${lesson.grade_type} · [${lesson.target_grades.join(', ')}]`}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#E2E6EC] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenLesson(lesson)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#076D75] bg-[#EAF6F7] hover:bg-[#D8EEF0] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Film className="w-3.5 h-3.5" />
                    Open Video Studio
                  </button>

                  {confirming ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingId === lesson.id}
                        onClick={() => handleConfirmDelete(lesson.id)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer"
                      >
                        {deletingId === lesson.id ? '...' : 'Delete'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1.5 text-xs font-medium text-[#526075] hover:text-[#0F1D36] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(lesson.id)}
                      className="p-2 text-[#788699] hover:text-[#DC2626] rounded-lg transition-colors cursor-pointer"
                      aria-label={`Delete ${lesson.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
