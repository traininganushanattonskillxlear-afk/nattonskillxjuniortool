export function isValidHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function buildLessonShareUrl(lessonId: string, vercelAppUrl?: string): string {
  const base =
    vercelAppUrl && isValidHttpsUrl(normalizeBaseUrl(vercelAppUrl))
      ? normalizeBaseUrl(vercelAppUrl)
      : window.location.origin;
  const url = new URL(base);
  url.searchParams.set('lesson', lessonId);
  return url.toString();
}

export function buildAdminPortalUrl(vercelAppUrl?: string): string {
  const base =
    vercelAppUrl && isValidHttpsUrl(normalizeBaseUrl(vercelAppUrl))
      ? normalizeBaseUrl(vercelAppUrl)
      : window.location.origin;
  const url = new URL(base);
  url.searchParams.set('admin', '1');
  return url.toString();
}
