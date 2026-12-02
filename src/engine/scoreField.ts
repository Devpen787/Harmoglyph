import type { MusicalComposition } from './composition';

export const FIELD_WIDTH = 64;
export const FIELD_HEIGHT = 38;

export interface ScoreFieldNode {
  id: string;
  x: number;
  y: number;
  rx: number;
  ry: number;
  onset: number;
  duration: number;
  strength: number;
  voice: number;
}

/** Translate the same score the audio transport plays into bounded Gaussian sources. */
export function scoreFieldNodes(score: MusicalComposition, span: number): ScoreFieldNode[] {
  const voices = new Map(score.tracks.map((track, index) => [track.id, index]));
  const width = FIELD_WIDTH - 14;
  return score.notes.map((note) => ({
    id: note.id,
    x: 7 + width * (note.startBeat + note.durationBeats / 2) / Math.max(1, span),
    y: 4 + (FIELD_HEIGHT - 8) * (96 - Math.min(96, Math.max(36, note.midi))) / 60,
    rx: Math.min(7, 2.3 + width * note.durationBeats / Math.max(1, span) * .42),
    ry: 2.5 + Math.min(5, voices.get(note.trackId) ?? 0) * .38,
    onset: note.startBeat,
    duration: note.durationBeats,
    strength: .18 + .82 * Math.max(0, Math.min(1, note.velocity)),
    voice: voices.get(note.trackId) ?? 0,
  }));
}

export function fieldNoteWeight(node: ScoreFieldNode, beat: number): number {
  return node.strength * Math.max(0, Math.min(1, (beat - node.onset) / node.duration));
}

/** Add one source in its local three-sigma window. */
function addSource(field: Float64Array, node: ScoreFieldNode, weight: number): void {
  if (!weight) return;
  for (let y = Math.max(0, Math.ceil(node.y - 3 * node.ry)); y < Math.min(FIELD_HEIGHT, node.y + 3 * node.ry); y++) {
    const dy = ((y + .5 - node.y) / node.ry) ** 2;
    for (let x = Math.max(0, Math.ceil(node.x - 3 * node.rx)); x < Math.min(FIELD_WIDTH, node.x + 3 * node.rx); x++) {
      const dx = ((x + .5 - node.x) / node.rx) ** 2;
      field[y * FIELD_WIDTH + x] += weight * Math.exp(-.5 * (dx + dy));
    }
  }
}

export function calculateScoreField(nodes: ScoreFieldNode[], beat: number): Float64Array {
  const field = new Float64Array(FIELD_WIDTH * FIELD_HEIGHT);
  for (const node of nodes) addSource(field, node, fieldNoteWeight(node, beat));
  return field;
}

/** Keep completed notes in a prefix field; only voices currently drawing need per-frame evaluation. */
export function createScoreFieldEvaluator(notes: ScoreFieldNode[]) {
  const starts = [...notes].sort((a, b) => a.onset - b.onset);
  const ends = [...notes].sort((a, b) => (a.onset + a.duration) - (b.onset + b.duration));
  const completed = new Float64Array(FIELD_WIDTH * FIELD_HEIGHT);
  let cursor = 0, startCursor = 0, prior = -Infinity;
  const active = new Set<ScoreFieldNode>();
  return (beat: number) => {
    if (beat < prior) { completed.fill(0); active.clear(); cursor = startCursor = 0; }
    prior = beat;
    while (cursor < ends.length && ends[cursor].onset + ends[cursor].duration <= beat) {
      const note = ends[cursor++];
      addSource(completed, note, note.strength);
    }
    while (startCursor < starts.length && starts[startCursor].onset < beat) {
      const note = starts[startCursor++];
      if (note.onset + note.duration > beat) active.add(note);
    }
    const field = completed.slice();
    for (const note of active) {
      if (note.onset + note.duration <= beat) active.delete(note);
      else addSource(field, note, fieldNoteWeight(note, beat));
    }
    return field;
  };
}

export function nearestFieldNote(nodes: ScoreFieldNode[], beat: number, x: number, y: number): string | undefined {
  let distance = 3, id: string | undefined;
  for (const node of nodes) {
    if (node.onset >= beat) continue;
    const d = Math.hypot((node.x - x) / node.rx, (node.y - y) / node.ry);
    if (d < distance) { distance = d; id = node.id; }
  }
  return id;
}

/** Draw tangent marks perpendicular to the local gradient, i.e. along level curves. */
export function fieldFlow(field: Float64Array): string {
  let path = '';
  for (let y = 2; y < FIELD_HEIGHT - 2; y += 2) {
    for (let x = 2; x < FIELD_WIDTH - 2; x += 2) {
      const i = y * FIELD_WIDTH + x;
      if (field[i] < .12) continue;
      const dx = field[i + 1] - field[i - 1];
      const dy = field[i + FIELD_WIDTH] - field[i - FIELD_WIDTH];
      const norm = Math.hypot(dx, dy);
      if (norm < .01) continue;
      const length = Math.min(1.45, .75 + norm * 1.3);
      const px = dy / norm * length;
      const py = -dx / norm * length;
      path += `M${(x + .5 - px).toFixed(2)},${(y + .5 - py).toFixed(2)}L${(x + .5 + px).toFixed(2)},${(y + .5 + py).toFixed(2)}`;
    }
  }
  return path;
}
