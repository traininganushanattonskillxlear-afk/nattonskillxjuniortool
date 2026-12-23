import type {
  LessonRecord,
  SceneCheckItem,
  VideoScene,
} from '../types/lesson';

/**
 * Returns 2–3 inline quick-check items (MCQ quiz + Fill in the Blanks)
 * displayed immediately after explaining each topic/sub-topic inside the video.
 * Falls back cleanly for older saved lessons that didn't store scene checkQuestions yet.
 */
export function getSceneChecks(
  lesson: LessonRecord,
  scene: VideoScene,
): SceneCheckItem[] {
  if (scene.checkQuestions && scene.checkQuestions.length > 0) {
    return scene.checkQuestions.slice(0, 3);
  }

  // Only auto-attach after teaching/explaining scenes (not intro/test/challenge)
  if (!['understand', 'explore', 'deeper'].includes(scene.partKey)) {
    return [];
  }

  const tierMap: Record<string, 'easy' | 'intermediate' | 'advanced'> = {
    understand: 'easy',
    explore: 'intermediate',
    deeper: 'advanced',
  };
  const preferredTier = tierMap[scene.partKey] || 'easy';
  const pool =
    lesson.questions[preferredTier]?.length > 0
      ? lesson.questions[preferredTier]
      : lesson.questions.easy.length > 0
        ? lesson.questions.easy
        : lesson.questions.intermediate.length > 0
          ? lesson.questions.intermediate
          : lesson.questions.advanced;

  const checks: SceneCheckItem[] = [];

  // 1) One topic-matching MCQ quiz item from this lesson's level pool
  if (pool[0]) {
    checks.push({
      id: `${scene.id}_check_mcq_1`,
      type: 'mcq',
      question: pool[0].question,
      options: pool[0].options,
      answer: pool[0].correctAnswer,
      explanation: pool[0].explanation,
    });
  }

  // 2) One fill-in-the-blank drawn cleanly from this scene's board heading / key vocabulary
  const levelMatch =
    scene.partKey === 'understand'
      ? lesson.levels[0]
      : scene.partKey === 'explore'
        ? lesson.levels[1] || lesson.levels[0]
        : lesson.levels[2] || lesson.levels[0];

  const keyTerm =
    levelMatch?.vocabulary?.find((v) => v.length >= 3) || lesson.mainTopic;
  const secondTerm =
    levelMatch?.vocabulary?.find((v) => v !== keyTerm && v.length >= 3) || '';

  checks.push({
    id: `${scene.id}_check_fib_1`,
    type: 'fill_blank',
    question: `In "${scene.boardHeading}", a key concept we just learned is ________.`,
    answer: keyTerm,
    explanation: `We discussed "${keyTerm}" during ${scene.partLabel}.`,
  });

  // 3) Third check: either a second MCQ or second fill-in-the-blank
  if (pool[1]) {
    checks.push({
      id: `${scene.id}_check_mcq_2`,
      type: 'mcq',
      question: pool[1].question,
      options: pool[1].options,
      answer: pool[1].correctAnswer,
      explanation: pool[1].explanation,
    });
  } else if (secondTerm) {
    checks.push({
      id: `${scene.id}_check_fib_2`,
      type: 'fill_blank',
      question: `Another important term from ${scene.title} is ________.`,
      answer: secondTerm,
      explanation: `"${secondTerm}" connects directly to ${scene.title}.`,
    });
  }

  return checks;
}
