export type SpeakerName = 'Chiku' | 'Anaya' | 'Ajji';
export type VisemeState = 0 | 1 | 2 | 3; // 0=closed, 1=small open, 2=wide open, 3=round O

export interface MouthAnchor {
  /** Natural width / height ratio of the calibrated portrait image */
  aspectRatio: number;
  /** Horizontal center normalized against the actual character image width (0..1) */
  cx: number;
  /** Vertical center normalized against the actual character image height (0..1) */
  cy: number;
  /** Width of the mouth rig normalized against image width */
  w: number;
  /** Height of the mouth rig normalized against image height */
  h: number;
  /** Backdrop color used to softly conceal the static printed mouth */
  maskColor: string;
  isVisor: boolean;
}

/**
 * Pixel-calibrated directly against:
 * - Chiku: Chiku_the_Friendly_Robot_Mascot_5cfffed6.png (1199x1312)
 * - Anaya: Cheerful_Schoolgirl_Waving_with_Backpack_fe9e2109.png (1254x1254)
 * - Ajji:  Smiling_Grandmother_in_a_Maroon_Sari_8f6171a5.png (1024x1536)
 */
export const MOUTH_ANCHORS: Record<SpeakerName, MouthAnchor> = {
  Chiku: {
    aspectRatio: 1199 / 1312,
    cx: 0.4979,
    cy: 0.423,
    w: 0.125,
    h: 0.068,
    maskColor: '#131C36',
    isVisor: true,
  },
  Anaya: {
    aspectRatio: 1,
    cx: 0.5163,
    cy: 0.2472,
    w: 0.088,
    h: 0.056,
    maskColor: '#FCC48E',
    isVisor: false,
  },
  Ajji: {
    aspectRatio: 1024 / 1536,
    cx: 0.5264,
    cy: 0.2314,
    w: 0.126,
    h: 0.066,
    maskColor: '#FEBB80',
    isVisor: false,
  },
};

/**
 * Renders the calibrated speaking mouth directly onto a Canvas 2D context
 * inside the drawn character bounding box (dx, dy, dw, dh).
 */
export function drawCanvasViseme(
  ctx: CanvasRenderingContext2D,
  speaker: SpeakerName,
  viseme: VisemeState,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  const anchor = MOUTH_ANCHORS[speaker];
  const mx = dx + anchor.cx * dw;
  const my = dy + anchor.cy * dh;
  const mw = anchor.w * dw;
  const mh = anchor.h * dh;

  ctx.save();

  if (anchor.isVisor) {
    // Conceal static orange visor smile seamlessly with navy visor background
    ctx.fillStyle = anchor.maskColor;
    ctx.beginPath();
    ctx.ellipse(mx, my, mw * 0.62, mh * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();

    // Draw glowing orange robot LED viseme shape
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (viseme === 0) {
      ctx.strokeStyle = '#FF7A00';
      ctx.lineWidth = Math.max(3, mw * 0.16);
      ctx.beginPath();
      ctx.arc(mx, my - mh * 0.22, mw * 0.34, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
    } else if (viseme === 1) {
      ctx.fillStyle = '#FF7A00';
      ctx.beginPath();
      ctx.moveTo(mx - mw * 0.34, my - mh * 0.08);
      ctx.quadraticCurveTo(mx, my + mh * 0.05, mx + mw * 0.34, my - mh * 0.08);
      ctx.quadraticCurveTo(mx, my + mh * 0.68, mx - mw * 0.34, my - mh * 0.08);
      ctx.fill();
      ctx.fillStyle = '#FFB347';
      ctx.beginPath();
      ctx.ellipse(mx, my + mh * 0.22, mw * 0.17, mh * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (viseme === 2) {
      ctx.fillStyle = '#FF7A00';
      ctx.beginPath();
      ctx.moveTo(mx - mw * 0.42, my - mh * 0.18);
      ctx.quadraticCurveTo(mx, my - mh * 0.04, mx + mw * 0.42, my - mh * 0.18);
      ctx.quadraticCurveTo(mx, my + mh * 0.92, mx - mw * 0.42, my - mh * 0.18);
      ctx.fill();
      ctx.fillStyle = '#FFB347';
      ctx.beginPath();
      ctx.ellipse(mx, my + mh * 0.24, mw * 0.22, mh * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#FF7A00';
      ctx.lineWidth = Math.max(3, mw * 0.13);
      ctx.fillStyle = '#101E33';
      ctx.beginPath();
      ctx.ellipse(mx, my + mh * 0.06, mw * 0.19, mh * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else {
    // Feather skin-tone mask cleanly over Anaya / Ajji static printed mouth
    const rx = mw * 0.68;
    const ry = mh * 0.72;
    const maskGrad = ctx.createRadialGradient(mx, my, rx * 0.3, mx, my, Math.max(rx, ry));
    maskGrad.addColorStop(0, anchor.maskColor);
    maskGrad.addColorStop(0.76, anchor.maskColor);
    maskGrad.addColorStop(1, `${anchor.maskColor}00`);
    ctx.fillStyle = maskGrad;
    ctx.beginPath();
    ctx.ellipse(mx, my, rx * 1.15, ry * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const outline = '#2A1812';
    const lineW = Math.max(1.5, mw * 0.055);

    if (viseme === 0) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = lineW * 1.1;
      ctx.beginPath();
      ctx.moveTo(mx - mw * 0.36, my - mh * 0.05);
      ctx.quadraticCurveTo(mx, my + mh * 0.36, mx + mw * 0.36, my - mh * 0.08);
      ctx.stroke();
    } else if (viseme === 1) {
      ctx.fillStyle = '#7A2322';
      ctx.strokeStyle = outline;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.moveTo(mx - mw * 0.36, my - mh * 0.08);
      ctx.quadraticCurveTo(mx, my + mh * 0.08, mx + mw * 0.36, my - mh * 0.08);
      ctx.quadraticCurveTo(mx, my + mh * 0.62, mx - mw * 0.36, my - mh * 0.08);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#E06865';
      ctx.beginPath();
      ctx.ellipse(mx, my + mh * 0.24, mw * 0.16, mh * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (viseme === 2) {
      ctx.fillStyle = '#6B1C1B';
      ctx.strokeStyle = outline;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.moveTo(mx - mw * 0.42, my - mh * 0.16);
      ctx.quadraticCurveTo(mx, my + mh * 0.04, mx + mw * 0.42, my - mh * 0.16);
      ctx.quadraticCurveTo(mx, my + mh * 0.95, mx - mw * 0.42, my - mh * 0.16);
      ctx.fill();
      ctx.stroke();

      // Upper teeth arc
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(mx - mw * 0.3, my - mh * 0.09);
      ctx.quadraticCurveTo(mx, my + mh * 0.03, mx + mw * 0.3, my - mh * 0.09);
      ctx.lineTo(mx + mw * 0.24, my + mh * 0.08);
      ctx.quadraticCurveTo(mx, my + mh * 0.15, mx - mw * 0.24, my + mh * 0.08);
      ctx.closePath();
      ctx.fill();

      // Warm coral tongue
      ctx.fillStyle = '#E26D6A';
      ctx.beginPath();
      ctx.ellipse(mx, my + mh * 0.4, mw * 0.2, mh * 0.17, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#6B1C1B';
      ctx.strokeStyle = outline;
      ctx.lineWidth = lineW;
      ctx.beginPath();
      ctx.ellipse(mx, my + mh * 0.12, mw * 0.2, mh * 0.36, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#E26D6A';
      ctx.beginPath();
      ctx.ellipse(mx, my + mh * 0.28, mw * 0.12, mh * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}
