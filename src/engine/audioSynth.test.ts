import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { clampScoreFrequency, planScoreNoteEnvelope } from './audioSynth';
import { midiToHz } from './composition';
import { clampFreq } from './spreadsheetVm';

test('bounded notes retain their original ending after a late audio poll', () => {
  const early = planScoreNoteEnvelope(10, 9.8, .25, .009)!;
  assert.equal(early.start, 10);
  assert.equal(early.end, 10.25);
  const partial = planScoreNoteEnvelope(10, 10.22, .25, .032)!;
  assert.equal(partial.start, 10.22);
  assert.equal(partial.end, early.end);
  assert.ok(partial.attackEnd < partial.releaseStart && partial.releaseStart < partial.end);
  assert.equal(planScoreNoteEnvelope(10, 10.25, .25, .009), null);
  assert.equal(planScoreNoteEnvelope(10, 10.9, .25, .009), null);
});

test('extremely short ranges preserve ordered, finite envelope nodes; invalid ranges fail closed', () => {
  const tail = planScoreNoteEnvelope(13, 13.00001, .00004, .032)!;
  assert.ok(tail.start < tail.attackEnd && tail.attackEnd < tail.releaseStart && tail.releaseStart < tail.end);
  assert.equal(planScoreNoteEnvelope(0, 0, 0, .009), null);
  assert.equal(planScoreNoteEnvelope(0, 0, Number.NaN, .009), null);
});

test('score carrier supports MIDI 0–127 without changing spreadsheet clamps', () => {
  const low = midiToHz(0), high = midiToHz(127);
  assert.equal(clampScoreFrequency(low, 44100), low);
  assert.equal(clampScoreFrequency(high, 44100), high);
  assert.ok(clampScoreFrequency(high * 3, 44100) < 22050);
  assert.notEqual(clampFreq(low), low);
  assert.notEqual(clampFreq(high), high);
});

test('scheduler starts no expired score oscillator and stops every active oscillator exactly at the score endpoint', async () => {
  const { chimeraAudio } = await import('./audioSynth');
  const oscillators: Array<{ starts: number[]; stops: number[]; frequency: { value: number } }> = [];
  const target = (value = 0) => ({
    value,
    setValueAtTime(next: number) { this.value = next; },
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  const node = () => ({ connect() {} });
  class MockContext {
    sampleRate = 44100;
    currentTime = 10.2;
    state = 'running';
    destination = node();
    createGain() { return { ...node(), gain: target() }; }
    createAnalyser() { return { ...node(), fftSize: 64 }; }
    createDelay() { return { ...node(), delayTime: target() }; }
    createBiquadFilter() { return { ...node(), frequency: target(350), Q: target() }; }
    createOscillator() {
      const oscillator = {
        ...node(),
        addEventListener() {},
        starts: [] as number[],
        stops: [] as number[],
        frequency: target(),
        detune: target(),
        start(time: number) { this.starts.push(time); },
        stop(time: number) { this.stops.push(time); },
      };
      oscillators.push(oscillator);
      return oscillator;
    }
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { AudioContext: MockContext } });
  try {
    const pitch = midiToHz(127);
    const step = { row: 1, freqHz: pitch, gate: .01, fmIndex: 2.2, orbitX: 48, decayMs: 900, modRatio: 1.5, noteName: 'G9', hasError: false };
    chimeraAudio.scheduleStepAt(step, 10, 'music-box', 'harmonic-sine', 0, .15);
    assert.equal(oscillators.length, 0);
    chimeraAudio.scheduleStepAt(step, 10, 'music-box', 'harmonic-sine', 0, .25);
    assert.equal(oscillators.length, 4);
    assert.equal(oscillators[0].frequency.value, pitch);
    assert.ok(oscillators.every((o) => o.starts[0] === 10.2 && o.stops[0] === 10.25));
    chimeraAudio.scheduleStepAt({ ...step, gate: .8 }, 10, 'music-box');
    assert.equal(oscillators.length, 8);
    assert.equal(oscillators[4].frequency.value, clampFreq(pitch));
    assert.ok(oscillators[4].stops[0] > 10.25);
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
  }
});
