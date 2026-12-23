import { getAuthHeaders } from './authService';
import type {
  ActorName,
  AssignmentDocument,
  CreateLessonInput,
  LessonRecord,
  MascotHost,
  QuestionTier,
  StudioSettings,
} from '../types/lesson';

export async function generateLessonWithAI(
  input: CreateLessonInput,
): Promise<LessonRecord> {
  const response = await fetch('/api/lessons/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(input),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      payload?.error || `Failed to generate lesson (HTTP ${response.status}).`,
    );
  }
  if (!payload?.lesson) {
    throw new Error('Server did not return lesson data.');
  }
  return payload.lesson as LessonRecord;
}

export async function fetchTeacherLessons(): Promise<LessonRecord[]> {
  const response = await fetch('/api/lessons', {
    headers: { ...getAuthHeaders() },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || 'Failed to load lessons.');
  }
  return Array.isArray(payload.lessons) ? payload.lessons : [];
}

/**
 * Fetches published lessons & videos synced across all devices (read-only).
 */
export async function fetchPublicLessons(): Promise<LessonRecord[]> {
  const response = await fetch('/api/public/lessons');
  if (!response.ok) return [];
  const payload = await response.json().catch(() => ({}));
  return Array.isArray(payload.lessons) ? payload.lessons : [];
}

export async function saveLessonToLibrary(
  draft: Omit<LessonRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<LessonRecord> {
  const response = await fetch('/api/lessons', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(draft),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || 'Failed to save lesson.');
  }
  return payload.lesson;
}

export async function updateLessonVideoSettings(
  lessonId: string,
  updates: {
    includedQuestionLevels?: QuestionTier[];
    hasVideo?: boolean;
    videoStatus?: 'draft' | 'ready';
    videoDurationSeconds?: number;
    mascotHost?: MascotHost;
    selectedActors?: ActorName[];
    publishedToDevices?: boolean;
    assignmentDocument?: AssignmentDocument;
  },
): Promise<LessonRecord | null> {
  const response = await fetch(`/api/lessons/${encodeURIComponent(lessonId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(updates),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || 'Failed to update video settings.');
  }
  return payload.lesson ?? null;
}

export async function regenerateAssignmentDoc(
  lessonId: string,
): Promise<LessonRecord> {
  const response = await fetch(
    `/api/lessons/${encodeURIComponent(lessonId)}/assignment/regenerate`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
    },
  );
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || 'Could not regenerate assignment document.');
  }
  return payload.lesson;
}

export async function deleteLessonFromLibrary(lessonId: string): Promise<void> {
  const response = await fetch(`/api/lessons/${encodeURIComponent(lessonId)}`, {
    method: 'DELETE',
    headers: { ...getAuthHeaders() },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload?.error || 'Failed to delete lesson.');
  }
}

export async function seedStarterCurriculumBatch(
  templates: Omit<LessonRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[],
): Promise<LessonRecord[]> {
  const response = await fetch('/api/lessons/batch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ lessons: templates.slice(0, 7) }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || 'Failed to load starter curriculum.');
  }
  return Array.isArray(payload.lessons) ? payload.lessons : [];
}

export async function fetchStudioSettings(): Promise<StudioSettings> {
  const response = await fetch('/api/settings');
  if (!response.ok) {
    return { vercelAppUrl: '', institutionName: 'NATTON SkillX Junior' };
  }
  const payload = await response.json().catch(() => ({}));
  return (
    payload.settings || { vercelAppUrl: '', institutionName: 'NATTON SkillX Junior' }
  );
}

export async function saveStudioSettings(
  updates: Partial<StudioSettings>,
): Promise<StudioSettings> {
  const response = await fetch('/api/settings', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(updates),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || 'Failed to save studio settings.');
  }
  return payload.settings;
}

