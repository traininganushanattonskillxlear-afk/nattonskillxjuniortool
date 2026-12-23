import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Film,
  Globe,
  Image as ImageIcon,
  Lock,
  MousePointerClick,
  Music,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { LiveBuildKind, SceneLiveDemo } from '../types/lesson';

interface LiveDemoStageProps {
  demo: SceneLiveDemo;
  isPlaying: boolean;
  /** Compact mode sits cleanly next to the mascot on the right 68% of the video stage */
  compact?: boolean;
}

export function inferBuildKind(demo: SceneLiveDemo): LiveBuildKind {
  if (demo.buildKind) return demo.buildKind;
  const hay = `${demo.toolName} ${demo.workspaceHeading}`.toLowerCase();
  if (/kling|clipchamp|capcut|video|reel|documentary|movie|animate/.test(hay)) return 'video';
  if (/suno|music|song|jingle|audio|sound|rhyme|melody/.test(hay)) return 'music';
  if (/napkin|flowchart|diagram|algorithm|map|cycle|workflow|mind map/.test(hay)) return 'diagram';
  if (/gamma|slide|presentation|deck|showcase|curipod|pitch/.test(hay)) return 'slide';
  if (/canva|firefly|poster|art|draw|illustrat|image|design|story cover/.test(hay)) return 'poster';
  if (/grammarly|write|essay|poem|story|summary|note|translation|edit|dialogue|script/.test(hay))
    return 'writing';
  if (/teachable|classifier|pattern|data|model|vision|speech|predict|bias/.test(hay))
    return 'model';
  if (/curipod|poll|quiz|interactive|micro/.test(hay)) return 'poll';
  return 'chat';
}

function LiveArtifactPreview({
  kind,
  demo,
  stepIdx,
  tick,
}: {
  kind: LiveBuildKind;
  demo: SceneLiveDemo;
  stepIdx: number;
  tick: number;
}) {
  const accent = demo.brandColor || '#0B8A94';
  const progress = Math.min(100, Math.round(((stepIdx + 1) / Math.max(1, demo.steps.length)) * 100));
  const lines = demo.sampleOutputLines.slice(0, 3);

  if (kind === 'video') {
    const playheadPct = ((tick * 7) % 92) + 4;
    return (
      <div className="rounded-lg bg-[#0F1D36] text-white p-2 space-y-1.5 overflow-hidden">
        <div className="relative h-14 sm:h-16 rounded-md bg-gradient-to-br from-[#0F1D36] via-[#134E5E] to-[#0B8A94] flex items-center justify-between px-2.5 overflow-hidden border border-white/15">
          <div className="min-w-0 z-10">
            <div className="flex items-center gap-1 text-[8px] font-mono uppercase tracking-wider text-[#7DE2EA]">
              <Film className="w-2.5 h-2.5" />
              Building Video · Frame {((tick * 3) % 24) + 1}/24
            </div>
            <div className="text-[10px] sm:text-[11px] font-bold truncate mt-0.5">
              {lines[stepIdx % Math.max(1, lines.length)] || demo.workspaceHeading}
            </div>
          </div>
          <div className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center shrink-0">
            <Play className="w-3 h-3 text-white fill-white ml-0.5" />
          </div>
          <div className="absolute inset-x-0 bottom-0 h-3 bg-black/55 px-2 flex items-center text-[7.5px] text-[#FFE8A3] truncate">
            CC: {demo.steps[stepIdx]?.actionLabel || 'Rendering scene...'}
          </div>
        </div>
        {/* Animated Mini Video Timeline */}
        <div className="space-y-1 relative">
          <div className="flex gap-1 h-2.5">
            <div className="flex-1 rounded-xs bg-[#38BDF8]" />
            <div className={`flex-1 rounded-xs ${stepIdx >= 1 ? 'bg-[#0B8A94]' : 'bg-white/15'}`} />
            <div className={`flex-1 rounded-xs ${stepIdx >= 2 ? 'bg-[#F59E0B]' : 'bg-white/15'}`} />
          </div>
          <div className="flex gap-1 h-2">
            <div className="w-3/4 rounded-xs bg-[#34D399]/80" />
            <div className={`w-1/4 rounded-xs ${stepIdx >= 2 ? 'bg-[#A78BFA]/80' : 'bg-white/10'}`} />
          </div>
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-[#FDE047] transition-all duration-300"
            style={{ left: `${playheadPct}%` }}
          />
        </div>
      </div>
    );
  }

  if (kind === 'music') {
    return (
      <div className="rounded-lg bg-[#1E1B4B] text-white p-2 space-y-1.5 overflow-hidden">
        <div className="flex items-center justify-between text-[8.5px] font-mono text-[#FDE68A]">
          <span className="inline-flex items-center gap-1">
            <Music className="w-2.5 h-2.5" />
            Building Track · {progress}%
          </span>
          <span>108 BPM</span>
        </div>
        <div className="h-10 flex items-end justify-between gap-0.5 px-1">
          {Array.from({ length: 18 }).map((_, i) => {
            const h = 24 + Math.abs(Math.sin((tick + i * 0.9) * 0.8)) * 72;
            return (
              <span
                key={i}
                className="flex-1 rounded-t-xs transition-all duration-150"
                style={{
                  height: `${h.toFixed(0)}%`,
                  backgroundColor: i % 3 === 0 ? '#FBBF24' : '#38BDF8',
                  opacity: i <= Math.floor((progress / 100) * 18) ? 1 : 0.3,
                }}
              />
            );
          })}
        </div>
        <div className="text-[9px] text-white/90 truncate font-medium">
          ♪ {lines[stepIdx % Math.max(1, lines.length)] || 'Verse → Chorus arranged'}
        </div>
      </div>
    );
  }

  if (kind === 'diagram') {
    const nodes = ['Input / Idea', demo.steps[1]?.actionLabel || 'Process', 'Result'];
    return (
      <div className="rounded-lg bg-[#F0F9FF] border border-[#BAE6FD] p-2 space-y-1.5">
        <div className="text-[8px] font-mono uppercase tracking-wider text-[#0369A1] font-bold">
          Visual Flowchart Building ({progress}%)
        </div>
        <div className="flex items-center justify-between gap-1">
          {nodes.map((label, i) => {
            const active = i <= Math.min(2, stepIdx);
            return (
              <div key={label} className="flex items-center gap-1 flex-1 min-w-0">
                <div
                  className={`flex-1 min-w-0 px-1.5 py-2 rounded-md text-center text-[8.5px] sm:text-[9px] font-bold border transition-all truncate ${
                    active
                      ? 'bg-white border-[#0284C7] text-[#0F1D36] shadow-xs'
                      : 'bg-white/40 border-dashed border-slate-300 text-slate-400'
                  }`}
                >
                  {label}
                </div>
                {i < 2 && <ArrowRight className="w-2.5 h-2.5 text-[#0284C7] shrink-0" />}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (kind === 'slide') {
    return (
      <div className="rounded-lg bg-slate-100 border border-slate-200 p-2 space-y-1.5">
        <div className="text-[8px] font-mono uppercase tracking-wider text-[#4F46E5] font-bold">
          Live Deck Builder · Slide {Math.min(3, stepIdx + 1)}/3
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {[0, 1, 2].map((i) => {
            const active = i === stepIdx % 3;
            const built = i <= stepIdx;
            return (
              <div
                key={i}
                className={`rounded-md p-1.5 border transition-all ${
                  active
                    ? 'bg-white border-[#4F46E5] ring-1 ring-[#4F46E5]/30'
                    : built
                      ? 'bg-white border-slate-200'
                      : 'bg-slate-200/60 border-dashed border-slate-300'
                }`}
              >
                <div
                  className="h-1.5 w-3/4 rounded-full mb-1"
                  style={{ backgroundColor: built ? accent : '#CBD5E1' }}
                />
                <div className="space-y-0.5">
                  <div className="h-1 w-full bg-slate-200 rounded-full" />
                  <div className="h-1 w-2/3 bg-slate-200 rounded-full" />
                </div>
                <div className="text-[7px] font-semibold text-[#334155] truncate mt-1">
                  {lines[i] ? lines[i].slice(0, 16) : `Card ${i + 1}`}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (kind === 'poster') {
    return (
      <div className="rounded-lg bg-gradient-to-br from-[#FDF2F8] via-white to-[#EEF2FF] border border-slate-200 p-2 flex items-center gap-2">
        <div
          className="w-14 h-16 rounded-md shrink-0 flex flex-col items-center justify-between p-1 text-white shadow-xs"
          style={{ backgroundColor: accent }}
        >
          <div className="w-full h-1.5 bg-white/80 rounded-full" />
          <ImageIcon className="w-5 h-5 opacity-95" />
          <div className="w-3/4 h-1 bg-[#FDE047] rounded-full" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-[8px] font-mono uppercase tracking-wider font-bold" style={{ color: accent }}>
            Canvas Layering · {progress}%
          </div>
          <div className="text-[9.5px] font-bold text-[#0F1D36] truncate">
            {demo.workspaceHeading}
          </div>
          <div className="text-[8.5px] text-[#475569] line-clamp-2 leading-tight">
            {lines[stepIdx % Math.max(1, lines.length)] || 'Adding title, icons & spacing'}
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'writing') {
    return (
      <div className="rounded-lg bg-white border border-[#BBF7D0] p-2 space-y-1">
        <div className="flex items-center justify-between text-[8px] font-mono uppercase tracking-wider text-[#047857] font-bold">
          <span>Live Editor · Clarity Score {Math.min(98, 72 + stepIdx * 8)}%</span>
          <span>Auto-Polished</span>
        </div>
        <p className="text-[9px] sm:text-[9.5px] text-[#334155] leading-snug line-clamp-2">
          <span className="bg-[#DCFCE7] text-[#065F46] px-1 rounded-xs font-semibold">
            Improved:
          </span>{' '}
          {lines[stepIdx % Math.max(1, lines.length)] || 'Clear, polite & accurate sentence!'}
        </p>
      </div>
    );
  }

  if (kind === 'model') {
    const pctA = Math.min(96, 58 + stepIdx * 13);
    const pctB = Math.max(4, 100 - pctA);
    return (
      <div className="rounded-lg bg-white border border-slate-200 p-2 space-y-1.5">
        <div className="flex items-center gap-1 text-[8px] font-mono uppercase tracking-wider text-[#0F9D58] font-bold">
          <BarChart3 className="w-2.5 h-2.5" />
          Live AI Prediction Bars
        </div>
        <div className="space-y-1 text-[8.5px] font-semibold">
          <div className="flex items-center gap-1.5">
            <span className="w-16 truncate text-[#0F1D36]">Class A</span>
            <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0F9D58] transition-all duration-300"
                style={{ width: `${pctA}%` }}
              />
            </div>
            <span className="font-mono text-[#065F46] w-7 text-right">{pctA}%</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-16 truncate text-[#526075]">Class B</span>
            <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#CBD5E1] transition-all duration-300"
                style={{ width: `${pctB}%` }}
              />
            </div>
            <span className="font-mono text-[#526075] w-7 text-right">{pctB}%</span>
          </div>
        </div>
      </div>
    );
  }

  if (kind === 'poll') {
    return (
      <div className="rounded-lg bg-[#FFFBEB] border border-[#FCD34D]/70 p-2 space-y-1">
        <div className="text-[8px] font-mono uppercase tracking-wider text-[#B45309] font-bold">
          Live Classroom Poll · Responses Building
        </div>
        <div className="flex flex-wrap gap-1">
          {lines.map((l, i) => (
            <span
              key={i}
              className="px-1.5 py-0.5 rounded bg-white border border-[#FCD34D]/60 text-[8.5px] font-semibold text-[#0F1D36] truncate max-w-full"
            >
              {l.slice(0, 26)}
            </span>
          ))}
        </div>
      </div>
    );
  }

  return null;
}

export function LiveDemoStage({
  demo,
  isPlaying,
  compact = true,
}: LiveDemoStageProps) {
  const steps = useMemo(
    () =>
      demo.steps && demo.steps.length > 0
        ? demo.steps
        : [
            {
              actionLabel: 'Open tool',
              highlightNote: demo.workspaceHeading,
            },
          ],
    [demo.steps, demo.workspaceHeading],
  );

  const buildKind = useMemo(() => inferBuildKind(demo), [demo]);
  const [stepIdx, setStepIdx] = useState(0);
  const [typedChars, setTypedChars] = useState(0);
  const [tick, setTick] = useState(0);

  const fullQuery = demo.searchQuery || demo.promptExample || demo.toolName;

  useEffect(() => {
    setStepIdx(0);
    setTick(0);
    setTypedChars(isPlaying ? 0 : fullQuery.length);
  }, [demo.toolName, demo.mode, demo.workspaceHeading, fullQuery, isPlaying]);

  useEffect(() => {
    if (!isPlaying) {
      setTypedChars(fullQuery.length);
      return;
    }
    setTypedChars(0);
    const id = window.setInterval(() => {
      setTypedChars((prev) => {
        if (prev >= fullQuery.length) {
          window.clearInterval(id);
          return prev;
        }
        return prev + Math.max(1, Math.ceil(fullQuery.length / 42));
      });
    }, 55);
    return () => window.clearInterval(id);
  }, [isPlaying, fullQuery, demo.mode, demo.workspaceHeading]);

  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 320);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  useEffect(() => {
    if (!isPlaying || steps.length <= 1) return;
    const id = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % steps.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, [isPlaying, steps.length]);

  const activeStep = steps[Math.min(stepIdx, steps.length - 1)];
  const visibleQuery = fullQuery.slice(0, Math.min(typedChars, fullQuery.length));
  const cleanHost = useMemo(() => {
    try {
      return new URL(demo.url).hostname.replace(/^www\./, '');
    } catch {
      return demo.url.replace(/^https?:\/\//, '').split('/')[0] || 'official site';
    }
  }, [demo.url]);

  return (
    <div
      className={`flex flex-col bg-white rounded-xl overflow-hidden shadow-2xl border border-slate-200/90 text-[#0F1D36] select-none ${
        compact ? 'w-full h-full' : 'w-full min-h-[280px]'
      }`}
    >
      {/* Realistic Browser Chrome */}
      <div className="shrink-0 flex items-center gap-2 px-3 py-1.5 bg-[#F1F5F9] border-b border-slate-200">
        <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
          <span className="w-2 h-2 rounded-full bg-[#F87171]" />
          <span className="w-2 h-2 rounded-full bg-[#FBBF24]" />
          <span className="w-2 h-2 rounded-full bg-[#34D399]" />
        </div>
        <div className="flex-1 min-w-0 flex items-center gap-1.5 bg-white border border-slate-200 rounded-md px-2 py-0.5 text-[9px] sm:text-[10px] text-[#334155] font-mono truncate">
          <Lock className="w-2.5 h-2.5 text-[#059669] shrink-0" />
          <span className="truncate">
            {demo.mode === 'google_search'
              ? `https://www.google.com/search?q=${encodeURIComponent(demo.searchQuery || demo.toolName)}`
              : demo.url}
          </span>
        </div>
        <span
          className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold text-white shrink-0"
          style={{ backgroundColor: demo.brandColor || '#0B8A94' }}
        >
          <Sparkles className="w-2.5 h-2.5" />
          LIVE BUILD
        </span>
      </div>

      {/* Mode A: Simulated Live Google Search */}
      {demo.mode === 'google_search' ? (
        <div className="flex-1 min-h-0 flex flex-col justify-between p-2.5 sm:p-3.5 bg-white overflow-hidden">
          <div className="space-y-2 min-h-0">
            <div className="flex items-center gap-2">
              <div className="text-xs sm:text-sm font-bold tracking-tight shrink-0">
                <span className="text-[#4285F4]">G</span>
                <span className="text-[#EA4335]">o</span>
                <span className="text-[#FBBC05]">o</span>
                <span className="text-[#4285F4]">g</span>
                <span className="text-[#34A853]">l</span>
                <span className="text-[#EA4335]">e</span>
              </div>
              <div className="flex-1 min-w-0 flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-300 bg-white shadow-xs">
                <Search className="w-3 h-3 text-[#4285F4] shrink-0" />
                <span className="text-[10px] sm:text-xs text-[#0F1D36] truncate font-medium">
                  {visibleQuery}
                  {isPlaying && typedChars < fullQuery.length && (
                    <span className="inline-block w-0.5 h-3 bg-[#0B8A94] ml-0.5 align-middle animate-pulse" />
                  )}
                </span>
              </div>
            </div>

            <div
              className={`rounded-lg border p-2 sm:p-2.5 transition-all ${
                stepIdx >= 1
                  ? 'border-[#0B8A94] bg-[#F0FDFE] ring-2 ring-[#0B8A94]/25'
                  : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[9px] sm:text-[10px] text-[#475569] truncate">
                  <Globe className="w-3 h-3 text-[#0B8A94] shrink-0" />
                  <span className="font-mono truncate">{cleanHost}</span>
                  <span className="text-[#059669] font-semibold">· Official</span>
                </div>
                {stepIdx >= 2 && (
                  <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-[#076D75] shrink-0">
                    <MousePointerClick className="w-3 h-3" />
                    Opened!
                  </span>
                )}
              </div>
              <div className="text-[11px] sm:text-xs font-semibold text-[#1A0DAB] mt-0.5 truncate">
                {demo.resultTitle || `${demo.toolName} — Official Site`}
              </div>
              <p className="text-[9px] sm:text-[10.5px] text-[#475569] leading-snug line-clamp-2 mt-0.5">
                {demo.resultSnippet || demo.workspaceHeading}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {steps.slice(0, 3).map((st, idx) => {
                const active = idx === stepIdx;
                const done = idx < stepIdx;
                return (
                  <button
                    key={st.actionLabel + idx}
                    type="button"
                    onClick={() => setStepIdx(idx)}
                    className={`text-left px-2 py-1 rounded-md border text-[9px] sm:text-[10px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0F1D36] text-white border-[#0F1D36]'
                        : done
                          ? 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]'
                          : 'bg-slate-50 text-[#475569] border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="font-bold truncate">
                      {idx + 1}. {st.actionLabel}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="shrink-0 mt-1.5 pt-1.5 border-t border-slate-200 flex items-center justify-between gap-2 text-[9px] sm:text-[10px]">
            <span className="text-[#0F1D36] font-medium truncate">
              {activeStep?.highlightNote}
            </span>
            {demo.safetyTip && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[#065F46] font-semibold shrink-0">
                <ShieldCheck className="w-3 h-3" />
                Verify URL
              </span>
            )}
          </div>
        </div>
      ) : (
        /* Mode B: Live Artifact-Building AI Tool Workspace */
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#F8FAFC]">
          <div
            className="shrink-0 px-3 py-1.5 flex items-center justify-between gap-2 text-white"
            style={{ backgroundColor: demo.brandColor || '#0F1D36' }}
          >
            <div className="text-[10px] sm:text-xs font-bold truncate">
              {demo.toolName} · {demo.workspaceHeading}
            </div>
            <div className="text-[9px] font-mono opacity-90 shrink-0">
              Step {stepIdx + 1}/{steps.length}
            </div>
          </div>

          <div className="flex-1 min-h-0 grid grid-cols-12 gap-2 p-2 sm:p-2.5 overflow-hidden">
            {/* Left: Clickable Action Steps */}
            <div className="col-span-5 flex flex-col gap-1 overflow-y-auto pr-0.5">
              {steps.map((st, idx) => {
                const active = idx === stepIdx;
                const done = idx < stepIdx;
                return (
                  <button
                    key={st.actionLabel + idx}
                    type="button"
                    onClick={() => setStepIdx(idx)}
                    className={`w-full text-left px-2 py-1 rounded-lg border transition-all cursor-pointer ${
                      active
                        ? 'bg-white border-[#0B8A94] shadow-xs ring-1 ring-[#0B8A94]/30'
                        : done
                          ? 'bg-[#ECFDF5]/80 border-[#A7F3D0]'
                          : 'bg-white/70 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-1 text-[9px] sm:text-[10px] font-bold text-[#0F1D36]">
                      {done ? (
                        <CheckCircle2 className="w-2.5 h-2.5 text-[#059669] shrink-0" />
                      ) : (
                        <span
                          className="w-3.5 h-3.5 rounded-full text-[8px] flex items-center justify-center text-white shrink-0"
                          style={{
                            backgroundColor: active
                              ? demo.brandColor || '#0B8A94'
                              : '#94A3B8',
                          }}
                        >
                          {idx + 1}
                        </span>
                      )}
                      <span className="truncate">{st.actionLabel}</span>
                    </div>
                    <p className="text-[8px] sm:text-[9px] text-[#526075] line-clamp-1 mt-0.5 pl-4">
                      {st.highlightNote}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Right: Live Prompt + Real Visual Artifact Being Built */}
            <div className="col-span-7 flex flex-col gap-1.5 min-h-0 overflow-hidden">
              {(activeStep?.inputText || demo.promptExample) && (
                <div className="shrink-0 rounded-lg bg-[#0F1D36] text-white px-2 py-1">
                  <div className="text-[7.5px] font-mono uppercase tracking-wider text-[#7DE2EA]">
                    {activeStep?.inputText ? 'Live Input' : 'Prompt'}
                  </div>
                  <div className="text-[9px] sm:text-[10px] leading-snug line-clamp-1 font-mono">
                    {activeStep?.inputText || visibleQuery}
                  </div>
                </div>
              )}

              {/* Dynamic Visual Artifact Builder (Video timeline / Equalizer / Flowchart / Deck / Poster / Editor / Model / Poll) */}
              {buildKind !== 'chat' && (
                <div className="shrink-0">
                  <LiveArtifactPreview
                    kind={buildKind}
                    demo={demo}
                    stepIdx={stepIdx}
                    tick={tick}
                  />
                </div>
              )}

              <div className="flex-1 min-h-0 rounded-lg bg-white border border-slate-200 px-2 py-1.5 overflow-hidden flex flex-col justify-between">
                <ul className="space-y-0.5 text-[8.5px] sm:text-[9.5px] text-[#334155] overflow-hidden">
                  {activeStep?.outputPreview && (
                    <li className="font-semibold text-[#0F1D36] truncate">
                      → {activeStep.outputPreview}
                    </li>
                  )}
                  {demo.sampleOutputLines.slice(0, buildKind === 'chat' ? 4 : 2).map((line, i) => (
                    <li key={i} className="truncate">
                      ✓ {line}
                    </li>
                  ))}
                </ul>

                {demo.safetyTip && (
                  <div className="shrink-0 pt-0.5 border-t border-slate-100 flex items-center gap-1 text-[8px] sm:text-[9px] text-[#065F46] font-medium truncate">
                    <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{demo.safetyTip}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
