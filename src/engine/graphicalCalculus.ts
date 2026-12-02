/**
 * Graphical Calculus: a deterministic scalar field F(x, y, beat) grown by the score.
 *
 * Pure. No DOM, React, Web Audio, Date.now(), Math.random() or carried state.
 * The picture is a function of (score, beat, frame) only, so frame rate, pause,
 * seek and replay cannot change what is drawn for a given beat.
 *
 *   F(x, y, b) = Σ_{notes with start < b}  velocity · e · G(x, y; centre, σ)
 *   e          = min(b − start, duration)              elapsed SOUNDING beats (0 in rests)
 *   G          = exp(−|p − centre|² / 2σ²)
 *   centre     = ρ · (cos θ, sin θ)
 *   θ          = 2π · pitchClass / 12 − π/2 + 0.12 · voiceIndex
 *   ρ          = 0.2 + 0.7 · (midi − 36) / 60          register → radius, always ≤ 0.9
 *   σ          = 0.22 + 0.03 · voiceIndex
 *   height     = tanh(F / fieldScale(score))            fixed saturation, in [0, 1)
 *
 * Properties by construction: F is zero in silence, never decreases with b
 * (accumulated artwork), is constant after the last note ends, and never reads a
 * note that starts at or after b. The 2D colour map, the contour level sets, the
 * flow lines and the 3D height surface are all computed from this one F.
 *
 * Elapsed time is counted in BEATS, so the same score drawn at two tempos gives the
 * same picture; BPM only changes how fast the audio clock reaches each beat.
 * FIELD_SCALE = 4: 1.5 saturated the full Leap Dialogue (peak height 0.997, no contrast).
 * Designed (aesthetic, not score data): ρ and σ scales, voice angle offset,
 * FIELD_SCALE, contour levels, palette, flow seeds and step.
 *
 * Domain: x, y live on one fixed plane. Frames only choose a window onto it:
 * square [-1,1]², portrait y ∈ ±4/3, landscape x ∈ ±4/3, circle = the square clipped to |p| ≤ 1.
 * This engine does not enforce the 24-beat editor limit; the caller does.
 */
import { totalBeats, type CompositionNote, type MusicalComposition } from './composition.ts';

export const CALCULUS_GRID = 48;
export const FIELD_SCALE = 4;
/**
 * Saturation scale for a score: FIELD_SCALE × max(1, span/24)^0.5. It depends on the declared span only, so it is
 * fixed for the whole playback, unchanged by seeking, and unchanged by editing a future note that keeps the span.
 * Long imported songs therefore keep contrast instead of saturating to white.
 */
export function fieldScale(score: MusicalComposition): number {
  return FIELD_SCALE * Math.sqrt(Math.max(1, totalBeats(score) / 24));
}
export const CONTOUR_LEVELS = [0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84];

export type CalculusFrameId = 'square' | 'portrait' | 'landscape' | 'circle';
export type FlowMode = 'gradient' | 'rotated' | 'off';

export const CALCULUS_FRAMES: Record<CalculusFrameId, { id: CalculusFrameId; label: string }> = {
  square: { id: 'square', label: 'Square' },
  portrait: { id: 'portrait', label: 'Portrait' },
  landscape: { id: 'landscape', label: 'Landscape' },
  circle: { id: 'circle', label: 'Circle' },
};

export type MathLanguageStatus = 'implemented' | 'pending';
export const MATH_LANGUAGES: Array<{ id: 'curves' | 'calculus' | 'dynamics' | 'structures'; label: string; status: MathLanguageStatus; note: string }> = [
  { id: 'curves', label: 'Curves', status: 'implemented', note: 'Each note draws a Lissajous curve whose frequency ratio is the actual 12-tone equal-tempered ratio to the reference pitch (a fifth is 1.4983, not 3/2).' },
  { id: 'calculus', label: 'Graphical Calculus', status: 'implemented', note: 'Scalar field, gradient colour map, level sets, flow and 3D surface.' },
  { id: 'dynamics', label: 'Dynamics', status: 'implemented', note: 'A bounded Aizawa attractor pulled toward each sounding note. The sound is unchanged.' },
  { id: 'structures', label: 'Structures', status: 'implemented', note: 'Notes spiral outward in time; repeated intervals are linked, transpositions dashed.' },
];

const CELL = 1e-9;

export function frameWindow(frame: CalculusFrameId): { x: [number, number]; y: [number, number] } {
  const long = 4 / 3;
  if (frame === 'portrait') return { x: [-1, 1], y: [-long, long] };
  if (frame === 'landscape') return { x: [-long, long], y: [-1, 1] };
  return { x: [-1, 1], y: [-1, 1] };
}

export function insideFrame(frame: CalculusFrameId, x: number, y: number): boolean {
  const w = frameWindow(frame);
  if (x < w.x[0] || x > w.x[1] || y < w.y[0] || y > w.y[1]) return false;
  return frame !== 'circle' || Math.hypot(x, y) <= 1;
}

const trackIndexOf = (score: MusicalComposition, note: CompositionNote) => Math.max(0, score.tracks.findIndex((t) => t.id === note.trackId));
const sigmaOf = (track: number) => 0.22 + 0.03 * track;

export function noteCentre(score: MusicalComposition, note: CompositionNote): [number, number] {
  const pc = ((note.midi % 12) + 12) % 12;
  const rho = Math.min(0.9, Math.max(0.2, 0.2 + (0.7 * (note.midi - 36)) / 60));
  const theta = (2 * Math.PI * pc) / 12 - Math.PI / 2 + 0.12 * trackIndexOf(score, note);
  return [rho * Math.cos(theta), rho * Math.sin(theta)];
}

/**
 * Notes that have sounded for a positive time at `beat`. Notes with the same centre and σ (same pitch, same voice)
 * are summed into one term first, so cost scales with distinct (pitch, voice) pairs, not with note count.
 */
function activeTerms(score: MusicalComposition, beat: number) {
  const byCentre = new Map<string, { cx: number; cy: number; inv2s2: number; invS2: number; weight: number }>();
  const ids: string[] = [];
  for (const note of score.notes) {
    const elapsed = Math.min(beat - note.startBeat, note.durationBeats);
    if (!(elapsed > 0)) continue;
    ids.push(note.id);
    const track = trackIndexOf(score, note);
    const key = note.midi + ':' + track;
    const term = byCentre.get(key);
    if (term) { term.weight += note.velocity * elapsed; continue; }
    const [cx, cy] = noteCentre(score, note);
    const sigma = sigmaOf(track);
    byCentre.set(key, { cx, cy, inv2s2: 1 / (2 * sigma * sigma), invS2: 1 / (sigma * sigma), weight: note.velocity * elapsed });
  }
  return { terms: [...byCentre.values()], ids };
}

export function sampleField(score: MusicalComposition, beat: number, x: number, y: number): number {
  let sum = 0;
  for (const t of activeTerms(score, beat).terms) {
    const dx = x - t.cx, dy = y - t.cy;
    sum += t.weight * Math.exp(-(dx * dx + dy * dy) * t.inv2s2);
  }
  return sum;
}

/** Analytic ∇F. */
export function fieldGradient(score: MusicalComposition, beat: number, x: number, y: number): [number, number] {
  let gx = 0, gy = 0;
  for (const t of activeTerms(score, beat).terms) {
    const dx = x - t.cx, dy = y - t.cy;
    const g = t.weight * Math.exp(-(dx * dx + dy * dy) * t.inv2s2) * -t.invS2;
    gx += g * dx;
    gy += g * dy;
  }
  return [gx, gy];
}

export interface CalculusField {
  score: MusicalComposition;
  beat: number;
  frame: CalculusFrameId;
  nx: number;
  ny: number;
  x0: number;
  y0: number;
  stepX: number;
  stepY: number;
  /** Row-major, row 0 at the lowest y. */
  values: Float64Array;
  /** tanh(F / FIELD_SCALE), fixed saturation. */
  height: Float64Array;
  /** Notes that have sounded for a positive time. */
  noteIds: string[];
}

export function calculusFieldAt(score: MusicalComposition, beat: number, frame: CalculusFrameId = 'square'): CalculusField {
  if (!Number.isFinite(beat) || beat < 0) throw new RangeError('Invalid beat.');
  const w = frameWindow(frame);
  const nx = CALCULUS_GRID;
  const ny = Math.round((CALCULUS_GRID * (w.y[1] - w.y[0])) / (w.x[1] - w.x[0]));
  const stepX = (w.x[1] - w.x[0]) / (nx - 1);
  const stepY = (w.y[1] - w.y[0]) / (ny - 1);
  const { terms, ids } = activeTerms(score, beat);
  const scale = fieldScale(score);
  const values = new Float64Array(nx * ny);
  const height = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const y = w.y[0] + j * stepY;
    for (let i = 0; i < nx; i++) {
      const x = w.x[0] + i * stepX;
      let sum = 0;
      for (const t of terms) {
        const dx = x - t.cx, dy = y - t.cy;
        sum += t.weight * Math.exp(-(dx * dx + dy * dy) * t.inv2s2);
      }
      values[j * nx + i] = sum;
      height[j * nx + i] = Math.tanh(sum / scale);
    }
  }
  return { score, beat, frame, nx, ny, x0: w.x[0], y0: w.y[0], stepX, stepY, values, height, noteIds: ids };
}

export interface CalculusSurface { size: number; values: Float64Array; height: Float64Array; beat: number }
/** The 3D surface is the square-window field itself: z = height. */
export function calculusSurface(score: MusicalComposition, beat: number): CalculusSurface {
  const f = calculusFieldAt(score, beat, 'square');
  return { size: CALCULUS_GRID, values: f.values, height: f.height, beat };
}

export interface Polyline { level?: number; points: Array<[number, number]> }

/** Marching squares on the height grid; each segment is a 2-point polyline. */
export function calculusContours(field: CalculusField): Polyline[] {
  const out: Polyline[] = [];
  const { nx, ny, height: h } = field;
  const px = (i: number) => field.x0 + i * field.stepX;
  const py = (j: number) => field.y0 + j * field.stepY;
  for (const level of CONTOUR_LEVELS) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const v = [h[j * nx + i], h[j * nx + i + 1], h[(j + 1) * nx + i + 1], h[(j + 1) * nx + i]];
        const corners: Array<[number, number]> = [[px(i), py(j)], [px(i + 1), py(j)], [px(i + 1), py(j + 1)], [px(i), py(j + 1)]];
        const hits: Array<[number, number]> = [];
        for (let e = 0; e < 4; e++) {
          const a = v[e], b = v[(e + 1) % 4];
          if ((a < level) !== (b < level)) {
            const t = (level - a) / (b - a);
            const pa = corners[e], pb = corners[(e + 1) % 4];
            hits.push([pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t]);
          }
        }
        if (hits.length === 2) out.push({ level, points: [hits[0], hits[1]] });
        else if (hits.length === 4) {
          out.push({ level, points: [hits[0], hits[1]] }, { level, points: [hits[2], hits[3]] });
        }
      }
    }
  }
  return out;
}

const FLOW_SEEDS = 9;
const FLOW_STEPS = 36;
const FLOW_STEP = 0.028;
const FLOW_MIN_GRAD = 1e-3;

/** Streamlines of ∇F ('gradient') or of its 90° rotation ('rotated', along level sets). */
export function calculusFlowLines(field: CalculusField, mode: FlowMode): Polyline[] {
  if (mode === 'off') return [];
  const w = frameWindow(field.frame);
  const lines: Polyline[] = [];
  const dir = (x: number, y: number): [number, number] | null => {
    const [gx, gy] = fieldGradient(field.score, field.beat, x, y);
    const m = Math.hypot(gx, gy);
    if (m < FLOW_MIN_GRAD) return null;
    return mode === 'gradient' ? [gx / m, gy / m] : [-gy / m, gx / m];
  };
  for (let a = 0; a < FLOW_SEEDS; a++) {
    for (let b = 0; b < FLOW_SEEDS; b++) {
      let x = w.x[0] + ((a + 0.5) / FLOW_SEEDS) * (w.x[1] - w.x[0]);
      let y = w.y[0] + ((b + 0.5) / FLOW_SEEDS) * (w.y[1] - w.y[0]);
      if (!insideFrame(field.frame, x, y)) continue;
      const points: Array<[number, number]> = [[x, y]];
      for (let s = 0; s < FLOW_STEPS; s++) {
        const d = dir(x, y);
        if (!d) break;
        const nxp = x + d[0] * FLOW_STEP, nyp = y + d[1] * FLOW_STEP;
        if (!insideFrame(field.frame, nxp, nyp)) break;
        x = nxp; y = nyp;
        points.push([x, y]);
      }
      if (points.length >= 2) lines.push({ points });
    }
  }
  return lines;
}

const STOPS: Array<[number, [number, number, number]]> = [
  [0, [20, 17, 15]], [0.3, [75, 47, 110]], [0.6, [224, 122, 143]], [0.85, [245, 194, 122]], [1, [255, 243, 214]],
];
/** Gradient colour map for height ∈ [0, 1]. */
export function heightColor(h: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, h));
  for (let i = 1; i < STOPS.length; i++) {
    if (t <= STOPS[i][0] + CELL) {
      const [t0, c0] = STOPS[i - 1], [t1, c1] = STOPS[i];
      const u = (t - t0) / (t1 - t0);
      return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * u)) as [number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

const hex = (c: [number, number, number]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');

/** Complete, self-contained SVG of the artwork at `beat` (also used for export). */
export function calculusSvg(score: MusicalComposition, beat: number, opts: { frame: CalculusFrameId; flow?: FlowMode; contours?: boolean }): string {
  const frame = opts.frame;
  const field = calculusFieldAt(score, beat, frame);
  const w = frameWindow(frame);
  const spanX = w.x[1] - w.x[0], spanY = w.y[1] - w.y[0];
  const f = (n: number) => n.toFixed(4);
  const Y = (y: number) => -y; // SVG y points down
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(w.x[0])} ${f(-w.y[1])} ${f(spanX)} ${f(spanY)}" data-frame="${frame}" data-beat="${beat}" width="1200" height="${Math.round((1200 * spanY) / spanX)}">`);
  if (frame === 'circle') parts.push('<defs><clipPath id="frame"><circle r="1"/></clipPath></defs>');
  parts.push(`<rect x="${f(w.x[0])}" y="${f(-w.y[1])}" width="${f(spanX)}" height="${f(spanY)}" fill="#100e0d"/>`);
  parts.push(`<g${frame === 'circle' ? ' clip-path="url(#frame)"' : ''}>`);
  for (let j = 0; j < field.ny; j++) {
    for (let i = 0; i < field.nx; i++) {
      const hgt = field.height[j * field.nx + i];
      if (hgt <= 0) continue;
      const x = field.x0 + i * field.stepX - field.stepX / 2, y = field.y0 + j * field.stepY - field.stepY / 2;
      parts.push(`<rect x="${f(x)}" y="${f(Y(y + field.stepY))}" width="${f(field.stepX + 0.002)}" height="${f(field.stepY + 0.002)}" fill="${hex(heightColor(hgt))}"/>`);
    }
  }
  if (opts.contours !== false) {
    const d = calculusContours(field).map((c) => `M${f(c.points[0][0])} ${f(Y(c.points[0][1]))}L${f(c.points[1][0])} ${f(Y(c.points[1][1]))}`).join('');
    if (d) parts.push(`<path d="${d}" fill="none" stroke="#fff3d6" stroke-opacity=".5" stroke-width=".005" stroke-linecap="round"/>`);
  }
  for (const line of calculusFlowLines(field, opts.flow ?? 'gradient')) {
    parts.push(`<polyline points="${line.points.map(([x, y]) => `${f(x)},${f(Y(y))}`).join(' ')}" fill="none" stroke="#74e5dc" stroke-opacity=".55" stroke-width=".006" stroke-linecap="round"/>`);
  }
  parts.push('</g>');
  if (frame === 'circle') parts.push('<circle r="1" fill="none" stroke="#fff3d6" stroke-opacity=".35" stroke-width=".006"/>');
  parts.push('</svg>');
  return parts.join('');
}

/**
 * The sounded note whose own term contributes most at (x, y): used to map a click on the 2D map or 3D surface to a score note.
 * Ties (the same pitch and voice repeated) go to the most recent onset, so a click on a long song lands near the playhead.
 */
export function dominantNoteAt(score: MusicalComposition, beat: number, x: number, y: number): string | null {
  let best: string | null = null, bestValue = 1e-6, bestStart = -Infinity;
  for (const note of score.notes) {
    const elapsed = Math.min(beat - note.startBeat, note.durationBeats);
    if (!(elapsed > 0)) continue;
    const [cx, cy] = noteCentre(score, note);
    const sigma = sigmaOf(trackIndexOf(score, note));
    const v = note.velocity * elapsed * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * sigma * sigma));
    if (v > bestValue * (1 + 1e-9) || (v >= bestValue * (1 - 1e-9) && note.startBeat > bestStart)) { bestValue = v; best = note.id; bestStart = note.startBeat; }
  }
  return best;
}
