import { useEffect, useState } from 'react';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, X } from 'lucide-react';
import {
  fetchAuthStatus,
  loginWithCredentials,
  setupStudioAccount,
  type StudioUser,
} from '../lib/authService';
import { CHARACTER_ASSETS } from '../types/lesson';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: StudioUser) => void;
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const [email, setEmail] = useState('nattonskillxjunior@gmail.com');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPassword('');
    setLoadingStatus(true);
    fetchAuthStatus()
      .then((status) => {
        setNeedsSetup(status.needsSetup);
        if (status.emailHint) setEmail(status.emailHint);
      })
      .catch(() => {
        setNeedsSetup(false);
      })
      .finally(() => setLoadingStatus(false));
  }, [open]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = needsSetup
        ? await setupStudioAccount(email.trim(), password)
        : await loginWithCredentials(email.trim(), password);
      onAuthenticated(result.user);
      onClose();
    } catch (err: any) {
      if (err?.needsSetup) {
        setNeedsSetup(true);
      }
      setError(err?.message || 'Sign in failed. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1D36]/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md bg-white border border-[#E2E6EC] rounded-2xl shadow-xl overflow-hidden">
        <div className="px-6 pt-6 pb-4 flex items-start justify-between gap-4 border-b border-[#E2E6EC]">
          <div className="flex flex-col gap-2">
            <img
              src={CHARACTER_ASSETS.logo}
              alt="NATTON SkillX Junior"
              referrerPolicy="no-referrer"
              className="h-14 w-auto object-contain object-left"
            />
            <div>
              <h2
                id="auth-modal-title"
                className="font-display text-lg font-semibold text-[#0F1D36]"
              >
                {needsSetup ? 'Set Studio Sign-In Password' : 'Teacher Sign In'}
              </h2>
              <p className="text-xs text-[#526075] mt-0.5 leading-relaxed">
                {needsSetup
                  ? 'First-run setup: save your username and password securely on the server to unlock your lesson library.'
                  : 'Enter your NATTON SkillX Junior username and password.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#526075] hover:text-[#0F1D36] rounded-lg hover:bg-[#F7F8FA] cursor-pointer"
            aria-label="Close sign in dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {loadingStatus ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#526075]">
              <Loader2 className="w-4 h-4 animate-spin" />
              Checking sign-in status...
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-sm font-semibold text-[#0F1D36] mb-1.5"
                >
                  Username
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nattonskillxjunior@gmail.com"
                  required
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E2E6EC] rounded-xl text-[#0F1D36] placeholder:text-[#788699] focus:outline-none focus:ring-2 focus:ring-[#0B8A94] focus:border-[#0B8A94]"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-semibold text-[#0F1D36] mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={needsSetup ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      needsSetup ? 'Create your studio password' : 'Enter password'
                    }
                    minLength={6}
                    required
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-[#E2E6EC] rounded-xl text-[#0F1D36] placeholder:text-[#788699] focus:outline-none focus:ring-2 focus:ring-[#0B8A94] focus:border-[#0B8A94]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="p-1.5 text-[#526075] hover:text-[#0F1D36] absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs leading-relaxed flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0B8A94] hover:bg-[#076D75] disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Lock className="w-4 h-4" />
                )}
                {submitting
                  ? needsSetup
                    ? 'Saving Credentials...'
                    : 'Signing In...'
                  : needsSetup
                    ? 'Save & Sign In'
                    : 'Sign In'}
              </button>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
