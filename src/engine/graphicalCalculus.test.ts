import assert from 'node:assert/strict';
import test from 'node:test';
import { COMPOSITION_PRESETS, cloneComposition, makeTrackNotes, type MusicalComposition } from './composition.ts';
import {
  CALCULUS_FRAMES, CALCULUS_GRID, FIELD_SCALE, MATH_LANGUAGES, calculusFieldAt, calculusFlowLines, calculusContours,
  calculusSvg, calculusSurface, fieldGradient, noteCentre, sampleField, frameWindow, insideFrame,
} from './graphicalCalculus.ts';
import { planCompositionTimeline } from './compositionTimeline.ts';

const leap = COMPOSITION_PRESETS.find((p) => p.id === 'leap-dialogue')!;
const first = COMPOSITION_PRESETS.find((p) => p.id === 'first-mark')!;
const maxAbs = (a: Float64Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const same = (a: Float64Array, b: Float64Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** 96-beat score: outside the 24-beat editor limit on purpose (engine takes any finite score). */
function longScore(): MusicalComposition {
  const pitches = Array.from({ length: 96 }, (_, i) => 48 + ((i * 7) % 24));
  return { ...cloneComposition(leap), id: 'long', notes: [...makeTrackNotes('lead', pitches, Array(96).fill(1))] };
}

test('silence: nothing sounded yet means a zero field and empty artwork', () => {
  assert.equal(maxAbs(calculusFieldAt(leap, 0).values), 0);
  const empty = { ...leap, notes: [] };
  assert.equal(maxAbs(calculusFieldAt(empty, 5).values), 0);
  assert.equal(calculusContours(calculusFieldAt(leap, 0)).length, 0);
});

test('causality: F(beat) ignores notes starting after the beat', () => {
  const beat = 3;
  const edited = cloneComposition(leap);
  edited.notes = edited.notes.map((n) => (n.startBeat >= beat ? { ...n, midi: n.midi + 5, velocity: 1, durationBeats: 4 } : n));
  assert.ok(same(calculusFieldAt(leap, beat).values, calculusFieldAt(edited, beat).values));
  const removed = { ...leap, notes: leap.notes.filter((n) => n.startBeat < beat) };
  assert.ok(same(calculusFieldAt(leap, beat).values, calculusFieldAt(removed, beat).values));
  // a note that starts exactly at the beat has sounded for zero time
  const atBeat = leap.notes.find((n) => n.startBeat === beat);
  assert.ok(atBeat);
});

test('accumulation: every cell is non-decreasing with beat and constant once all notes ended', () => {
  let prev = calculusFieldAt(leap, 0).values;
  for (let b = 0.25; b <= 10; b += 0.25) {
    const cur = calculusFieldAt(leap, b).values;
    for (let i = 0; i < cur.length; i++) assert.ok(cur[i] >= prev[i] - 1e-12, `cell ${i} decreased at beat ${b}`);
    prev = cur;
  }
  assert.ok(same(calculusFieldAt(leap, 8).values, calculusFieldAt(leap, 100).values));
});

test('rests add nothing: a field inside a rest equals the field at the rest start', () => {
  const rested: MusicalComposition = {
    ...first, notes: [
      { id: 'a', trackId: 'lead', midi: 60, startBeat: 0, durationBeats: 1, velocity: .8 },
      { id: 'b', trackId: 'lead', midi: 67, startBeat: 3, durationBeats: 1, velocity: .8 },
    ],
  };
  assert.ok(same(calculusFieldAt(rested, 1).values, calculusFieldAt(rested, 2.5).values));
  assert.ok(!same(calculusFieldAt(rested, 3.5).values, calculusFieldAt(rested, 2.5).values));
});

test('partial playback: a note contributes velocity × elapsed sounding beats × Gaussian', () => {
  const note = first.notes[0];
  const half = sampleField(first, 0.5, ...noteCentre(first, note));
  const full = sampleField(first, 1, ...noteCentre(first, note));
  assert.ok(Math.abs(half - note.velocity * 0.5) < 1e-12);
  assert.ok(Math.abs(full - note.velocity * 1) < 1e-12);
  assert.ok(Math.abs(sampleField(first, 7, ...noteCentre(first, note)) - full) < 1e-12);
});

test('bounds: domain, centres, saturation and output are finite and bounded for short and long scores', () => {
  for (const score of [leap, first, longScore()]) {
    for (const n of score.notes) {
      const [cx, cy] = noteCentre(score, n);
      assert.ok(Math.hypot(cx, cy) <= 0.9 + 1e-12, 'centre inside the disc');
      for (const f of Object.values(CALCULUS_FRAMES)) assert.ok(insideFrame(f.id, cx, cy) || f.id === 'circle' && Math.hypot(cx, cy) <= 1);
    }
    const field = calculusFieldAt(score, 1e6);
    assert.ok(field.values.every(Number.isFinite));
    assert.ok(field.height.every((v) => v >= 0 && v < 1), 'tanh-saturated height is in [0,1)');
    for (const c of calculusContours(field)) assert.ok(c.points.every(([x, y]) => Math.abs(x) <= 1.0001 && Math.abs(y) <= 1.0001));
    for (const line of calculusFlowLines(field, 'gradient')) assert.ok(line.points.every(([x, y]) => Math.abs(x) <= 1.0001 && Math.abs(y) <= 1.0001));
  }
});

test('saturation is fixed: colour scaling does not depend on the playback beat or on future notes', () => {
  const a = calculusFieldAt(leap, 2);
  const future = { ...leap, notes: [...leap.notes, { id: 'loud', trackId: 'lead', midi: 60, startBeat: 6, durationBeats: 2, velocity: 1 }] };
  assert.ok(same(a.height, calculusFieldAt(future, 2).height));
  assert.equal(FIELD_SCALE, 4);
});

test('seek and replay are pure: the same beat gives identical output in any order', () => {
  const order = [6, 1, 4, 1, 6, 0, 8];
  const first1 = order.map((b) => Array.from(calculusFieldAt(leap, b).values));
  const second = [...order].reverse().map((b) => Array.from(calculusFieldAt(leap, b).values)).reverse();
  assert.deepEqual(first1, second);
  assert.equal(calculusSvg(leap, 4.5, { frame: 'square' }), calculusSvg(leap, 4.5, { frame: 'square' }));
});

test('same score and timing across modes: the registry shares one timeline and marks pending engines', () => {
  assert.deepEqual(MATH_LANGUAGES.map((m) => m.id), ['curves', 'calculus', 'dynamics', 'structures']);
  assert.equal(MATH_LANGUAGES.find((m) => m.id === 'calculus')!.status, 'implemented');
  assert.equal(MATH_LANGUAGES.find((m) => m.id === 'curves')!.status, 'existing-filament-only');
  for (const id of ['dynamics', 'structures']) assert.equal(MATH_LANGUAGES.find((m) => m.id === id)!.status, 'pending');
  // calculus uses the score and beat only; its note set is exactly planCompositionTimeline's for beat 0
  const planned = planCompositionTimeline(leap, 0).map((e) => e.id).sort();
  assert.deepEqual(calculusFieldAt(leap, 8).noteIds.slice().sort(), planned);
  assert.deepEqual(calculusFieldAt(leap, 2).noteIds.slice().sort(), planCompositionTimeline(leap, 0).filter((e) => e.startBeat < 2).map((e) => e.id).sort());
});

test('one-note edit: only that note’s contribution changes, concentrated at its centre', () => {
  const edited = cloneComposition(leap);
  const target = edited.notes.find((n) => n.id === 'lead-3')!;
  target.midi += 3;
  const a = calculusFieldAt(leap, 8);
  const b = calculusFieldAt(edited, 8);
  const oldC = noteCentre(leap, leap.notes.find((n) => n.id === 'lead-3')!);
  const newC = noteCentre(edited, target);
  assert.ok(Math.abs(sampleField(edited, 8, ...oldC) - sampleField(leap, 8, ...oldC)) > 1e-3);
  assert.ok(Math.abs(sampleField(edited, 8, ...newC) - sampleField(leap, 8, ...newC)) > 1e-3);
  assert.ok(!same(a.values, b.values));
  // before the edited note starts nothing differs
  assert.ok(same(calculusFieldAt(leap, 2).values, calculusFieldAt(edited, 2).values));
  // exactness: edited − original equals new Gaussian − old Gaussian of that note
  const probe: [number, number] = [0.3, -0.2];
  const delta = sampleField(edited, 8, ...probe) - sampleField(leap, 8, ...probe);
  const only = (s: MusicalComposition) => sampleField({ ...s, notes: s.notes.filter((n) => n.id === 'lead-3') }, 8, ...probe);
  assert.ok(Math.abs(delta - (only(edited) - only(leap))) < 1e-12);
});

test('pitch class and register place the centre; voices are offset deterministically', () => {
  const lead = leap.notes.find((n) => n.id === 'lead-1')!; // C4
  const octaveUp = { ...lead, midi: lead.midi + 12 };
  const g = noteCentre(leap, lead);
  const u = noteCentre(leap, octaveUp);
  assert.ok(Math.abs(Math.atan2(g[1], g[0]) - Math.atan2(u[1], u[0])) < 1e-12, 'same pitch class → same angle');
  assert.ok(Math.hypot(...u) > Math.hypot(...g), 'higher register → larger radius');
  const counter = leap.notes.find((n) => n.id === 'counter-1')!; // C3, other voice
  assert.notDeepEqual(noteCentre(leap, { ...counter, midi: 60 }), g);
});

test('frames window one fixed field: values agree wherever two frames overlap and every frame contains all centres', () => {
  assert.deepEqual(frameWindow('square'), { x: [-1, 1], y: [-1, 1] });
  assert.ok(frameWindow('portrait').y[1] > frameWindow('portrait').x[1]);
  assert.ok(frameWindow('landscape').x[1] > frameWindow('landscape').y[1]);
  const p: [number, number] = [0.4, 0.3];
  const f = sampleField(leap, 6, ...p);
  for (const frame of ['square', 'portrait', 'landscape', 'circle'] as const) {
    assert.ok(insideFrame(frame, ...p));
    assert.equal(calculusSvg(leap, 6, { frame }).includes(`data-frame="${frame}"`), true);
  }
  assert.ok(Number.isFinite(f));
  assert.equal(insideFrame('circle', 0.9, 0.9), false);
  assert.equal(insideFrame('square', 0.9, 0.9), true);
});

test('gradient is the true derivative of F', () => {
  const [x, y] = [0.21, -0.37];
  const h = 1e-6;
  const [gx, gy] = fieldGradient(leap, 5, x, y);
  const nx = (sampleField(leap, 5, x + h, y) - sampleField(leap, 5, x - h, y)) / (2 * h);
  const ny = (sampleField(leap, 5, x, y + h) - sampleField(leap, 5, x, y - h)) / (2 * h);
  assert.ok(Math.abs(gx - nx) < 1e-6 && Math.abs(gy - ny) < 1e-6);
});

test('flow follows the gradient, or its 90° rotation, and stays bounded', () => {
  const field = calculusFieldAt(leap, 8);
  const grad = calculusFlowLines(field, 'gradient');
  const rot = calculusFlowLines(field, 'rotated');
  assert.ok(grad.length > 0 && rot.length > 0);
  for (const line of grad) {
    const [a, b] = line.points;
    const g = fieldGradient(leap, 8, a[0], a[1]);
    const d: [number, number] = [b[0] - a[0], b[1] - a[1]];
    assert.ok(g[0] * d[0] + g[1] * d[1] > 0, 'gradient flow ascends F');
  }
  for (const line of rot) {
    const [a, b] = line.points;
    const g = fieldGradient(leap, 8, a[0], a[1]);
    const d: [number, number] = [b[0] - a[0], b[1] - a[1]];
    assert.ok(Math.abs(g[0] * d[0] + g[1] * d[1]) < 0.25 * Math.hypot(...g) * Math.hypot(...d), 'rotated flow is ≈ perpendicular to the gradient');
  }
  assert.equal(calculusFlowLines(calculusFieldAt(leap, 0), 'gradient').length, 0);
});

test('3D surface is derived from the same F as the colour map', () => {
  const field = calculusFieldAt(leap, 6);
  const surf = calculusSurface(leap, 6);
  assert.equal(surf.size, CALCULUS_GRID);
  assert.ok(same(surf.height, field.height));
  assert.ok(same(surf.values, field.values));
});

test('long-form (96 beats, past the 24-beat editor) stays fast and bounded', () => {
  const long = longScore();
  const t0 = performance.now();
  const field = calculusFieldAt(long, 96);
  assert.ok(performance.now() - t0 < 1500);
  assert.ok(field.height.every((v) => v >= 0 && v < 1));
  assert.ok(calculusContours(field).length > 0);
});
