// Writes the long tempo-mapped MIDI fixture used by the browser evidence runs (384 beats, 191 notes).
import { writeFileSync } from 'node:fs';
import { longMidiFixture } from '../src/engine/scoreImportFixtures';

const out = process.argv[2] ?? 'hg-long.mid';
writeFileSync(out, longMidiFixture());
console.log(`wrote ${out}`);
