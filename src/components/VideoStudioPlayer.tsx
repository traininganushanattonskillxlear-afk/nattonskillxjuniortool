import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Save,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  CHARACTER_ASSETS,
  GRADE_BY_TYPE,
  QUESTION_TIER_META,
  type LessonQuestion,
  type LessonRecord,
  type QuestionTier,
} from '../types/lesson';
import { exportLessonAsMp4 } from '../lib/videoExporter';
import {
  fetchSceneVoiceover,
  speakWithBrowserFallback,
  stopBrowserFallback,
  TtsRateLimitError,
  wavBase64ToObjectUrl,
  type BrowserSpeechHandle,
} from '../lib/ttsClient';
import { getSceneChecks } from '../lib/sceneChecks';
import {
  buildClassroomBoardData,
  getActiveBeatIndex,
  getVisibleBoardNoteCount,
} from '../lib/classroomBoard';
import type { VisemeState } from '../lib/mouthRig';
import { CharacterAvatar } from './CharacterAvatar';
import { LiveDemoStage } from './LiveDemoStage';

interface VideoStudioPlayerProps {
  lesson: LessonRecord;
  onBack?: () => void;
  onToggleQuestionLevel?: (nextLevels: QuestionTier[]) => Promise<void>;
  onSavePreviewToLibrary?: () => Promise<void>;
  isSaving?: boolean;
}

type DetailTab = 'levels' | 'questions' | 'script' | 'assignment';

function formatSeconds(total: number): string {
  const m = Math.floor(total / 60);
  const s = Math.floor(total % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VideoStudioPlayer({
  lesson,
  onBack,
  onToggleQuestionLevel,
  onSavePreviewToLibrary,
  isSaving = false,
}: VideoStudioPlayerProps) {
  const [sceneIndex, setSceneIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speechEnabled, setSpeechEnabled] = useState(true);
  const [loadingVoice, setLoadingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [liveViseme, setLiveViseme] = useState<VisemeState>(0);
  const [liveEnergy, setLiveEnergy] = useState(0);
  const [activeTab, setActiveTab] = useState<DetailTab>(lesson.isCombined ? 'levels' : 'script');
  const [selectedQuizTier, setSelectedQuizTier] = useState<QuestionTier>(() => {
    const firstIncluded = lesson.includedQuestionLevels?.[0];
    if (firstIncluded && lesson.questions[firstIncluded]?.length > 0) return firstIncluded;
    if (lesson.questions.easy.length > 0) return 'easy';
    if (lesson.questions.intermediate.length > 0) return 'intermediate';
    if (lesson.questions.advanced.length > 0) return 'advanced';
    return 'challenge';
  });
  const [revealedAnswers, setRevealedAnswers] = useState<Record<string, string>>({});
  const [updatingLevels, setUpdatingLevels] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<{ label: string; percent: number } | null>(
    null,
  );
  const [exportError, setExportError] = useState<string | null>(null);
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);
  const [showTopicCheck, setShowTopicCheck] = useState(false);
  const [inlineAnswers, setInlineAnswers] = useState<Record<string, string>>({});
  const [inlineRevealed, setInlineRevealed] = useState<Record<string, boolean>>({});
  const [speechProgress, setSpeechProgress] = useState(1);
  const [manualBeatIndex, setManualBeatIndex] = useState<number | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const progressIntervalRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const browserSpeechRef = useRef<BrowserSpeechHandle | null>(null);

  const scenes = lesson.scenes;
  const activeScene = scenes[sceneIndex] ?? scenes[0];
  const activeSceneChecks = useMemo(
    () => (activeScene ? getSceneChecks(lesson, activeScene) : []),
    [lesson, activeScene],
  );
  const boardData = useMemo(
    () => (activeScene ? buildClassroomBoardData(lesson, activeScene) : null),
    [lesson, activeScene],
  );
  const activeBeatIndex = useMemo(() => {
    const total = boardData?.subtitleBeats.length ?? 0;
    if (total <= 1) return 0;
    if (isPlaying) return getActiveBeatIndex(total, speechProgress);
    if (manualBeatIndex !== null) return Math.min(manualBeatIndex, total - 1);
    return 0;
  }, [boardData?.subtitleBeats.length, isPlaying, speechProgress, manualBeatIndex]);
  const visibleNoteCount = useMemo(
    () =>
      getVisibleBoardNoteCount(
        boardData?.notes.length ?? 0,
        speechProgress,
        isPlaying,
      ),
    [boardData?.notes.length, speechProgress, isPlaying],
  );
  const gradeMeta = GRADE_BY_TYPE[lesson.grade_type];

  // Escape key & native fullscreen sync
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreenPreview(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreenPreview(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  async function enterFullscreenPreview() {
    setIsFullscreenPreview(true);
    try {
      if (stageContainerRef.current?.requestFullscreen && !document.fullscreenElement) {
        await stageContainerRef.current.requestFullscreen();
      }
    } catch {
      // Seamless CSS full-viewport fallback handles iframe environments automatically
    }
  }

  async function exitFullscreenPreview() {
    setIsFullscreenPreview(false);
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
  }

  const stopAudioPlayback = () => {
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (progressIntervalRef.current) {
      window.clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }
    if (browserSpeechRef.current) {
      browserSpeechRef.current.cancel();
      browserSpeechRef.current = null;
    }
    stopBrowserFallback();
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setLiveViseme(0);
    setLiveEnergy(0);
  };

  useEffect(() => {
    stopAudioPlayback();
    setSceneIndex(0);
    setIsPlaying(false);
    setShowTopicCheck(false);
    setInlineAnswers({});
    setInlineRevealed({});
    setVoiceError(null);
    setRevealedAnswers({});
    setSpeechProgress(1);
    setManualBeatIndex(null);
  }, [lesson.id]);

  useEffect(() => {
    setManualBeatIndex(null);
  }, [activeScene?.id]);

  // Synchronize selected quiz tier when included tiers change
  useEffect(() => {
    const tierHasItems = (t: QuestionTier) => (lesson.questions[t]?.length ?? 0) > 0;
    if (!tierHasItems(selectedQuizTier)) {
      const next = (['easy', 'intermediate', 'advanced', 'challenge'] as QuestionTier[]).find(
        tierHasItems,
      );
      if (next) setSelectedQuizTier(next);
    }
  }, [lesson.questions, selectedQuizTier]);

  // Real Gemini TTS Voiceover + sample-accurate lip-sync playback loop
  useEffect(() => {
    let cancelled = false;
    stopAudioPlayback();
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (!isPlaying || !activeScene || showTopicCheck) {
      setLoadingVoice(false);
      setSpeechProgress(1);
      return;
    }

    const startEstimatedProgress = (durationMs: number) => {
      if (progressIntervalRef.current) {
        window.clearInterval(progressIntervalRef.current);
      }
      const startedAt = Date.now();
      setSpeechProgress(0.02);
      progressIntervalRef.current = window.setInterval(() => {
        if (cancelled) return;
        const pct = Math.min(0.99, (Date.now() - startedAt) / Math.max(1000, durationMs));
        setSpeechProgress(pct);
      }, 120);
    };

    if (!speechEnabled) {
      setLoadingVoice(false);
      const durationMs = Math.min(14000, Math.max(6000, (activeScene.durationSeconds || 30) * 200));
      startEstimatedProgress(durationMs);
      timerRef.current = window.setTimeout(() => {
        if (progressIntervalRef.current) {
          window.clearInterval(progressIntervalRef.current);
          progressIntervalRef.current = null;
        }
        setSpeechProgress(1);
        if (activeSceneChecks.length > 0) {
          setShowTopicCheck(true);
          setIsPlaying(false);
        } else if (sceneIndex < scenes.length - 1) {
          setSceneIndex((idx) => idx + 1);
        } else {
          setIsPlaying(false);
        }
      }, durationMs);
      return () => {
        if (timerRef.current) window.clearTimeout(timerRef.current);
        if (progressIntervalRef.current) {
          window.clearInterval(progressIntervalRef.current);
          progressIntervalRef.current = null;
        }
      };
    }

    setVoiceError(null);
    setLoadingVoice(true);
    setSpeechProgress(0.05);

    const advanceAfterScene = () => {
      if (cancelled) return;
      if (progressIntervalRef.current) {
        window.clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }
      setLiveViseme(0);
      setLiveEnergy(0);
      setSpeechProgress(1);
      if (activeSceneChecks.length > 0) {
        setShowTopicCheck(true);
        setIsPlaying(false);
      } else if (sceneIndex < scenes.length - 1) {
        setSceneIndex((idx) => idx + 1);
      } else {
        setIsPlaying(false);
      }
    };

    fetchSceneVoiceover(activeScene.speaker, activeScene.dialogue)
      .then((voice) => {
        if (cancelled) return;
        setLoadingVoice(false);
        setVoiceNotice(null);

        const url = wavBase64ToObjectUrl(voice.audioBase64);
        audioUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;

        const fps = voice.fps || 12;
        const tick = () => {
          if (cancelled || !audioRef.current) return;
          const totalDur = Math.max(
            0.1,
            Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0
              ? audioRef.current.duration
              : voice.durationSeconds || 1,
          );
          setSpeechProgress(Math.min(1, audioRef.current.currentTime / totalDur));
          const frameIdx = Math.min(
            voice.mouthStates.length - 1,
            Math.max(0, Math.floor(audioRef.current.currentTime * fps)),
          );
          const nextViseme = (voice.mouthStates[frameIdx] ?? 0) as VisemeState;
          const nextEnergy = voice.envelope[frameIdx] ?? 0;
          setLiveViseme(nextViseme);
          setLiveEnergy(nextEnergy);
          if (!audioRef.current.paused && !audioRef.current.ended) {
            rafRef.current = window.requestAnimationFrame(tick);
          }
        };

        audio.onplay = () => {
          if (!cancelled) {
            setSpeechProgress(0);
            rafRef.current = window.requestAnimationFrame(tick);
          }
        };

        audio.onended = advanceAfterScene;

        audio.play().catch(() => {
          if (cancelled) return;
          setVoiceError('Tap Play Video again to allow audio playback in your browser.');
          setIsPlaying(false);
        });
      })
      .catch((err: any) => {
        if (cancelled) return;
        setLoadingVoice(false);

        const isRateLimit = err instanceof TtsRateLimitError;
        const wordCount = activeScene.dialogue.split(/\s+/).filter(Boolean).length;
        const estDurationMs = Math.max(4500, wordCount * 420);
        // Seamless automatic fallback to built-in device voiceover so videos always play cleanly
        const handle = speakWithBrowserFallback(activeScene.speaker, activeScene.dialogue, {
          onEnergy: (e) => {
            if (!cancelled) setLiveEnergy(e);
          },
          onEnd: advanceAfterScene,
        });

        if (handle) {
          browserSpeechRef.current = handle;
          startEstimatedProgress(estDurationMs);
          setVoiceNotice(
            isRateLimit
              ? 'Gemini voice quota reached — playing smoothly with built-in device voiceover.'
              : 'Playing with built-in device voiceover.',
          );
        } else {
          // If browser has no SpeechSynthesis, fall back to timed slide advance
          setVoiceNotice(
            isRateLimit
              ? 'Gemini voice quota reached — playing silently with timed slides.'
              : null,
          );
          const durationMs = Math.min(
            14000,
            Math.max(6000, (activeScene.durationSeconds || 30) * 200),
          );
          startEstimatedProgress(durationMs);
          timerRef.current = window.setTimeout(advanceAfterScene, durationMs);
        }
      });

    return () => {
      cancelled = true;
      stopAudioPlayback();
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isPlaying, speechEnabled, showTopicCheck, sceneIndex, scenes, activeScene?.id, activeScene?.speaker, activeScene?.dialogue, activeScene?.durationSeconds, activeSceneChecks.length]);

  const totalQuestionCount = useMemo(() => {
    return (
      lesson.questions.easy.length +
      lesson.questions.intermediate.length +
      lesson.questions.advanced.length +
      lesson.questions.challenge.length
    );
  }, [lesson.questions]);

  const includedQuestionCount = useMemo(() => {
    return lesson.includedQuestionLevels.reduce(
      (sum, tier) => sum + (lesson.questions[tier]?.length ?? 0),
      0,
    );
  }, [lesson.includedQuestionLevels, lesson.questions]);

  const activeTierQuestions: LessonQuestion[] = lesson.questions[selectedQuizTier] ?? [];

  async function handleToggleLevel(tier: QuestionTier) {
    if (!onToggleQuestionLevel || updatingLevels) return;
    const isIncluded = lesson.includedQuestionLevels.includes(tier);
    const next = isIncluded
      ? lesson.includedQuestionLevels.filter((t) => t !== tier)
      : [...lesson.includedQuestionLevels, tier];
    setUpdatingLevels(true);
    try {
      await onToggleQuestionLevel(next);
    } finally {
      setUpdatingLevels(false);
    }
  }

  function handleOptionPick(qId: string, option: string) {
    setRevealedAnswers((prev) => ({ ...prev, [qId]: option }));
  }

  async function handleDownloadMp4() {
    if (exporting) return;
    setExportError(null);
    setExporting(true);
    setExportStatus({ label: 'Preparing MP4 video...', percent: 2 });
    try {
      await exportLessonAsMp4(lesson, (label, percent) => {
        setExportStatus({ label, percent });
      });
      window.setTimeout(() => {
        setExportStatus(null);
      }, 2800);
    } catch (err: any) {
      setExportError(err?.message || 'Could not download MP4 video.');
      setExportStatus(null);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Compact Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#526075] hover:text-[#0F1D36] mb-2 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Library
            </button>
          )}
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#0F1D36] tracking-tight [text-wrap:balance]">
            {lesson.title}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#526075] tabular-nums">
            <span>{lesson.subject}</span>
            <span aria-hidden="true">·</span>
            <span className={lesson.isCombined ? 'text-[#0B8A94] font-semibold' : ''}>
              {gradeMeta.label}
            </span>
            <span aria-hidden="true">·</span>
            <span>{scenes.length} Scenes</span>
            <span aria-hidden="true">·</span>
            <span>{includedQuestionCount}/{totalQuestionCount} Questions Active</span>
            <span aria-hidden="true">·</span>
            <span>{formatSeconds(lesson.videoDurationSeconds)}</span>
            {lesson.isLocalPreview && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#B45309] font-medium">Unsaved Preview</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={exporting}
            onClick={handleDownloadMp4}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F1D36] hover:bg-[#1C2F52] disabled:opacity-65 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {exporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            {exporting ? 'Exporting MP4...' : 'Download MP4'}
          </button>

          {lesson.isLocalPreview && onSavePreviewToLibrary && (
            <button
              type="button"
              disabled={isSaving}
              onClick={onSavePreviewToLibrary}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0B8A94] hover:bg-[#076D75] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {isSaving ? 'Saving...' : 'Save to Library'}
            </button>
          )}
        </div>
      </div>

      {/* MP4 Export Progress / Error Bar */}
      {(exportStatus || exportError) && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs ${
            exportError
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              : 'bg-[#EAF6F7] border-[#0B8A94]/30 text-[#076D75]'
          }`}
        >
          {exportError ? (
            <span>{exportError}</span>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 font-medium">
                <span>{exportStatus?.label}</span>
                <span className="font-mono tabular-nums">{exportStatus?.percent}%</span>
              </div>
              <div className="h-1.5 w-full bg-white/80 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0B8A94] transition-all duration-200"
                  style={{ width: `${exportStatus?.percent ?? 0}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Two-Zone Educational Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Zone: Interactive Sunlit Classroom Video Stage */}
        <div className="lg:col-span-8 space-y-4">
          <div
            ref={stageContainerRef}
            className={
              isFullscreenPreview
                ? 'fixed inset-0 z-50 bg-[#0F1D36] flex flex-col justify-center overflow-auto'
                : 'bg-white border border-[#E2E6EC] rounded-2xl overflow-hidden'
            }
          >
            {/* 16:9 Stage Canvas */}
            <div
              className={`relative aspect-[16/9] w-full overflow-hidden bg-[#EAF2EE] ${
                isFullscreenPreview ? 'max-h-[calc(100vh-110px)] mx-auto' : ''
              }`}
            >
              <img
                src={CHARACTER_ASSETS.classroom}
                alt="Sunlit NATTON SkillX Junior classroom"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover select-none"
              />

              {/* Subtle Top Scene Metadata Bar */}
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-3 pointer-events-none z-20">
                <div className="px-3 py-1.5 rounded-lg bg-[#0F1D36]/86 backdrop-blur-sm text-white text-xs font-medium">
                  {showTopicCheck ? `Topic Check · ${activeScene?.partLabel}` : `${activeScene?.partLabel} · ${activeScene?.gradeBand}`}
                </div>
                <div className="px-3 py-1.5 rounded-lg bg-[#0F1D36]/86 backdrop-blur-sm text-white text-xs font-mono tabular-nums">
                  Scene {sceneIndex + 1} / {scenes.length}
                </div>
              </div>

              {/* Live Practical Browser / AI Tool Walkthrough OR Offline Classroom Chalkboard */}
              {(() => {
                const activeActors =
                  lesson.selectedActors && lesson.selectedActors.length > 0
                    ? lesson.selectedActors
                    : activeScene
                      ? [activeScene.speaker]
                      : [];
                const companions =
                  activeScene?.partKey === 'intro'
                    ? activeActors.filter((actor) => actor !== activeScene.speaker)
                    : [];
                const hasCompanions = !activeScene?.liveDemo && companions.length > 0;
                const isSubtopic =
                  activeScene?.partKey === 'understand' ||
                  activeScene?.partKey === 'explore' ||
                  activeScene?.partKey === 'deeper' ||
                  activeScene?.partKey === 'challenge';

                return (
                  <>
                    {activeScene?.liveDemo && !showTopicCheck ? (
                      <div
                        key={`${activeScene.id}_demo`}
                        className="animate-scene-enter absolute left-[3%] sm:left-[28%] right-[3%] top-[12%] bottom-[25.5%] z-15 flex flex-col gap-1.5"
                      >
                        {boardData && (
                          <div className="shrink-0 rounded-lg bg-[#163B34]/95 border-2 border-[#9A6B3F] px-2.5 py-1 text-[9px] sm:text-[10.5px] leading-snug text-[#F4FBF6] flex flex-wrap items-center gap-x-3 gap-y-0.5 shadow-sm">
                            <span>
                              <strong className="text-[#FDE68A]">Used in:</strong>{' '}
                              {boardData.whereUsed}
                            </span>
                            <span>
                              <strong className="text-[#7DE2EA]">Def:</strong>{' '}
                              {boardData.definition}
                            </span>
                            {boardData.examples[0] && (
                              <span>
                                <strong className="text-[#A7F3D0]">Ex:</strong>{' '}
                                {boardData.examples[0]}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="min-h-0 flex-1">
                          <LiveDemoStage demo={activeScene.liveDemo} isPlaying={isPlaying} compact />
                        </div>
                      </div>
                    ) : (
                      !showTopicCheck &&
                      boardData && (
                        <div
                          key={activeScene?.id}
                          className={`animate-scene-enter absolute left-[3%] sm:left-[28%] top-[12%] bottom-[25.5%] ${
                            hasCompanions ? 'right-[3%] md:right-[15%]' : 'right-[3%]'
                          } z-15 bg-[#163B34]/97 border-[4px] border-[#9A6B3F] rounded-xl shadow-xl flex flex-col overflow-hidden text-[#F4FBF6]`}
                        >
                          {/* Chalkboard Header */}
                          <div className="shrink-0 px-3 sm:px-4 pt-2 pb-1.5 border-b border-white/15 bg-[#12302A]/90 flex flex-wrap items-center justify-between gap-1">
                            <div className="min-w-0">
                              <div className="font-mono text-[8.5px] sm:text-[10px] uppercase tracking-wider text-[#FDE68A]">
                                {boardData.sectionTag}
                              </div>
                              <div className="font-display text-[11px] sm:text-sm font-semibold text-white leading-tight">
                                {boardData.heading}
                              </div>
                            </div>
                            {isPlaying && (
                              <span className="shrink-0 text-[9px] font-mono text-[#A7F3D0]">
                                Writing {Math.min(visibleNoteCount, Math.max(1, boardData.notes.length))}/
                                {Math.max(1, boardData.notes.length)}
                              </span>
                            )}
                          </div>

                          {/* Chalkboard Body — Zero truncation, scrollable if extra long */}
                          <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-2 space-y-1.5 text-[9.5px] sm:text-[11px] leading-snug">
                            {(isSubtopic || Boolean(lesson.toolUrl)) && (
                              <div className="rounded-md bg-white/8 px-2 py-1 border-l-2 border-[#FDE68A]">
                                <span className="font-semibold text-[#FDE68A]">Where It Is Used: </span>
                                <span className="text-white/95">{boardData.whereUsed}</span>
                              </div>
                            )}

                            <div className="rounded-md bg-white/8 px-2 py-1 border-l-2 border-[#7DE2EA]">
                              <span className="font-semibold text-[#7DE2EA]">Definition: </span>
                              <span className="text-white/95">{boardData.definition}</span>
                            </div>

                            {boardData.examples.length > 0 && (
                              <div className="rounded-md bg-white/8 px-2 py-1 border-l-2 border-[#A7F3D0]">
                                <span className="font-semibold text-[#A7F3D0]">
                                  {boardData.examples.length > 1 ? 'Examples: ' : 'Example: '}
                                </span>
                                <span className="text-white/95">
                                  {boardData.examples.join('  •  ')}
                                </span>
                              </div>
                            )}

                            {boardData.notes.length > 0 && (
                              <ul className="pt-0.5 space-y-0.5 text-white/92">
                                {boardData.notes.slice(0, visibleNoteCount).map((note, ni) => (
                                  <li key={ni} className="flex items-start gap-1.5">
                                    <span className="text-[#7DE2EA] font-bold shrink-0">•</span>
                                    <span>{note}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          {boardData.formulaOrHint && (
                            <div className="shrink-0 px-3 sm:px-4 py-1 border-t border-white/15 bg-[#0E2622] font-mono text-[8.5px] sm:text-[10px] text-[#FFE8A3]">
                              {boardData.formulaOrHint}
                            </div>
                          )}
                        </div>
                      )
                    )}

                    {/* Unobstructed speaking character seated cleanly ABOVE the bottom subtitle bar */}
                    {!showTopicCheck && (
                      <div className="hidden sm:flex absolute bottom-[24.5%] left-[2.5%] max-w-[23.5%] items-end pointer-events-none z-10">
                        <CharacterAvatar
                          speaker={activeScene?.speaker || 'Chiku'}
                          emotion={activeScene?.emotion || 'happy'}
                          size="stage"
                          speaking={isPlaying && speechEnabled && !loadingVoice}
                          viseme={liveViseme}
                          energy={liveEnergy}
                        />
                      </div>
                    )}

                    {/* Companion actors strictly matched to this lesson, seated clearly beside the chalkboard */}
                    {!showTopicCheck && hasCompanions && (
                      <div className="hidden md:flex absolute bottom-[25.5%] right-[1.5%] flex-col items-end gap-1 pointer-events-none z-10">
                        {companions.slice(0, 2).map((actor) => (
                          <CharacterAvatar
                            key={actor}
                            speaker={actor}
                            emotion="happy"
                            size="md"
                          />
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}

              {/* Inline Topic Check Overlay: 2-3 Quiz (MCQ) + Fill in the Blanks right after each topic/sub-topic */}
              {showTopicCheck && activeSceneChecks.length > 0 && (
                <div className="absolute inset-0 z-30 bg-[#0F1D36]/94 backdrop-blur-xs p-4 sm:p-6 pt-14 flex flex-col justify-between overflow-y-auto text-white">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-mono uppercase tracking-wider text-[#7DE2EA]">
                          Quick Check After Topic
                        </div>
                        <h3 className="font-display text-base sm:text-lg font-semibold">
                          Quiz &amp; Fill in the Blanks: {activeScene?.boardHeading}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowTopicCheck(false)}
                        className="px-2.5 py-1 text-xs rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                      >
                        Back to Scene
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5">
                      {activeSceneChecks.map((item, ci) => {
                        const chosen = inlineAnswers[item.id] || '';
                        const revealed = Boolean(inlineRevealed[item.id]);
                        return (
                          <div
                            key={item.id}
                            className="rounded-xl bg-white/8 border border-white/12 p-3 space-y-2 text-xs"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-semibold text-white leading-snug">
                                {ci + 1}. {item.question}
                              </span>
                              <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-[#FCD34D]">
                                {item.type === 'fill_blank' ? 'Fill Blank' : 'Quiz'}
                              </span>
                            </div>

                            {item.type === 'mcq' && item.options ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {item.options.map((opt) => {
                                  const isSelected = chosen === opt;
                                  const isRight = opt === item.answer;
                                  let style = 'bg-white/10 hover:bg-white/20 border-white/15 text-white';
                                  if (revealed) {
                                    if (isRight) style = 'bg-[#065F46] border-[#34D399] text-white';
                                    else if (isSelected && !isRight) style = 'bg-[#7F1D1D] border-[#F87171] text-white';
                                  }
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      onClick={() => {
                                        setInlineAnswers((p) => ({ ...p, [item.id]: opt }));
                                        setInlineRevealed((p) => ({ ...p, [item.id]: true }));
                                      }}
                                      className={`text-left px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${style}`}
                                    >
                                      {opt}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={chosen}
                                  onChange={(e) =>
                                    setInlineAnswers((p) => ({ ...p, [item.id]: e.target.value }))
                                  }
                                  placeholder="Type your answer..."
                                  className="px-2.5 py-1.5 rounded-lg bg-white/12 border border-white/20 text-white placeholder:text-white/50 text-xs focus:outline-none focus:ring-1 focus:ring-[#7DE2EA] min-w-[180px]"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInlineRevealed((p) => ({ ...p, [item.id]: true }))
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-[#0B8A94] hover:bg-[#076D75] text-white font-semibold cursor-pointer"
                                >
                                  Check Answer
                                </button>
                              </div>
                            )}

                            {revealed && (
                              <div className="text-[11px] text-[#A7F3D0]">
                                <strong>Answer:</strong> {item.answer}
                                {item.explanation ? ` — ${item.explanation}` : ''}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex justify-end pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setShowTopicCheck(false);
                        if (sceneIndex < scenes.length - 1) {
                          setSceneIndex((idx) => idx + 1);
                          setIsPlaying(true);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B8A94] hover:bg-[#076D75] text-white text-xs font-semibold cursor-pointer"
                    >
                      {sceneIndex < scenes.length - 1 ? 'Continue to Next Topic' : 'Finish Video'}
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Crisp Offline-Classroom Bottom Subtitle Band — full beat-paginated sentences, ZERO cutoff */}
              {!showTopicCheck && (
                <div className="absolute inset-x-0 bottom-0 h-[24%] min-h-[84px] bg-[#0F1D36]/96 border-t-2 border-[#0B8A94] px-3.5 sm:px-5 py-2 flex items-center gap-3 z-20">
                  <div className="sm:hidden shrink-0">
                    <CharacterAvatar
                      speaker={activeScene?.speaker || 'Chiku'}
                      emotion={activeScene?.emotion || 'happy'}
                      size="sm"
                    />
                  </div>
                  <div className="min-w-0 flex-1 flex flex-col justify-center h-full">
                    <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs text-[#7DE2EA] font-semibold mb-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="shrink-0">{activeScene?.speaker}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-white/80 font-normal truncate">
                          {activeScene?.title}
                        </span>
                      </div>
                      {boardData && boardData.subtitleBeats.length > 1 && (
                        <div className="flex items-center gap-1 shrink-0">
                          {boardData.subtitleBeats.map((_, bi) => (
                            <button
                              key={bi}
                              type="button"
                              aria-label={`Subtitle line ${bi + 1}`}
                              onClick={() => setManualBeatIndex(bi)}
                              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                                bi === activeBeatIndex
                                  ? 'w-4 bg-[#7DE2EA]'
                                  : 'w-1.5 bg-white/30 hover:bg-white/55'
                              }`}
                            />
                          ))}
                          <span className="ml-1 font-mono text-[10px] text-white/75 tabular-nums">
                            {activeBeatIndex + 1}/{boardData.subtitleBeats.length}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="overflow-y-auto max-h-full pr-1">
                      <p className="text-xs sm:text-[13.5px] text-white leading-snug">
                        {boardData && boardData.subtitleBeats.length > 0
                          ? isPlaying || manualBeatIndex !== null
                            ? boardData.subtitleBeats[activeBeatIndex]
                            : activeScene?.dialogue
                          : activeScene?.dialogue}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Playback & Preview Mode Toolbar */}
            <div className={`p-4 border-t border-[#E2E6EC] space-y-3 ${isFullscreenPreview ? 'bg-[#0F1D36] text-white border-white/15' : 'bg-white'}`}>
              {/* Clickable Storyboard Timeline */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {scenes.map((scene, idx) => {
                  const active = idx === sceneIndex && !showTopicCheck;
                  const completed = idx < sceneIndex;
                  const hasInline = getSceneChecks(lesson, scene).length > 0;
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      onClick={() => {
                        setShowTopicCheck(false);
                        setSceneIndex(idx);
                      }}
                      className={`group flex-1 min-w-[96px] text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B8A94] rounded-md p-1.5 transition-colors ${
                        active
                          ? isFullscreenPreview
                            ? 'bg-white/15'
                            : 'bg-[#EAF6F7]'
                          : isFullscreenPreview
                            ? 'hover:bg-white/10'
                            : 'hover:bg-[#F7F8FA]'
                      }`}
                    >
                      <div
                        className={`h-1.5 w-full rounded-full mb-1.5 transition-colors ${
                          active
                            ? 'bg-[#0B8A94]'
                            : completed
                              ? 'bg-[#1B5E44]/75'
                              : isFullscreenPreview
                                ? 'bg-white/25'
                                : 'bg-[#E2E6EC]'
                        }`}
                      />
                      <div
                        className={`text-[11px] font-medium truncate ${
                          isFullscreenPreview
                            ? active
                              ? 'text-white'
                              : 'text-white/75'
                            : active
                              ? 'text-[#0F1D36]'
                              : 'text-[#526075]'
                        }`}
                      >
                        {scene.partLabel}
                        {scene.liveDemo ? ' · Live' : ''}
                        {hasInline ? ' + Quiz' : ''}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowTopicCheck(false);
                      setIsPlaying((p) => !p);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0B8A94] hover:bg-[#076D75] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    {isPlaying ? 'Pause' : 'Play Video'}
                  </button>
                  <button
                    type="button"
                    disabled={sceneIndex === 0}
                    onClick={() => {
                      setShowTopicCheck(false);
                      setSceneIndex((i) => Math.max(0, i - 1));
                    }}
                    className="p-2 text-[#0F1D36] bg-[#F7F8FA] hover:bg-[#EAEFF4] disabled:opacity-40 rounded-lg border border-[#E2E6EC] transition-colors cursor-pointer"
                    aria-label="Previous scene"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={sceneIndex >= scenes.length - 1}
                    onClick={() => {
                      setShowTopicCheck(false);
                      setSceneIndex((i) => Math.min(scenes.length - 1, i + 1));
                    }}
                    className="p-2 text-[#0F1D36] bg-[#F7F8FA] hover:bg-[#EAEFF4] disabled:opacity-40 rounded-lg border border-[#E2E6EC] transition-colors cursor-pointer"
                    aria-label="Next scene"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowTopicCheck(false);
                      setSceneIndex(0);
                      setIsPlaying(false);
                    }}
                    className={`p-2 rounded-lg transition-colors cursor-pointer ${
                      isFullscreenPreview
                        ? 'text-white/80 hover:text-white hover:bg-white/10'
                        : 'text-[#526075] hover:text-[#0F1D36] hover:bg-[#F7F8FA]'
                    }`}
                    aria-label="Restart storyboard"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>

                  {activeSceneChecks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setShowTopicCheck((v) => !v);
                      }}
                      className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                        showTopicCheck
                          ? 'bg-[#FCD34D] border-[#FCD34D] text-[#0F1D36]'
                          : isFullscreenPreview
                            ? 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                            : 'bg-[#FFFBEB] border-[#FCD34D]/70 text-[#92400E] hover:bg-[#FEF3C7]'
                      }`}
                    >
                      Topic Check ({activeSceneChecks.length})
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {loadingVoice && (
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                        isFullscreenPreview ? 'text-[#7DE2EA]' : 'text-[#0B8A94]'
                      }`}
                    >
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Loading voice...
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setSpeechEnabled((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      speechEnabled
                        ? 'bg-[#EAF6F7] border-[#0B8A94] text-[#076D75]'
                        : 'bg-white border-[#E2E6EC] text-[#526075] hover:text-[#0F1D36]'
                    }`}
                  >
                    {speechEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    {speechEnabled ? 'Voiceover On' : 'Voiceover Muted'}
                  </button>

                  {/* Current Screen vs Full Screen Preview Toggle */}
                  <div className="inline-flex items-center rounded-lg border border-[#E2E6EC] overflow-hidden bg-white">
                    <button
                      type="button"
                      onClick={exitFullscreenPreview}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        !isFullscreenPreview
                          ? 'bg-[#0F1D36] text-white'
                          : 'text-[#526075] hover:text-[#0F1D36]'
                      }`}
                      title="Current screen preview"
                    >
                      <Minimize2 className="w-3.5 h-3.5" />
                      Current Screen
                    </button>
                    <button
                      type="button"
                      onClick={enterFullscreenPreview}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        isFullscreenPreview
                          ? 'bg-[#0B8A94] text-white'
                          : 'text-[#526075] hover:text-[#0F1D36]'
                      }`}
                      title="Full screen preview"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      Full Screen
                    </button>
                  </div>
                </div>
              </div>
              {voiceNotice && !voiceError && (
                <p className="text-xs text-[#076D75] bg-[#EAF6F7] border border-[#0B8A94]/25 rounded-lg px-3 py-2">
                  {voiceNotice}
                </p>
              )}
              {voiceError && (
                <p className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
                  {voiceError}
                </p>
              )}
            </div>
          </div>

          {/* Visual Direction & Metadata Summary below stage */}
          <div className="bg-white border border-[#E2E6EC] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#0F1D36]">
                Scene Visual Cue
              </h2>
              <p className="text-sm text-[#526075] mt-1 leading-relaxed">
                {activeScene?.visualCue}
              </p>
            </div>
            <div className="text-xs font-mono text-[#526075] shrink-0 tabular-nums">
              {lesson.grade_type} · [{lesson.target_grades.join(', ')}]
            </div>
          </div>
        </div>

        {/* Right Zone: Control & Concept Deck */}
        <div className="lg:col-span-4 space-y-5">
          {/* Teacher Control: Question Tiers Included in Final Video */}
          {lesson.isCombined && (
            <div className="bg-white border border-[#E2E6EC] rounded-xl p-5">
              <h2 className="font-display text-base font-semibold text-[#0F1D36]">
                Final Video Question Levels
              </h2>
              <p className="text-xs text-[#526075] mt-1 leading-relaxed">
                Choose which differentiated levels appear in the final video and checkpoint.
              </p>

              <div className="mt-4 space-y-2">
                {(['easy', 'intermediate', 'advanced', 'challenge'] as QuestionTier[]).map(
                  (tier) => {
                    const meta = QUESTION_TIER_META[tier];
                    const count = lesson.questions[tier]?.length ?? 0;
                    const active = lesson.includedQuestionLevels.includes(tier);
                    return (
                      <button
                        key={tier}
                        type="button"
                        disabled={!onToggleQuestionLevel || updatingLevels}
                        onClick={() => handleToggleLevel(tier)}
                        className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-left transition-colors cursor-pointer disabled:cursor-default ${
                          active
                            ? 'bg-[#EAF6F7] border-[#0B8A94]/40 text-[#0F1D36]'
                            : 'bg-white border-[#E2E6EC] text-[#526075] hover:bg-[#F7F8FA]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold">
                            {meta.label} · {meta.gradeBand}
                          </div>
                          <div className="text-xs text-[#526075] tabular-nums">
                            {count} {count === 1 ? 'question' : 'questions'}
                          </div>
                        </div>
                        <div
                          className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 ${
                            active
                              ? 'bg-[#0B8A94] border-[#0B8A94] text-white'
                              : 'bg-white border-[#CBD5E1]'
                          }`}
                        >
                          {active && <Check className="w-3.5 h-3.5" />}
                        </div>
                      </button>
                    );
                  },
                )}
              </div>
            </div>
          )}

          {/* Tabbed Lesson Inspector */}
          <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
            <div className="grid grid-cols-4 border-b border-[#E2E6EC] bg-[#F7F8FA] p-1 gap-1">
              {(
                [
                  { id: 'levels', label: 'Levels' },
                  { id: 'questions', label: 'Quiz' },
                  { id: 'script', label: 'Script' },
                  { id: 'assignment', label: 'Tasks' },
                ] as { id: DetailTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-2 px-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-white text-[#0F1D36] shadow-xs'
                      : 'text-[#526075] hover:text-[#0F1D36]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="p-5 max-h-[520px] overflow-y-auto space-y-5">
              {activeTab === 'levels' && (
                <div className="space-y-5">
                  {lesson.levels.map((level) => (
                    <div
                      key={level.levelNumber}
                      className="pb-5 border-b border-[#E2E6EC] last:border-b-0 last:pb-0 space-y-2.5"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-display text-sm font-semibold text-[#0F1D36]">
                          {level.title}
                        </h3>
                        <span className="text-xs text-[#0B8A94] font-medium shrink-0">
                          {level.gradeBand}
                        </span>
                      </div>
                      <p className="text-xs text-[#526075] leading-relaxed">
                        {level.summary}
                      </p>
                      <div className="text-xs text-[#0F1D36] bg-[#F7F8FA] rounded-lg p-3 leading-relaxed">
                        <span className="font-semibold">Analogy: </span>
                        {level.analogy}
                      </div>
                      <div className="text-xs text-[#526075]">
                        <span className="font-semibold text-[#0F1D36]">Key Terms: </span>
                        {level.vocabulary.join(' · ')}
                      </div>
                      <ul className="space-y-1 text-xs text-[#526075]">
                        {level.keyPoints.map((kp, idx) => (
                          <li key={idx}>• {kp}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'questions' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-1.5">
                    {(['easy', 'intermediate', 'advanced', 'challenge'] as QuestionTier[]).map(
                      (tier) => {
                        const count = lesson.questions[tier]?.length ?? 0;
                        if (count === 0) return null;
                        const active = selectedQuizTier === tier;
                        const included = lesson.includedQuestionLevels.includes(tier);
                        return (
                          <button
                            key={tier}
                            type="button"
                            onClick={() => setSelectedQuizTier(tier)}
                            className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                              active
                                ? 'bg-[#0F1D36] text-white border-[#0F1D36]'
                                : 'bg-white text-[#526075] border-[#E2E6EC] hover:text-[#0F1D36]'
                            } ${!included ? 'opacity-60' : ''}`}
                          >
                            {QUESTION_TIER_META[tier].label} ({count})
                          </button>
                        );
                      },
                    )}
                  </div>

                  <div className="space-y-4">
                    {activeTierQuestions.map((q, idx) => {
                      const picked = revealedAnswers[q.id];
                      const isCorrect = picked === q.correctAnswer;
                      return (
                        <div
                          key={q.id}
                          className="pb-4 border-b border-[#E2E6EC] last:border-b-0 last:pb-0 space-y-2.5"
                        >
                          <div className="text-xs text-[#526075]">
                            Q{idx + 1} · {q.gradeBand}
                          </div>
                          <p className="text-sm font-medium text-[#0F1D36] leading-snug">
                            {q.question}
                          </p>
                          <div className="space-y-1.5">
                            {q.options.map((opt) => {
                              const selected = picked === opt;
                              const right = opt === q.correctAnswer;
                              let cls =
                                'bg-[#F7F8FA] border-[#E2E6EC] text-[#0F1D36] hover:bg-[#EDF2F7]';
                              if (picked) {
                                if (right) {
                                  cls = 'bg-[#ECFDF5] border-[#059669] text-[#065F46]';
                                } else if (selected && !right) {
                                  cls = 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]';
                                }
                              }
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() => handleOptionPick(q.id, opt)}
                                  className={`w-full text-left px-3 py-2 text-xs rounded-lg border transition-colors cursor-pointer ${cls}`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                          {picked && (
                            <p className="text-xs text-[#526075] leading-relaxed flex items-start gap-1.5 pt-0.5">
                              <CheckCircle2
                                className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                  isCorrect ? 'text-[#059669]' : 'text-[#B45309]'
                                }`}
                              />
                              <span>{q.explanation}</span>
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeTab === 'script' && (
                <div className="space-y-4">
                  <div className="text-xs text-[#526075] leading-relaxed bg-[#F7F8FA] rounded-lg p-3">
                    <span className="font-semibold text-[#0F1D36]">Mascot Opening: </span>
                    {lesson.mascotIntro}
                  </div>
                  {scenes.map((scene, idx) => (
                    <button
                      key={scene.id}
                      type="button"
                      onClick={() => setSceneIndex(idx)}
                      className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                        idx === sceneIndex
                          ? 'bg-[#EAF6F7] border-[#0B8A94]/40'
                          : 'bg-white border-[#E2E6EC] hover:bg-[#F7F8FA]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs mb-1">
                        <span className="font-semibold text-[#0F1D36]">
                          {scene.partLabel}
                        </span>
                        <span className="text-[#526075] font-mono tabular-nums">
                          {scene.speaker} · {scene.durationSeconds}s
                        </span>
                      </div>
                      <p className="text-xs text-[#526075] leading-relaxed">
                        {scene.dialogue}
                      </p>
                    </button>
                  ))}
                </div>
              )}

              {activeTab === 'assignment' && (
                <div className="space-y-4">
                  <div className="p-3 rounded-lg bg-[#EAF6F7] border border-[#0B8A94]/25 text-xs text-[#076D75] leading-relaxed">
                    Standalone <strong>Question Paper</strong> &amp; separate{' '}
                    <strong>Answer Key</strong> documents (MCQs, Fill in the Blanks, and Q&amp;A
                    excluding all video quiz questions) are stored inside the{' '}
                    <strong>Admin Panel</strong>.
                  </div>
                  <p className="text-xs text-[#526075] leading-relaxed">
                    {lesson.assignment.summary}
                  </p>
                  {lesson.assignment.tasks.map((task, idx) => (
                    <div
                      key={idx}
                      className="pb-4 border-b border-[#E2E6EC] last:border-b-0 last:pb-0 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#0F1D36]">
                          {task.title}
                        </span>
                        <span className="text-[#526075] tabular-nums shrink-0">
                          {task.gradeBand} · {task.estimatedMinutes} min
                        </span>
                      </div>
                      <p className="text-xs text-[#526075] leading-relaxed">
                        {task.instructions}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
