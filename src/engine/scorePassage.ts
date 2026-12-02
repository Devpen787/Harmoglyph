import { noteName, type CompositionNote, type MusicalComposition } from './composition';

export interface PassageNote {
  noteId: string;
  trackId: string;
  trackLabel: string;
  pitch: string;
  onsetBeat: number;
  endBeat: number;
}

export interface ScorePassage {
  /** Stable identifier for this active state of the score. */
  id: string;
  /** One or more canonical note IDs, never invented visual events. */
  notes: PassageNote[];
  startBeat: number;
  endBeat: number;
  phrase: { id: string; startBeat: number; endBeat: number };
}

const byId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/**
 * Resolve a drawn note or score position to an audible interval. The range ends at
 * the next change in the active notes or at the end of the containing phrase,
 * whichever happens first. Tails of held voices count; an exact note end does not.
 * Looking at a true rest deliberately returns null rather than snapping to a note.
 */
export function resolveScorePassage(
  score: MusicalComposition,
  target: string | number,
): ScorePassage | null {
  const fromNote = typeof target === 'string' ? score.notes.find((note) => note.id === target) : undefined;
  if (typeof target === 'string' && !fromNote) return null;
  const beat = typeof target === 'number' ? target : fromNote!.startBeat;
  const phraseLength = score.beatsPerBar;
  if (!Number.isFinite(beat) || beat < 0 || !Number.isFinite(phraseLength) || phraseLength <= 0) return null;
  const trackOrder = new Map(score.tracks.map((track, index) => [track.id, { track, index }]));
  const active: CompositionNote[] = [];
  const phraseIndex = Math.floor(beat / phraseLength);
  const phraseStart = phraseIndex * phraseLength;
  const phraseEnd = phraseStart + phraseLength;
  let endBeat = phraseEnd;
  for (const note of score.notes) {
    const end = note.startBeat + note.durationBeats;
    if (!Number.isFinite(note.startBeat) || !Number.isFinite(end) || end <= note.startBeat) continue;
    if (note.startBeat > beat) {
      endBeat = Math.min(endBeat, note.startBeat);
      continue;
    }
    if (beat < end) {
      active.push(note);
      endBeat = Math.min(endBeat, end);
    }
  }
  if (!active.length || endBeat <= beat) return null;
  active.sort((a, b) =>
    (trackOrder.get(a.trackId)?.index ?? Infinity) - (trackOrder.get(b.trackId)?.index ?? Infinity)
    || a.startBeat - b.startBeat || a.midi - b.midi || byId(a.id, b.id));
  const notes = active.map((note) => ({
    noteId: note.id,
    trackId: note.trackId,
    trackLabel: trackOrder.get(note.trackId)?.track.label ?? note.trackId,
    pitch: noteName(note.midi),
    onsetBeat: note.startBeat,
    endBeat: note.startBeat + note.durationBeats,
  }));
  return {
    id: JSON.stringify([score.id, beat, endBeat, notes.map((note) => note.noteId)]),
    notes,
    startBeat: beat,
    endBeat,
    phrase: { id: `bar-${phraseIndex + 1}`, startBeat: phraseStart, endBeat: phraseEnd },
  };
}
