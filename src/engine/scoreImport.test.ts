import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { importScore, parseMidiScore, parseMusicXmlScore } from './scoreImport';
import { eot, longMidiFixture, longMusicXmlFixture, makeMidiFile } from './scoreImportFixtures';

type ImportedExtras = { format: 'full-song'; lengthBeats: number; tempoMap: { beat: number; bpm: number }[] };
const seconds = (score: ImportedExtras) => score.tempoMap.reduce((elapsed, entry, i) => elapsed + ((score.tempoMap[i + 1]?.beat ?? score.lengthBeats) - entry.beat) * 60 / entry.bpm, 0);

test('Standard MIDI preserves over three minutes, tempo changes, fractional onsets and polyphony', async () => {
  const bytes = longMidiFixture();
  const file = new File([new Uint8Array(bytes).buffer], 'Two lines.mid', { type: 'audio/midi' });
  const { score, warnings } = await importScore(file);
  const full = score as typeof score & ImportedExtras;
  assert.equal(score.title, 'Two lines');
  assert.equal(full.format, 'full-song');
  assert.equal(full.lengthBeats, 384);
  assert.deepEqual(full.tempoMap, [{ beat: 0, bpm: 120 }, { beat: 192, bpm: 100 }]);
  assert.equal(seconds(full), 211.2);
  assert.equal(score.notes.length, 191);
  assert.equal(score.tracks.length, 2);
  assert.equal(score.tracks[0].label, 'Lead');
  assert.deepEqual(score.notes.slice(0, 2).map(n => [n.midi, n.startBeat, n.durationBeats]), [[60, .125, .375], [64, .125, .375]]);
  assert.match(warnings.join('; '), /synth voices/);
});

test('MusicXML preserves aligned parts, chords, rests, ties, fractional durations and tempo changes', async () => {
  const xml = longMusicXmlFixture();
  const { score } = await importScore(new File([xml], 'actual.musicxml'));
  const full = score as typeof score & ImportedExtras;
  assert.equal(score.title, 'Two & a score');
  assert.equal(full.lengthBeats, 384);
  assert.deepEqual(full.tempoMap, [{ beat: 0, bpm: 120 }, { beat: 192, bpm: 100 }]);
  assert.equal(seconds(full), 211.2);
  assert.deepEqual(score.tracks.map(t => t.label), ['Lead', 'Answer']);
  const firstLead = score.notes.filter(n => n.trackId === score.tracks[0].id).slice(0, 3);
  assert.deepEqual(firstLead.map(n => [n.midi, n.startBeat, n.durationBeats]), [[60, 0, 1/3], [64, 0, 1/3], [65, 1/3, 5 - 1/3]]);
  assert.equal(score.notes.find(n => n.trackId === score.tracks[1].id)?.startBeat, 0);
});

test('bad MIDI, unsupported MIDI and unclosed notes fail explicitly', () => {
  assert.throws(() => parseMidiScore(new Uint8Array([77, 84])), /past the end/);
  assert.throws(() => parseMidiScore(makeMidiFile(2, [[0, ...eot]])), /format 2/);
  assert.throws(() => parseMidiScore(makeMidiFile(0, [[0, ...eot]], 0xe728)), /SMPTE/);
  assert.throws(() => parseMidiScore(makeMidiFile(0, [[0, 0x90, 60, 100, 0, ...eot]])), /unterminated/);
});

test('unsupported XML files never fetch external declarations; malformed data fails explicitly', async () => {
  assert.throws(() => parseMusicXmlScore('<!DOCTYPE score-partwise SYSTEM "https://test.invalid/x.dtd"><score-partwise/>'), /DTDs/);
  assert.throws(() => parseMusicXmlScore('<score-partwise>&hello;</score-partwise>'), /entity/);
  assert.throws(() => parseMusicXmlScore('<score-partwise><part></score-partwise>'), /closing tag/);
  assert.throws(() => parseMusicXmlScore('<score-timewise/>'), /partwise/);
  await assert.rejects(importScore(new File(['zip'], 'example.mxl')), /ZIP directory/);
});

test('compressed .mxl uses its manifest, supports deflate, and rejects corrupted bytes', async () => {
  const raw = new Uint8Array(readFileSync(new URL('./fixtures/scoreImportFixture.mxl', import.meta.url)));
  const { score } = await importScore(new File([raw.slice().buffer], 'archive.mxl'));
  assert.deepEqual(score, parseMusicXmlScore(longMusicXmlFixture()).score);
  const data = new DataView(raw.buffer);
  for (let i = 0; i + 46 < raw.length; i++) {
    if (data.getUint32(i, true) !== 0x02014b50) continue;
    const fieldLen = data.getUint16(i + 28, true), name = new TextDecoder().decode(raw.subarray(i + 46, i + 46 + fieldLen));
    if (name === 'Music/score.musicxml') { raw[i + 16] ^= 1; break; }
  }
  await assert.rejects(importScore(new File([raw.buffer], 'corrupted.mxl')), /Corrupted compressed/);
});
