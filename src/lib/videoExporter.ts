import {
  CHARACTER_ASSETS,
  GRADE_BY_TYPE,
  QUESTION_TIER_META,
  type LessonRecord,
  type QuestionTier,
  type SceneCheckItem,
  type VideoScene,
} from '../types/lesson';
import {
  fetchSceneVoiceover,
  isTtsRateLimited,
  TtsRateLimitError,
} from './ttsClient';
import { type SpeakerName } from './mouthRig';
import { getSceneChecks } from './sceneChecks';
import { cacheMp4OnDevice } from './deviceCache';
import {
  buildClassroomBoardData,
  type ClassroomBoardData,
} from './classroomBoard';

const WIDTH = 1280;
const HEIGHT = 720;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function getPortraitSrc(speaker: SpeakerName): string {
  if (speaker === 'Chiku') return CHARACTER_ASSETS.chiku.main;
  if (speaker === 'Anaya') return CHARACTER_ASSETS.anaya.main;
  return CHARACTER_ASSETS.ajji.main;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapAllLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Fits 100% of text inside the bounding box by gently stepping font size down
 * until every single word wraps cleanly with zero ellipsis truncation.
 */
function drawAutoFitTextBlock(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
  opts: {
    startFontPx: number;
    minFontPx?: number;
    weight?: string;
    family?: string;
    lineHeightRatio?: number;
    color?: string;
  },
): number {
  const minPx = opts.minFontPx ?? 11;
  const weight = opts.weight ?? '500';
  const family = opts.family ?? '"Plus Jakarta Sans", system-ui, sans-serif';
  const lhRatio = opts.lineHeightRatio ?? 1.28;
  let fontPx = opts.startFontPx;
  let lines: string[] = [];

  while (fontPx >= minPx) {
    ctx.font = `${weight} ${fontPx}px ${family}`;
    lines = wrapAllLines(ctx, text, maxW);
    const neededH = lines.length * fontPx * lhRatio;
    if (neededH <= maxH) break;
    fontPx -= 1;
  }

  ctx.font = `${weight} ${fontPx}px ${family}`;
  lines = wrapAllLines(ctx, text, maxW);
  if (opts.color) ctx.fillStyle = opts.color;
  const step = fontPx * lhRatio;
  lines.forEach((line, idx) => {
    ctx.fillText(line, x, y + fontPx + idx * step);
  });
  return lines.length * step;
}

function measureAutoFitHeight(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  fontPx: number,
  weight: string,
  family: string,
  lhRatio: number,
): number {
  ctx.font = `${weight} ${fontPx}px ${family}`;
  const lines = wrapAllLines(ctx, text, maxW);
  return Math.max(fontPx * lhRatio, lines.length * fontPx * lhRatio);
}

function drawCoverImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement) {
  const scale = Math.max(WIDTH / img.width, HEIGHT / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = (WIDTH - dw) / 2;
  const dy = (HEIGHT - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
}

/**
 * Draws crisp transparent-background character cutouts clearly with zero multiply
 * darkening and zero face-overriding overlays.
 */
function drawCleanCharacter(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
) {
  const scale = Math.min(boxW / img.width, boxH / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = boxX + (boxW - dw) / 2;
  const dy = boxY + boxH - dh;
  ctx.save();
  ctx.shadowColor = 'rgba(15, 29, 54, 0.25)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function inferCanvasBuildKind(demo: NonNullable<VideoScene['liveDemo']>): string {
  if (demo.buildKind) return demo.buildKind;
  const hay = `${demo.toolName} ${demo.workspaceHeading}`.toLowerCase();
  if (/kling|clipchamp|capcut|video|reel|film|movie|timeline/.test(hay)) return 'video';
  if (/suno|music|song|audio|jingle|sound|hear|speech/.test(hay)) return 'music';
  if (/napkin|diagram|flowchart|algorithm|mind ?map|decide/.test(hay)) return 'diagram';
  if (/gamma|curipod|slide|deck|presentation|pitch/.test(hay)) return 'slide';
  if (/canva|firefly|poster|art|draw|design|image/.test(hay)) return 'poster';
  if (/grammarly|writing|poem|stor|essay|note|summar|script|translat/.test(hay)) return 'writing';
  if (/teachable|vision|pattern|data|model|scratch|game|predict/.test(hay)) return 'model';
  if (/microlitre|poll|quiz|flashcard|micro/.test(hay)) return 'poll';
  return 'chat';
}

function drawArtifactPreviewCanvas(
  ctx: CanvasRenderingContext2D,
  demo: NonNullable<VideoScene['liveDemo']>,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const kind = inferCanvasBuildKind(demo);
  const accent = demo.brandColor || '#0B8A94';

  ctx.fillStyle = '#0F1D36';
  drawRoundedRect(ctx, x, y, w, h, 10);
  ctx.fill();

  ctx.fillStyle = '#7DE2EA';
  ctx.font = '700 10px "IBM Plex Mono", monospace';
  const labels: Record<string, string> = {
    video: 'LIVE VIDEO TIMELINE BUILD',
    music: 'LIVE AUDIO & EQUALIZER BUILD',
    diagram: 'LIVE FLOWCHART DIAGRAM BUILD',
    slide: 'LIVE PRESENTATION DECK BUILD',
    poster: 'LIVE POSTER CANVAS BUILD',
    writing: 'LIVE WRITING & CLARITY CHECK',
    model: 'LIVE AI MODEL CONFIDENCE',
    poll: 'LIVE CLASSROOM POLL BUILD',
    chat: 'LIVE CITED ANSWER BUILD',
  };
  ctx.fillText(labels[kind] || 'LIVE OUTPUT BUILD', x + 12, y + 18);

  if (kind === 'video') {
    // Mini frame + multi-track timeline + playhead
    ctx.fillStyle = '#1E293B';
    drawRoundedRect(ctx, x + 12, y + 28, w - 24, 34, 6);
    ctx.fill();
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, x + 18, y + 34, 72, 22, 4);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 10px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('CLIP 1 · HD', x + 26, y + 48);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillText('CC: Live captions synced  ·  00:12 / 00:30', x + 102, y + 49);

    ctx.fillStyle = '#38BDF8';
    drawRoundedRect(ctx, x + 12, y + 68, (w - 28) * 0.45, 9, 4);
    ctx.fill();
    ctx.fillStyle = '#34D399';
    drawRoundedRect(ctx, x + 12 + (w - 28) * 0.47, y + 68, (w - 28) * 0.52, 9, 4);
    ctx.fill();
    ctx.fillStyle = '#FBBF24';
    drawRoundedRect(ctx, x + 12, y + 81, (w - 24) * 0.85, 7, 3);
    ctx.fill();
    // Playhead
    ctx.fillStyle = '#FDE047';
    ctx.fillRect(x + 12 + (w - 24) * 0.56, y + 26, 2.5, 65);
  } else if (kind === 'music') {
    const heights = [18, 34, 24, 48, 32, 54, 40, 28, 52, 36, 22, 46, 30, 50, 26, 38, 20, 42];
    const barGap = 6;
    const bw = (w - 24 - barGap * (heights.length - 1)) / heights.length;
    heights.forEach((bh, i) => {
      ctx.fillStyle = i < 12 ? '#F59E0B' : '#334155';
      drawRoundedRect(ctx, x + 12 + i * (bw + barGap), y + 84 - bh, bw, bh, 3);
      ctx.fill();
    });
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.fillText('108 BPM  ·  Verse → Chorus Ready', x + w - 210, y + 18);
  } else if (kind === 'diagram') {
    const nodes = ['Idea / Input', 'AI Process', 'Output'];
    const nw = (w - 72) / 3;
    nodes.forEach((label, i) => {
      const nx = x + 12 + i * (nw + 24);
      ctx.fillStyle = i === 1 ? accent : '#1E293B';
      drawRoundedRect(ctx, nx, y + 36, nw, 40, 7);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 12px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(label, nx + 14, y + 60);
      if (i < 2) {
        ctx.fillStyle = '#7DE2EA';
        ctx.font = '700 16px system-ui, sans-serif';
        ctx.fillText('→', nx + nw + 5, y + 61);
      }
    });
  } else if (kind === 'slide') {
    const cw = (w - 40) / 3;
    ['Slide 1 · Title', 'Slide 2 · Concept', 'Slide 3 · Quiz'].forEach((s, i) => {
      const sx = x + 12 + i * (cw + 8);
      ctx.fillStyle = i === 1 ? '#FFFFFF' : '#1E293B';
      drawRoundedRect(ctx, sx, y + 30, cw, 54, 6);
      ctx.fill();
      ctx.fillStyle = i === 1 ? '#0F1D36' : '#CBD5E1';
      ctx.font = '700 11px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(s, sx + 10, y + 50);
      ctx.fillStyle = i === 1 ? accent : '#475569';
      drawRoundedRect(ctx, sx + 10, y + 60, cw - 20, 6, 3);
      ctx.fill();
      drawRoundedRect(ctx, sx + 10, y + 70, cw - 36, 5, 2.5);
      ctx.fill();
    });
  } else if (kind === 'model') {
    const bars = [
      { label: 'Class A', pct: 0.92, col: '#34D399' },
      { label: 'Class B', pct: 0.06, col: '#38BDF8' },
      { label: 'Other', pct: 0.02, col: '#94A3B8' },
    ];
    bars.forEach((b, i) => {
      const by = y + 32 + i * 20;
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '600 11px "IBM Plex Mono", monospace';
      ctx.fillText(b.label, x + 12, by + 10);
      ctx.fillStyle = '#1E293B';
      drawRoundedRect(ctx, x + 78, by + 1, w - 140, 11, 5);
      ctx.fill();
      ctx.fillStyle = b.col;
      drawRoundedRect(ctx, x + 78, by + 1, Math.max(8, (w - 140) * b.pct), 11, 5);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(`${Math.round(b.pct * 100)}%`, x + w - 50, by + 10);
    });
  } else if (kind === 'poll') {
    ['Option A · 64%', 'Option B · 28%', 'Option C · 8%'].forEach((opt, i) => {
      const cw = (w - 40) / 3;
      const sx = x + 12 + i * (cw + 8);
      ctx.fillStyle = i === 0 ? accent : '#1E293B';
      drawRoundedRect(ctx, sx, y + 34, cw, 44, 7);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 11px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(opt, sx + 12, y + 60);
    });
  } else if (kind === 'poster') {
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, x + 12, y + 28, 120, 56, 6);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(x + 12, y + 28, 120, 14);
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath(); ctx.arc(x + 36, y + 62, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0F1D36';
    drawRoundedRect(ctx, x + 56, y + 52, 64, 7, 3); ctx.fill();
    drawRoundedRect(ctx, x + 56, y + 64, 48, 6, 3); ctx.fill();

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Title + Visual + Palette Aligned', x + 150, y + 52);
    ctx.fillStyle = '#34D399';
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText('Ready for PNG / Print PDF', x + 150, y + 72);
  } else if (kind === 'writing') {
    ctx.fillStyle = '#1E293B';
    drawRoundedRect(ctx, x + 12, y + 30, w - 132, 52, 6);
    ctx.fill();
    ctx.fillStyle = '#A7F3D0';
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText('✓ Grammar fixed  ·  ✓ Clarity boosted', x + 22, y + 52);
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText('Tone: Friendly & clear for students', x + 22, y + 70);

    ctx.fillStyle = '#059669';
    drawRoundedRect(ctx, x + w - 108, y + 30, 96, 52, 6);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 22px "Bricolage Grotesque", system-ui, sans-serif';
    ctx.fillText('94%', x + w - 82, y + 62);
  } else {
    ctx.fillStyle = '#1E293B';
    drawRoundedRect(ctx, x + 12, y + 30, w - 24, 52, 6);
    ctx.fill();
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '500 12px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('1. Clear step-by-step explanation   [1]', x + 22, y + 52);
    ctx.fillStyle = '#7DE2EA';
    ctx.fillText('2. Verified facts linked cleanly    [2]', x + 22, y + 71);
  }
}

function drawLiveDemoCanvas(
  ctx: CanvasRenderingContext2D,
  scene: VideoScene,
  bounds?: { wx: number; wy: number; ww: number; wh: number },
) {
  const demo = scene.liveDemo;
  if (!demo) return;

  const wx = bounds?.wx ?? 366;
  const wy = bounds?.wy ?? 130;
  const ww = bounds?.ww ?? 882;
  const wh = bounds?.wh ?? 398;

  // Browser outer frame
  ctx.save();
  ctx.shadowColor = 'rgba(15, 29, 54, 0.22)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, wx, wy, ww, wh, 16);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, wx, wy, ww, wh, 16);
  ctx.stroke();

  // Top browser bar
  ctx.fillStyle = '#F1F5F9';
  drawRoundedRect(ctx, wx, wy, ww, 44, 16);
  ctx.fill();
  ctx.fillRect(wx, wy + 28, ww, 16);

  // Traffic dots
  ctx.fillStyle = '#F87171';
  ctx.beginPath(); ctx.arc(wx + 22, wy + 22, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#FBBF24';
  ctx.beginPath(); ctx.arc(wx + 42, wy + 22, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#34D399';
  ctx.beginPath(); ctx.arc(wx + 62, wy + 22, 6, 0, Math.PI * 2); ctx.fill();

  // URL pill
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, wx + 86, wy + 9, ww - 220, 26, 6);
  ctx.fill();
  ctx.fillStyle = '#334155';
  ctx.font = '500 13px "IBM Plex Mono", monospace';
  const urlText =
    demo.mode === 'google_search'
      ? `google.com/search?q=${demo.searchQuery || demo.toolName}`
      : demo.url;
  ctx.fillText(wrapAllLines(ctx, urlText, ww - 245)[0] || urlText, wx + 98, wy + 27);

  // LIVE DEMO badge
  ctx.fillStyle = demo.brandColor || '#0B8A94';
  drawRoundedRect(ctx, wx + ww - 118, wy + 9, 102, 26, 6);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 12px "IBM Plex Mono", monospace';
  ctx.fillText('LIVE DEMO', wx + ww - 101, wy + 27);

  if (demo.mode === 'google_search') {
    // Google header & search bar
    ctx.fillStyle = '#4285F4';
    ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Google', wx + 32, wy + 96);

    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, wx + 148, wy + 64, ww - 180, 44, 22);
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, wx + 148, wy + 64, ww - 180, 44, 22);
    ctx.stroke();

    ctx.fillStyle = '#0F1D36';
    ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      wrapAllLines(ctx, demo.searchQuery || demo.toolName, ww - 216)[0] || '',
      wx + 172,
      wy + 92,
    );

    // Highlighted Official Result Card
    ctx.fillStyle = '#F0FDFE';
    drawRoundedRect(ctx, wx + 32, wy + 132, ww - 64, 134, 12);
    ctx.fill();
    ctx.strokeStyle = '#0B8A94';
    ctx.lineWidth = 2.5;
    drawRoundedRect(ctx, wx + 32, wy + 132, ww - 64, 134, 12);
    ctx.stroke();

    ctx.fillStyle = '#059669';
    ctx.font = '700 13px "IBM Plex Mono", monospace';
    ctx.fillText(`OFFICIAL RESULT  ·  ${demo.url}`, wx + 54, wy + 162);

    ctx.fillStyle = '#1A0DAB';
    ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      wrapAllLines(ctx, demo.resultTitle || demo.toolName, ww - 108)[0] || demo.toolName,
      wx + 54,
      wy + 190,
    );

    drawAutoFitTextBlock(
      ctx,
      demo.resultSnippet || demo.workspaceHeading,
      wx + 54,
      wy + 202,
      ww - 108,
      54,
      { startFontPx: 15, minFontPx: 11, color: '#334155', lineHeightRatio: 1.25 },
    );

    // Step tiles
    demo.steps.slice(0, 3).forEach((st, idx) => {
      const cw = (ww - 88) / 3;
      const cx = wx + 32 + idx * (cw + 12);
      ctx.fillStyle = idx === 2 ? '#0F1D36' : '#F8FAFC';
      drawRoundedRect(ctx, cx, wy + 272, cw, 86, 10);
      ctx.fill();
      drawAutoFitTextBlock(
        ctx,
        `${idx + 1}. ${st.actionLabel}`,
        cx + 12,
        wy + 282,
        cw - 24,
        24,
        {
          startFontPx: 13,
          minFontPx: 10,
          weight: '700',
          color: idx === 2 ? '#7DE2EA' : '#0B8A94',
          lineHeightRatio: 1.15,
        },
      );
      drawAutoFitTextBlock(
        ctx,
        st.highlightNote,
        cx + 12,
        wy + 310,
        cw - 24,
        40,
        {
          startFontPx: 12,
          minFontPx: 10,
          color: idx === 2 ? '#E2E8F0' : '#475569',
          lineHeightRatio: 1.2,
        },
      );
    });

    if (demo.safetyTip) {
      ctx.fillStyle = '#065F46';
      ctx.font = '600 15px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(`Safety Check: ${demo.safetyTip}`, wx + 34, wy + wh - 26);
    }
  } else {
    // Tool Workspace Banner
    ctx.fillStyle = demo.brandColor || '#0F1D36';
    ctx.fillRect(wx, wy + 44, ww, 42);
    drawAutoFitTextBlock(
      ctx,
      `${demo.toolName}  ·  ${demo.workspaceHeading}`,
      wx + 20,
      wy + 52,
      ww - 40,
      28,
      { startFontPx: 19, minFontPx: 13, weight: '700', color: '#FFFFFF', lineHeightRatio: 1.15 },
    );

    // Left column: Steps
    const stepTop = wy + 96;
    const stepGap = 6;
    const stepCount = Math.min(4, Math.max(1, demo.steps.length));
    const stepH = Math.min(62, (wh - 134 - stepGap * (stepCount - 1)) / stepCount);
    let sy = stepTop;
    demo.steps.slice(0, 4).forEach((st, idx) => {
      ctx.fillStyle = '#F8FAFC';
      drawRoundedRect(ctx, wx + 18, sy, 316, stepH, 8);
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.2;
      drawRoundedRect(ctx, wx + 18, sy, 316, stepH, 8);
      ctx.stroke();

      drawAutoFitTextBlock(
        ctx,
        `${idx + 1}. ${st.actionLabel}`,
        wx + 30,
        sy + 6,
        292,
        22,
        { startFontPx: 13, minFontPx: 10, weight: '700', color: demo.brandColor || '#0B8A94', lineHeightRatio: 1.15 },
      );
      drawAutoFitTextBlock(
        ctx,
        st.highlightNote,
        wx + 30,
        sy + 26,
        292,
        Math.max(18, stepH - 30),
        { startFontPx: 11.5, minFontPx: 9.5, color: '#475569', lineHeightRatio: 1.18 },
      );
      sy += stepH + stepGap;
    });

    // Right column: Visual Live Build Artifact + Prompt + Result lines
    const rx = wx + 350;
    const rw = ww - 368;

    drawArtifactPreviewCanvas(ctx, demo, rx, wy + 96, rw, 92);

    if (demo.promptExample) {
      ctx.fillStyle = '#F1F5F9';
      drawRoundedRect(ctx, rx, wy + 196, rw, 66, 8);
      ctx.fill();
      ctx.fillStyle = '#0B8A94';
      ctx.font = '700 10px "IBM Plex Mono", monospace';
      ctx.fillText('LIVE PROMPT EXAMPLE', rx + 12, wy + 213);
      drawAutoFitTextBlock(
        ctx,
        demo.promptExample,
        rx + 12,
        wy + 219,
        rw - 24,
        40,
        {
          startFontPx: 12,
          minFontPx: 9.5,
          family: '"IBM Plex Mono", monospace',
          color: '#0F1D36',
          lineHeightRatio: 1.2,
        },
      );
    }

    const oy = demo.promptExample ? wy + 270 : wy + 196;
    const oh = wy + wh - 34 - oy;
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, rx, oy, rw, oh, 8);
    ctx.fill();
    ctx.strokeStyle = '#0B8A94';
    ctx.lineWidth = 1.6;
    drawRoundedRect(ctx, rx, oy, rw, oh, 8);
    ctx.stroke();

    ctx.fillStyle = '#0B8A94';
    ctx.font = '700 11px "IBM Plex Mono", monospace';
    ctx.fillText('LIVE RESULT PREVIEW', rx + 12, oy + 19);

    const outputText = demo.sampleOutputLines.map((ln) => `✓ ${ln}`).join('   •   ');
    drawAutoFitTextBlock(
      ctx,
      outputText,
      rx + 12,
      oy + 26,
      rw - 24,
      Math.max(24, oh - 32),
      { startFontPx: 13, minFontPx: 9.5, color: '#0F1D36', lineHeightRatio: 1.26 },
    );

    if (demo.safetyTip) {
      drawAutoFitTextBlock(
        ctx,
        `Tip: ${demo.safetyTip}`,
        wx + 20,
        wy + wh - 27,
        ww - 40,
        22,
        { startFontPx: 12, minFontPx: 9.5, weight: '600', color: '#065F46', lineHeightRatio: 1.15 },
      );
    }
  }
}

function drawOfflineChalkboard(
  ctx: CanvasRenderingContext2D,
  board: ClassroomBoardData,
  isSubtopic: boolean,
  hasTool: boolean,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  // Wooden frame + slate-green board
  ctx.save();
  ctx.shadowColor = 'rgba(15, 29, 54, 0.25)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#9A6B3F';
  drawRoundedRect(ctx, x, y, w, h, 16);
  ctx.fill();
  ctx.restore();

  const pad = 9;
  const ix = x + pad;
  const iy = y + pad;
  const iw = w - pad * 2;
  const ih = h - pad * 2;

  ctx.fillStyle = '#163B34';
  drawRoundedRect(ctx, ix, iy, iw, ih, 10);
  ctx.fill();

  // Header strip inside board
  ctx.fillStyle = '#112E28';
  drawRoundedRect(ctx, ix, iy, iw, 64, 10);
  ctx.fill();
  ctx.fillRect(ix, iy + 50, iw, 14);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(ix, iy + 63, iw, 1.5);

  ctx.fillStyle = '#FDE68A';
  ctx.font = '700 12px "IBM Plex Mono", monospace';
  ctx.fillText(board.sectionTag.toUpperCase(), ix + 20, iy + 22);

  drawAutoFitTextBlock(
    ctx,
    board.heading,
    ix + 20,
    iy + 26,
    iw - 40,
    34,
    {
      startFontPx: 22,
      minFontPx: 14,
      weight: '700',
      family: '"Bricolage Grotesque", system-ui, sans-serif',
      color: '#FFFFFF',
      lineHeightRatio: 1.15,
    },
  );

  // Body sections: Where Used, Definition, Examples, Board Notes (ZERO truncation!)
  const footerH = board.formulaOrHint ? 36 : 0;
  const bodyTop = iy + 74;
  const bodyMaxH = ih - 84 - footerH;
  const bodyX = ix + 18;
  const bodyW = iw - 36;

  interface BlockItem {
    label: string;
    text: string;
    accent: string;
    isNotes?: boolean;
  }
  const blocks: BlockItem[] = [];
  if (isSubtopic || hasTool) {
    blocks.push({ label: 'WHERE IT IS USED', text: board.whereUsed, accent: '#FDE68A' });
  }
  blocks.push({ label: 'DEFINITION', text: board.definition, accent: '#7DE2EA' });
  if (board.examples.length > 0) {
    blocks.push({
      label: board.examples.length > 1 ? 'EXAMPLES' : 'EXAMPLE',
      text: board.examples.join('   •   '),
      accent: '#A7F3D0',
    });
  }
  if (board.notes.length > 0) {
    blocks.push({
      label: 'BOARD NOTES (MATCHING SPEECH)',
      text: board.notes.map((n) => `• ${n}`).join('\n'),
      accent: '#C6F0D8',
      isNotes: true,
    });
  }

  // Pick largest font size where ALL blocks fit cleanly inside bodyMaxH
  let fontPx = 15;
  const minPx = 10.5;
  const lh = 1.28;
  while (fontPx >= minPx) {
    let totalH = 0;
    for (const blk of blocks) {
      if (blk.isNotes) {
        const noteLines = blk.text
          .split('\n')
          .reduce((acc, row) => {
            ctx.font = `500 ${fontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
            return acc + wrapAllLines(ctx, row, bodyW - 18).length;
          }, 0);
        totalH += 16 + noteLines * fontPx * lh + 8;
      } else {
        const hText = measureAutoFitHeight(
          ctx,
          blk.text,
          bodyW - 22,
          fontPx,
          '500',
          '"Plus Jakarta Sans", system-ui, sans-serif',
          lh,
        );
        totalH += 18 + hText + 12;
      }
    }
    if (totalH <= bodyMaxH) break;
    fontPx -= 0.5;
  }

  let cy = bodyTop;
  for (const blk of blocks) {
    if (blk.isNotes) {
      ctx.fillStyle = blk.accent;
      ctx.font = `700 ${Math.max(10, fontPx - 3)}px "IBM Plex Mono", monospace`;
      ctx.fillText(blk.label, bodyX + 4, cy + 11);
      cy += 16;
      ctx.fillStyle = '#F4FBF6';
      ctx.font = `500 ${fontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
      for (const row of blk.text.split('\n')) {
        const lines = wrapAllLines(ctx, row, bodyW - 18);
        for (const ln of lines) {
          ctx.fillText(ln, bodyX + 8, cy + fontPx);
          cy += fontPx * lh;
        }
      }
      cy += 6;
    } else {
      const hText = measureAutoFitHeight(
        ctx,
        blk.text,
        bodyW - 22,
        fontPx,
        '500',
        '"Plus Jakarta Sans", system-ui, sans-serif',
        lh,
      );
      const cardH = Math.max(32, 16 + hText + 8);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      drawRoundedRect(ctx, bodyX, cy, bodyW, cardH, 7);
      ctx.fill();
      ctx.fillStyle = blk.accent;
      ctx.fillRect(bodyX, cy, 4, cardH);

      ctx.font = `700 ${Math.max(10, fontPx - 3)}px "IBM Plex Mono", monospace`;
      ctx.fillText(blk.label, bodyX + 12, cy + 13);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = `500 ${fontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const wrapped = wrapAllLines(ctx, blk.text, bodyW - 22);
      wrapped.forEach((ln, li) => {
        ctx.fillText(ln, bodyX + 12, cy + 16 + fontPx + li * fontPx * lh);
      });
      cy += cardH + 7;
    }
  }

  if (board.formulaOrHint) {
    const fy = iy + ih - footerH;
    ctx.fillStyle = '#0E2622';
    drawRoundedRect(ctx, ix, fy, iw, footerH, 8);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(ix, fy, iw, 1);
    drawAutoFitTextBlock(
      ctx,
      board.formulaOrHint,
      ix + 18,
      fy + 8,
      iw - 36,
      footerH - 12,
      {
        startFontPx: 13,
        minFontPx: 9.5,
        weight: '600',
        family: '"IBM Plex Mono", monospace',
        color: '#FFE8A3',
        lineHeightRatio: 1.15,
      },
    );
  }
}

function renderSceneCanvasFrame(
  ctx: CanvasRenderingContext2D,
  classroomImg: HTMLImageElement | null,
  speakerImg: HTMLImageElement | null,
  chikuImg: HTMLImageElement | null,
  anayaImg: HTMLImageElement | null,
  ajjiImg: HTMLImageElement | null,
  lesson: LessonRecord,
  scene: VideoScene,
  sceneIndex: number,
) {
  ctx.fillStyle = '#EAF2EE';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (classroomImg) {
    drawCoverImage(ctx, classroomImg);
  }

  // Top metadata bar
  ctx.fillStyle = 'rgba(15, 29, 54, 0.88)';
  drawRoundedRect(ctx, 28, 18, 560, 40, 10);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 17px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${scene.partLabel}  ·  ${scene.gradeBand}`, 44, 44);

  ctx.fillStyle = 'rgba(15, 29, 54, 0.88)';
  drawRoundedRect(ctx, WIDTH - 190, 18, 162, 40, 10);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 16px "IBM Plex Mono", monospace';
  ctx.fillText(`Scene ${sceneIndex + 1}/${lesson.scenes.length}`, WIDTH - 166, 44);

  const board = buildClassroomBoardData(lesson, scene);
  const isSubtopic =
    scene.partKey === 'understand' ||
    scene.partKey === 'explore' ||
    scene.partKey === 'deeper' ||
    scene.partKey === 'challenge';

  const activeActors =
    lesson.selectedActors && lesson.selectedActors.length > 0
      ? lesson.selectedActors
      : [scene.speaker];
  const companions =
    !scene.liveDemo && scene.partKey === 'intro'
      ? activeActors.filter((actor) => actor !== scene.speaker)
      : [];

  // Either draw Live Practical Browser/Tool Demo (+ context strip) OR Offline Classroom Chalkboard
  if (scene.liveDemo) {
    // Slim green classroom header strip above the live tool demo
    ctx.fillStyle = '#163B34';
    drawRoundedRect(ctx, 366, 70, 882, 52, 10);
    ctx.fill();
    ctx.strokeStyle = '#9A6B3F';
    ctx.lineWidth = 2.5;
    drawRoundedRect(ctx, 366, 70, 882, 52, 10);
    ctx.stroke();

    const stripLine = `Used in: ${board.whereUsed}   |   Def: ${board.definition}${
      board.examples[0] ? `   |   Ex: ${board.examples[0]}` : ''
    }`;
    drawAutoFitTextBlock(
      ctx,
      stripLine,
      382,
      78,
      850,
      36,
      { startFontPx: 12.5, minFontPx: 9.5, weight: '600', color: '#F4FBF6', lineHeightRatio: 1.2 },
    );

    drawLiveDemoCanvas(ctx, scene, { wx: 366, wy: 130, ww: 882, wh: 398 });
  } else {
    const boardW = companions.length > 0 ? 718 : 882;
    drawOfflineChalkboard(
      ctx,
      board,
      isSubtopic,
      Boolean(lesson.toolUrl),
      366,
      72,
      boardW,
      454,
    );

    if (companions[0]) {
      const cImg =
        companions[0] === 'Chiku'
          ? chikuImg
          : companions[0] === 'Anaya'
            ? anayaImg
            : ajjiImg;
      if (cImg) drawCleanCharacter(ctx, cImg, 1094, 154, 154, 180);
    }
    if (companions[1]) {
      const cImg =
        companions[1] === 'Chiku'
          ? chikuImg
          : companions[1] === 'Ajji'
            ? ajjiImg
            : anayaImg;
      if (cImg) drawCleanCharacter(ctx, cImg, 1094, 342, 154, 180);
    }
  }

  // Speaking character cleanly on the left ABOVE the subtitle bar so full face is bright & unobstructed
  if (speakerImg) {
    drawCleanCharacter(ctx, speakerImg, 44, 168, 294, 354);
  }

  // Solid bottom subtitle band (178px tall) fitting 100% of spoken dialogue with ZERO clipping
  const subH = 178;
  ctx.fillStyle = 'rgba(15, 29, 54, 0.96)';
  ctx.fillRect(0, HEIGHT - subH, WIDTH, subH);
  ctx.fillStyle = '#0B8A94';
  ctx.fillRect(0, HEIGHT - subH, WIDTH, 4);

  ctx.fillStyle = '#7DE2EA';
  ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${scene.speaker}  ·  ${scene.title}`, 44, HEIGHT - subH + 30);

  drawAutoFitTextBlock(
    ctx,
    scene.dialogue,
    44,
    HEIGHT - subH + 42,
    WIDTH - 88,
    subH - 54,
    {
      startFontPx: 20,
      minFontPx: 12.5,
      weight: '500',
      color: '#FFFFFF',
      lineHeightRatio: 1.32,
    },
  );
}

function renderTopicCheckSlide(
  ctx: CanvasRenderingContext2D,
  scene: VideoScene,
  checks: SceneCheckItem[],
  speakerImg: HTMLImageElement | null,
) {
  ctx.fillStyle = '#0F1D36';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  ctx.fillStyle = '#0B8A94';
  ctx.fillRect(0, 0, WIDTH, 6);

  ctx.fillStyle = '#7DE2EA';
  ctx.font = '600 17px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Quick Topic Check  ·  ${scene.partLabel}`, 56, 50);

  drawAutoFitTextBlock(
    ctx,
    `Quiz & Fill in the Blanks: ${scene.boardHeading}`,
    56,
    58,
    880,
    54,
    {
      startFontPx: 30,
      minFontPx: 20,
      weight: '700',
      family: '"Bricolage Grotesque", system-ui, sans-serif',
      color: '#FFFFFF',
      lineHeightRatio: 1.15,
    },
  );

  const items = checks.slice(0, 3);
  const gap = 14;
  const startY = 128;
  const availableH = HEIGHT - startY - 30;
  const cardH = Math.floor((availableH - gap * Math.max(0, items.length - 1)) / Math.max(1, items.length));
  const cardW = speakerImg ? 892 : WIDTH - 112;

  let y = startY;
  items.forEach((item, idx) => {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    drawRoundedRect(ctx, 56, y, cardW, cardH, 14);
    ctx.fill();

    ctx.fillStyle = item.type === 'fill_blank' ? '#FCD34D' : '#7DE2EA';
    ctx.font = '700 12.5px "IBM Plex Mono", monospace';
    ctx.fillText(
      `${idx + 1}. ${item.type === 'fill_blank' ? 'FILL IN THE BLANK' : 'QUIZ (MCQ)'}`,
      76,
      y + 24,
    );

    const optLine =
      item.type === 'mcq' && item.options && item.options.length > 0
        ? `Options: ${item.options.join('   |   ')}`
        : '';
    const answerText = `Answer: ${item.answer}${item.explanation ? ` — ${item.explanation}` : ''}`;

    const qH = drawAutoFitTextBlock(
      ctx,
      item.question,
      76,
      y + 32,
      cardW - 40,
      optLine ? Math.max(38, cardH * 0.34) : Math.max(46, cardH * 0.45),
      { startFontPx: 18, minFontPx: 12, weight: '600', color: '#F8FAFC', lineHeightRatio: 1.24 },
    );

    let nextY = y + 36 + qH;
    if (optLine) {
      const oH = drawAutoFitTextBlock(
        ctx,
        optLine,
        76,
        nextY,
        cardW - 40,
        Math.max(24, (y + cardH - nextY) * 0.48),
        { startFontPx: 13.5, minFontPx: 10.5, weight: '500', color: '#CBD5E1', lineHeightRatio: 1.2 },
      );
      nextY += oH + 4;
    }

    drawAutoFitTextBlock(
      ctx,
      answerText,
      76,
      nextY,
      cardW - 40,
      Math.max(24, y + cardH - nextY - 8),
      { startFontPx: 14.5, minFontPx: 10.5, weight: '600', color: '#A7F3D0', lineHeightRatio: 1.2 },
    );

    y += cardH + gap;
  });

  if (speakerImg) {
    drawCleanCharacter(ctx, speakerImg, 965, 220, 265, 430);
  }
}

export async function exportLessonAsMp4(
  lesson: LessonRecord,
  onProgress?: (label: string, percent: number) => void,
): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available in this browser.');
  }

  onProgress?.('Loading classroom & character artwork...', 4);

  const [classroomImg, logoImg, chikuImg, anayaImg, ajjiImg] = await Promise.all([
    loadImage(CHARACTER_ASSETS.classroom),
    loadImage(CHARACTER_ASSETS.logo),
    loadImage(CHARACTER_ASSETS.chiku.main),
    loadImage(CHARACTER_ASSETS.anaya.main),
    loadImage(CHARACTER_ASSETS.ajji.main),
  ]);

  const speakerImgMap: Record<SpeakerName, HTMLImageElement | null> = {
    Chiku: chikuImg,
    Anaya: anayaImg,
    Ajji: ajjiImg,
  };

  const gradeMeta = GRADE_BY_TYPE[lesson.grade_type];
  const slides: {
    imageBase64: string;
    audioBase64?: string;
    durationSeconds: number;
  }[] = [];

  // Title Card Slide (compact JPEG for ultra-reliable export)
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (classroomImg) {
    ctx.save();
    ctx.globalAlpha = 0.22;
    drawCoverImage(ctx, classroomImg);
    ctx.restore();
  }
  if (logoImg) {
    const logoH = 128;
    const logoW = (logoImg.width / logoImg.height) * logoH;
    ctx.drawImage(logoImg, 80, 56, logoW, logoH);
  }
  ctx.fillStyle = '#0B8A94';
  ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`${lesson.subject}  ·  ${gradeMeta.label}`, 72, 224);

  drawAutoFitTextBlock(
    ctx,
    lesson.title,
    72,
    240,
    700,
    152,
    {
      startFontPx: 48,
      minFontPx: 28,
      weight: '700',
      family: '"Bricolage Grotesque", system-ui, sans-serif',
      color: '#0F1D36',
      lineHeightRatio: 1.15,
    },
  );

  // Starting Classroom Board Preview: Definition + Examples right at video start
  const firstScene = lesson.scenes[0];
  if (firstScene) {
    const introBoard = buildClassroomBoardData(lesson, firstScene);
    ctx.fillStyle = '#163B34';
    drawRoundedRect(ctx, 72, 412, 690, 250, 14);
    ctx.fill();
    ctx.strokeStyle = '#9A6B3F';
    ctx.lineWidth = 4;
    drawRoundedRect(ctx, 72, 412, 690, 250, 14);
    ctx.stroke();

    ctx.fillStyle = '#7DE2EA';
    ctx.font = '700 12px "IBM Plex Mono", monospace';
    ctx.fillText('DEFINITION', 96, 444);
    const defH = drawAutoFitTextBlock(
      ctx,
      introBoard.definition,
      96,
      452,
      642,
      78,
      { startFontPx: 18, minFontPx: 12.5, weight: '500', color: '#F8FAFC', lineHeightRatio: 1.28 },
    );

    const exTop = Math.max(542, 466 + defH);
    ctx.fillStyle = '#A7F3D0';
    ctx.font = '700 12px "IBM Plex Mono", monospace';
    ctx.fillText('EXAMPLES', 96, exTop);
    drawAutoFitTextBlock(
      ctx,
      introBoard.examples.slice(0, 2).join('   •   ') || lesson.mascotIntro,
      96,
      exTop + 8,
      642,
      Math.max(40, 646 - (exTop + 8)),
      { startFontPx: 16, minFontPx: 12, weight: '500', color: '#F4FBF6', lineHeightRatio: 1.26 },
    );
  }

  const titleActors =
    lesson.selectedActors && lesson.selectedActors.length > 0
      ? lesson.selectedActors
      : Array.from(new Set(lesson.scenes.map((s) => s.speaker)));
  if (titleActors.includes('Chiku') && chikuImg) {
    drawCleanCharacter(ctx, chikuImg, 860, 230, 320, 410);
  }
  if (titleActors.includes('Anaya') && anayaImg) {
    const x = titleActors.length === 1 ? 880 : 770;
    drawCleanCharacter(ctx, anayaImg, x, 280, 210, 360);
  }
  if (titleActors.includes('Ajji') && ajjiImg) {
    const x = titleActors.length === 1 ? 890 : 1065;
    drawCleanCharacter(ctx, ajjiImg, x, 280, 200, 360);
  }

  slides.push({
    imageBase64: canvas.toDataURL('image/jpeg', 0.86),
    durationSeconds: 3.5,
  });

  // Render every scene with voiceover + immediately following Topic Check Slide (MCQ + Fill in the Blanks)
  const totalSteps = lesson.scenes.length + 1;
  let skipTtsForRest = isTtsRateLimited();
  for (let i = 0; i < lesson.scenes.length; i++) {
    const scene = lesson.scenes[i];
    const pct = 8 + Math.round((i / totalSteps) * 68);
    onProgress?.(
      skipTtsForRest
        ? `Rendering scene ${i + 1} of ${lesson.scenes.length} (timed slide)...`
        : `Generating voiceover for scene ${i + 1} of ${lesson.scenes.length}...`,
      pct,
    );

    const speakerImg =
      speakerImgMap[scene.speaker] ?? (await loadImage(getPortraitSrc(scene.speaker)));

    renderSceneCanvasFrame(
      ctx,
      classroomImg,
      speakerImg,
      chikuImg,
      anayaImg,
      ajjiImg,
      lesson,
      scene,
      i,
    );

    // Try Gemini TTS voiceover; if quota reached, stop calling API immediately and finish cleanly with timed slides
    let voiceAudio: string | undefined;
    let durationSec = Math.max(4, Math.min(20, (scene.durationSeconds || 25) * 0.4));
    if (!skipTtsForRest) {
      try {
        const voice = await fetchSceneVoiceover(scene.speaker, scene.dialogue);
        voiceAudio = voice.audioBase64;
        durationSec = Math.max(2, voice.durationSeconds);
      } catch (ttsErr) {
        if (ttsErr instanceof TtsRateLimitError) {
          skipTtsForRest = true;
        }
      }
    }

    slides.push({
      imageBase64: canvas.toDataURL('image/jpeg', 0.85),
      audioBase64: voiceAudio,
      durationSeconds: durationSec,
    });

    // Inline 2-3 quiz & fill-in-the-blank check slide immediately after each explaining topic/sub-topic
    const inlineChecks = getSceneChecks(lesson, scene);
    if (inlineChecks.length > 0 && slides.length < 28) {
      renderTopicCheckSlide(ctx, scene, inlineChecks, speakerImg);
      slides.push({
        imageBase64: canvas.toDataURL('image/jpeg', 0.85),
        durationSeconds: 5.5,
      });
    }
  }

  // Final active differentiated quiz summary slides
  const activeTiers: QuestionTier[] = lesson.includedQuestionLevels.filter(
    (tier) => (lesson.questions[tier]?.length ?? 0) > 0,
  );
  for (const tier of activeTiers) {
    if (slides.length >= 30) break;
    const meta = QUESTION_TIER_META[tier];
    const items = lesson.questions[tier];
    ctx.fillStyle = '#0F1D36';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.fillStyle = '#0B8A94';
    ctx.fillRect(0, 0, WIDTH, 6);
    ctx.font = '600 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(
      `Checkpoint Quiz  ·  ${meta.label} (${meta.gradeBand})`,
      72,
      86,
    );
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 38px "Bricolage Grotesque", system-ui, sans-serif';
    ctx.fillText(lesson.title, 72, 138);

    let qY = 186;
    const quizItems = items.slice(0, 3);
    const qCardGap = 18;
    const qCardH = Math.floor((HEIGHT - qY - 40 - qCardGap * Math.max(0, quizItems.length - 1)) / Math.max(1, quizItems.length));
    quizItems.forEach((q, qi) => {
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      drawRoundedRect(ctx, 72, qY, WIDTH - 144, qCardH, 12);
      ctx.fill();

      ctx.fillStyle = '#7DE2EA';
      ctx.font = '700 18px "IBM Plex Mono", monospace';
      ctx.fillText(`Q${qi + 1}.`, 92, qY + 34);

      const qH = drawAutoFitTextBlock(
        ctx,
        q.question,
        142,
        qY + 14,
        WIDTH - 234,
        Math.max(48, qCardH * 0.56),
        { startFontPx: 19, minFontPx: 12.5, weight: '600', color: '#F8FAFC', lineHeightRatio: 1.25 },
      );

      drawAutoFitTextBlock(
        ctx,
        `Answer: ${q.correctAnswer}`,
        142,
        qY + 24 + qH,
        WIDTH - 234,
        Math.max(26, qCardH - 34 - qH),
        { startFontPx: 16, minFontPx: 12, weight: '600', color: '#A7F3D0', lineHeightRatio: 1.2 },
      );
      qY += qCardH + qCardGap;
    });

    slides.push({
      imageBase64: canvas.toDataURL('image/jpeg', 0.85),
      durationSeconds: 4.5,
    });
  }

  onProgress?.('Encoding HD MP4 video with voiceover...', 84);

  const response = await fetch('/api/videos/export-mp4', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: lesson.title,
      slides,
    }),
  });

  if (!response.ok) {
    const rawText = await response.text().catch(() => '');
    let parsedErr = '';
    try {
      const json = JSON.parse(rawText);
      parsedErr = json?.error || '';
    } catch {
      parsedErr = rawText.slice(0, 140);
    }
    throw new Error(
      parsedErr || `MP4 export failed (HTTP ${response.status}). Please try again.`,
    );
  }

  const blob = await response.blob();
  await cacheMp4OnDevice(lesson.id, blob).catch(() => {});

  const slug =
    lesson.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'skillx-lesson';

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${slug}.mp4`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  onProgress?.('MP4 video downloaded!', 100);
}
