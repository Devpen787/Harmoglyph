/**
 * Curves, Dynamics and Structures: three more math languages over the SAME score and beat.
 *
 * Every function is pure and deterministic: scene = f(score, beat). No DOM, Web Audio,
 * Math.random(), Date.now() or carried state, and none reads a note whose onset is at or after
 * `beat`. Frame rate, pause, seek and replay therefore cannot change a scene. None of them
 * touches the audio path: they read the score only, so the soundtrack is identical in every mode.
 * Points live in [-1, 1]^3 (x, y shown in 2D; z only for the 3D view).
 * The caller, not these functions, enforces the 24-beat editor limit.
 */
import { totalBeats, type CompositionNote, type MusicalComposition } from './composition.ts';

export interface SceneStroke {
  kind: string;
  points: Array<[number, number, number]>;
  color: string;
  width: number;
  alpha: number;
  dashed?: boolean;
  noteIds: string[];
}
export interface SceneDot { x: number; y: number; z: number; r: number; color: string; noteId: string | null }
export interface MathScene { language: 'curves' | 'dynamics' | 'structures'; beat: number; strokes: SceneStroke[]; dots: SceneDot[]; noteIds: string[] }

export const VOICE_COLORS = ['#f5a7ba', '#74e5dc', '#ffc77d'];
const voiceIndex = (score: MusicalComposition, note: CompositionNote) => Math.max(0, score.tracks.findIndex((t) => t.id === note.trackId));
const voiceColor = (score: MusicalComposition, note: CompositionNote) => VOICE_COLORS[voiceIndex(score, note) % VOICE_COLORS.length];
const started = (score: MusicalComposition, beat: number) =>
  [...score.notes].filter((n) => n.startBeat < beat).sort((a, b) => a.startBeat - b.startBeat || a.id.localeCompare(b.id));
const check = (beat: number) => { if (!Number.isFinite(beat) || beat < 0) throw new RangeError('Invalid beat.'); };
const register = (midi: number) => Math.min(1, Math.max(0, (midi - 36) / 60));

/* ───────────────────────────── Curves ───────────────────────────── */

/** Semitone steps 0–11 in 5-limit just intonation, for comparison only. Never used by the drawing. */
export const JUST_RATIOS = [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8];
/** Octave-reduced 12-tone equal-tempered ratio of `semitones` above the reference: 2^(k/12), k = semitones mod 12. */
export const equalTemperedRatio = (semitones: number) => Math.pow(2, (((semitones % 12) + 12) % 12) / 12);

export const CURVE_SAMPLES_PER_CYCLE = 64;
export const CURVE_CYCLES_PER_BEAT = 1;
/** A note draws at most this many cycles, so a long held note stays a bounded curve. */
export const CURVE_MAX_CYCLES = 4;
/** Dense scores use fewer samples per cycle. Fixed per score, so prefixes stay prefixes. */
export const curveSamplesPerCycle = (score: MusicalComposition) => (score.notes.length > 280 ? 20 : CURVE_SAMPLES_PER_CYCLE);

/**
 * Harmonic curve (Lissajous) of a note: x = A sin(2πu + φ), y = A sin(2π r u), where r is the
 * octave-reduced ratio of the note to the score's reference pitch. With 12-TET r is irrational for
 * every interval except the octave, so the curve never closes: a fifth is 2^(7/12) = 1.4983, not 3/2.
 * A = 0.2 + 0.5·register, φ = 2π·pitchClass/12.
 */
export function harmonicCurvePoint(score: MusicalComposition, note: CompositionNote, u: number, tuning: '12tet' | 'just' = '12tet'): [number, number] {
  const k = note.midi - score.referenceMidi;
  const r = tuning === '12tet' ? equalTemperedRatio(k) : JUST_RATIOS[((k % 12) + 12) % 12];
  const A = 0.2 + 0.5 * register(note.midi);
  const phi = (2 * Math.PI * (((note.midi % 12) + 12) % 12)) / 12;
  return [A * Math.sin(2 * Math.PI * u + phi), A * Math.sin(2 * Math.PI * r * u)];
}

/** Each sounding note draws its curve for u ∈ [0, cycles × elapsed sounding beats]; the curve is an accumulated prefix. */
export function curvesScene(score: MusicalComposition, beat: number): MathScene {
  check(beat);
  const strokes: SceneStroke[] = [];
  const dots: SceneDot[] = [];
  const ids: string[] = [];
  for (const note of started(score, beat)) {
    const elapsed = Math.min(beat - note.startBeat, note.durationBeats);
    if (!(elapsed > 0)) continue;
    ids.push(note.id);
    const spc = curveSamplesPerCycle(score);
    const cycles = Math.min(note.durationBeats * CURVE_CYCLES_PER_BEAT, CURVE_MAX_CYCLES) * (elapsed / note.durationBeats);
    const total = Math.floor(cycles * spc + 1e-9);
    const z = register(note.midi) * 1.2 - 0.6;
    const points: Array<[number, number, number]> = [];
    for (let i = 0; i <= total; i++) {
      const [x, y] = harmonicCurvePoint(score, note, i / spc);
      points.push([x, y, z]);
    }
    if (points.length >= 2) strokes.push({ kind: 'harmonic-curve', points, color: voiceColor(score, note), width: 1 + note.velocity * 1.4, alpha: 0.3 + 0.55 * note.velocity, noteIds: [note.id] });
    if (beat < note.startBeat + note.durationBeats) {
      const last = points[points.length - 1] ?? [0, 0, z];
      dots.push({ x: last[0], y: last[1], z: last[2], r: 4, color: '#fff3d6', noteId: note.id });
    }
  }
  return { language: 'curves', beat, strokes, dots, noteIds: ids };
}

/* ───────────────────────────── Dynamics ───────────────────────────── */

/**
 * Bounded score-driven Aizawa system.
 *   ẋ = (z − b)x − d y,  ẏ = d x + (z − b)y,  ż = c + a z − z³/3 − (x²+y²)(1 + e z) + f z x³
 *   a = .95, b = .7, c = .6, d = 3.5, e = .25, f = .1. State starts at (0.1, 0, 0).
 * Time τ = 2.5 per beat, integrated by fixed-step RK4 with h = 0.01 from beat 0 every call.
 * PERTURBATION: every sounding note adds a force  K · velocity · envelope · (target − p)  toward a point
 *   target = 1.2·(ρ cosθ, ρ sinθ, (midi − 66)/30), with ρ, θ from pitch class and register as in Graphical Calculus.
 *   envelope = smoothstep(0, .25 beat, since onset) · smoothstep(0, .25 beat, until end), so it is 0 outside the note.
 *   K = 0.35. The force is a bounded pull toward a point inside the attractor's region, never a push outward.
 * STABILITY: the unforced attractor stays inside |p| ≲ 1.8 and a soft norm clamp at |p| = 2 is applied after every step, so
 *   the trail is bounded for every score. Silence = the unperturbed Aizawa trajectory.
 * Not a different soundtrack: this reads the score only; scheduling and synthesis are unchanged.
 */
export const AIZAWA = { a: 0.95, b: 0.7, c: 0.6, d: 3.5, e: 0.25, f: 0.1 };
export const DYNAMICS_TAU_PER_BEAT = 2.5;
export const DYNAMICS_STEP = 0.01;
export const DYNAMICS_BOUND = 2;
const FORCE_K = 0.35;
const OUT_SCALE = 0.48;
const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

type Vec3 = [number, number, number];

function forceTargets(score: MusicalComposition) {
  return score.notes.map((n) => {
    const pc = ((n.midi % 12) + 12) % 12;
    const rho = 0.2 + 0.7 * register(n.midi);
    const th = (2 * Math.PI * pc) / 12 - Math.PI / 2 + 0.12 * voiceIndex(score, n);
    return { note: n, t: [1.2 * rho * Math.cos(th), 1.2 * rho * Math.sin(th), (n.midi - 66) / 30] as Vec3 };
  });
}

export function aizawaDerivative(p: Vec3): Vec3 {
  const [x, y, z] = p;
  const { a, b, c, d, e, f } = AIZAWA;
  return [(z - b) * x - d * y, d * x + (z - b) * y, c + a * z - (z * z * z) / 3 - (x * x + y * y) * (1 + e * z) + f * z * x * x * x];
}

interface Trajectory { end: number; points: Array<{ p: Vec3; b: number }> }
const trajectoryCache = new WeakMap<MusicalComposition, Trajectory>();
const MAX_TRAIL_POINTS = 9000;

/** Integrate from beat 0 to `end`. Each step only reads notes whose onset has passed, so any prefix is causal. */
function integrateDynamics(score: MusicalComposition, end: number): Trajectory {
  const targets = forceTargets(score).sort((a, b) => a.note.startBeat - b.note.startBeat);
  const stepBeats = DYNAMICS_STEP / DYNAMICS_TAU_PER_BEAT;
  const total = Math.floor(end / stepBeats + 1e-9);
  // Trail stride is fixed by the score span (not by `end`), so a shorter integration is an exact prefix of a longer one.
  const spanSteps = Math.floor(Math.max(totalBeats(score), 1) / stepBeats);
  const stride = 3 * Math.max(1, Math.ceil(spanSteps / 3 / MAX_TRAIL_POINTS));
  let p: Vec3 = [0.1, 0, 0];
  let next = 0;
  let active: typeof targets = [];
  const force = (q: Vec3, b: number): Vec3 => {
    const f: Vec3 = [0, 0, 0];
    for (const { note, t } of active) {
      if (!(b > note.startBeat)) continue;
      const env = smooth((b - note.startBeat) / 0.25) * smooth((note.startBeat + note.durationBeats - b) / 0.25);
      if (env <= 0) continue;
      const w = FORCE_K * note.velocity * env;
      f[0] += w * (t[0] - q[0]); f[1] += w * (t[1] - q[1]); f[2] += w * (t[2] - q[2]);
    }
    return f;
  };
  const deriv = (q: Vec3, b: number): Vec3 => { const a = aizawaDerivative(q), f = force(q, b); return [a[0] + f[0], a[1] + f[1], a[2] + f[2]]; };
  const h = DYNAMICS_STEP;
  const points: Array<{ p: Vec3; b: number }> = [{ p, b: 0 }];
  for (let i = 0; i < total; i++) {
    const b0 = i * stepBeats, bm = b0 + stepBeats / 2, b1 = b0 + stepBeats;
    // Active window: notes started before the end of this step and not yet ended at its start.
    while (next < targets.length && targets[next].note.startBeat < b1) active.push(targets[next++]);
    if (active.length > 8) active = active.filter(({ note }) => note.startBeat + note.durationBeats > b0);
    const k1 = deriv(p, b0);
    const k2 = deriv([p[0] + (h / 2) * k1[0], p[1] + (h / 2) * k1[1], p[2] + (h / 2) * k1[2]], bm);
    const k3 = deriv([p[0] + (h / 2) * k2[0], p[1] + (h / 2) * k2[1], p[2] + (h / 2) * k2[2]], bm);
    const k4 = deriv([p[0] + h * k3[0], p[1] + h * k3[1], p[2] + h * k3[2]], b1);
    let n: Vec3 = [0, 1, 2].map((k) => p[k] + (h / 6) * (k1[k] + 2 * k2[k] + 2 * k3[k] + k4[k])) as Vec3;
    const norm = Math.hypot(...n);
    if (!Number.isFinite(norm)) n = [0.1, 0, 0];
    else if (norm > DYNAMICS_BOUND) n = n.map((v) => (v * DYNAMICS_BOUND) / norm) as Vec3;
    p = n;
    if ((i + 1) % stride === 0) points.push({ p, b: b1 });
  }
  return { end, points };
}

export function dynamicsScene(score: MusicalComposition, beat: number): MathScene {
  check(beat);
  const want = Math.max(beat, totalBeats(score));
  let traj = trajectoryCache.get(score);
  if (!traj || traj.end < want) { traj = integrateDynamics(score, want); trajectoryCache.set(score, traj); }
  // Prefix: every stored state at or before `beat`. Storage stride is fixed by the score span, so this is end-independent.
  const trail: Array<{ p: Vec3; b: number }> = [];
  for (const t of traj.points) { if (t.b <= beat + 1e-9) trail.push(t); else break; }
  const project = (q: Vec3): Vec3 => [q[0] * OUT_SCALE, q[2] * OUT_SCALE - 0.3, q[1] * OUT_SCALE]; // x, height, depth
  const CHUNK = 24;
  const strokes: SceneStroke[] = [];
  const sorted = started(score, beat);
  let ownerIndex = -1;
  // Density from the declared full-song length only (fixed per piece, never from notes or `beat`), so lines keep
  // their weight while they accumulate and future notes cannot change them. Short scores keep full weight.
  const declared = score.format === 'full-song' ? score.lengthBeats ?? 0 : 0;
  const density = declared > 48 ? Math.sqrt(48 / declared) : 1;
  for (let s = 0; s < trail.length - 1; s += CHUNK) {
    const part = trail.slice(s, s + CHUNK + 1);
    const mid = part[Math.floor(part.length / 2)].b;
    while (ownerIndex + 1 < sorted.length && sorted[ownerIndex + 1].startBeat <= mid) ownerIndex++;
    const owner = ownerIndex >= 0 ? sorted[ownerIndex] : undefined;
    strokes.push({ kind: 'aizawa', points: part.map((t) => project(t.p)), color: owner ? voiceColor(score, owner) : '#ffc77d', width: 0.6 + 1.0 * density, alpha: (0.35 + 0.6 * (s / Math.max(1, trail.length))) * (0.3 + 0.7 * density), noteIds: owner ? [owner.id] : [] });
  }
  const head = project(trail[trail.length - 1]?.p ?? [0.1, 0, 0]);
  return { language: 'dynamics', beat, strokes: strokes.filter((st) => st.points.length >= 2), dots: [{ x: head[0], y: head[1], z: head[2], r: 5, color: '#fff3d6', noteId: null }], noteIds: sorted.map((n) => n.id) };
}

/* ───────────────────────────── Structures ───────────────────────────── */

/** 8φ beats per turn: incommensurate with any meter, so regularly spaced onsets never alias onto a few spokes. */
export const STRUCTURE_BEATS_PER_TURN = 8 * (1 + Math.sqrt(5)) / 2;
export interface MotifLink { fromId: string; toId: string; track: string; interval: number; exact: boolean }

/**
 * Recurrence on one voice: a cell is two consecutive notes. Two cells recur when they have the same pitch interval.
 * `exact` = same pitches; otherwise a transposition. A cell exists at `beat` once its second note has started.
 * Each cell links back to its most recent earlier match that does not share a note with it, searching at most 64 cells back.
 */
export function motifLinks(score: MusicalComposition, beat: number): MotifLink[] {
  const links: MotifLink[] = [];
  for (const track of score.tracks) {
    const notes = started(score, beat).filter((n) => n.trackId === track.id);
    for (let j = 1; j < notes.length; j++) {
      const interval = notes[j].midi - notes[j - 1].midi;
      for (let i = j - 2; i >= Math.max(1, j - 64); i--) {
        if (notes[i].midi - notes[i - 1].midi === interval) {
          links.push({ fromId: notes[i - 1].id, toId: notes[j - 1].id, track: track.id, interval, exact: notes[i - 1].midi === notes[j - 1].midi });
          break;
        }
      }
    }
  }
  return links;
}

/** Height rises with onset on a fixed log scale (constant, not score-dependent) so long songs form a helix instead of a stacked column. */
const STRUCTURE_LOG_SPAN = Math.log1p(1536 / 4);
/** Node position: angle advances STRUCTURE_BEATS_PER_TURN beats per turn (fixed, not score-length dependent), radius = register. */
export function structureNode(note: CompositionNote): [number, number, number] {
  const th = (2 * Math.PI * note.startBeat) / STRUCTURE_BEATS_PER_TURN - Math.PI / 2;
  const rho = Math.min(0.9, 0.2 + 0.7 * register(note.midi));
  return [rho * Math.cos(th), rho * Math.sin(th), 1.2 * Math.min(1, Math.log1p(note.startBeat / 4) / STRUCTURE_LOG_SPAN) - 0.6];
}

export function structuresScene(score: MusicalComposition, beat: number): MathScene {
  check(beat);
  const strokes: SceneStroke[] = [];
  const dots: SceneDot[] = [];
  const sorted = started(score, beat);
  const byId = new Map(sorted.map((n) => [n.id, n]));
  for (const track of score.tracks) {
    const notes = sorted.filter((n) => n.trackId === track.id);
    for (let i = 1; i < notes.length; i++) {
      strokes.push({ kind: 'thread', points: [structureNode(notes[i - 1]), structureNode(notes[i])], color: voiceColor(score, notes[i]), width: 1.2 + notes[i].velocity, alpha: 0.5, noteIds: [notes[i - 1].id, notes[i].id] });
    }
  }
  for (const link of motifLinks(score, beat)) {
    const a = structureNode(byId.get(link.fromId)!), b = structureNode(byId.get(link.toId)!);
    const pts: Array<[number, number, number]> = [];
    for (let s = 0; s <= 20; s++) {
      const t = s / 20, m = 1 - t;
      pts.push([m * m * a[0] + 2 * m * t * ((a[0] + b[0]) * 0.2) + t * t * b[0], m * m * a[1] + 2 * m * t * ((a[1] + b[1]) * 0.2) + t * t * b[1], m * m * a[2] + 2 * m * t * ((a[2] + b[2]) / 2 + 0.25) + t * t * b[2]]);
    }
    strokes.push({ kind: link.exact ? 'recurrence' : 'transposed', points: pts, color: link.exact ? '#fff3d6' : '#a99bff', width: 1.4, alpha: 0.75, dashed: !link.exact, noteIds: [link.fromId, link.toId] });
  }
  for (const n of sorted) {
    const [x, y, z] = structureNode(n);
    dots.push({ x, y, z, r: 3 + n.velocity * 3, color: voiceColor(score, n), noteId: n.id });
  }
  return { language: 'structures', beat, strokes, dots, noteIds: sorted.map((n) => n.id) };
}

export function mathScene(language: MathScene['language'], score: MusicalComposition, beat: number): MathScene {
  return language === 'curves' ? curvesScene(score, beat) : language === 'dynamics' ? dynamicsScene(score, beat) : structuresScene(score, beat);
}

/** Self-contained SVG of a scene for export (same points as the canvas, y flipped). */
export function sceneSvg(language: MathScene['language'], score: MusicalComposition, beat: number, window: { x: [number, number]; y: [number, number] }, circle = false): string {
  const sc = mathScene(language, score, beat);
  const spanX = window.x[1] - window.x[0], spanY = window.y[1] - window.y[0];
  const f = (n: number) => n.toFixed(4);
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(window.x[0])} ${f(-window.y[1])} ${f(spanX)} ${f(spanY)}" data-language="${language}" data-beat="${beat}" width="1200" height="${Math.round((1200 * spanY) / spanX)}">`];
  if (circle) parts.push('<defs><clipPath id="frame"><circle r="1"/></clipPath></defs>');
  parts.push(`<rect x="${f(window.x[0])}" y="${f(-window.y[1])}" width="${f(spanX)}" height="${f(spanY)}" fill="#100e0d"/>`);
  parts.push(`<g${circle ? ' clip-path="url(#frame)"' : ''} fill="none" stroke-linecap="round" stroke-linejoin="round">`);
  for (const s of sc.strokes) {
    parts.push(`<polyline points="${s.points.map((p) => `${f(p[0])},${f(-p[1])}`).join(' ')}" stroke="${s.color}" stroke-opacity="${s.alpha.toFixed(2)}" stroke-width="${(s.width * 0.004).toFixed(4)}"${s.dashed ? ' stroke-dasharray=".02 .016"' : ''}/>`);
  }
  for (const d of sc.dots) parts.push(`<circle cx="${f(d.x)}" cy="${f(-d.y)}" r="${(d.r * 0.0035).toFixed(4)}" fill="${d.color}" stroke="none"/>`);
  parts.push('</g></svg>');
  return parts.join('');
}
