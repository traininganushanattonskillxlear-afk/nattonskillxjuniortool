import type { ActorName, GradeType, MascotHost } from '../types/lesson';

export interface ActorMatchResult {
  actors: ActorName[];
  reason: string;
}

export const ACTOR_PROFILES: Record<
  ActorName,
  { role: string; strengths: string }
> = {
  Chiku: {
    role: 'Robot Guide',
    strengths: 'Science, technology, coding, math logic, experiments & step-by-step mechanisms',
  },
  Anaya: {
    role: 'Student Explorer',
    strengths: 'Everyday math, English language, geography, classroom demos & curious observations',
  },
  Ajji: {
    role: 'Grandmother Storyteller',
    strengths: 'Stories, history, Indian heritage, moral values, nature tales & home analogies',
  },
};

/**
 * Selects only the actor(s) best suited to a given lesson subject, topic, and grade.
 * Prevents putting unrelated mascot actors into every lesson.
 */
export function matchActorsToLesson(
  subject: string,
  topic: string,
  gradeType: GradeType,
  preference: MascotHost = 'Auto',
): ActorMatchResult {
  if (preference === 'Chiku' || preference === 'Anaya' || preference === 'Ajji') {
    return {
      actors: [preference],
      reason: `Selected ${preference} (${ACTOR_PROFILES[preference].role}) as requested.`,
    };
  }
  if (preference === 'Ensemble') {
    return {
      actors: ['Chiku', 'Anaya', 'Ajji'],
      reason: 'All three classroom actors selected explicitly.',
    };
  }

  const hay = `${subject} ${topic}`.toLowerCase();

  const storyHeritageMatch =
    /story|poem|history|heritage|culture|moral|value|festival|folktale|grandm|garden|tulsi|plant|farm|village|nature|season|family|food|kitchen|health|nutrition|sanskrit|hindi|fable/.test(
      hay,
    );
  const techScienceMathMatch =
    /computer|coding|robot|ai|machine|electric|circuit|force|motion|gravity|energy|light|sound|atom|chem|physic|algebra|geometry|fraction|decimal|equation|number|math|solar|space|planet|satellite|engineer|data|algorithm|water cycle/.test(
      hay,
    );
  const languageCivicsGeoMatch =
    /english|grammar|writing|essay|reading|comprehension|vocabulary|geography|map|river|climate|civic|government|democracy|economics|traffic|community|school|environment|pollution|recycle/.test(
      hay,
    );

  const gradeNum = gradeType === 'CLASS_4_TO_9' ? 0 : Number(gradeType.replace('CLASS_', ''));

  // Strong single or duo pairing by genuine topic relevance
  if (techScienceMathMatch && !storyHeritageMatch) {
    if (gradeType === 'CLASS_4_TO_9') {
      return {
        actors: ['Chiku', 'Anaya'],
        reason: 'Chiku explains mechanisms and formulas while Anaya walks through practical student demos.',
      };
    }
    if (gradeNum >= 7) {
      return {
        actors: ['Chiku'],
        reason: 'Chiku is the ideal technical guide for analytical concepts and formulas in this lesson.',
      };
    }
    return {
      actors: ['Chiku', 'Anaya'],
      reason: 'Chiku introduces concepts clearly while Anaya asks curious everyday questions.',
    };
  }

  if (storyHeritageMatch && !techScienceMathMatch) {
    if (gradeNum >= 1 && gradeNum <= 5) {
      return {
        actors: ['Ajji'],
        reason: 'Ajji connects stories, home analogies, and nature observations warmly for younger students.',
      };
    }
    return {
      actors: ['Ajji', 'Anaya'],
      reason: 'Ajji brings cultural and real-life stories while Anaya links them to classroom concepts.',
    };
  }

  if (languageCivicsGeoMatch && !techScienceMathMatch && !storyHeritageMatch) {
    return {
      actors: ['Anaya'],
      reason: 'Anaya fits language, geography, and everyday civic observation lessons naturally.',
    };
  }

  if (storyHeritageMatch && techScienceMathMatch) {
    return {
      actors: ['Ajji', 'Chiku'],
      reason: 'Ajji grounds the topic in real-life nature/home stories and Chiku unpacks the scientific mechanism.',
    };
  }

  if (gradeNum >= 1 && gradeNum <= 5) {
    return {
      actors: ['Ajji', 'Anaya'],
      reason: 'Storytelling and relatable school examples fit primary learners best.',
    };
  }

  return {
    actors: ['Chiku', 'Anaya'],
    reason: 'Paired a structured concept guide with a curious student explorer for this topic.',
  };
}
