import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMPOSITION_PRESETS, totalBeats } from './composition.ts';
import { createStudioOriginal, parseStudioOriginal, serializeStudioOriginal } from './studioOriginals.ts';

const piece = COMPOSITION_PRESETS[4];

test('round trips exact full score, tempo map and declared trailing rest with rendering, camera and source provenance', () => {
  const long = { ...piece, format: 'full-song' as const, lengthBeats: 376.125, tempoMap: [{ beat: 0, bpm: piece.bpm }, { beat: 66.5, bpm: 125 }] };
  const first = piece.notes[0];
  const original = createStudioOriginal(long, { mode: 'field', frame: 'round', fieldStyle: 'contours',
    material: 'metal', palette: 'orchid', layout: 'phrases', view: 'field-relief' }, {
    camera: { position: [4,3,10], target: [0,0,0], up: [0,1,0], fov: 45 },
    seed: 42,
    sourceLinks: [{ regionId: 'start', noteIds: [first.id], fromBeat: first.startBeat, toBeat: first.startBeat + first.durationBeats, mapping: 'field note centre' }],
  });
  const payload = serializeStudioOriginal(original);
  const parsed = parseStudioOriginal(payload);
  assert.deepEqual(parsed, original);
  assert.deepEqual(parsed.score, long);
  assert.equal(totalBeats(parsed.score), 376.125);
  assert.equal(serializeStudioOriginal(parsed), payload);
  assert.notEqual(parsed.score, long);
  assert.notEqual(parsed.score.notes[0], first);
});

test('accepts legacy score JSON but rejects ambiguous or missing provenance without altering original state', () => {
  const original = parseStudioOriginal(JSON.stringify(piece));
  const baseline = serializeStudioOriginal(original);
  assert.equal(original.artwork.mode, 'filament');
  assert.throws(() => parseStudioOriginal({ ...original, version: 2 }), /original version/);
  assert.throws(() => parseStudioOriginal({ ...original, rendererVersion: 'future' }), /renderer version/);
  assert.throws(() => parseStudioOriginal({ ...original, score: { ...piece, lengthBeats: 4 } }), /score length/);
  assert.throws(() => parseStudioOriginal({ ...original, score: { ...piece, notes: [null] } }), /Invalid note/);
  assert.throws(() => parseStudioOriginal({ ...original, artwork: { ...original.artwork, frame: 'unknown' } }), /frame/);
  assert.throws(() => parseStudioOriginal({ ...original, sourceLinks: [{ regionId: 'missing', noteIds: ['not-a-note'], fromBeat: 0, toBeat: 1, mapping: 'none' }] }), /outside its range/);
  assert.equal(serializeStudioOriginal(original), baseline);
});
