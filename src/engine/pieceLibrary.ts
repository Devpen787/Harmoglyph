import { cloneComposition, COMPOSITION_PRESETS, MAX_FULL_SCORE_NOTES, makeTrackNotes, validateComposition, type MusicalComposition } from './composition';
import { parseStudioOriginal, type StudioOriginal } from './studioOriginals';

const [firstMark, glassGarden, ascendingLight, pulseStudy, leapDialogue] = COMPOSITION_PRESETS;

export const EXHIBIT_PIECES: Array<{ score: MusicalComposition; caption: string }> = [
  { score: leapDialogue, caption: 'A melody and a counterline, woven into light.' },
  { score: {
    id: 'tidal-study', title: 'Tidal Study', bpm: 78, beatsPerBar: 4, tuning: '12tet', referenceMidi: 57,
    tracks: [{ id: 'lead', label: 'Melody', voice: 'music-box' }, { id: 'bass', label: 'Undertow', voice: 'celestial-chime' }],
    notes: [
      ...makeTrackNotes('lead', [57, 60, 64, 67, 69, 67, 64, 62, 60, 64, 67, 72, 69, 64, 60, 57], [1, .5, .5, 2, .5, .5, 1, 2, 1, .5, .5, 2, .5, .5, 1, 2]),
      ...makeTrackNotes('bass', [45, 48, 41, 43, 45, 48, 43, 45], Array(8).fill(2)),
    ],
  }, caption: 'A slow melody rises and falls over a repeating bass.' },
  { score: {
    id: 'aureole', title: 'Aureole', bpm: 116, beatsPerBar: 3, tuning: '12tet', referenceMidi: 62,
    tracks: [{ id: 'lead', label: 'Melody', voice: 'music-box' }, { id: 'echo', label: 'Echo', voice: 'celestial-chime' }, { id: 'bass', label: 'Bass', voice: 'analog-pluck' }],
    notes: [
      ...makeTrackNotes('lead', [62, 66, 69, 74, 73, 69, 64, 67, 71, 78, 76, 74], [1, .5, 1.5, 1, .5, 1.5, 1, .5, 1.5, 1, .5, 1.5]),
      ...makeTrackNotes('echo', [69, 71, 73, 71, 69, 66], [1, 2, 1, 2, 1, 2], 1.5),
      ...makeTrackNotes('bass', [50, 47, 43, 45], [3, 3, 3, 3]),
    ],
  }, caption: 'Three voices trade a phrase in triple time.' },
  { score: glassGarden, caption: 'A solo melody that opens in four phrases.' },
  { score: ascendingLight, caption: 'A single voice climbs one note at a time.' },
  { score: pulseStudy, caption: 'A steady pulse broken by sudden leaps.' },
];

export type SavedStudio = Pick<StudioOriginal, 'artwork' | 'camera' | 'seed' | 'sourceLinks'>;
export interface SavedPiece { key: string; score: MusicalComposition; studio?: SavedStudio }
export const studioState = ({ artwork, camera, seed, sourceLinks }: StudioOriginal): SavedStudio => ({ artwork, camera, seed, sourceLinks });
export interface PieceLibrary { activeKey: string | null; pieces: SavedPiece[] }
export const PIECE_LIBRARY_KEY = 'harmoglyph-piece-library-v1';
const LEGACY_DRAFT_KEY = 'harmoglyph-composition-v1';

export function parseScore(value: unknown): MusicalComposition | null {
  if (!value || typeof value !== 'object') return null;
  const score = value as MusicalComposition;
  if (typeof score.id !== 'string' || typeof score.title !== 'string' || !Number.isInteger(score.referenceMidi) ||
      score.referenceMidi < 36 || score.referenceMidi > 96 || !Array.isArray(score.tracks) || !Array.isArray(score.notes) ||
      score.notes.length > (score.format === 'full-song' ? MAX_FULL_SCORE_NOTES : 512) || score.tracks.some((track) => !track || typeof track.id !== 'string' || typeof track.label !== 'string') ||
      score.notes.some((note) => !note || typeof note.id !== 'string' || typeof note.trackId !== 'string')) return null;
  return validateComposition(score).length ? null : score;
}

/**
 * Import gate for saved originals and plain score JSON: the same `parseScore` check that reload applies, so a
 * piece that imports is never silently dropped by `recoverPieceLibrary` later.
 */
export function parseLibraryOriginal(input: string): StudioOriginal {
  const original = parseStudioOriginal(input);
  if (!parseScore(original.score)) throw new Error('This score cannot be kept in your pieces: its notes, voices or root pitch are outside what Harmoglyph can store.');
  return original;
}

export function recoverPieceLibrary(): PieceLibrary {
  try {
    const raw = localStorage.getItem(PIECE_LIBRARY_KEY);
    if (raw) {
      const data: unknown = JSON.parse(raw);
      if (data && typeof data === 'object' && 'pieces' in data && Array.isArray(data.pieces)) {
        const used = new Set<string>();
        const pieces = data.pieces.flatMap((entry): SavedPiece[] => {
          if (typeof entry?.key !== 'string' || used.has(entry.key)) return [];
          const score = parseScore(entry.score);
          if (!score) return [];
          used.add(entry.key);
          if (entry.studio) {
            try {
              const original = parseStudioOriginal({ kind: 'harmoglyph-studio-original', version: 1, rendererVersion: 'harmoglyph-studio-1', score, artwork: entry.studio.artwork, camera: entry.studio.camera, seed: entry.studio.seed, sourceLinks: entry.studio.sourceLinks });
              return [{ key: entry.key, score, studio: studioState(original) }];
            } catch { /* A style record never invalidates its otherwise readable score. */ }
          }
          return [{ key: entry.key, score }];
        });
        const activeKey = 'activeKey' in data && typeof data.activeKey === 'string' && used.has(data.activeKey) ? data.activeKey : pieces[0]?.key ?? null;
        return { pieces, activeKey };
      }
    }
    const oldDraft = localStorage.getItem(LEGACY_DRAFT_KEY);
    const score = oldDraft ? parseScore(JSON.parse(oldDraft)) : null;
    if (score && JSON.stringify(score) !== JSON.stringify(firstMark)) return { pieces: [{ key: 'previous-draft', score }], activeKey: 'previous-draft' };
  } catch { /* An unavailable store still allows editing and export. */ }
  return { pieces: [], activeKey: null };
}

export function makeNewPiece(index: number): MusicalComposition {
  return { ...cloneComposition(firstMark), id: 'custom', title: index === 0 ? 'Untitled piece' : `Untitled piece ${index + 1}` };
}
