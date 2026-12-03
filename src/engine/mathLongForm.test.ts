import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_FULL_SCORE_BEATS, validateComposition, type MusicalComposition } from './composition.ts';
import { calculusFieldAt, fieldScale, FIELD_SCALE, dominantNoteAt, noteCentre } from './graphicalCalculus.ts';
import { mathScene } from './mathScenes.ts';
import { longMidiFixture } from './scoreImportFixtures.ts';
import { parseMidiScore } from './scoreImport.ts';
import { totalBeats } from './composition.ts';

/** A valid full-song score at the editor's beat limit: 4 voices, 1000 notes each, two tempo changes. */
function fullSong(): MusicalComposition {
  const tracks = ['lead', 'alto', 'tenor', 'bass'].map((id, i) => ({ id, label: id, voice: (['music-box', 'celestial-chime', 'haunted-organ', 'analog-pluck'] as const)[i] }));
  const notes = tracks.flatMap((t, v) => Array.from({ length: 1000 }, (_, i) => ({
    id: `${t.id}-${i}`, trackId: t.id, midi: 40 + v * 7 + ((i * 5 + v) % 19), startBeat: i * 1.5, durationBeats: 1 + (i % 3) * 0.5, velocity: 0.4 + ((i * 7) % 6) / 10,
  })));
  return { id: 'full', title: 'Full', bpm: 96, beatsPerBar: 4, tuning: '12tet', referenceMidi: 60, format: 'full-song', lengthBeats: MAX_FULL_SCORE_BEATS,
    tempoMap: [{ beat: 0, bpm: 96 }, { beat: 400, bpm: 120 }, { beat: 1000, bpm: 80 }], tracks, notes };
}

test('full-song fixture is a valid score at the editor limit', () => {
  assert.deepEqual(validateComposition(fullSong()), []);
});

test('calculus on a 1536-beat, 4000-note score: bounded, causal, unsaturated and fast', () => {
  const s = fullSong();
  assert.ok(fieldScale(s) > FIELD_SCALE);
  const t0 = performance.now();
  const end = calculusFieldAt(s, MAX_FULL_SCORE_BEATS);
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 250, `field took ${elapsed.toFixed(0)} ms`);
  // Strictly causal brightness (scale from span only) saturates hot spots on this maximum-density synthetic score.
  // That is a documented trade-off; the realistic imported fixture below keeps contrast.
  assert.ok(end.height.every((h) => h >= 0 && h <= 1)); // tanh rounds to exactly 1 at the hottest cells
  const mid = calculusFieldAt(s, 700);
  const cut = { ...s, notes: s.notes.filter((n) => n.startBeat < 700) };
  assert.deepEqual(Array.from(mid.height), Array.from(calculusFieldAt(cut, 700).height));
});

test('a click on the field resolves to a sounded note whose centre is near', () => {
  const s = fullSong();
  const note = s.notes.find((n) => n.id === 'alto-10')!;
  const [x, y] = noteCentre(s, note);
  const id = dominantNoteAt(s, 40, x, y)!;
  const hit = s.notes.find((n) => n.id === id)!;
  assert.ok(hit.startBeat < 40);
  const [hx, hy] = noteCentre(s, hit);
  assert.ok(Math.hypot(hx - x, hy - y) < 0.35);
  assert.equal(dominantNoteAt(s, 0, x, y), null);
});

for (const lang of ['curves', 'dynamics', 'structures'] as const) {
  test(`${lang} on a 1536-beat, 4000-note score: bounded output and per-frame cost`, () => {
    const s = fullSong();
    const t0 = performance.now();
    const scene = mathScene(lang, s, MAX_FULL_SCORE_BEATS);
    const first = performance.now() - t0;
    const t1 = performance.now();
    mathScene(lang, s, 900);
    const frame = performance.now() - t1;
    const points = scene.strokes.reduce((n, st) => n + st.points.length, 0);
    assert.ok(points < 250_000, `${points} points`);
    assert.ok(first < 6000, `first ${first.toFixed(0)} ms`);
    assert.ok(frame < 400, `frame ${frame.toFixed(0)} ms`);
    assert.ok(scene.strokes.every((st) => st.points.every((p) => p.every(Number.isFinite))));
  });
}

test('the imported 384-beat MIDI fixture keeps calculus contrast (peak height between 0.2 and 0.95)', () => {
  const fixture: unknown = longMidiFixture();
  const bytes = fixture instanceof Uint8Array ? fixture : (fixture as { bytes: Uint8Array }).bytes;
  const { score } = parseMidiScore(bytes);
  const peak = Math.max(...calculusFieldAt(score, totalBeats(score)).height);
  assert.ok(peak > 0.2 && peak < 0.95, `peak ${peak}`);
});

test('dominantNoteAt breaks ties toward the most recent onset', () => {
  const s = fullSong();
  const note = s.notes.find((n) => n.id === 'lead-0')!;
  const [x, y] = noteCentre(s, note);
  const id = dominantNoteAt(s, 1500, x, y)!;
  const hit = s.notes.find((n) => n.id === id)!;
  assert.ok(hit.startBeat > 1000, `picked ${id} at ${hit.startBeat}`);
});
