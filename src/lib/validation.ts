import {
  GRADE_BY_TYPE,
  type GradeType,
  type LessonRecord,
  type QuestionTier,
} from '../types/lesson';

export const BLUEPRINT_LIMITS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  maxIdLen: 128,
  maxTitleLen: 160,
  maxSubjectLen: 80,
  maxTopicLen: 160,
  maxIntroLen: 800,
  maxSummaryLen: 600,
  maxListItems: 12,
  maxLevels: 4,
  maxScenes: 16,
  maxTasks: 8,
  minVideoDuration: 30,
  maxVideoDuration: 1800,
} as const;

export const ALLOWED_QUESTION_TIERS: QuestionTier[] = [
  'easy',
  'intermediate',
  'advanced',
  'challenge',
];

export function clampString(value: string, maxLen: number, fallback = ''): string {
  const cleaned = (value ?? '').trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

export function sanitizeStringArray(values: string[] | undefined, maxItems: number, maxLen = 220): string[] {
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => clampString(String(v), maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function sanitizeLessonPayload(
  lesson: Omit<LessonRecord, 'createdAt' | 'updatedAt' | 'isLocalPreview'>,
  ownerId: string,
) {
  const gradeMeta = GRADE_BY_TYPE[lesson.grade_type as GradeType] ?? GRADE_BY_TYPE.CLASS_4;
  const includedTiers = Array.from(
    new Set(
      (lesson.includedQuestionLevels ?? []).filter((t): t is QuestionTier =>
        ALLOWED_QUESTION_TIERS.includes(t),
      ),
    ),
  ).slice(0, 4);

  const safeDuration = Math.min(
    BLUEPRINT_LIMITS.maxVideoDuration,
    Math.max(
      BLUEPRINT_LIMITS.minVideoDuration,
      Math.round(Number(lesson.videoDurationSeconds) || 120),
    ),
  );

  return {
    ownerId: clampString(ownerId, BLUEPRINT_LIMITS.maxIdLen),
    title: clampString(lesson.title, BLUEPRINT_LIMITS.maxTitleLen, 'Untitled Lesson'),
    subject: clampString(lesson.subject, BLUEPRINT_LIMITS.maxSubjectLen, 'General Studies'),
    mainTopic: clampString(lesson.mainTopic, BLUEPRINT_LIMITS.maxTopicLen, 'Core Topic'),
    grade_type: gradeMeta.value,
    target_grades: [...gradeMeta.targetGrades],
    isCombined: gradeMeta.isCombined,
    difficultyLevel: lesson.difficultyLevel,
    mascotHost: lesson.mascotHost,
    mascotIntro: clampString(
      lesson.mascotIntro,
      BLUEPRINT_LIMITS.maxIntroLen,
      'Hello learners! Let us explore this topic together step by step.',
    ),
    subtopics: sanitizeStringArray(lesson.subtopics, BLUEPRINT_LIMITS.maxListItems, 160),
    learningObjectives: sanitizeStringArray(
      lesson.learningObjectives,
      BLUEPRINT_LIMITS.maxListItems,
      200,
    ),
    examples: sanitizeStringArray(lesson.examples, BLUEPRINT_LIMITS.maxListItems, 200),
    levels: (lesson.levels ?? []).slice(0, BLUEPRINT_LIMITS.maxLevels),
    scenes: (lesson.scenes ?? []).slice(0, BLUEPRINT_LIMITS.maxScenes),
    questions: {
      easy: (lesson.questions?.easy ?? []).slice(0, 10),
      intermediate: (lesson.questions?.intermediate ?? []).slice(0, 10),
      advanced: (lesson.questions?.advanced ?? []).slice(0, 10),
      challenge: (lesson.questions?.challenge ?? []).slice(0, 6),
    },
    includedQuestionLevels: includedTiers,
    assignment: {
      summary: clampString(
        lesson.assignment?.summary ?? 'Complete the practice activity below.',
        BLUEPRINT_LIMITS.maxSummaryLen,
        'Complete the practice activity below.',
      ),
      tasks: (lesson.assignment?.tasks ?? []).slice(0, BLUEPRINT_LIMITS.maxTasks),
    },
    hasVideo: Boolean(lesson.hasVideo),
    videoStatus: lesson.videoStatus === 'draft' ? 'draft' : 'ready',
    videoDurationSeconds: safeDuration,
  };
}

export function createLessonDocId(): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `lsn_${Date.now().toString(36)}_${randomPart}`;
}
