import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMPOSITION_PRESETS } from './composition.ts';
import { PIECE_LIBRARY_KEY, parseLibraryOriginal, recoverPieceLibrary } from './pieceLibrary.ts';
import { createStudioOriginal, serializeStudioOriginal } from './studioOriginals.ts';
import { parseMidiScore } from './scoreImport.ts';
import { longMidiFixture } from './scoreImportFixtures.ts';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

// Import then reload: whatever the import gate accepts must survive recoverPieceLibrary unchanged.
function importThenReload(text: string) {
  const original = parseLibraryOriginal(text);
  store.set(PIECE_LIBRARY_KEY, JSON.stringify({ activeKey: 'k', pieces: [{ key: 'k', score: original.score }] }));
  return { original, recovered: recoverPieceLibrary() };
}

test('a saved original of every preset imports and survives reload', () => {
  for (const preset of COMPOSITION_PRESETS) {
    const { original, recovered } = importThenReload(serializeStudioOriginal(createStudioOriginal(preset)));
    assert.equal(recovered.pieces.length, 1, preset.id);
    assert.deepEqual(recovered.pieces[0].score, original.score);
  }
});

test('an imported long MIDI score saved as an original imports and survives reload', () => {
  const { score } = parseMidiScore(longMidiFixture(), 'long');
  const { recovered } = importThenReload(serializeStudioOriginal(createStudioOriginal(score)));
  assert.equal(recovered.pieces.length, 1);
  assert.equal(recovered.pieces[0].score.notes.length, score.notes.length);
});

test('plain score JSON outside the storable root range is rejected at import, not dropped on reload', () => {
  const plain = { ...COMPOSITION_PRESETS[0], referenceMidi: 20 };
  assert.throws(() => parseLibraryOriginal(JSON.stringify(plain)));
  const high = { ...COMPOSITION_PRESETS[0], referenceMidi: 100 };
  assert.throws(() => parseLibraryOriginal(JSON.stringify(high)));
});
