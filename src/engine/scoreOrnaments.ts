import { sortedNotes, type MusicalComposition } from './composition';

export type OrnamentMode = 'curves' | 'dynamics' | 'structures';
export type OrnamentPoint = readonly [number, number];
export interface OrnamentMark {
  id: string;
  start: number;
  duration: number;
  voice: number;
  width: number;
  points: OrnamentPoint[];
}
export const ORNAMENT_WIDTH = 600;
export const ORNAMENT_HEIGHT = 360;
const TAU = 2 * Math.PI;
const STEPS = 88;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ratio = (midi: number, root: number) => Math.pow(2, Math.max(-60, Math.min(60, midi - (Number.isFinite(root) ? root : 60))) / 12);

/** All three renderers keep the score and its timestamps unchanged. */
export function scoreOrnaments(score: MusicalComposition, span: number, mode: OrnamentMode): OrnamentMark[] {
  const voiceIndex = new Map(score.tracks.map((track, i) => [track.id, i]));
  const stateByVoice = score.tracks.map((_, i) => ({ x: .16 + i * .025, y: .02, z: .01 }));
  const motifLanes = new Map<number, number>();
  const spanSafe = Math.max(1, span);
  const stride = score.notes.length > 2000 ? 4 : score.notes.length > 280 ? 2 : 1;
  return sortedNotes(score).map((note) => {
    const voice = voiceIndex.get(note.trackId) ?? 0;
    const interval = ratio(note.midi, score.referenceMidi);
    const points: OrnamentPoint[] = [];
    const base = 46 + 508 * (note.startBeat + .5 * note.durationBeats) / spanSafe;
    const energy = .45 + .55 * note.velocity;
    const pitchClass = ((note.midi % 12) + 12) % 12;
    const motif = motifLanes.get(pitchClass) ?? motifLanes.size;
    if (!motifLanes.has(pitchClass)) motifLanes.set(pitchClass, motif);

    for (let step = 0; step <= STEPS; step++) {
      const t = step / STEPS;
      const sample = step % stride === 0 || step === STEPS;
      if (mode === 'curves') {
        const angle = TAU * t;
        const y = 184 - (note.midi - 66) * 3.1 + 8 * (voice % 5);
        if (sample) points.push([
          base + Math.sin(angle * 2 + voice * .85) * (21 + 24 * Math.tanh(note.durationBeats / 2.4)) * energy,
          y + Math.sin(angle * (2 * interval) + Math.PI / 3) * (36 + 6 * (voice % 5)) * energy,
        ]);
      } else if (mode === 'dynamics') {
        // Fixed-step Aizawa system. Pitch nudges the linear term; no frame-time drift.
        const state = stateByVoice[voice];
        const { x, y, z } = state;
        const a = .95 + .18 * Math.tanh(Math.log2(interval));
        const dt = .019;
        state.x += dt * ((z - .7) * x - 3.5 * y);
        state.y += dt * (3.5 * x + (z - .7) * y);
        state.z += dt * (.6 + a * z - z ** 3 / 3 - (x*x + y*y) * (1 + .25 * z) + .1 * z * x ** 3);
        // Bound unusually dense or numerically divergent trajectories before projection.
        if (!(Math.max(Math.abs(state.x), Math.abs(state.y), Math.abs(state.z)) < 12)) {
          state.x = .16 + .025 * (voice % 6); state.y = .02; state.z = .01;
        }
        // Fixed projection so later notes never move earlier marks.
        if (sample) points.push([300 + 170 * Math.tanh((state.x - .49 * state.y) * 1.28) + (voice % 5) * 12,
          186 - 125 * Math.tanh((state.z + .41 * state.y - .35) * 1.15)]);
      } else {
        // Repeated pitch classes share an anchor rail; interleaved voices weave above and below.
        const from = 40 + (520 * note.startBeat) / spanSafe;
        const to = 40 + 520 * (note.startBeat + note.durationBeats) / spanSafe;
        const row = 71 + motif * 18;
        const arch = Math.sin(Math.PI * t) * (21 + 29 * energy);
        const crossing = voice % 2 === 0 ? 1 : -1;
        if (sample) points.push([lerp(from, to, t), row + crossing * arch + Math.sin(t * TAU) * 6 + (voice % 5) * 3]);
      }
    }
    return { id: note.id, start: note.startBeat, duration: note.durationBeats, voice,
      width: .75 + 1.5 * energy, points };
  });
}

export function ornamentPath(mark: OrnamentMark, beat: number): string {
  const progress = Math.min(1, (beat - mark.start) / mark.duration);
  if (progress <= 0) return '';
  const last = (mark.points.length - 1) * progress;
  const whole = Math.floor(last);
  const points = mark.points.slice(0, whole + 1);
  if (whole < last && whole + 1 < mark.points.length) {
    const a = mark.points[whole], b = mark.points[whole + 1];
    points.push([lerp(a[0], b[0], last - whole), lerp(a[1], b[1], last - whole)]);
  }
  return points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`).join('');
}
