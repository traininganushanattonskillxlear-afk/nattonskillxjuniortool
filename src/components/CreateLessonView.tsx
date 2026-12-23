import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Layers,
  Loader2,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  COMBINED_ANNOUNCEMENT,
  GRADE_BY_TYPE,
  PIPELINE_STAGES,
  QUESTION_TIER_META,
  type CreateLessonInput,
  type DifficultyLevel,
  type GradeType,
  type LessonRecord,
  type MascotHost,
  type QuestionTier,
} from '../types/lesson';
import { generateLessonWithAI } from '../lib/lessonService';
import { AI_TOOL_QUICK_PICKS } from '../data/aiToolLessons';
import { ACTOR_PROFILES, matchActorsToLesson } from '../lib/actorMatcher';
import { GradeSelectDropdown } from './GradeSelectDropdown';
import { CharacterAvatar } from './CharacterAvatar';

interface CreateLessonViewProps {
  onLessonGenerated: (lesson: LessonRecord) => Promise<void>;
  isSignedIn: boolean;
}

const SUBJECT_SUGGESTIONS = [
  'AI Tools & Digital Skills',
  'Science',
  'Mathematics',
  'English',
  'Social Studies',
  'Computer Science',
  'Environmental Studies',
];

export function CreateLessonView({
  onLessonGenerated,
  isSignedIn,
}: CreateLessonViewProps) {
  const [gradeType, setGradeType] = useState<GradeType>('CLASS_4_TO_9');
  const [subject, setSubject] = useState('Science');
  const [mainTopic, setMainTopic] = useState('');
  const [subtopicsText, setSubtopicsText] = useState('');
  const [objectivesText, setObjectivesText] = useState('');
  const [examplesText, setExamplesText] = useState('');
  const [difficultyLevel, setDifficultyLevel] =
    useState<DifficultyLevel>('Progressive (4–9)');
  const [mascotHost, setMascotHost] = useState<MascotHost>('Auto');
  const [includedLevels, setIncludedLevels] = useState<QuestionTier[]>([
    'easy',
    'intermediate',
    'advanced',
    'challenge',
  ]);
  const [generating, setGenerating] = useState(false);
  const [activePipelineIdx, setActivePipelineIdx] = useState(-1);
  const [error, setError] = useState<string | null>(null);

  const selectedGrade = GRADE_BY_TYPE[gradeType];
  const matchedCast = matchActorsToLesson(subject, mainTopic, gradeType, mascotHost);

  useEffect(() => {
    setDifficultyLevel(selectedGrade.defaultDifficulty);
    if (selectedGrade.isCombined) {
      setIncludedLevels(['easy', 'intermediate', 'advanced', 'challenge']);
    }
  }, [gradeType, selectedGrade.defaultDifficulty, selectedGrade.isCombined]);

  useEffect(() => {
    if (!generating) return;
    setActivePipelineIdx(0);
    const interval = window.setInterval(() => {
      setActivePipelineIdx((prev) =>
        prev < PIPELINE_STAGES.length - 1 ? prev + 1 : prev,
      );
    }, 850);
    return () => window.clearInterval(interval);
  }, [generating]);

  function splitLines(text: string): string[] {
    return text
      .split(/\n|;/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);
  }

  function toggleQuestionTier(tier: QuestionTier) {
    setIncludedLevels((prev) =>
      prev.includes(tier) ? prev.filter((t) => t !== tier) : [...prev, tier],
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!subject.trim() || !mainTopic.trim()) {
      setError('Please enter both a subject and a main topic to generate the lesson.');
      return;
    }

    const input: CreateLessonInput = {
      grade_type: gradeType,
      subject: subject.trim(),
      mainTopic: mainTopic.trim(),
      subtopics: splitLines(subtopicsText),
      learningObjectives: splitLines(objectivesText),
      difficultyLevel,
      examples: splitLines(examplesText),
      mascotHost,
      includedQuestionLevels:
        selectedGrade.isCombined && includedLevels.length === 0
          ? ['easy', 'intermediate', 'advanced', 'challenge']
          : includedLevels,
    };

    setGenerating(true);
    try {
      const lessonDraft = await generateLessonWithAI(input);
      setActivePipelineIdx(PIPELINE_STAGES.length - 1);
      await onLessonGenerated(lessonDraft);
    } catch (err: any) {
      setError(
        err?.message || 'Unable to generate lesson right now. Please try again.',
      );
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="max-w-3xl">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#0F1D36] tracking-tight [text-wrap:balance]">
          Create Class-Aware Lesson
        </h1>
        <p className="text-sm text-[#526075] mt-2 leading-relaxed">
          Choose an individual class from Class 4 through Class 9, or select{' '}
          <strong className="text-[#0F1D36]">Class 4–9 – All Classes</strong> to
          generate a progressive multi-level lesson, 5-part mascot video storyboard,
          and 18 differentiated questions.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-[#E2E6EC] rounded-2xl p-6 sm:p-7 space-y-6"
        >
          {/* Prominent Searchable Class / Grade Selector */}
          <GradeSelectDropdown
            value={gradeType}
            onChange={setGradeType}
            label="Select Class / Grade"
          />

          {/* Subject & Topic */}
          <div className="space-y-4">
            <div>
              <label
                htmlFor="lesson-subject"
                className="block text-sm font-semibold text-[#0F1D36] mb-1.5"
              >
                Subject
              </label>
              <input
                id="lesson-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g., Science, Mathematics, English"
                maxLength={80}
                className="w-full px-4 py-2.5 text-sm bg-white border border-[#E2E6EC] rounded-xl text-[#0F1D36] placeholder:text-[#788699] focus:outline-none focus:ring-2 focus:ring-[#0B8A94] focus:border-[#0B8A94]"
                required
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SUBJECT_SUGGESTIONS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setSubject(item)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      subject === item
                        ? 'bg-[#EAF6F7] border-[#0B8A94]/50 text-[#076D75]'
                        : 'bg-[#F7F8FA] border-[#E2E6EC] text-[#526075] hover:text-[#0F1D36]'
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="lesson-topic"
                className="block text-sm font-semibold text-[#0F1D36] mb-1.5"
              >
                Main Topic
              </label>
              <input
                id="lesson-topic"
                type="text"
                value={mainTopic}
                onChange={(e) => setMainTopic(e.target.value)}
                placeholder="e.g., Canva, ChatGPT, NotebookLM, Gamma, Suno, Water Cycle"
                maxLength={160}
                className="w-full px-4 py-2.5 text-sm bg-white border border-[#E2E6EC] rounded-xl text-[#0F1D36] placeholder:text-[#788699] focus:outline-none focus:ring-2 focus:ring-[#0B8A94] focus:border-[#0B8A94]"
                required
              />
              <div className="mt-2">
                <div className="text-[11px] font-medium text-[#526075] mb-1.5">
                  Quick-fill an AI Tool (generates live Google Search + tool walkthrough video):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {AI_TOOL_QUICK_PICKS.map((tool) => (
                    <button
                      key={tool.slug}
                      type="button"
                      onClick={() => {
                        setSubject('AI Tools & Digital Skills');
                        setMainTopic(tool.name);
                      }}
                      className={`px-2 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                        mainTopic === tool.name
                          ? 'bg-[#0F1D36] border-[#0F1D36] text-white'
                          : 'bg-[#F7F8FA] border-[#E2E6EC] text-[#334155] hover:border-[#0B8A94]/60'
                      }`}
                    >
                      {tool.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Difficulty & Mascot Host */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="difficulty-select"
                className="block text-sm font-semibold text-[#0F1D36] mb-1.5"
              >
                Difficulty Level
              </label>
              <select
                id="difficulty-select"
                value={difficultyLevel}
                onChange={(e) => setDifficultyLevel(e.target.value as DifficultyLevel)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E6EC] rounded-xl text-[#0F1D36] focus:outline-none focus:ring-2 focus:ring-[#0B8A94] focus:border-[#0B8A94]"
              >
                <option value="Progressive (4–9)">Progressive (4–9)</option>
                <option value="Foundational">Foundational</option>
                <option value="Standard">Standard</option>
                <option value="Enriched">Enriched</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="mascot-select"
                className="block text-sm font-semibold text-[#0F1D36] mb-1.5"
              >
                Lesson Actor / Mascot Cast
              </label>
              <select
                id="mascot-select"
                value={mascotHost}
                onChange={(e) => setMascotHost(e.target.value as MascotHost)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E6EC] rounded-xl text-[#0F1D36] focus:outline-none focus:ring-2 focus:ring-[#0B8A94] focus:border-[#0B8A94]"
              >
                <option value="Auto">Auto-Match to Lesson (Recommended)</option>
                <option value="Chiku">Chiku Only (Robot Guide)</option>
                <option value="Anaya">Anaya Only (Student Explorer)</option>
                <option value="Ajji">Ajji Only (Grandmother Storyteller)</option>
                <option value="Ensemble">All Cast (Chiku, Anaya &amp; Ajji)</option>
              </select>
            </div>
          </div>

          {/* Matched Actor Preview Strip */}
          <div className="flex items-center gap-3 p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E2E6EC]">
            <div className="flex -space-x-2 shrink-0">
              {matchedCast.actors.map((actor) => (
                <CharacterAvatar key={actor} speaker={actor} emotion="happy" size="sm" />
              ))}
            </div>
            <div className="min-w-0 text-xs">
              <div className="font-semibold text-[#0F1D36]">
                Cast for this lesson:{' '}
                <span className="text-[#0B8A94]">
                  {matchedCast.actors
                    .map((a) => `${a} (${ACTOR_PROFILES[a].role})`)
                    .join(', ')}
                </span>
              </div>
              <div className="text-[#526075] mt-0.5 leading-snug">
                {matchedCast.reason}
              </div>
            </div>
          </div>

          {/* Differentiated Question Inclusion Toggle for Combined Mode */}
          {selectedGrade.isCombined && (
            <div className="pt-2 border-t border-[#E2E6EC] space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[#0F1D36]">
                  Include Differentiated Levels in Final Video
                </h3>
                <p className="text-xs text-[#526075] mt-0.5">
                  All 18 questions are generated; toggle which levels appear in the final video playback.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(['easy', 'intermediate', 'advanced', 'challenge'] as QuestionTier[]).map(
                  (tier) => {
                    const meta = QUESTION_TIER_META[tier];
                    const active = includedLevels.includes(tier);
                    return (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => toggleQuestionTier(tier)}
                        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#EAF6F7] border-[#0B8A94]/50 text-[#0F1D36]'
                            : 'bg-white border-[#E2E6EC] text-[#526075] hover:bg-[#F7F8FA]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold">
                            {meta.label} · {meta.gradeBand}
                          </div>
                          <div className="text-[11px] text-[#526075] tabular-nums">
                            {meta.combinedCount} questions
                          </div>
                        </div>
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            active
                              ? 'bg-[#0B8A94] border-[#0B8A94] text-white'
                              : 'border-[#CBD5E1] bg-white'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                        </div>
                      </button>
                    );
                  },
                )}
              </div>
            </div>
          )}

          {/* Optional Guidance Fields */}
          <div className="pt-2 border-t border-[#E2E6EC] space-y-4">
            <div>
              <label
                htmlFor="subtopics-input"
                className="block text-sm font-medium text-[#0F1D36] mb-1"
              >
                Subtopics <span className="text-xs text-[#526075] font-normal">(optional, one per line)</span>
              </label>
              <textarea
                id="subtopics-input"
                rows={2}
                value={subtopicsText}
                onChange={(e) => setSubtopicsText(e.target.value)}
                placeholder="Leave blank to auto-plan subtopics calibrated to the selected class."
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E2E6EC] rounded-xl text-[#0F1D36] placeholder:text-[#788699] focus:outline-none focus:ring-2 focus:ring-[#0B8A94]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="objectives-input"
                  className="block text-sm font-medium text-[#0F1D36] mb-1"
                >
                  Learning Objectives <span className="text-xs text-[#526075] font-normal">(optional)</span>
                </label>
                <textarea
                  id="objectives-input"
                  rows={2}
                  value={objectivesText}
                  onChange={(e) => setObjectivesText(e.target.value)}
                  placeholder="Key student outcomes..."
                  className="w-full px-3.5 py-2 text-sm bg-white border border-[#E2E6EC] rounded-xl text-[#0F1D36] placeholder:text-[#788699] focus:outline-none focus:ring-2 focus:ring-[#0B8A94]"
                />
              </div>

              <div>
                <label
                  htmlFor="examples-input"
                  className="block text-sm font-medium text-[#0F1D36] mb-1"
                >
                  Everyday Examples <span className="text-xs text-[#526075] font-normal">(optional)</span>
                </label>
                <textarea
                  id="examples-input"
                  rows={2}
                  value={examplesText}
                  onChange={(e) => setExamplesText(e.target.value)}
                  placeholder="Specific stories or demos..."
                  className="w-full px-3.5 py-2 text-sm bg-white border border-[#E2E6EC] rounded-xl text-[#0F1D36] placeholder:text-[#788699] focus:outline-none focus:ring-2 focus:ring-[#0B8A94]"
                />
              </div>
            </div>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs leading-relaxed flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <p className="text-xs text-[#526075] flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              Automatically saved permanently to the Lesson Library across all devices.
            </p>
            <button
              type="submit"
              disabled={generating}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0B8A94] hover:bg-[#076D75] disabled:opacity-65 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Generating Lesson...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Generate Lesson & Video
                </>
              )}
            </button>
          </div>
        </form>

        {/* Right Column: Live Mode Blueprint & Pipeline */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-[#E2E6EC] rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#0F1D36] flex items-center gap-2">
                  {selectedGrade.isCombined && (
                    <Layers className="w-4 h-4 text-[#0B8A94]" />
                  )}
                  {selectedGrade.isCombined
                    ? 'Multi-Level Teaching Strategy'
                    : `${selectedGrade.label} Tailored Strategy`}
                </h2>
                <p className="text-xs text-[#526075] mt-1 leading-relaxed">
                  {selectedGrade.isCombined
                    ? 'Progresses cleanly across three scaffolded levels so younger students never see uncalibrated senior jargon.'
                    : `Strictly calibrates vocabulary, analogies, visual depth, mascot dialogue, questions, and assignments for ${selectedGrade.label}.`}
                </p>
              </div>
              <CharacterAvatar speaker="Chiku" emotion="happy" size="sm" />
            </div>

            {selectedGrade.isCombined ? (
              <div className="space-y-3 pt-2 border-t border-[#E2E6EC]">
                <div className="p-3 rounded-xl bg-[#F7F8FA] text-xs text-[#0F1D36] leading-relaxed">
                  <span className="font-semibold text-[#0B8A94]">Chiku Opening: </span>
                  &ldquo;{COMBINED_ANNOUNCEMENT}&rdquo;
                </div>
                <div className="space-y-2.5 text-xs">
                  <div className="pb-2.5 border-b border-[#E2E6EC]">
                    <div className="font-semibold text-[#0F1D36]">
                      Level 1 – Basic Understanding (Classes 4–5)
                    </div>
                    <div className="text-[#526075] mt-0.5">
                      Simple language, stories, everyday analogies, visual explanations · 5 Easy questions
                    </div>
                  </div>
                  <div className="pb-2.5 border-b border-[#E2E6EC]">
                    <div className="font-semibold text-[#0F1D36]">
                      Level 2 – Concept Understanding (Classes 6–7)
                    </div>
                    <div className="text-[#526075] mt-0.5">
                      Terminology, practical demonstrations, concept-based questions · 5 Intermediate questions
                    </div>
                  </div>
                  <div className="pb-2.5 border-b border-[#E2E6EC]">
                    <div className="font-semibold text-[#0F1D36]">
                      Level 3 – Advanced Understanding (Classes 8–9)
                    </div>
                    <div className="text-[#526075] mt-0.5">
                      Technical depth, real-world applications, analytical reasoning · 5 Advanced questions
                    </div>
                  </div>
                  <div>
                    <div className="font-semibold text-[#0F1D36]">
                      Part 5 – Higher-Order Challenge
                    </div>
                    <div className="text-[#526075] mt-0.5">
                      3 reasoning & problem-solving questions for advanced discussion
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2 pt-2 border-t border-[#E2E6EC] text-xs text-[#526075]">
                <div>• Dedicated {selectedGrade.label} vocabulary and sentence depth</div>
                <div>• 5 age-calibrated {selectedGrade.label} multiple-choice questions + 1 challenge</div>
                <div>• 5-scene classroom video storyboard led by {mascotHost}</div>
                <div>• 2 tailored {selectedGrade.label} practice assignments</div>
              </div>
            )}
          </div>

          {/* 15-Stage Class-Aware Content Engine Pipeline */}
          <div className="bg-white border border-[#E2E6EC] rounded-2xl p-6">
            <h3 className="font-display text-sm font-semibold text-[#0F1D36] mb-3">
              Class-Aware Content Engine Pipeline
            </h3>
            <ol className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              {PIPELINE_STAGES.map((stage, idx) => {
                const isDone = generating && idx < activePipelineIdx;
                const isCurrent = generating && idx === activePipelineIdx;
                return (
                  <li
                    key={stage}
                    className={`flex items-center gap-2 py-1 transition-colors ${
                      isCurrent
                        ? 'text-[#0B8A94] font-semibold'
                        : isDone
                          ? 'text-[#1B5E44]'
                          : 'text-[#526075]'
                    }`}
                  >
                    <span className="font-mono text-[10px] w-4 shrink-0 tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate">{stage}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
