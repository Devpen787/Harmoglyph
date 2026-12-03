import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { totalBeats } from './composition';
import { EXHIBIT_PIECES } from './pieceLibrary';
import { ornamentPath, scoreOrnaments, type OrnamentMode } from './scoreOrnaments';

const modes: OrnamentMode[] = ['curves', 'dynamics', 'structures'];
test('all three interpretations are distinct, deterministic, and finite for every gallery score', () => {
  for (const { score } of EXHIBIT_PIECES) {
    const span = totalBeats(score);
    const signatures = modes.map((mode) => {
      const marks = scoreOrnaments(score, span, mode);
      assert.deepEqual(marks, scoreOrnaments(score, span, mode));
      assert.equal(marks.length, score.notes.length);
      for (const mark of marks) {
        assert.ok(mark.points.every((point) => point.every(Number.isFinite)));
        assert.equal(ornamentPath(mark, mark.start), '');
        const complete = ornamentPath(mark, span);
        assert.ok(complete.length > ornamentPath(mark, mark.start + mark.duration / 2).length);
        assert.equal(complete, ornamentPath(mark, span + 20));
      }
      return marks.map((mark) => ornamentPath(mark, span)).join('|');
    });
    assert.equal(new Set(signatures).size, modes.length);
  }
});
