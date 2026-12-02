import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type MusicalComposition, totalBeats } from './composition';
import { EXHIBIT_PIECES } from './pieceLibrary';
import { ARTWORK_PALETTES, DEFAULT_ARTWORK_SETTINGS, studioArtworkLayout } from './StudioArtwork';
import { calculateScoreField, createScoreFieldEvaluator, fieldNoteWeight, nearestFieldNote, scoreFieldNodes } from './scoreField';
import { scoreOrnaments } from './scoreOrnaments';
import { buildScoreFieldRelief, DEFAULT_RELIEF_CAMERA, fieldReliefCameraToPose, fieldReliefPoseToCamera, projectFieldRelief, RELIEF_WIDTH, RELIEF_HEIGHT } from './ScoreFieldRelief';

const LEAP_DIALOGUE = EXHIBIT_PIECES[0].score;
const long: MusicalComposition = {
  ...LEAP_DIALOGUE,
  notes: Array.from({ length: 720 }, (_, i) => ({
    id: `n-${i}`, trackId: LEAP_DIALOGUE.tracks[i % LEAP_DIALOGUE.tracks.length].id,
    midi: 48 + (i * 7) % 36, startBeat: i / 2, durationBeats: .5 + (i % 6) / 2, velocity: (i % 12) / 12,
  })),
  bpm: 120,
};
const longSpan = totalBeats(long);

test('physical frames fit and center existing artwork without changing geometry', () => {
  for (const [mode, ratio] of [['landscape', 3/2], ['portrait', 2/3], ['square', 1], ['round', 1]] as const) {
    const size = studioArtworkLayout(mode, 600, 360);
    assert.equal(size.width / size.height, ratio);
    assert.ok(size.x > 0 && size.y > 0);
    assert.equal(size.x * 2 + 600 * size.scale, size.width);
    assert.equal(size.y * 2 + 360 * size.scale, size.height);
  }
});

test('full-song prefix field equals mathematical evaluation after seek and replay', () => {
  assert.ok(longSpan >= 360);
  const nodes = scoreFieldNodes(long, longSpan);
  const evaluate = createScoreFieldEvaluator(nodes);
  for (const beat of [0, .1, 12.3, 160.125, longSpan, 56, 56, longSpan]) {
    const expected = calculateScoreField(nodes, beat), measured = evaluate(beat);
    const maximum = expected.reduce((m, n, i) => Math.max(m, Math.abs(n - measured[i])), 0);
    assert.ok(maximum < 1e-9, `different field at beat ${beat}: ${maximum}`);
  }
  const n = nodes[0];
  assert.equal(nearestFieldNote([n], n.onset, n.x, n.y), undefined);
  assert.ok(fieldNoteWeight(n, n.onset + .1) > 0);
  assert.equal(nearestFieldNote([n], n.onset + .1, n.x, n.y), n.id);
});

test('all ornament families preserve note IDs and finite points across a full song', () => {
  for (const family of ['curves', 'dynamics', 'structures'] as const) {
    const marks = scoreOrnaments(long, longSpan, family);
    assert.equal(marks.length, long.notes.length);
    assert.ok(marks.every((m, i) => m.id === long.notes[i].id && m.points.every(p => p.every(Number.isFinite))));
  }
});

test('view, color and material do not alter relief geometry; time and notes do', () => {
  const part = buildScoreFieldRelief(LEAP_DIALOGUE, 8, 1.5);
  const final = buildScoreFieldRelief(LEAP_DIALOGUE, 8, 8);
  const styled = buildScoreFieldRelief(LEAP_DIALOGUE, 8, 8, { ...DEFAULT_ARTWORK_SETTINGS, palette: 'glacier', material: 'metal', frame: 'round' });
  assert.notDeepEqual(final.positions, part.positions);
  assert.deepEqual(final.positions, styled.positions);
  assert.deepEqual(final.indices, styled.indices);
  assert.notDeepEqual(final.color, styled.color);
  assert.ok(Object.keys(ARTWORK_PALETTES).length >= 4);
  assert.ok(styled.positions.every(Number.isFinite));
  assert.ok(styled.indices.every(i => i < styled.positions.length / 3));
});

test('exportable camera round-trips and changes the projection', () => {
  const pose = fieldReliefCameraToPose(DEFAULT_RELIEF_CAMERA);
  const restored = fieldReliefPoseToCamera(pose);
  assert.ok(Math.abs(restored.azimuth - DEFAULT_RELIEF_CAMERA.azimuth) < 1e-10);
  assert.ok(Math.abs(restored.elevation - DEFAULT_RELIEF_CAMERA.elevation) < 1e-10);
  assert.notDeepEqual(projectFieldRelief(.25, .41, -.12, restored), projectFieldRelief(.25, .41, -.12, { azimuth: 0, elevation: 20 }));
});

test('field relief remains visible across the full set of rotatable viewing angles', () => {
  const { positions } = buildScoreFieldRelief(LEAP_DIALOGUE, totalBeats(LEAP_DIALOGUE), totalBeats(LEAP_DIALOGUE));
  for (let azimuth = -180; azimuth < 180; azimuth += 15) {
    for (let elevation = 12; elevation <= 80; elevation += 8) {
      for (let i = 0; i < positions.length; i += 3) {
        const [x, y] = projectFieldRelief(positions[i], positions[i + 1], positions[i + 2], { azimuth, elevation });
        assert.ok(x >= 0 && x <= RELIEF_WIDTH && y >= 0 && y <= RELIEF_HEIGHT);
      }
    }
  }
});
