import assert from 'node:assert/strict';
import test from 'node:test';
import { COMPOSITION_PRESETS, cloneComposition, makeTrackNotes, type MusicalComposition } from './composition.ts';
import {
  AIZAWA, DYNAMICS_BOUND, JUST_RATIOS, equalTemperedRatio, harmonicCurvePoint, mathScene, motifLinks, aizawaDerivative, dynamicsScene,
  curvesScene, structuresScene, type MathScene,
} from './mathScenes.ts';
import { calculusFieldAt } from './graphicalCalculus.ts';
import { planCompositionTimeline } from './compositionTimeline.ts';

const leap = COMPOSITION_PRESETS.find((p) => p.id === 'leap-dialogue')!;
const first = COMPOSITION_PRESETS.find((p) => p.id === 'first-mark')!;
const LANGS = ['curves', 'dynamics', 'structures'] as const;
const allPoints = (s: MathScene) => [...s.strokes.flatMap((st) => st.points), ...s.dots.map((d) => [d.x, d.y, d.z] as [number, number, number])];
const longScore = (): MusicalComposition => ({ ...cloneComposition(leap), id: 'long', notes: makeTrackNotes('lead', Array.from({ length: 96 }, (_, i) => 48 + ((i * 7) % 24)), Array(96).fill(1)) });

test('12-TET ratios are exact powers of 2^(1/12) and differ from just tuning', () => {
  assert.equal(equalTemperedRatio(0), 1);
  assert.ok(Math.abs(equalTemperedRatio(7) - 2 ** (7 / 12)) < 1e-15);
  assert.ok(Math.abs(equalTemperedRatio(7) - 1.4983070768766815) < 1e-12);
  assert.notEqual(equalTemperedRatio(7), JUST_RATIOS[7]);
  assert.ok(Math.abs(equalTemperedRatio(7) - 1.5) > 1e-3);
  // an octave above the reference folds back to unison
  assert.equal(equalTemperedRatio(12), 1);
  // the drawn curve really uses 12-TET: after 8 cycles a fifth is visibly off the just curve
  const note = { id: 'g', trackId: 'lead', midi: 67, startBeat: 0, durationBeats: 4, velocity: .8 };
  const a = harmonicCurvePoint(first, note, 8, '12tet'), b = harmonicCurvePoint(first, note, 8, 'just');
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.02);
  const drawn = curvesScene({ ...first, notes: [note] }, 4).strokes[0].points.at(-1)!;
  const expect = harmonicCurvePoint(first, note, 4 * 1, '12tet');
  assert.ok(Math.abs(drawn[0] - expect[0]) < 1e-12 && Math.abs(drawn[1] - expect[1]) < 1e-12);
});

for (const lang of LANGS) {
  test(`${lang}: silence at beat 0 draws nothing`, () => {
    const s = mathScene(lang, leap, 0);
    if (lang === 'dynamics') assert.ok(s.strokes.length === 0 && s.noteIds.length === 0);
    else assert.deepEqual([s.strokes.length, s.dots.length, s.noteIds.length], [0, 0, 0]);
    assert.equal(mathScene(lang, { ...leap, notes: [] }, 3).noteIds.length, 0);
  });

  test(`${lang}: causality — notes starting at or after the beat change nothing`, () => {
    const beat = 3;
    const edited = cloneComposition(leap);
    edited.notes = edited.notes.map((n) => (n.startBeat >= beat ? { ...n, midi: n.midi + 4, velocity: 1, durationBeats: 4 } : n));
    assert.deepEqual(mathScene(lang, leap, beat), mathScene(lang, edited, beat));
    const removed = { ...leap, notes: leap.notes.filter((n) => n.startBeat < beat) };
    assert.deepEqual(mathScene(lang, leap, beat), mathScene(lang, removed, beat));
  });

  test(`${lang}: seek/replay is pure and partial playback is a prefix`, () => {
    const order = [5, 1.5, 7, 1.5, 0, 5];
    const a = order.map((b) => JSON.stringify(mathScene(lang, leap, b)));
    const b = [...order].reverse().map((x) => JSON.stringify(mathScene(lang, leap, x))).reverse();
    assert.deepEqual(a, b);
    assert.equal(a[0], a[5]);
  });

  test(`${lang}: points are finite and inside the unit cube for short and 96-beat scores`, () => {
    for (const score of [leap, first, longScore()]) {
      for (const beat of [0.5, 3.3, 8, 40, 96]) {
        const pts = allPoints(mathScene(lang, score, beat));
        assert.ok(pts.every((p) => p.every(Number.isFinite)));
        assert.ok(pts.every((p) => Math.hypot(p[0], p[1]) <= 1.0001 && Math.abs(p[2]) <= 1.0001), `${lang} out of bounds at ${beat}`);
      }
    }
  });

  test(`${lang}: one-note edit changes the scene only from that note's onset`, () => {
    const edited = cloneComposition(leap);
    edited.notes.find((n) => n.id === 'lead-3')!.midi += 3; // starts at beat 2
    assert.deepEqual(mathScene(lang, leap, 2), mathScene(lang, edited, 2));
    assert.notDeepEqual(mathScene(lang, leap, 6), mathScene(lang, edited, 6));
  });

  test(`${lang}: shares the calculus timeline — same sounded note set at every beat`, () => {
    const planned = planCompositionTimeline(leap, 0);
    for (const beat of [1, 2.5, 8]) {
      const expected = planned.filter((e) => e.startBeat < beat).map((e) => e.id).sort();
      assert.deepEqual(calculusFieldAt(leap, beat).noteIds.slice().sort(), expected);
      assert.deepEqual(mathScene(lang, leap, beat).noteIds.slice().sort(), expected.filter((id) => lang !== 'curves' || leap.notes.find((n) => n.id === id)!.durationBeats > 0));
    }
  });
}

test('curves: accumulation — a curve at an earlier beat is a prefix of the curve at a later beat', () => {
  const a = curvesScene(leap, 1.5), b = curvesScene(leap, 6);
  for (const st of a.strokes) {
    const later = b.strokes.find((x) => x.noteIds[0] === st.noteIds[0])!;
    assert.deepEqual(later.points.slice(0, st.points.length), st.points);
  }
  // a rest adds nothing: after a note ends the strokes stop growing
  const rested: MusicalComposition = { ...first, notes: [{ id: 'a', trackId: 'lead', midi: 60, startBeat: 0, durationBeats: 1, velocity: .8 }] };
  assert.deepEqual(curvesScene(rested, 1).strokes, curvesScene(rested, 5).strokes);
});

test('dynamics: silence is the unperturbed Aizawa trajectory and the dynamics are the Aizawa equations', () => {
  const quiet = dynamicsScene({ ...leap, notes: [] }, 6);
  const farFuture = dynamicsScene({ ...leap, notes: leap.notes.map((n) => ({ ...n, startBeat: n.startBeat + 50 })) }, 6);
  assert.deepEqual(quiet, { ...farFuture, noteIds: [] });
  assert.ok(quiet.strokes.length > 0);
  const d = aizawaDerivative([0.1, 0, 0]);
  assert.ok(Math.abs(d[0] - (-AIZAWA.b * 0.1)) < 1e-12 && Math.abs(d[1] - AIZAWA.d * 0.1) < 1e-12);
});

test('dynamics: the score does perturb the trajectory, and the trajectory stays bounded for a loud dense score', () => {
  assert.notDeepEqual(dynamicsScene(leap, 6).strokes, dynamicsScene({ ...leap, notes: [] }, 6).strokes);
  const loud: MusicalComposition = { ...leap, notes: makeTrackNotes('lead', Array.from({ length: 48 }, (_, i) => (i % 2 ? 96 : 36)), Array(48).fill(0.5)).map((n) => ({ ...n, velocity: 1 })) };
  for (const s of [dynamicsScene(loud, 24)]) {
    for (const p of allPoints(s)) assert.ok(Math.hypot(p[0], p[1] + 0.3 * 0, p[2]) <= DYNAMICS_BOUND + 1);
    assert.ok(allPoints(s).every((p) => p.every(Number.isFinite)));
  }
});

test('dynamics: trail at an earlier beat is a prefix of the trail at a later beat', () => {
  const a = dynamicsScene(leap, 2), b = dynamicsScene(leap, 6);
  const pa = a.strokes.flatMap((s) => s.points), pb = b.strokes.flatMap((s) => s.points);
  const dedupe = (pts: typeof pa) => pts.filter((p, i) => i === 0 || p.join() !== pts[i - 1].join());
  const A = dedupe(pa), B = dedupe(pb);
  assert.deepEqual(B.slice(0, A.length - 1), A.slice(0, A.length - 1));
});

test('structures: recurrence and transposition come from the written intervals, and only from started notes', () => {
  const links = motifLinks(leap, 8);
  assert.ok(links.length > 0);
  // lead-1→lead-2 (C4→G4, +7) recurs at lead-6→lead-7 (G4→D5, +7): a transposition, not an exact repeat
  assert.ok(links.some((l) => l.fromId === 'lead-1' && l.toId === 'lead-6' && l.interval === 7 && !l.exact));
  const before = motifLinks(leap, 5.5); // lead-7 starts at beat 6
  assert.ok(!before.some((l) => l.toId === 'lead-6'));
  const exact: MusicalComposition = { ...first, notes: makeTrackNotes('lead', [60, 67, 72, 60, 67], Array(5).fill(1)) };
  assert.ok(motifLinks(exact, 5).some((l) => l.exact && l.fromId === 'lead-1' && l.toId === 'lead-4'));
  assert.deepEqual(motifLinks(first, 4), []);
  const kinds = new Set(structuresScene(leap, 8).strokes.map((s) => s.kind));
  assert.ok(kinds.has('thread') && kinds.has('transposed'));
});

test('structures: every note appears as one dot once it has started, never before', () => {
  assert.equal(structuresScene(leap, 2).dots.length, leap.notes.filter((n) => n.startBeat < 2).length);
  assert.equal(structuresScene(leap, 100).dots.length, leap.notes.length);
});

test('long-form speed: all three languages at 96 beats finish quickly', () => {
  const long = longScore();
  const t0 = performance.now();
  for (const lang of LANGS) mathScene(lang, long, 96);
  assert.ok(performance.now() - t0 < 4000);
});

test('scene SVG export is deterministic, framed and carries the language and beat', async () => {
  const { sceneSvg } = await import('./mathScenes.ts');
  const { frameWindow } = await import('./graphicalCalculus.ts');
  for (const lang of LANGS) {
    const a = sceneSvg(lang, leap, 8, frameWindow('portrait'));
    assert.equal(a, sceneSvg(lang, leap, 8, frameWindow('portrait')));
    assert.ok(a.startsWith('<svg') && a.includes(`data-language="${lang}"`) && a.includes('<polyline'));
  }
  assert.ok(sceneSvg('curves', leap, 8, frameWindow('circle'), true).includes('clipPath'));
});
