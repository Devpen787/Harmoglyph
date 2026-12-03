import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { COMPOSITION_PRESETS } from './composition';
import { resolveScorePassage } from './scorePassage';

const leap = COMPOSITION_PRESETS.find((score) => score.id === 'leap-dialogue')!;
const cases = [[0, ['C4', 'C3']], [2, ['E5', 'G3']], [6, ['D5', 'G3']]] as const;

test('Leap Dialogue resolves the same three original note pairs from either mark or beat', () => {
  for (const [beat, pitches] of cases) {
    const passage = resolveScorePassage(leap, beat)!;
    assert.deepEqual(passage.notes.map((note) => note.pitch), pitches);
    assert.equal(passage.endBeat, beat + 1);
    assert.ok(passage.notes.every((note) => note.trackLabel.length > 0));
    for (const { noteId } of passage.notes) assert.deepEqual(resolveScorePassage(leap, noteId), passage);
  }
});

test('a continuing voice counts until its exact end; a true rest is not a note', () => {
  const held = resolveScorePassage(leap, 3)!;
  assert.deepEqual(held.notes.map((note) => note.pitch), ['E4', 'G3']);
  assert.equal(held.notes[1].onsetBeat, 2);
  assert.equal(held.endBeat, 4);
  const score = { ...leap, notes: leap.notes.filter((note) => note.startBeat < 1 || note.startBeat >= 4) };
  assert.equal(resolveScorePassage(score, 2), null);
  for (const invalid of [-1, NaN, Infinity, 'not-a-note']) assert.equal(resolveScorePassage(leap, invalid), null);
});

test('the selected interval cuts where a new voice starts before a held note ends', () => {
  const score = { ...leap, notes: [
    { ...leap.notes[0], startBeat: 0, durationBeats: 3 },
    { ...leap.notes.at(-1)!, startBeat: 1.5, durationBeats: .5 },
  ] };
  assert.equal(resolveScorePassage(score, 1)!.endBeat, 1.5);
  assert.equal(resolveScorePassage(score, 1.5)!.endBeat, 2);
  assert.equal(resolveScorePassage(score, 2)!.notes.length, 1);
});
