export interface StudioUser {
  uid: string;
  email: string;
}

export interface AuthStatus {
  configured: boolean;
  needsSetup: boolean;
  emailHint: string;
}

// Keep Bearer token strictly in memory (never localStorage or sessionStorage)
let inMemoryToken: string | null = null;

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthHeaders(): HeadersInit {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  const res = await fetch('/api/auth/status');
  if (!res.ok) {
    throw new Error('Could not check sign-in configuration.');
  }
  return res.json();
}

export async function setupStudioAccount(
  email: string,
  password: string,
): Promise<{ token: string; user: StudioUser }> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error || 'Could not set up studio credentials.');
  }
  setAuthToken(payload.token);
  return payload;
}

export async function loginWithCredentials(
  email: string,
  password: string,
): Promise<{ token: string; user: StudioUser }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(payload?.error || 'Invalid username or password.') as Error & {
      needsSetup?: boolean;
    };
    err.needsSetup = Boolean(payload?.needsSetup);
    throw err;
  }
  setAuthToken(payload.token);
  return payload;
}

export async function logoutStudio(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  setAuthToken(null);
}
