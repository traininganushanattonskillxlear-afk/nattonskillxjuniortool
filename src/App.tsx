import { useCallback, useEffect, useState } from 'react';
import { LogOut, Menu, X } from 'lucide-react';
import { logoutStudio, type StudioUser } from './lib/authService';
import {
  deleteLessonFromLibrary,
  fetchPublicLessons,
  fetchStudioSettings,
  fetchTeacherLessons,
  regenerateAssignmentDoc,
  saveLessonToLibrary,
  saveStudioSettings,
  seedStarterCurriculumBatch,
  updateLessonVideoSettings,
} from './lib/lessonService';
import {
  cacheLessonsOnDevice,
  readCachedLessonsFromDevice,
} from './lib/deviceCache';
import {
  PHOTOSYNTHESIS_COMBINED_PREVIEW,
  STARTER_CURRICULUM_TEMPLATES,
} from './data/starterTemplates';
import {
  CHARACTER_ASSETS,
  type GradeType,
  type LessonRecord,
  type QuestionTier,
  type StudioSettings,
} from './types/lesson';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthModal } from './components/AuthModal';
import { DashboardView } from './components/DashboardView';
import { CreateLessonView } from './components/CreateLessonView';
import { LibraryView } from './components/LibraryView';
import { VideoStudioPlayer } from './components/VideoStudioPlayer';
import { AdminPanelView } from './components/AdminPanelView';

type ActiveRoute = 'dashboard' | 'create' | 'library' | 'studio' | 'admin';

const PREVIEW_LESSON: LessonRecord = {
  ...PHOTOSYNTHESIS_COMBINED_PREVIEW,
  id: 'preview_photosynthesis_4_to_9',
  ownerId: 'preview',
  isLocalPreview: true,
};

function StudioApp() {
  const [route, setRoute] = useState<ActiveRoute>('dashboard');
  const [user, setUser] = useState<StudioUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pendingSaveAfterAuth, setPendingSaveAfterAuth] = useState(false);
  const [lessons, setLessons] = useState<LessonRecord[]>([]);
  const [loadingLessons, setLoadingLessons] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState<GradeType | 'ALL'>('ALL');
  const [selectedLesson, setSelectedLesson] = useState<LessonRecord>(PREVIEW_LESSON);
  const [studioSettings, setStudioSettings] = useState<StudioSettings>({
    vercelAppUrl: '',
    institutionName: 'NATTON SkillX Junior',
  });
  const [seeding, setSeeding] = useState(false);
  const [savingPreview, setSavingPreview] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const showNotice = useCallback((kind: 'ok' | 'error', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  // Load studio settings (Vercel link) + cross-device published catalog + URL deep link on boot
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedLessonId = params.get('lesson');
    const requestedAdmin = params.get('admin');

    if (requestedAdmin === '1') {
      setRoute('admin');
    }

    fetchStudioSettings().then(setStudioSettings).catch(() => {});

    let cancelled = false;
    setLoadingLessons(true);
    fetchPublicLessons()
      .then(async (remote) => {
        if (cancelled) return;
        if (remote.length > 0) {
          setLessons(remote);
          await cacheLessonsOnDevice(remote);
          if (requestedLessonId) {
            const match = remote.find((l) => l.id === requestedLessonId);
            if (match) {
              setSelectedLesson(match);
              setRoute('studio');
            }
          }
        } else {
          // Offline / cold fallback from this device's IndexedDB cache
          const cached = await readCachedLessonsFromDevice();
          if (!cancelled && cached.length > 0) {
            setLessons(cached);
            if (requestedLessonId) {
              const match = cached.find((l) => l.id === requestedLessonId);
              if (match) {
                setSelectedLesson(match);
                setRoute('studio');
              }
            }
          }
        }
      })
      .catch(async () => {
        const cached = await readCachedLessonsFromDevice();
        if (!cancelled && cached.length > 0) {
          setLessons(cached);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLessons(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const refreshAdminLessons = useCallback(async () => {
    setLoadingLessons(true);
    try {
      const items = await fetchTeacherLessons();
      setLessons(items);
      await cacheLessonsOnDevice(items);
    } catch (error: any) {
      console.error('Failed to load lessons:', error);
      showNotice('error', error?.message || 'Could not load lessons. Please sign in again.');
    } finally {
      setLoadingLessons(false);
    }
  }, [showNotice]);

  useEffect(() => {
    if (user?.uid) {
      refreshAdminLessons();
    }
  }, [user?.uid, refreshAdminLessons]);

  async function saveCurrentPreview() {
    setSavingPreview(true);
    try {
      const { id: _id, ownerId: _owner, isLocalPreview: _lp, ...draft } = selectedLesson;
      const saved = await saveLessonToLibrary(draft);
      setLessons((prev) => {
        const next = [saved, ...prev.filter((l) => l.id !== saved.id)];
        cacheLessonsOnDevice(next).catch(() => {});
        return next;
      });
      setSelectedLesson(saved);
      showNotice('ok', `Saved "${saved.title}" and synced across devices.`);
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to save lesson.');
    } finally {
      setSavingPreview(false);
    }
  }

  async function handleAuthenticated(nextUser: StudioUser) {
    setUser(nextUser);
    showNotice('ok', `Signed in as ${nextUser.email}.`);
    if (pendingSaveAfterAuth) {
      setPendingSaveAfterAuth(false);
      await saveCurrentPreview();
    }
  }

  async function handleSignOut() {
    await logoutStudio();
    setUser(null);
    setSelectedLesson(PREVIEW_LESSON);
    fetchPublicLessons().then(setLessons).catch(() => {});
    showNotice('ok', 'Signed out cleanly.');
  }

  async function handleLessonGenerated(
    generatedLesson: LessonRecord,
  ) {
    // /api/lessons/generate already saves permanently to data/lessons.json (published across all devices)
    if (generatedLesson.id && generatedLesson.ownerId && generatedLesson.ownerId !== 'preview') {
      const saved: LessonRecord = {
        ...generatedLesson,
        publishedToDevices: true,
        isLocalPreview: false,
      };
      setLessons((prev) => {
        const next = [saved, ...prev.filter((l) => l.id !== saved.id)];
        cacheLessonsOnDevice(next).catch(() => {});
        return next;
      });
      setSelectedLesson(saved);
      setRoute('studio');
      showNotice(
        'ok',
        `Saved "${saved.title}" permanently to Lesson Library & synced across all devices.`,
      );
      return;
    }

    // Fallback: attempt explicit authenticated save if an older draft object arrived without an id
    try {
      const { id: _id, ownerId: _owner, isLocalPreview: _lp, ...draft } = generatedLesson;
      const saved = await saveLessonToLibrary(draft);
      setLessons((prev) => {
        const next = [saved, ...prev.filter((l) => l.id !== saved.id)];
        cacheLessonsOnDevice(next).catch(() => {});
        return next;
      });
      setSelectedLesson(saved);
      setRoute('studio');
      showNotice('ok', `Saved "${saved.title}" permanently to Lesson Library.`);
      return;
    } catch (err: any) {
      console.error('Fallback save failed:', err);
      showNotice('error', err?.message || 'Generated lesson, but could not save to library.');
    }

    setSelectedLesson({
      ...generatedLesson,
      id: `preview_${Date.now()}`,
      ownerId: 'preview',
      isLocalPreview: true,
    });
    setRoute('studio');
  }

  async function handleSavePreviewToLibrary() {
    if (!user?.uid) {
      setPendingSaveAfterAuth(true);
      setAuthModalOpen(true);
      return;
    }
    await saveCurrentPreview();
  }

  async function handleToggleQuestionLevels(nextLevels: QuestionTier[]) {
    setSelectedLesson((prev) => ({ ...prev, includedQuestionLevels: nextLevels }));
    if (selectedLesson.isLocalPreview || !user?.uid) return;

    try {
      await updateLessonVideoSettings(selectedLesson.id, {
        includedQuestionLevels: nextLevels,
      });
      setLessons((prev) =>
        prev.map((item) =>
          item.id === selectedLesson.id
            ? { ...item, includedQuestionLevels: nextLevels }
            : item,
        ),
      );
      showNotice('ok', 'Updated active question tiers for the final video.');
    } catch {
      showNotice('error', 'Could not update video question settings.');
    }
  }

  async function handleRegenerateAssignment(lessonId: string) {
    try {
      const updated = await regenerateAssignmentDoc(lessonId);
      setLessons((prev) => {
        const next = prev.map((l) => (l.id === lessonId ? updated : l));
        cacheLessonsOnDevice(next).catch(() => {});
        return next;
      });
      if (selectedLesson.id === lessonId) {
        setSelectedLesson(updated);
      }
      showNotice('ok', 'Generated fresh Question Paper & Answer Key excluded from video quiz.');
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not regenerate assignment document.');
    }
  }

  async function handleTogglePublishLesson(lessonId: string, nextPublished: boolean) {
    try {
      const updated = await updateLessonVideoSettings(lessonId, {
        publishedToDevices: nextPublished,
      });
      setLessons((prev) => {
        const next = prev.map((l) =>
          l.id === lessonId
            ? updated || { ...l, publishedToDevices: nextPublished }
            : l,
        );
        cacheLessonsOnDevice(next).catch(() => {});
        return next;
      });
      showNotice(
        'ok',
        nextPublished
          ? 'Lesson video synced live across all devices.'
          : 'Lesson restricted to Admin Panel only.',
      );
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not update cross-device visibility.');
    }
  }

  async function handleSaveSettings(updates: Partial<StudioSettings>) {
    const saved = await saveStudioSettings(updates);
    setStudioSettings(saved);
    showNotice('ok', 'Studio & Vercel link settings saved.');
  }

  async function handleDeleteLesson(lessonId: string) {
    try {
      await deleteLessonFromLibrary(lessonId);
      setLessons((prev) => {
        const next = prev.filter((item) => item.id !== lessonId);
        cacheLessonsOnDevice(next).catch(() => {});
        return next;
      });
      if (selectedLesson.id === lessonId) {
        setSelectedLesson(PREVIEW_LESSON);
      }
      showNotice('ok', 'Lesson removed from library.');
    } catch {
      showNotice('error', 'Failed to delete lesson.');
    }
  }

  async function handleLoadStarterCurriculum() {
    if (!user?.uid) {
      setAuthModalOpen(true);
      return;
    }
    setSeeding(true);
    try {
      const created = await seedStarterCurriculumBatch(STARTER_CURRICULUM_TEMPLATES);
      setLessons((prev) => {
        const next = [...created, ...prev];
        cacheLessonsOnDevice(next).catch(() => {});
        return next;
      });
      if (created[0]) setSelectedLesson(created[0]);
      showNotice('ok', `Added ${created.length} starter lessons spanning Class 4 to Class 9.`);
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not load starter lessons.');
    } finally {
      setSeeding(false);
    }
  }

  const navItems: { id: ActiveRoute; label: string }[] = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'create', label: 'Create Lesson' },
    { id: 'library', label: 'Library' },
    { id: 'studio', label: 'Video Studio' },
    { id: 'admin', label: 'Admin Panel' },
  ];

  function goTo(target: ActiveRoute) {
    setRoute(target);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FA] text-[#0F1D36]">
      {/* 3-Zone Top Bar Contract with prominently sized logo */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#E2E6EC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-18 sm:h-22 flex items-center justify-between gap-8">
          {/* Zone 1: Enlarged Brand Logo */}
          <button
            type="button"
            onClick={() => goTo('dashboard')}
            className="flex items-center shrink-0 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B8A94] rounded-md"
            aria-label="NATTON SkillX Junior home"
          >
            <img
              src={CHARACTER_ASSETS.logo}
              alt="NATTON SkillX Junior"
              referrerPolicy="no-referrer"
              className="h-14 sm:h-18 w-auto object-contain"
            />
          </button>

          {/* Zone 2: Clean single-line text navigation links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 lg:gap-7 text-sm font-medium text-[#526075]"
          >
            {navItems.map((item) => {
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => goTo(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'text-[#0F1D36] border-[#0B8A94] font-semibold'
                      : 'border-transparent hover:text-[#0F1D36]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="hidden md:flex items-center shrink-0">
            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0F1D36] bg-[#F7F8FA] hover:bg-[#EDF2F7] border border-[#E2E6EC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setPendingSaveAfterAuth(false);
                  setAuthModalOpen(true);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F1D36] hover:bg-[#1C2F52] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign In
              </button>
            )}
          </div>

          {/* Mobile Drawer Trigger */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="md:hidden p-2 text-[#0F1D36] rounded-lg hover:bg-[#F7F8FA] shrink-0"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {/* Mobile Menu Panel */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E2E6EC] bg-white px-4 py-3 space-y-2">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => goTo(item.id)}
                className={`block w-full text-left px-3 py-2 rounded-lg text-sm font-medium ${
                  route === item.id
                    ? 'bg-[#EAF6F7] text-[#076D75] font-semibold'
                    : 'text-[#526075] hover:bg-[#F7F8FA]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <div className="pt-2 border-t border-[#E2E6EC]">
              {user ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full px-3 py-2 text-sm font-semibold text-[#0F1D36] bg-[#F7F8FA] rounded-lg"
                >
                  Sign Out ({user.email})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setPendingSaveAfterAuth(false);
                    setAuthModalOpen(true);
                  }}
                  className="w-full px-3 py-2 text-sm font-semibold text-white bg-[#0F1D36] rounded-lg"
                >
                  Sign In
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Quiet Toast Feedback */}
      {notice && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4">
          <div
            role="status"
            className={`px-4 py-2.5 rounded-xl text-xs font-medium border flex items-center justify-between gap-4 ${
              notice.kind === 'error'
                ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                : 'bg-[#EAF6F7] border-[#0B8A94]/30 text-[#076D75]'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-current opacity-70 hover:opacity-100 cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {route === 'dashboard' && (
          <DashboardView
            lessons={lessons}
            isSignedIn={Boolean(user) || lessons.length > 0}
            loading={loadingLessons}
            onCreateNew={() => goTo('create')}
            onOpenLibraryFilter={(filter) => {
              setLibraryFilter(filter);
              goTo('library');
            }}
            onOpenLesson={(lesson) => {
              setSelectedLesson(lesson);
              goTo('studio');
            }}
            onOpenPreview={() => {
              setSelectedLesson(PREVIEW_LESSON);
              goTo('studio');
            }}
            onLoadStarterCurriculum={handleLoadStarterCurriculum}
            seeding={seeding}
          />
        )}

        {route === 'create' && (
          <CreateLessonView
            isSignedIn={Boolean(user)}
            onLessonGenerated={handleLessonGenerated}
          />
        )}

        {route === 'library' && (
          <LibraryView
            lessons={lessons}
            isSignedIn={Boolean(user) || lessons.length > 0}
            loading={loadingLessons}
            filter={libraryFilter}
            onFilterChange={setLibraryFilter}
            onOpenLesson={(lesson) => {
              setSelectedLesson(lesson);
              goTo('studio');
            }}
            onDeleteLesson={handleDeleteLesson}
            onCreateNew={() => goTo('create')}
            onOpenPreview={() => {
              setSelectedLesson(PREVIEW_LESSON);
              goTo('studio');
            }}
            onLoadStarterCurriculum={handleLoadStarterCurriculum}
            seeding={seeding}
          />
        )}

        {route === 'studio' && (
          <VideoStudioPlayer
            lesson={selectedLesson}
            onBack={() => goTo('library')}
            onToggleQuestionLevel={handleToggleQuestionLevels}
            onSavePreviewToLibrary={handleSavePreviewToLibrary}
            isSaving={savingPreview}
          />
        )}

        {route === 'admin' && (
          <AdminPanelView
            isSignedIn={Boolean(user)}
            adminEmail={user?.email}
            lessons={lessons}
            settings={studioSettings}
            onRequestSignIn={() => {
              setPendingSaveAfterAuth(false);
              setAuthModalOpen(true);
            }}
            onOpenLessonInStudio={(lesson) => {
              setSelectedLesson(lesson);
              goTo('studio');
            }}
            onRegenerateAssignment={handleRegenerateAssignment}
            onTogglePublishLesson={handleTogglePublishLesson}
            onSaveSettings={handleSaveSettings}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#E2E6EC] bg-white mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#526075]">
          <span>{studioSettings.institutionName} · Multi-Grade Teaching Studio</span>
          <span>
            Supports Class 4 through Class 9 · Videos synced across devices
          </span>
        </div>
      </footer>

      <AuthModal
        open={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingSaveAfterAuth(false);
        }}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StudioApp />
    </ErrorBoundary>
  );
}
