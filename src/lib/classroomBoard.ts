import type { LessonRecord, VideoScene } from '../types/lesson';

export interface ClassroomBoardData {
  heading: string;
  sectionTag: string;
  definition: string;
  whereUsed: string;
  examples: string[];
  notes: string[];
  formulaOrHint: string;
  subtitleBeats: string[];
}

/**
 * Splits spoken dialogue cleanly into natural 1–2 sentence beats so subtitles
 * read like an offline classroom teacher speaking sentence by sentence.
 */
export function splitDialogueIntoBeats(dialogue: string): string[] {
  const cleaned = String(dialogue || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const rawSentences = cleaned.match(/[^.!?।]+[.!?।]*/g) || [cleaned];
  const sentences = rawSentences.map((s) => s.trim()).filter(Boolean);
  if (sentences.length <= 1) return [cleaned];

  const beats: string[] = [];
  let buffer = '';
  for (const sentence of sentences) {
    const candidate = buffer ? `${buffer} ${sentence}` : sentence;
    if (buffer && candidate.length > 135) {
      beats.push(buffer);
      buffer = sentence;
    } else {
      buffer = candidate;
    }
  }
  if (buffer) beats.push(buffer);
  return beats;
}

/**
 * Derives crisp offline-classroom chalkboard content (Definition, Where It Is Used,
 * Examples, and Board Notes aligned with subtitles) for BOTH newly generated lessons
 * and previously saved lessons in the library.
 */
export function buildClassroomBoardData(
  lesson: LessonRecord,
  scene: VideoScene,
): ClassroomBoardData {
  const level =
    scene.partKey === 'understand'
      ? lesson.levels[0]
      : scene.partKey === 'explore'
        ? lesson.levels[1] || lesson.levels[0]
        : scene.partKey === 'deeper'
          ? lesson.levels[2] || lesson.levels[1] || lesson.levels[0]
          : lesson.levels[0];

  const bulletLines = (scene.boardBullets || [])
    .map((b) => String(b || '').trim())
    .filter(Boolean);

  // Pull explicit labeled bullets if the lesson already contains them
  const findLabeled = (pattern: RegExp) =>
    bulletLines.find((b) => pattern.test(b))?.replace(pattern, '').trim();

  const explicitDef = findLabeled(/^(?:definition|meaning|what it is)\s*[:–-]\s*/i);
  const explicitUse = findLabeled(/^(?:where (?:it is )?used|uses?|used in)\s*[:–-]\s*/i);
  const explicitExample = findLabeled(/^(?:examples?|e\.g\.|for example)\s*[:–-]\s*/i);

  const definition =
    explicitDef ||
    level?.summary ||
    lesson.learningObjectives?.[0] ||
    `${lesson.mainTopic} explained clearly for ${scene.gradeBand}.`;

  const whereUsed =
    explicitUse ||
    (lesson.toolUrl
      ? `Used in real student projects via ${lesson.toolName || lesson.mainTopic} and everyday classroom digital work.`
      : lesson.examples?.[0] ||
        `Applied in everyday life, ${lesson.subject} studies, and practical problem solving.`);

  const examples: string[] = [];
  if (explicitExample) examples.push(explicitExample);
  if (lesson.examples && lesson.examples.length > 0) {
    for (const ex of lesson.examples) {
      if (examples.length >= 2) break;
      const trimmed = String(ex || '').trim();
      if (trimmed && !examples.includes(trimmed)) {
        examples.push(trimmed);
      }
    }
  }
  if (examples.length === 0 && level?.analogy) {
    examples.push(level.analogy);
  }

  // Keep notes tied closely to the board bullets (removing duplicate label prefixes)
  const notes = bulletLines.slice(0, 5);
  const subtitleBeats = splitDialogueIntoBeats(scene.dialogue);

  const sectionTag =
    scene.partKey === 'intro'
      ? 'Start Here · Definition & Examples'
      : scene.partKey === 'understand'
        ? 'Sub-Topic · Uses, Definition & Examples'
        : scene.partKey === 'explore'
          ? 'Live Practice · Where Used & Examples'
          : scene.partKey === 'deeper'
            ? 'Deep Dive · Real Applications & Checks'
            : scene.partKey === 'test'
              ? 'Checkpoint · Quiz & Fill in the Blanks'
              : scene.partKey === 'challenge'
                ? 'Challenge · Apply & Practice'
                : 'Classroom Summary';

  return {
    heading: scene.boardHeading || scene.title || lesson.mainTopic,
    sectionTag,
    definition,
    whereUsed,
    examples,
    notes,
    formulaOrHint: scene.formulaOrDiagramHint || '',
    subtitleBeats,
  };
}

/**
 * Returns the active sentence index synchronized smoothly with speaking progress (0..1).
 */
export function getActiveBeatIndex(totalBeats: number, progress: number): number {
  if (totalBeats <= 1) return 0;
  const clamped = Math.max(0, Math.min(0.9999, progress));
  return Math.min(totalBeats - 1, Math.floor(clamped * totalBeats));
}

/**
 * Returns how many chalkboard bullets should be revealed so far as the mascot speaks,
 * mimicking a teacher writing notes on the board during an offline class.
 */
export function getVisibleBoardNoteCount(
  totalNotes: number,
  progress: number,
  isPlaying: boolean,
): number {
  if (totalNotes <= 0) return 0;
  if (!isPlaying) return totalNotes;
  const clamped = Math.max(0.15, Math.min(1, progress));
  return Math.max(1, Math.min(totalNotes, Math.ceil(clamped * totalNotes)));
}
