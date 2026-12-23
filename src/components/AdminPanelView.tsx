import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileKey,
  FileText,
  Globe,
  Link2,
  Loader2,
  Lock,
  Play,
  Printer,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import {
  GRADE_BY_TYPE,
  type LessonRecord,
  type StudioSettings,
} from '../types/lesson';
import {
  downloadAssignmentDoc,
  printAssignmentDoc,
  resolveAssignmentDocument,
} from '../lib/assignmentDocs';
import { readCachedMp4LessonIds } from '../lib/deviceCache';
import { exportLessonAsMp4 } from '../lib/videoExporter';
import {
  buildAdminPortalUrl,
  buildLessonShareUrl,
  isValidHttpsUrl,
  normalizeBaseUrl,
} from '../lib/vercelConfig';

interface AdminPanelViewProps {
  isSignedIn: boolean;
  adminEmail?: string | null;
  lessons: LessonRecord[];
  settings: StudioSettings;
  onRequestSignIn: () => void;
  onOpenLessonInStudio: (lesson: LessonRecord) => void;
  onRegenerateAssignment: (lessonId: string) => Promise<void>;
  onTogglePublishLesson: (lessonId: string, nextPublished: boolean) => Promise<void>;
  onSaveSettings: (updates: Partial<StudioSettings>) => Promise<void>;
}

type AdminTab = 'assignments' | 'devices' | 'vercel';
type DocPreviewMode = 'questions' | 'answers';

export function AdminPanelView({
  isSignedIn,
  adminEmail,
  lessons,
  settings,
  onRequestSignIn,
  onOpenLessonInStudio,
  onRegenerateAssignment,
  onTogglePublishLesson,
  onSaveSettings,
}: AdminPanelViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('assignments');
  const [selectedLessonId, setSelectedLessonId] = useState<string>(lessons[0]?.id || '');
  const [previewMode, setPreviewMode] = useState<DocPreviewMode>('questions');
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [downloadingMp4Id, setDownloadingMp4Id] = useState<string | null>(null);
  const [cachedMp4Ids, setCachedMp4Ids] = useState<string[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [vercelInput, setVercelInput] = useState(settings.vercelAppUrl || '');
  const [institutionInput, setInstitutionInput] = useState(
    settings.institutionName || 'NATTON SkillX Junior',
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    setVercelInput(settings.vercelAppUrl || '');
    setInstitutionInput(settings.institutionName || 'NATTON SkillX Junior');
  }, [settings.vercelAppUrl, settings.institutionName]);

  useEffect(() => {
    if (!selectedLessonId && lessons[0]?.id) {
      setSelectedLessonId(lessons[0].id);
    } else if (
      selectedLessonId &&
      lessons.length > 0 &&
      !lessons.some((l) => l.id === selectedLessonId)
    ) {
      setSelectedLessonId(lessons[0].id);
    }
  }, [lessons, selectedLessonId]);

  useEffect(() => {
    readCachedMp4LessonIds().then(setCachedMp4Ids).catch(() => {});
  }, [lessons.length, downloadingMp4Id]);

  const selectedLesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) || lessons[0] || null,
    [lessons, selectedLessonId],
  );

  const selectedDoc = useMemo(
    () => (selectedLesson ? resolveAssignmentDocument(selectedLesson) : null),
    [selectedLesson],
  );

  const totalVideoQuizQuestions = useMemo(() => {
    if (!selectedLesson) return 0;
    return (
      selectedLesson.questions.easy.length +
      selectedLesson.questions.intermediate.length +
      selectedLesson.questions.advanced.length +
      selectedLesson.questions.challenge.length
    );
  }, [selectedLesson]);

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  }

  async function handleRegenerate(lessonId: string) {
    setRegeneratingId(lessonId);
    try {
      await onRegenerateAssignment(lessonId);
    } finally {
      setRegeneratingId(null);
    }
  }

  async function handleTogglePublish(lesson: LessonRecord) {
    setTogglingId(lesson.id);
    try {
      await onTogglePublishLesson(lesson.id, lesson.publishedToDevices === false);
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDownloadMp4(lesson: LessonRecord) {
    setDownloadingMp4Id(lesson.id);
    try {
      await exportLessonAsMp4(lesson);
    } finally {
      setDownloadingMp4Id(null);
    }
  }

  async function handleSaveVercelSettings(e: React.FormEvent) {
    e.preventDefault();
    setSettingsMsg(null);
    const normalized = normalizeBaseUrl(vercelInput);
    if (normalized && !isValidHttpsUrl(normalized)) {
      setSettingsMsg({
        kind: 'error',
        text: 'Please enter a valid HTTPS Vercel app URL (for example: https://natton-skillx-junior.vercel.app).',
      });
      return;
    }
    setSavingSettings(true);
    try {
      await onSaveSettings({
        vercelAppUrl: normalized,
        institutionName: institutionInput.trim() || 'NATTON SkillX Junior',
      });
      setSettingsMsg({
        kind: 'ok',
        text: 'Vercel link and studio settings saved across all devices.',
      });
    } catch (err: any) {
      setSettingsMsg({
        kind: 'error',
        text: err?.message || 'Unable to save settings.',
      });
    } finally {
      setSavingSettings(false);
    }
  }

  if (!isSignedIn) {
    return (
      <div className="max-w-xl mx-auto my-12 bg-white border border-[#E2E6EC] rounded-2xl p-8 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-xl bg-[#EAF6F7] text-[#0B8A94] flex items-center justify-center">
          <Lock className="w-5 h-5" />
        </div>
        <h1 className="font-display text-2xl font-semibold text-[#0F1D36]">
          Admin Panel Access
        </h1>
        <p className="text-sm text-[#526075] leading-relaxed">
          Sign in with your studio administrator account to manage separate Assignment
          Question Papers, Answer Keys, cross-device video publishing, and your Vercel
          app link.
        </p>
        <button
          type="button"
          onClick={onRequestSignIn}
          className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold text-white bg-[#0F1D36] hover:bg-[#1C2F52] rounded-xl transition-colors cursor-pointer"
        >
          Sign In to Admin Panel
        </button>
      </div>
    );
  }

  const envTemplate = [
    'GEMINI_API_KEY="YOUR_GEMINI_API_KEY"',
    'STUDIO_ADMIN_EMAIL="nattonskillxjunior@gmail.com"',
    'STUDIO_ADMIN_PASSWORD="SET_STRONG_PASSWORD"',
    'SESSION_SECRET="GENERATE_RANDOM_32_BYTE_HEX"',
    `VERCEL_APP_URL="${normalizeBaseUrl(vercelInput) || 'https://your-app.vercel.app'}"`,
  ].join('\n');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E6EC] pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#0F1D36] tracking-tight">
            Admin Panel
          </h1>
          <p className="text-sm text-[#526075] mt-1">
            Manage standalone assignment documents &amp; answer keys, sync videos across all
            devices, and link your Vercel deployment ({adminEmail}).
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-[#076D75] font-medium shrink-0">
          <Smartphone className="w-4 h-4" />
          <span>{lessons.filter((l) => l.publishedToDevices !== false).length} lessons synced across devices</span>
        </div>
      </div>

      {/* Clean Admin Tabs */}
      <div className="flex items-center gap-1 border-b border-[#E2E6EC] overflow-x-auto">
        {(
          [
            { id: 'assignments', label: 'Assignment Documents', icon: FileText },
            { id: 'devices', label: 'Videos & All Devices', icon: Globe },
            { id: 'vercel', label: 'Vercel App Link', icon: Link2 },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'border-[#0B8A94] text-[#0F1D36]'
                  : 'border-transparent text-[#526075] hover:text-[#0F1D36]'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Separate Assignment Documents & Answer Keys */}
      {activeTab === 'assignments' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Lesson / Chapter Selector */}
          <div className="lg:col-span-4 bg-white border border-[#E2E6EC] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E6EC] bg-[#F7F8FA]">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#526075]">
                Stored Chapter Assignments ({lessons.length})
              </h2>
            </div>
            {lessons.length === 0 ? (
              <p className="p-5 text-xs text-[#526075]">
                Create or seed lessons first to generate standalone Question Papers and
                Answer Keys.
              </p>
            ) : (
              <div className="divide-y divide-[#E2E6EC] max-h-[600px] overflow-y-auto">
                {lessons.map((lesson) => {
                  const doc = resolveAssignmentDocument(lesson);
                  const active = selectedLesson?.id === lesson.id;
                  const actors =
                    lesson.selectedActors && lesson.selectedActors.length > 0
                      ? lesson.selectedActors
                      : Array.from(new Set(lesson.scenes.map((s) => s.speaker)));
                  return (
                    <button
                      key={lesson.id}
                      type="button"
                      onClick={() => setSelectedLessonId(lesson.id)}
                      className={`w-full text-left p-4 transition-colors cursor-pointer ${
                        active ? 'bg-[#EAF6F7]' : 'bg-white hover:bg-[#F7F8FA]'
                      }`}
                    >
                      <div className="text-sm font-semibold text-[#0F1D36] line-clamp-1">
                        {lesson.title}
                      </div>
                      <div className="text-xs text-[#526075] mt-1">
                        {GRADE_BY_TYPE[lesson.grade_type]?.shortLabel} · {lesson.subject}
                      </div>
                      <div className="text-[11px] text-[#076D75] mt-1.5 tabular-nums">
                        {doc.mcqs.length} MCQ · {doc.fillInTheBlanks.length} Fill Blanks ·{' '}
                        {doc.shortAnswers.length} Q&amp;A · Cast: {actors.join(', ')}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column: Separate Question Paper & Answer Key Viewer */}
          <div className="lg:col-span-8 space-y-4">
            {!selectedLesson || !selectedDoc ? (
              <div className="bg-white border border-[#E2E6EC] rounded-2xl p-10 text-center text-sm text-[#526075]">
                Select a chapter on the left to inspect and download its separate Question
                Paper and Answer Key documents.
              </div>
            ) : (
              <div className="bg-white border border-[#E2E6EC] rounded-2xl overflow-hidden">
                <div className="p-5 sm:p-6 border-b border-[#E2E6EC] space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wider text-[#0B8A94]">
                        Separate from In-Video Quiz ({totalVideoQuizQuestions} video questions excluded)
                      </div>
                      <h2 className="font-display text-xl font-semibold text-[#0F1D36] mt-1">
                        {selectedDoc.chapterHeading}
                      </h2>
                      <p className="text-xs text-[#526075] mt-1">
                        {selectedDoc.subtitle} · {selectedDoc.totalMarks} marks ·{' '}
                        {selectedDoc.estimatedMinutes} mins
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={regeneratingId === selectedLesson.id}
                      onClick={() => handleRegenerate(selectedLesson.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F1D36] bg-[#F7F8FA] hover:bg-[#EAEFF4] border border-[#E2E6EC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      {regeneratingId === selectedLesson.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      Regenerate Fresh Set
                    </button>
                  </div>

                  {/* Toggle Document 1 vs Document 2 */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="inline-flex p-1 bg-[#F7F8FA] border border-[#E2E6EC] rounded-lg">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('questions')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          previewMode === 'questions'
                            ? 'bg-white text-[#0F1D36] shadow-xs'
                            : 'text-[#526075] hover:text-[#0F1D36]'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Document 1: Question Paper
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('answers')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          previewMode === 'answers'
                            ? 'bg-white text-[#1B5E44] shadow-xs'
                            : 'text-[#526075] hover:text-[#0F1D36]'
                        }`}
                      >
                        <FileKey className="w-3.5 h-3.5" />
                        Document 2: Answer Key
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => downloadAssignmentDoc(selectedLesson, 'questions', 'doc')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B8A94] hover:bg-[#076D75] rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Questions (.doc)
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadAssignmentDoc(selectedLesson, 'answers', 'doc')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1B5E44] hover:bg-[#144733] rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Answer Key (.doc)
                      </button>
                      <button
                        type="button"
                        onClick={() => printAssignmentDoc(selectedLesson, previewMode)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F1D36] bg-white hover:bg-[#F7F8FA] border border-[#E2E6EC] rounded-lg cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print {previewMode === 'questions' ? 'Paper' : 'Key'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Live Document Body */}
                <div className="p-6 space-y-6 bg-[#FCFDFF]">
                  <div className="border-b-2 border-[#0F1D36] pb-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-base font-display font-bold text-[#0F1D36]">
                        {selectedDoc.chapterHeading}
                      </div>
                      <div className="text-xs text-[#526075]">
                        {previewMode === 'questions'
                          ? 'Student Assignment Sheet — No Answers Included'
                          : 'Admin / Teacher Answer Key — Solutions & Marking Guide'}
                      </div>
                    </div>
                    <span className="text-xs font-mono font-semibold text-[#0F1D36] tabular-nums">
                      {selectedDoc.totalMarks} Marks
                    </span>
                  </div>

                  {/* Section A: MCQs */}
                  <section className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F1D36] border-b border-[#E2E6EC] pb-1.5">
                      Section A — Multiple Choice Questions ({selectedDoc.mcqs.length})
                    </h3>
                    {selectedDoc.mcqs.map((q, i) => (
                      <div key={q.id} className="space-y-1.5 text-xs">
                        <div className="font-semibold text-[#0F1D36]">
                          {i + 1}. {q.question}{' '}
                          <span className="font-normal text-[#526075]">[{q.gradeBand} · 1 mark]</span>
                        </div>
                        {previewMode === 'questions' ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pl-4 text-[#334155]">
                            {q.options.map((opt, oi) => (
                              <div key={opt}>
                                {String.fromCharCode(65 + oi)}) {opt}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="ml-4 p-2.5 rounded-lg bg-[#ECFDF5] border border-[#BBF7D0] text-[#14532D] space-y-0.5">
                            <div>
                              <strong>Answer:</strong> {q.correctAnswer}
                            </div>
                            <div className="text-[#166534]">
                              <strong>Explanation:</strong> {q.explanation}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </section>

                  {/* Section B: Fill in the Blanks */}
                  <section className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F1D36] border-b border-[#E2E6EC] pb-1.5">
                      Section B — Fill in the Blanks ({selectedDoc.fillInTheBlanks.length})
                    </h3>
                    {selectedDoc.fillInTheBlanks.map((q, i) => (
                      <div key={q.id} className="space-y-1.5 text-xs">
                        <div className="font-medium text-[#0F1D36]">
                          {i + 1}. {q.prompt}{' '}
                          <span className="text-[#526075]">[{q.gradeBand} · 1 mark]</span>
                        </div>
                        {previewMode === 'answers' && (
                          <div className="ml-4 px-2.5 py-1.5 rounded-lg bg-[#ECFDF5] border border-[#BBF7D0] text-[#14532D] inline-block">
                            <strong>Answer:</strong> {q.answer}
                          </div>
                        )}
                      </div>
                    ))}
                  </section>

                  {/* Section C: Short / Analytical Answer Q&A */}
                  <section className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F1D36] border-b border-[#E2E6EC] pb-1.5">
                      Section C — Short &amp; Analytical Questions ({selectedDoc.shortAnswers.length})
                    </h3>
                    {selectedDoc.shortAnswers.map((q, i) => (
                      <div key={q.id} className="space-y-1.5 text-xs">
                        <div className="font-semibold text-[#0F1D36]">
                          {i + 1}. {q.question}{' '}
                          <span className="font-normal text-[#526075]">
                            [{q.gradeBand} · {q.marks} marks]
                          </span>
                        </div>
                        {previewMode === 'questions' ? (
                          <div className="pl-4 space-y-2.5 pt-1">
                            <div className="border-b border-[#CBD5E1] h-3" />
                            <div className="border-b border-[#CBD5E1] h-3" />
                          </div>
                        ) : (
                          <div className="ml-4 p-2.5 rounded-lg bg-[#ECFDF5] border border-[#BBF7D0] text-[#14532D]">
                            <strong>Model Answer:</strong> {q.modelAnswer}
                          </div>
                        )}
                      </div>
                    ))}
                  </section>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Cross-Device Video Storage & Sync */}
      {activeTab === 'devices' && (
        <div className="bg-white border border-[#E2E6EC] rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-[#E2E6EC] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0F1D36]">
                Lessons &amp; Videos Across All Devices
              </h2>
              <p className="text-xs text-[#526075] mt-0.5">
                Published lessons sync immediately to laptops, tablets, phones, and school
                smartboards. Exported MP4 files are also cached offline on each device.
              </p>
            </div>
          </div>

          {lessons.length === 0 ? (
            <p className="p-8 text-sm text-center text-[#526075]">
              No lessons saved yet. Create a lesson to publish it across all devices.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F7F8FA] border-b border-[#E2E6EC] text-[#526075] uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Chapter / Lesson</th>
                    <th className="py-3 px-4 font-semibold">Class</th>
                    <th className="py-3 px-4 font-semibold">Matched Cast</th>
                    <th className="py-3 px-4 font-semibold">All Devices</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EC]">
                  {lessons.map((lesson) => {
                    const isPublished = lesson.publishedToDevices !== false;
                    const shareUrl = buildLessonShareUrl(lesson.id, settings.vercelAppUrl);
                    const cachedHere = cachedMp4Ids.includes(lesson.id);
                    const actors =
                      lesson.selectedActors && lesson.selectedActors.length > 0
                        ? lesson.selectedActors
                        : Array.from(new Set(lesson.scenes.map((s) => s.speaker)));
                    return (
                      <tr key={lesson.id} className="hover:bg-[#FAFBFC]">
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-[#0F1D36]">{lesson.title}</div>
                          <div className="text-[#526075] mt-0.5">
                            {lesson.subject}
                            {cachedHere ? ' · MP4 cached on this device' : ''}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap text-[#0F1D36]">
                          {GRADE_BY_TYPE[lesson.grade_type]?.shortLabel}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap text-[#076D75] font-medium">
                          {actors.join(', ')}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={togglingId === lesson.id}
                            onClick={() => handleTogglePublish(lesson)}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                              isPublished
                                ? 'bg-[#ECFDF5] border-[#BBF7D0] text-[#14532D]'
                                : 'bg-[#F7F8FA] border-[#E2E6EC] text-[#526075]'
                            }`}
                          >
                            {isPublished ? 'Synced Live' : 'Admin Only'}
                          </button>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenLessonInStudio(lesson)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EAF6F7] text-[#076D75] font-semibold hover:bg-[#D5EEF0] cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              Watch
                            </button>
                            <button
                              type="button"
                              disabled={downloadingMp4Id === lesson.id}
                              onClick={() => handleDownloadMp4(lesson)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F1D36] text-white font-semibold hover:bg-[#1C2F52] disabled:opacity-60 cursor-pointer"
                            >
                              {downloadingMp4Id === lesson.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Download className="w-3 h-3" />
                              )}
                              MP4
                            </button>
                            <button
                              type="button"
                              onClick={() => copyText(lesson.id, shareUrl)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E6EC] text-[#0F1D36] hover:bg-[#F7F8FA] cursor-pointer"
                            >
                              {copiedKey === lesson.id ? (
                                <Check className="w-3 h-3 text-[#059669]" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              Link
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Vercel App Linking */}
      {activeTab === 'vercel' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveVercelSettings}
            className="lg:col-span-7 bg-white border border-[#E2E6EC] rounded-2xl p-6 space-y-5"
          >
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0F1D36]">
                Link Your Vercel App URL
              </h2>
              <p className="text-xs text-[#526075] mt-1 leading-relaxed">
                Connect your deployed Vercel domain so every shareable lesson video link
                and Admin Portal link generated here points straight to your Vercel app.
              </p>
            </div>

            <div>
              <label
                htmlFor="institution-name"
                className="block text-xs font-semibold text-[#0F1D36] mb-1.5"
              >
                School / Portal Name
              </label>
              <input
                id="institution-name"
                type="text"
                value={institutionInput}
                onChange={(e) => setInstitutionInput(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E2E6EC] rounded-xl text-[#0F1D36] focus:outline-none focus:ring-2 focus:ring-[#0B8A94]"
              />
            </div>

            <div>
              <label
                htmlFor="vercel-url"
                className="block text-xs font-semibold text-[#0F1D36] mb-1.5"
              >
                Vercel Deployment URL
              </label>
              <input
                id="vercel-url"
                type="text"
                value={vercelInput}
                onChange={(e) => setVercelInput(e.target.value)}
                placeholder="https://natton-skillx-junior.vercel.app"
                className="w-full px-3.5 py-2.5 text-sm border border-[#E2E6EC] rounded-xl text-[#0F1D36] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0B8A94]"
              />
            </div>

            {settingsMsg && (
              <p
                className={`text-xs px-3 py-2 rounded-lg border ${
                  settingsMsg.kind === 'error'
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                    : 'bg-[#ECFDF5] border-[#BBF7D0] text-[#14532D]'
                }`}
              >
                {settingsMsg.text}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0B8A94] hover:bg-[#076D75] rounded-xl disabled:opacity-60 cursor-pointer"
              >
                {savingSettings && <Loader2 className="w-4 h-4 animate-spin" />}
                Save Vercel Link
              </button>
              {settings.vercelAppUrl && (
                <a
                  href={buildAdminPortalUrl(settings.vercelAppUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F1D36] hover:text-[#0B8A94]"
                >
                  Open Linked Portal
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </form>

          <div className="lg:col-span-5 bg-white border border-[#E2E6EC] rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-sm font-semibold text-[#0F1D36]">
              Vercel Deployment Checklist
            </h3>
            <ol className="space-y-2 text-xs text-[#526075] leading-relaxed list-decimal pl-4">
              <li>Push this project to your GitHub repository.</li>
              <li>Import the repository inside Vercel (a <code className="font-mono text-[#0F1D36]">vercel.json</code> file is already included).</li>
              <li>Add the environment variables below under Project Settings → Environment Variables.</li>
              <li>Paste your live <code className="font-mono text-[#0F1D36]">https://….vercel.app</code> URL on the left to link all lesson shares.</li>
            </ol>

            <div className="bg-[#0F1D36] text-[#E2E8F0] rounded-xl p-3.5 font-mono text-[11px] overflow-x-auto whitespace-pre">
              {envTemplate}
            </div>

            <button
              type="button"
              onClick={() => copyText('env', envTemplate)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F1D36] bg-[#F7F8FA] hover:bg-[#EAEFF4] border border-[#E2E6EC] rounded-lg cursor-pointer"
            >
              {copiedKey === 'env' ? (
                <Check className="w-3.5 h-3.5 text-[#059669]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedKey === 'env' ? 'Copied Env Template' : 'Copy Env Variables'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
