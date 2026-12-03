import { totalBeats, validateComposition, type MusicalComposition } from './composition.ts';

export const STUDIO_ORIGINAL_KIND = 'harmoglyph-studio-original';
export const STUDIO_ORIGINAL_VERSION = 1;
export const STUDIO_RENDERER_VERSION = 'harmoglyph-studio-1';
export const MAX_ORIGINAL_JSON_CHARS = 8_000_000;

const choices = {
  mode: ['filament', 'field', 'curves', 'dynamics', 'structures'],
  fieldStyle: ['gradient', 'contours', 'flow', 'flow-along'],
  frame: ['square', 'portrait', 'landscape', 'round'],
  palette: ['ember', 'glacier', 'orchid', 'mono'],
  material: ['ink', 'light', 'metal'],
  view: ['artwork', 'sculpture', 'field-relief'],
  layout: ['continuous', 'phrases'],
  /** Which implementation of a math family: 'studio' (time × pitch, Unified Studio) or 'wheel' (pitch-class wheel, Kiro W3). */
  variant: ['studio', 'wheel'],
} as const;

export type StudioOriginalArtwork = { [K in keyof typeof choices]: (typeof choices)[K][number] };
export type StudioVector = [number, number, number];
export interface StudioCamera {
  position: StudioVector;
  target: StudioVector;
  up: StudioVector;
  fov: number;
}
export interface StudioSourceLink {
  regionId: string;
  noteIds: string[];
  fromBeat: number;
  toBeat: number;
  mapping: string;
}
export interface StudioOriginal {
  kind: typeof STUDIO_ORIGINAL_KIND;
  version: typeof STUDIO_ORIGINAL_VERSION;
  rendererVersion: typeof STUDIO_RENDERER_VERSION;
  score: MusicalComposition;
  artwork: StudioOriginalArtwork;
  camera: StudioCamera | null;
  seed: number | null;
  sourceLinks: StudioSourceLink[];
}
export type StudioOriginalOptions = Partial<Pick<StudioOriginal,'camera'|'seed'|'sourceLinks'>>;

export const DEFAULT_STUDIO_ORIGINAL_ARTWORK: StudioOriginalArtwork = Object.freeze({
  mode: 'filament', fieldStyle: 'gradient', frame: 'landscape', palette: 'ember',
  material: 'light', view: 'artwork', layout: 'continuous', variant: 'studio',
});

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function normalizeScore(value: unknown): MusicalComposition {
  if (!isRecord(value)) throw new Error('The file does not contain a score.');
  const { id, title, bpm, beatsPerBar, tuning, referenceMidi, tracks, notes, format, tempoMap, lengthBeats } = value;
  if (!text(id, 256) || !text(title, 256) || !finite(bpm) || !finite(beatsPerBar) || tuning !== '12tet' ||
      !finite(referenceMidi) || !Number.isInteger(referenceMidi) || referenceMidi < 36 || referenceMidi > 96 ||
      !Array.isArray(tracks) || tracks.length > 128 || !Array.isArray(notes) || notes.length > 50000) {
    throw new Error('Invalid score metadata, instrument list, or note count.');
  }
  const normalizedTracks = tracks.map((track) => {
    if (!isRecord(track) || !text(track.id, 256) || !text(track.label, 256) || !text(track.voice, 128)) throw new Error('Invalid instrument in score.');
    return { id: track.id, label: track.label, voice: track.voice as MusicalComposition['tracks'][number]['voice'] };
  });
  const normalizedNotes = notes.map((note) => {
    if (!isRecord(note) || !text(note.id, 256) || !text(note.trackId, 256) ||
        !finite(note.midi) || !finite(note.startBeat) || !finite(note.durationBeats) || !finite(note.velocity)) throw new Error('Invalid note in score.');
    return { id: note.id, trackId: note.trackId, midi: note.midi, startBeat: note.startBeat, durationBeats: note.durationBeats, velocity: note.velocity };
  });
  if (lengthBeats !== undefined && (!finite(lengthBeats) || lengthBeats <= 0)) throw new Error('Invalid declared score length.');
  if (format !== undefined && format !== 'full-song') throw new Error('Unsupported score format.');
  let tempo: Array<{beat:number;bpm:number}> | undefined;
  if (tempoMap !== undefined) {
    if (!Array.isArray(tempoMap) || tempoMap.length > 2048) throw new Error('Invalid tempo map.');
    tempo = tempoMap.map((point) => {
      if (!isRecord(point) || !finite(point.beat) || !finite(point.bpm) || point.beat < 0 || point.bpm < 10 || point.bpm > 600) {
        throw new Error('Invalid tempo change.');
      }
      return { beat: point.beat, bpm: point.bpm };
    });
    if (tempo.some((point, i) => i > 0 && point.beat <= tempo![i - 1].beat)) throw new Error('Tempo beats must increase.');
  }
  const score: MusicalComposition = { id, title, bpm, beatsPerBar, tuning, referenceMidi, tracks: normalizedTracks, notes: normalizedNotes,
    ...(format === undefined ? {} : { format }),
    ...(tempo === undefined ? {} : { tempoMap: tempo }),
    ...(typeof lengthBeats === 'number' ? { lengthBeats } : {}),
  };
  const problems = validateComposition(score);
  if (problems.length) throw new Error(problems[0]);
  return score;
}

function normalizeArtwork(value: unknown, strict: boolean): StudioOriginalArtwork {
  if (!isRecord(value)) throw new Error('Invalid artwork settings.');
  const result: Record<string, string> = {};
  for (const key of Object.keys(choices) as Array<keyof typeof choices>) {
    const item = value[key];
    // Layout and variant were optional in early Studio Originals.
    if (item === undefined && (!strict || key === 'layout' || key === 'variant')) {
      result[key] = DEFAULT_STUDIO_ORIGINAL_ARTWORK[key];
      continue;
    }
    if (typeof item !== 'string' || !(choices[key] as readonly string[]).includes(item)) throw new Error(`Unsupported artwork ${key}.`);
    result[key] = item;
  }
  return result as StudioOriginalArtwork;
}

function normalizeCamera(value: unknown): StudioCamera | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) throw new Error('Invalid camera.');
  function vector(v: unknown): StudioVector {
    if (!Array.isArray(v) || v.length !== 3 || v.some(n => !finite(n) || Math.abs(n) > 1e9)) throw new Error('Invalid camera position or orientation.');
    return [v[0], v[1], v[2]];
  }
  const position = vector(value.position), target = vector(value.target), up = vector(value.up);
  if (!finite(value.fov) || value.fov <= 0 || value.fov >= 180 || Math.hypot(...up) === 0 ||
      Math.hypot(...position.map((n, i) => n - target[i])) === 0) throw new Error('Invalid camera view.');
  return { position, target, up, fov: value.fov };
}

function normalizeSeed(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (!finite(value) || !Number.isInteger(value) || value < 0 || value > 0xffffffff) throw new Error('Invalid artwork seed.');
  return value;
}

function normalizeLinks(value: unknown, score: MusicalComposition): StudioSourceLink[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 5000) throw new Error('Invalid artwork source links.');
  const notes = new Map(score.notes.map(note => [note.id, note]));
  const seen = new Set<string>();
  const span = totalBeats(score);
  return value.map((link) => {
    if (!isRecord(link) || !text(link.regionId, 256) || seen.has(link.regionId) || !text(link.mapping, 512) ||
        !finite(link.fromBeat) || !finite(link.toBeat) || link.fromBeat < 0 || link.toBeat <= link.fromBeat || link.toBeat > span + 1e-7 ||
        !Array.isArray(link.noteIds) || link.noteIds.length === 0 || link.noteIds.length > notes.size ||
        new Set(link.noteIds).size !== link.noteIds.length) throw new Error('Invalid artwork source range.');
    for (const id of link.noteIds) {
      const note = typeof id === 'string' ? notes.get(id) : undefined;
      if (!note || note.startBeat >= link.toBeat || note.startBeat + note.durationBeats <= link.fromBeat) throw new Error('Artwork source link contains a note outside its range.');
    }
    seen.add(link.regionId);
    return { regionId: link.regionId, noteIds: [...link.noteIds], fromBeat: link.fromBeat, toBeat: link.toBeat, mapping: link.mapping };
  });
}

export function createStudioOriginal(score: MusicalComposition, artwork: Partial<StudioOriginalArtwork> = {}, options: StudioOriginalOptions = {}): StudioOriginal {
  const clean = normalizeScore(score);
  return { kind: STUDIO_ORIGINAL_KIND, version: STUDIO_ORIGINAL_VERSION, rendererVersion: STUDIO_RENDERER_VERSION,
    score: clean, artwork: normalizeArtwork(artwork, false), camera: normalizeCamera(options.camera),
    seed: normalizeSeed(options.seed), sourceLinks: normalizeLinks(options.sourceLinks, clean) };
}

/** Validate and materialize completely before the caller replaces the current draft. */
export function parseStudioOriginal(input: unknown): StudioOriginal {
  let data = input;
  if (typeof data === 'string') {
    if (data.length > MAX_ORIGINAL_JSON_CHARS) throw new Error('The original file is too large.');
    try { data = JSON.parse(data) as unknown; } catch { throw new Error('This file is not a Harmoglyph original (it is not valid JSON). Choose a saved original, MIDI or MusicXML file.'); }
  }
  if (!isRecord(data)) throw new Error('The file does not contain a Harmoglyph original.');
  if (!('kind' in data)) return createStudioOriginal(normalizeScore(data));
  if (data.kind !== STUDIO_ORIGINAL_KIND || data.version !== STUDIO_ORIGINAL_VERSION) throw new Error('This original version is not supported.');
  if (data.rendererVersion !== STUDIO_RENDERER_VERSION) throw new Error('This original needs a different artwork renderer version.');
  const score = normalizeScore(data.score);
  return { kind: STUDIO_ORIGINAL_KIND, version: STUDIO_ORIGINAL_VERSION, rendererVersion: STUDIO_RENDERER_VERSION,
    score, artwork: normalizeArtwork(data.artwork, true), camera: normalizeCamera(data.camera), seed: normalizeSeed(data.seed),
    sourceLinks: normalizeLinks(data.sourceLinks, score) };
}

export function serializeStudioOriginal(original: StudioOriginal): string {
  return JSON.stringify(parseStudioOriginal(original), null, 2) + '\n';
}
