import { ArrowRight, BookOpen, Film, Layers, Plus } from 'lucide-react';
import {
  CHARACTER_ASSETS,
  GRADE_OPTIONS,
  type GradeType,
  type LessonRecord,
} from '../types/lesson';
import { CharacterAvatar } from './CharacterAvatar';

interface DashboardViewProps {
  lessons: LessonRecord[];
  isSignedIn: boolean;
  loading: boolean;
  onCreateNew: () => void;
  onOpenLibraryFilter: (filter: GradeType | 'ALL') => void;
  onOpenLesson: (lesson: LessonRecord) => void;
  onOpenPreview: () => void;
  onLoadStarterCurriculum: () => Promise<void>;
  seeding: boolean;
}

const ORDERED_DASHBOARD_CLASSES: { type: GradeType; label: string; isCombined?: boolean }[] = [
  { type: 'CLASS_4', label: 'Class 4' },
  { type: 'CLASS_5', label: 'Class 5' },
  { type: 'CLASS_6', label: 'Class 6' },
  { type: 'CLASS_7', label: 'Class 7' },
  { type: 'CLASS_8', label: 'Class 8' },
  { type: 'CLASS_9', label: 'Class 9' },
  { type: 'CLASS_4_TO_9', label: 'Class 4–9', isCombined: true },
];

export function DashboardView({
  lessons,
  isSignedIn,
  loading,
  onCreateNew,
  onOpenLibraryFilter,
  onOpenLesson,
  onOpenPreview,
  onLoadStarterCurriculum,
  seeding,
}: DashboardViewProps) {
  const totalLessons = lessons.length;
  const totalVideos = lessons.filter((l) => l.hasVideo).length;
  const combinedLessons = lessons.filter((l) => l.grade_type === 'CLASS_4_TO_9').length;
  const totalQuestions = lessons.reduce(
    (sum, l) =>
      sum +
      l.questions.easy.length +
      l.questions.intermediate.length +
      l.questions.advanced.length +
      l.questions.challenge.length,
    0,
  );

  const statsByGrade = ORDERED_DASHBOARD_CLASSES.map((row) => {
    const matched = lessons.filter((l) => l.grade_type === row.type);
    return {
      ...row,
      lessonCount: matched.length,
      videoCount: matched.filter((l) => l.hasVideo).length,
    };
  });

  return (
    <div className="space-y-8">
      {/* Split Hero Banner featuring the real uploaded classroom & cast */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-6 bg-white border border-[#E2E6EC] rounded-2xl p-7 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="text-xs font-semibold text-[#0B8A94] mb-3">
              Multi-Grade Teaching Studio · Classes 4–9
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#0F1D36] tracking-tight leading-[1.12] [text-wrap:balance]">
              One topic, every learner level from Class 4 to Class 9.
            </h1>
            <p className="text-sm sm:text-[15px] text-[#526075] mt-4 leading-relaxed max-w-xl">
              Build grade-calibrated lessons or combined progressive videos with
              Chiku, Anaya, and Ajji—complete with 5-part storyboards,
              differentiated question tiers, and teacher playback controls.
            </p>
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0B8A94] hover:bg-[#076D75] rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create Lesson
            </button>
            <button
              type="button"
              onClick={onOpenPreview}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0F1D36] bg-[#F7F8FA] hover:bg-[#EDF2F7] border border-[#E2E6EC] rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              <Film className="w-4 h-4 text-[#0B8A94]" />
              Preview Class 4–9 Video
            </button>
          </div>
        </div>

        {/* Visual Classroom Anchor */}
        <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-[#E2E6EC] min-h-[260px] lg:h-full bg-[#EAF2EE]">
          <img
            src={CHARACTER_ASSETS.classroom}
            alt="NATTON SkillX Junior sunlit classroom"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#0F1D36]/75 via-[#0F1D36]/30 to-transparent" />
          <div className="absolute inset-x-4 bottom-2 flex items-end justify-center gap-3 sm:gap-5 pointer-events-none">
            <CharacterAvatar speaker="Ajji" emotion="happy" size="lg" blend />
            <CharacterAvatar speaker="Chiku" emotion="happy" size="lg" blend />
            <CharacterAvatar speaker="Anaya" emotion="happy" size="lg" blend />
          </div>
        </div>
      </section>

      {/* Full-Width 4-Column Summary Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Lessons', value: totalLessons, sub: 'Saved in library' },
          { label: 'Videos Ready', value: totalVideos, sub: 'Animated storyboards' },
          { label: 'Class 4–9 Combined', value: combinedLessons, sub: 'Multi-level tracks' },
          { label: 'Question Items', value: totalQuestions, sub: 'Differentiated tiers' },
        ].map((metric) => (
          <div
            key={metric.label}
            className="bg-white border border-[#E2E6EC] rounded-xl p-5"
          >
            <div className="text-xs font-medium text-[#526075]">{metric.label}</div>
            <div className="font-display text-3xl font-semibold text-[#0F1D36] mt-1.5 tabular-nums">
              {loading ? '—' : metric.value}
            </div>
            <div className="text-xs text-[#526075] mt-1">{metric.sub}</div>
          </div>
        ))}
      </section>

      {/* Required Class-by-Class Dashboard Breakdown */}
      <section className="bg-white border border-[#E2E6EC] rounded-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-[#E2E6EC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0F1D36]">
              Classes Overview
            </h2>
            <p className="text-xs text-[#526075] mt-0.5">
              Select any class row to filter your Lesson Library.
            </p>
          </div>
          {isSignedIn && lessons.length === 0 && !loading && (
            <button
              type="button"
              disabled={seeding}
              onClick={onLoadStarterCurriculum}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#076D75] bg-[#EAF6F7] hover:bg-[#D8EEF0] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <BookOpen className="w-3.5 h-3.5" />
              {seeding ? 'Loading Starter Lessons...' : 'Load Starter Curriculum (4 Lessons)'}
            </button>
          )}
        </div>

        <div className="divide-y divide-[#E2E6EC]">
          {statsByGrade.map((row) => (
            <button
              key={row.type}
              type="button"
              onClick={() => onOpenLibraryFilter(row.type)}
              className={`w-full px-6 py-4 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer ${
                row.isCombined
                  ? 'bg-[#F3FAFA] hover:bg-[#E7F5F6]'
                  : 'hover:bg-[#F7F8FA]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {row.isCombined && (
                  <Layers className="w-4 h-4 text-[#0B8A94] shrink-0" aria-hidden="true" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0F1D36]">
                    {row.label}
                  </div>
                  <div className="text-xs text-[#526075] font-mono">
                    {row.type}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-6 shrink-0">
                <div className="text-right tabular-nums">
                  <div className="text-xs text-[#526075]">
                    {row.isCombined ? 'Combined Lessons' : 'Lessons'}
                  </div>
                  <div className="text-sm font-semibold text-[#0F1D36]">
                    {row.lessonCount}
                  </div>
                </div>
                <div className="w-px h-8 bg-[#E2E6EC]" aria-hidden="true" />
                <div className="text-right tabular-nums min-w-[54px]">
                  <div className="text-xs text-[#526075]">Videos</div>
                  <div className="text-sm font-semibold text-[#0F1D36]">
                    {row.videoCount}
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#788699]" aria-hidden="true" />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Recent Lessons when available */}
      {lessons.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-lg font-semibold text-[#0F1D36]">
              Recent Lessons
            </h2>
            <button
              type="button"
              onClick={() => onOpenLibraryFilter('ALL')}
              className="text-sm font-medium text-[#0B8A94] hover:text-[#076D75] transition-colors cursor-pointer"
            >
              View All
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {lessons.slice(0, 3).map((lesson) => {
              const gradeLabel =
                GRADE_OPTIONS.find((g) => g.value === lesson.grade_type)?.shortLabel ??
                lesson.grade_type;
              return (
                <button
                  key={lesson.id}
                  type="button"
                  onClick={() => onOpenLesson(lesson)}
                  className="text-left bg-white border border-[#E2E6EC] hover:border-[#0B8A94]/60 rounded-xl p-5 transition-colors cursor-pointer flex flex-col justify-between"
                >
                  <div>
                    <div className="text-xs text-[#526075] flex items-center gap-2">
                      <span>{lesson.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span className={lesson.isCombined ? 'text-[#0B8A94] font-semibold' : ''}>
                        {gradeLabel}
                      </span>
                    </div>
                    <h3 className="font-display text-base font-semibold text-[#0F1D36] mt-2 line-clamp-2">
                      {lesson.title}
                    </h3>
                  </div>
                  <div className="mt-4 pt-3 border-t border-[#E2E6EC] flex items-center justify-between text-xs text-[#526075] tabular-nums">
                    <span>{lesson.scenes.length} Scenes</span>
                    <span>{lesson.hasVideo ? 'Video Ready' : 'Draft'}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
