import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { MusicalComposition } from './composition';
import { calculateScoreField, FIELD_WIDTH, FIELD_HEIGHT, fieldFlow, fieldNoteWeight, scoreFieldNodes } from './scoreField';

const piece: MusicalComposition = {
  id: 'sample', title: 'Sample', bpm: 120, beatsPerBar: 4, tuning: '12tet', referenceMidi: 60,
  tracks: [{ id: 'a', label: 'A', voice: 'music-box' }, { id: 'b', label: 'B', voice: 'haunted-organ' }],
  notes: [
    { id: 'first', trackId: 'a', startBeat: 0, durationBeats: 1, midi: 60, velocity: .85 },
    { id: 'late', trackId: 'b', startBeat: 2, durationBeats: 2, midi: 84, velocity: .7 },
  ],
};
const sum = (grid: Float64Array) => grid.reduce((a, b) => a + b, 0);

test('no marks before playback and a later note contributes nothing until it begins', () => {
  const nodes = scoreFieldNodes(piece, 4);
  assert.equal(sum(calculateScoreField(nodes, 0)), 0);
  assert.ok(sum(calculateScoreField(nodes, .5)) > 0);
  assert.equal(fieldNoteWeight(nodes[1], 2), 0);
  assert.deepEqual(calculateScoreField(nodes, 2), calculateScoreField([nodes[0]], 2));
  assert.ok(sum(calculateScoreField(nodes, 3)) > sum(calculateScoreField(nodes, 2)));
});

test('same score is deterministic, changing pitch changes the field, and flow is finite', () => {
  const full = calculateScoreField(scoreFieldNodes(piece, 4), 4);
  assert.equal(full.length, FIELD_WIDTH * FIELD_HEIGHT);
  assert.ok(full.every(Number.isFinite));
  assert.deepEqual(full, calculateScoreField(scoreFieldNodes(piece, 4), 5));
  const edited = { ...piece, notes: [{ ...piece.notes[0], midi: 63 }, piece.notes[1]] };
  assert.notDeepEqual(full, calculateScoreField(scoreFieldNodes(edited, 4), 4));
  assert.match(fieldFlow(full), /^M[\d.]+,[\d.]+L/);
  assert.doesNotMatch(fieldFlow(full), /NaN|Infinity/);
  assert.equal(fieldFlow(new Float64Array(full.length)), '');
});
