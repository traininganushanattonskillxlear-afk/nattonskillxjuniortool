export type GradeType =
  | 'CLASS_4'
  | 'CLASS_5'
  | 'CLASS_6'
  | 'CLASS_7'
  | 'CLASS_8'
  | 'CLASS_9'
  | 'CLASS_4_TO_9';

export type TargetGrade = '4' | '5' | '6' | '7' | '8' | '9';

export type DifficultyLevel =
  | 'Foundational'
  | 'Standard'
  | 'Enriched'
  | 'Progressive (4–9)';

export type ActorName = 'Chiku' | 'Anaya' | 'Ajji';

export type MascotHost = 'Auto' | 'Chiku' | 'Anaya' | 'Ajji' | 'Ensemble';

export type QuestionTier = 'easy' | 'intermediate' | 'advanced' | 'challenge';

export type CharacterEmotion =
  | 'happy'
  | 'excited'
  | 'pointing'
  | 'explaining'
  | 'thinking'
  | 'curious'
  | 'celebrating';

export type ScenePartKey =
  | 'intro'
  | 'understand'
  | 'explore'
  | 'deeper'
  | 'test'
  | 'challenge'
  | 'recap';

export interface GradeOption {
  value: GradeType;
  label: string;
  shortLabel: string;
  description: string;
  targetGrades: TargetGrade[];
  isCombined: boolean;
  defaultDifficulty: DifficultyLevel;
  searchKeywords: string[];
}

export const GRADE_OPTIONS: GradeOption[] = [
  {
    value: 'CLASS_4_TO_9',
    label: 'Class 4–9 – All Classes',
    shortLabel: 'Class 4–9',
    description:
      'Multi-level progressive lesson spanning Basic (4–5), Concept (6–7), and Advanced (8–9) tiers.',
    targetGrades: ['4', '5', '6', '7', '8', '9'],
    isCombined: true,
    defaultDifficulty: 'Progressive (4–9)',
    searchKeywords: ['all', 'combined', 'multi', '4-9', '4–9', '4', '5', '6', '7', '8', '9'],
  },
  {
    value: 'CLASS_4',
    label: 'Class 4',
    shortLabel: 'Class 4',
    description: 'Simple everyday stories, analogies, and visual intuition for young learners.',
    targetGrades: ['4'],
    isCombined: false,
    defaultDifficulty: 'Foundational',
    searchKeywords: ['4', 'four', 'grade 4', 'primary', 'basic'],
  },
  {
    value: 'CLASS_5',
    label: 'Class 5',
    shortLabel: 'Class 5',
    description: 'Friendly examples, clear vocabulary, and guided hands-on observation.',
    targetGrades: ['5'],
    isCombined: false,
    defaultDifficulty: 'Foundational',
    searchKeywords: ['5', 'five', 'grade 5', 'primary'],
  },
  {
    value: 'CLASS_6',
    label: 'Class 6',
    shortLabel: 'Class 6',
    description: 'Structured concepts, core terminology, and practical demonstrations.',
    targetGrades: ['6'],
    isCombined: false,
    defaultDifficulty: 'Standard',
    searchKeywords: ['6', 'six', 'grade 6', 'middle'],
  },
  {
    value: 'CLASS_7',
    label: 'Class 7',
    shortLabel: 'Class 7',
    description: 'Deeper cause-and-effect connections and applied concept reasoning.',
    targetGrades: ['7'],
    isCombined: false,
    defaultDifficulty: 'Standard',
    searchKeywords: ['7', 'seven', 'grade 7', 'middle'],
  },
  {
    value: 'CLASS_8',
    label: 'Class 8',
    shortLabel: 'Class 8',
    description: 'Analytical frameworks, formal terminology, and real-world applications.',
    targetGrades: ['8'],
    isCombined: false,
    defaultDifficulty: 'Enriched',
    searchKeywords: ['8', 'eight', 'grade 8', 'senior', 'high'],
  },
  {
    value: 'CLASS_9',
    label: 'Class 9',
    shortLabel: 'Class 9',
    description: 'Rigorous principles, technical precision, and higher-order problem solving.',
    targetGrades: ['9'],
    isCombined: false,
    defaultDifficulty: 'Enriched',
    searchKeywords: ['9', 'nine', 'grade 9', 'senior', 'high', 'advanced'],
  },
];

export const GRADE_BY_TYPE: Record<GradeType, GradeOption> = GRADE_OPTIONS.reduce(
  (acc, item) => {
    acc[item.value] = item;
    return acc;
  },
  {} as Record<GradeType, GradeOption>,
);

export const COMBINED_ANNOUNCEMENT =
  'Today we are going to learn this topic step by step, from the basics to more advanced ideas.';

export interface TeachingLevel {
  levelNumber: number;
  title: string;
  gradeBand: string;
  summary: string;
  vocabulary: string[];
  analogy: string;
  keyPoints: string[];
  activityPrompt: string;
}

export interface SceneCheckItem {
  id: string;
  type: 'mcq' | 'fill_blank';
  question: string;
  options?: string[];
  answer: string;
  explanation?: string;
}

export type LiveDemoMode = 'google_search' | 'tool_workspace';

export type LiveBuildKind =
  | 'video'
  | 'music'
  | 'diagram'
  | 'slide'
  | 'poster'
  | 'writing'
  | 'chat'
  | 'model'
  | 'poll';

export interface LiveDemoStep {
  actionLabel: string;
  inputText?: string;
  outputPreview?: string;
  highlightNote: string;
}

export interface SceneLiveDemo {
  mode: LiveDemoMode;
  buildKind?: LiveBuildKind;
  toolName: string;
  url: string;
  brandColor: string;
  searchQuery?: string;
  resultTitle?: string;
  resultSnippet?: string;
  workspaceHeading: string;
  promptExample?: string;
  steps: LiveDemoStep[];
  sampleOutputLines: string[];
  safetyTip?: string;
}

export interface VideoScene {
  id: string;
  order: number;
  partKey: ScenePartKey;
  partLabel: string;
  title: string;
  gradeBand: string;
  durationSeconds: number;
  speaker: ActorName;
  emotion: CharacterEmotion;
  dialogue: string;
  boardHeading: string;
  boardBullets: string[];
  visualCue: string;
  formulaOrDiagramHint?: string;
  checkQuestions?: SceneCheckItem[];
  liveDemo?: SceneLiveDemo;
}

export interface LessonQuestion {
  id: string;
  tier: QuestionTier;
  gradeBand: string;
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface DifferentiatedQuestions {
  easy: LessonQuestion[];
  intermediate: LessonQuestion[];
  advanced: LessonQuestion[];
  challenge: LessonQuestion[];
}

export interface LessonAssignment {
  summary: string;
  tasks: {
    gradeBand: string;
    title: string;
    instructions: string;
    estimatedMinutes: number;
  }[];
}

export interface AssignmentMcqItem {
  id: string;
  gradeBand: string;
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface AssignmentFillBlankItem {
  id: string;
  gradeBand: string;
  prompt: string;
  answer: string;
  hint?: string;
}

export interface AssignmentShortAnswerItem {
  id: string;
  gradeBand: string;
  question: string;
  modelAnswer: string;
  marks: number;
}

export interface AssignmentDocument {
  chapterHeading: string;
  subtitle: string;
  totalMarks: number;
  estimatedMinutes: number;
  instructions: string[];
  mcqs: AssignmentMcqItem[];
  fillInTheBlanks: AssignmentFillBlankItem[];
  shortAnswers: AssignmentShortAnswerItem[];
  excludesVideoQuestions: boolean;
}

export interface StudioSettings {
  vercelAppUrl: string;
  institutionName: string;
  updatedAt?: number;
}

export interface LessonRecord {
  id: string;
  ownerId: string;
  title: string;
  subject: string;
  mainTopic: string;
  grade_type: GradeType;
  target_grades: TargetGrade[];
  isCombined: boolean;
  difficultyLevel: DifficultyLevel;
  mascotHost: MascotHost;
  selectedActors?: ActorName[];
  actorSelectionReason?: string;
  mascotIntro: string;
  subtopics: string[];
  learningObjectives: string[];
  examples: string[];
  levels: TeachingLevel[];
  scenes: VideoScene[];
  questions: DifferentiatedQuestions;
  includedQuestionLevels: QuestionTier[];
  assignment: LessonAssignment;
  assignmentDocument?: AssignmentDocument;
  hasVideo: boolean;
  videoStatus: 'draft' | 'ready';
  videoDurationSeconds: number;
  publishedToDevices?: boolean;
  category?: 'academic' | 'ai_tool';
  curriculumTrack?: 'ai_tools' | 'world_of_ai' | 'genai_prompts' | 'academic';
  trackOrder?: number;
  toolName?: string;
  toolUrl?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  isLocalPreview?: boolean;
}

export interface CreateLessonInput {
  grade_type: GradeType;
  subject: string;
  mainTopic: string;
  subtopics: string[];
  learningObjectives: string[];
  difficultyLevel: DifficultyLevel;
  examples: string[];
  mascotHost: MascotHost;
  includedQuestionLevels: QuestionTier[];
}

export const PIPELINE_STAGES = [
  'Class / Grade',
  'Subject',
  'Main Topic',
  'Subtopics',
  'Learning Objectives',
  'Difficulty Level',
  'Examples',
  'Class-Aware Lesson Planner',
  'Script',
  'Scenes',
  'Mascot Teaching',
  'Visual Explanation',
  'Questions',
  'Assignment',
  'Video',
] as const;

export const QUESTION_TIER_META: Record<
  QuestionTier,
  { label: string; gradeBand: string; combinedCount: number; description: string }
> = {
  easy: {
    label: 'Easy',
    gradeBand: 'Classes 4–5',
    combinedCount: 5,
    description: 'Recall, everyday analogies, and visual intuition.',
  },
  intermediate: {
    label: 'Intermediate',
    gradeBand: 'Classes 6–7',
    combinedCount: 5,
    description: 'Concept application, terminology, and comparisons.',
  },
  advanced: {
    label: 'Advanced',
    gradeBand: 'Classes 8–9',
    combinedCount: 5,
    description: 'Analytical reasoning, mechanisms, and real-world use.',
  },
  challenge: {
    label: 'Challenge',
    gradeBand: 'Higher-Order',
    combinedCount: 3,
    description: 'Open-ended synthesis and problem-solving prompts.',
  },
};

export const CHARACTER_ASSETS = {
  logo: '/assets/aistudio/skillx_junior__1__aa8762b5.png',
  classroom: '/assets/aistudio/Colorful_Sunlit_Classroom_Scene_e6f5400a.png',
  chiku: {
    main: '/assets/characters/chiku.png',
    sleek: '/assets/characters/chiku.png',
    smile: '/assets/characters/chiku.png',
    original: '/assets/aistudio/Chiku_the_Friendly_Robot_Mascot_5cfffed6.png',
    posesSheet: '/assets/aistudio/Chiku_s_Cheerful_Robot_Adventures_c5bbc8d8.png',
    emotionsSheet: '/assets/aistudio/Eight_Robot_Emotions_Grid_3696b6ef.png',
    facesSheet: '/assets/aistudio/Four_Robot_Faces__Four_Expressions_beb9f801.png',
    turnaround: '/assets/aistudio/Four-View_Teal_Robot_Mascot_d7b2db8b.png',
  },
  anaya: {
    main: '/assets/characters/anaya.png',
    wave: '/assets/characters/anaya.png',
    original: '/assets/aistudio/Cheerful_Schoolgirl_Waving_with_Backpack_fe9e2109.png',
    posesSheet: '/assets/aistudio/Anaya_s_Six-Panel_School_Adventure_3720f1d6.png',
    turnaround: '/assets/aistudio/Anaya_Schoolgirl_Turnaround_Sheet_cdf216f0.png',
  },
  ajji: {
    main: '/assets/characters/ajji.png',
    warm: '/assets/characters/ajji.png',
    original: '/assets/aistudio/Smiling_Grandmother_in_a_Maroon_Sari_8f6171a5.png',
    posesSheet: '/assets/aistudio/Ajji_s_Six_Joyful_Poses_7db568d0.png',
    turnaround: '/assets/aistudio/Elderly_Indian_Grandmother_Turnaround_Sheet_a9e2bccb.png',
  },
} as const;
