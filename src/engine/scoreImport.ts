import { MAX_FULL_SCORE_BEATS, MAX_FULL_SCORE_NOTES, MAX_FULL_SCORE_TRACKS, validateComposition, type CompositionNote, type CompositionTrack, type MusicalComposition } from './composition';
import { musicXmlZipReader } from './scoreImportZip';

export type ScoreImportResult = { score: MusicalComposition; warnings: string[] };
type Tempo = { beat: number; bpm: number };
type ImportTrack = { key: string; label: string };
type EventNote = Omit<CompositionNote, 'id' | 'trackId'> & { key: string };
const FILE_LIMIT = 5 * 1024 * 1024;
const EVENT_LIMIT = 150_000;
const NOTE_LIMIT = MAX_FULL_SCORE_NOTES;
const TRACK_LIMIT = MAX_FULL_SCORE_TRACKS;
const BEAT_LIMIT = MAX_FULL_SCORE_BEATS;
const VOICES: CompositionTrack['voice'][] = ['music-box', 'celestial-chime', 'haunted-organ', 'analog-pluck'];
const fail = (message: string): never => { throw new Error(message); };
const sortNotes = (a: EventNote, b: EventNote) => a.startBeat - b.startBeat || a.key.localeCompare(b.key) || a.midi - b.midi;

function finish(title: string, notes: EventNote[], tracks: ImportTrack[], tempos: Tempo[], warnings: Set<string>, declaredBeats: number): ScoreImportResult {
  if (!notes.length) fail('No playable pitched notes were found.');
  if (notes.length > NOTE_LIMIT) fail(`The file contains more than ${NOTE_LIMIT.toLocaleString()} notes.`);
  if (notes.some(n => !Number.isFinite(n.startBeat) || n.startBeat < 0 || !Number.isFinite(n.durationBeats) || n.durationBeats <= 0 || n.startBeat + n.durationBeats > BEAT_LIMIT)) fail('The file contains invalid or excessively long note timing.');
  const used = new Set(notes.map(note => note.key));
  const active = tracks.filter(t => used.has(t.key));
  if (active.length > TRACK_LIMIT) fail(`This score has more than ${TRACK_LIMIT} pitched tracks or parts.`);
  const byKey = new Map(active.map((track, i) => [track.key, `import-part-${i + 1}`]));
  const lengthBeats = Math.max(declaredBeats, notes.reduce((end, note) => Math.max(end, note.startBeat + note.durationBeats), 0));
  if (!Number.isFinite(lengthBeats) || lengthBeats <= 0 || lengthBeats > BEAT_LIMIT) fail(`The imported song exceeds the supported ${BEAT_LIMIT}-beat limit.`);
  const changes = new Map<number, number>([[0, 120]]);
  const explicitTempos = new Set<number>();
  for (const t of tempos) {
    if (t.beat < 0 || !Number.isFinite(t.beat) || !Number.isFinite(t.bpm) || t.bpm < 10 || t.bpm > 400) fail('The score includes a tempo outside the supported 10–400 BPM range.');
    if (t.beat >= lengthBeats) continue;
    if (explicitTempos.has(t.beat) && changes.get(t.beat) !== t.bpm) warnings.add('Conflicting tempo markings at one beat were resolved in file order.');
    explicitTempos.add(t.beat);
    changes.set(t.beat, t.bpm);
  }
  let last: number | undefined;
  const tempoMap = [...changes].sort((a, b) => a[0] - b[0]).filter(([, bpm]) => {
    if (last === bpm) return false;
    last = bpm;
    return true;
  }).map(([beat, bpm]) => ({ beat, bpm }));
  warnings.add('Imported tracks use Harmoglyph synth voices, not the source instrument samples.');
  const score: MusicalComposition = {
    id: 'imported', title: title.trim().slice(0, 60) || 'Imported score', bpm: tempoMap[0].bpm,
    beatsPerBar: 4, tuning: '12tet', referenceMidi: 60, format: 'full-song', tempoMap, lengthBeats,
    tracks: active.map((t, i) => ({ id: byKey.get(t.key)!, label: t.label.slice(0, 60), voice: VOICES[i % VOICES.length] })),
    notes: notes.sort(sortNotes).map(({ key, ...note }, i) => ({ ...note, id: `import-note-${i + 1}`, trackId: byKey.get(key)! })),
  };
  const problems = validateComposition(score);
  if (problems.length) fail(problems[0]);
  return { score, warnings: [...warnings] };
}

class MidiReader {
  pos: number;
  constructor(readonly bytes: Uint8Array, start = 0, readonly end = bytes.length) { this.pos = start; }
  byte(): number {
    if (this.pos >= this.end) fail('The MIDI file is truncated.');
    return this.bytes[this.pos++];
  }
  number(length: number): number {
    let n = 0;
    for (let i = 0; i < length; i++) n = n * 256 + this.byte();
    return n;
  }
  text(length: number): string { return new TextDecoder().decode(this.take(length)); }
  take(length: number): Uint8Array {
    if (length > this.end - this.pos) fail('The MIDI file declares a chunk past the end of the file.');
    const bytes = this.bytes.subarray(this.pos, this.pos + length);
    this.pos += length;
    return bytes;
  }
  vlq(): number {
    let n = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.byte();
      n = n * 128 + (b & 127);
      if (b < 128) return n;
    }
    return fail('Invalid MIDI variable-length number.');
  }
}

export function parseMidiScore(bytes: Uint8Array, fallbackTitle = 'Imported MIDI'): ScoreImportResult {
  if (bytes.length > FILE_LIMIT) fail('The MIDI file exceeds 5 MiB.');
  const r = new MidiReader(bytes);
  if (r.text(4) !== 'MThd') fail('Not a Standard MIDI file.');
  const headerLength = r.number(4);
  if (headerLength < 6) fail('Invalid MIDI header.');
  const header = new MidiReader(r.take(headerLength));
  const format = header.number(2), count = header.number(2), ppq = header.number(2);
  if (format > 1 || (format === 0 && count !== 1)) fail('Only Standard MIDI formats 0 and 1 are supported; format 2 uses independent sequences.');
  if (!count || count > 128 || !ppq || ppq & 0x8000) fail('Unsupported MIDI header: up to 128 file tracks and PPQ timing are supported (not SMPTE).');
  const notes: EventNote[] = [], tracks: ImportTrack[] = [], tempos: Tempo[] = [];
  const warnings = new Set<string>();
  let events = 0, declaredBeats = 0;
  for (let track = 0; track < count; track++) {
    if (r.text(4) !== 'MTrk') fail('Expected a MIDI track chunk.');
    const t = new MidiReader(r.take(r.number(4)));
    let ticks = 0, running = 0, trackName = '', ended = false;
    const keys = new Set<number>();
    const open = new Map<number, { pending: { tick: number; velocity: number }[]; head: number }>();
    let activeCount = 0;
    for (; t.pos < t.end;) {
      if (++events > EVENT_LIMIT) fail('The MIDI file has too many events.');
      ticks += t.vlq();
      let status = t.byte();
      if (status < 128) {
        if (!running) fail('Unexpected MIDI running status.');
        t.pos--; status = running;
      }
      if (status === 0xff) {
        running = 0;
        const kind = t.byte(), data = t.take(t.vlq());
        if (kind === 0x2f) {
          if (data.length !== 0) fail('Invalid MIDI end-of-track event.');
          ended = true;
          break;
        }
        if (kind === 3) trackName = new TextDecoder().decode(data).replace(/[\u0000-\u001f\u007f]/g, '').trim();
        if (kind === 0x51) {
          if (data.length !== 3) fail('Invalid MIDI tempo event.');
          const micros = data[0] * 65536 + data[1] * 256 + data[2];
          tempos.push({ beat: ticks / ppq, bpm: 60_000_000 / micros });
        }
        if (kind === 0x58) {
          if (data.length !== 4 || !data[0]) fail('Invalid MIDI time-signature meta event.');
          if (data[0] !== 4 || data[1] !== 2) warnings.add('Original rhythmic timing is kept; the Studio display uses a 4/4 grid.');
        }
        continue;
      }
      if (status === 0xf0 || status === 0xf7) { running = 0; t.take(t.vlq()); continue; }
      if (status >= 0xf0) fail('Unsupported MIDI system event.');
      running = status;
      const kind = status & 240, channel = status & 15;
      const pitch = t.byte(), value = kind === 0xc0 || kind === 0xd0 ? 0 : t.byte();
      if (pitch >= 128 || value >= 128) fail('Invalid MIDI data byte.');
      if (kind === 0xb0 && pitch === 64) warnings.add('Sustain pedal messages are not synthesized; note-on and note-off timing is preserved.');
      if (kind !== 0x80 && kind !== 0x90) continue;
      if (channel === 9) { warnings.add('MIDI channel 10 percussion is omitted; pitched channels are unchanged.'); continue; }
      const noteKey = channel * 128 + pitch;
      const queue = open.get(noteKey) ?? { pending: [], head: 0 };
      if (kind === 0x90 && value > 0) {
        if (++activeCount > NOTE_LIMIT) fail('Too many simultaneous MIDI notes.');
        queue.pending.push({ tick: ticks, velocity: value / 127 });
        open.set(noteKey, queue);
      } else {
        const start = queue.pending[queue.head++];
        if (!start) { warnings.add('Unmatched MIDI note-off messages were ignored.'); continue; }
        activeCount--;
        if (queue.head === queue.pending.length) open.delete(noteKey);
        if (ticks === start.tick) { warnings.add('Zero-duration MIDI notes were omitted.'); continue; }
        keys.add(channel);
        if (notes.length >= NOTE_LIMIT) fail('The MIDI file has too many notes.');
        notes.push({ key: `${track}:${channel}`, midi: pitch, startBeat: start.tick / ppq, durationBeats: (ticks - start.tick) / ppq, velocity: start.velocity });
      }
    }
    if (!ended) fail('A MIDI track is missing its end marker.');
    if (open.size) fail('A MIDI track contains unterminated notes.');
    declaredBeats = Math.max(declaredBeats, ticks / ppq);
    for (const channel of keys) tracks.push({ key: `${track}:${channel}`, label: trackName ? `${trackName}${keys.size > 1 ? ` · Ch ${channel + 1}` : ''}` : `Track ${track + 1} · Ch ${channel + 1}` });
  }
  return finish(fallbackTitle, notes, tracks, tempos, warnings, declaredBeats);
}

type XNode = { name: string; qname: string; attributes: Record<string, string>; children: XNode[]; text: string };
const ncname = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;
const local = (qname: string) => qname.split(':').at(-1)!;
const child = (node: XNode | undefined, name: string) => node?.children.find(n => n.name === name);
const children = (node: XNode | undefined, name: string) => node?.children.filter(n => n.name === name) ?? [];
const content = (node: XNode | undefined) => node?.text.trim() ?? '';
const xmlNumber = (value: string, meaning: string): number => {
  if (!value || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value) || !Number.isFinite(Number(value))) fail(`Invalid MusicXML ${meaning}.`);
  return Number(value);
};

function entities(raw: string): string {
  const names: Record<string, string> = { amp: '&', lt: '<', gt: '>', apos: "'", quot: '"' };
  return raw.replace(/&(?:([^;&<\s]+);)?/g, (_, name: string | undefined) => {
    if (name && Object.hasOwn(names, name)) return names[name];
    if (name && /^#(?:\d+|x[0-9a-f]+)$/i.test(name)) {
      const hex = name[1]?.toLowerCase() === 'x';
      const cp = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff)) return String.fromCodePoint(cp);
    }
    return fail('MusicXML contains an unsupported or malformed XML entity.');
  });
}

/** A bounded XML reader; no external entities, DTD, processing instructions or network lookups. */
function xmlTree(xml: string): XNode {
  if (xml.length > FILE_LIMIT) fail('The MusicXML file exceeds 5 MiB.');
  const doc: XNode = { name: '', qname: '', attributes: Object.create(null), children: [], text: '' };
  const stack = [doc];
  const tag = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(?:"[^"]*"|'[^']*'|[^"'<>])*>/g;
  let pos = 0, elements = 0;
  const attachText = (text: string) => {
    if (text.includes('<')) fail('Malformed MusicXML markup.');
    if (stack.length === 1 && text.trim()) fail('Unexpected text outside the MusicXML document.');
    if (text.trim()) stack.at(-1)!.text += entities(text);
  };
  for (const m of xml.matchAll(tag)) {
    attachText(xml.slice(pos, m.index));
    const token = m[0];
    pos = m.index + token.length;
    if (token.startsWith('<!--')) continue;
    if (token.startsWith('<![CDATA[')) {
      if (stack.length === 1) fail('Unexpected CDATA outside the MusicXML document.');
      stack.at(-1)!.text += token.slice(9, -3);
      continue;
    }
    if (token.startsWith('<?')) {
      if (/^<\?xml\s/i.test(token) && stack.length === 1 && !doc.children.length) continue;
      fail('MusicXML processing instructions are unsupported.');
    }
    if (token.startsWith('<!')) fail('MusicXML DTDs and declarations are unsupported. Export without a DOCTYPE.');
    if (token.startsWith('</')) {
      if (stack.length === 1 || stack.at(-1)!.qname !== token.slice(2, -1).trim()) fail('Mismatched MusicXML closing tag.');
      stack.pop();
      continue;
    }
    if (++elements > EVENT_LIMIT || stack.length > 64) fail('MusicXML exceeds safe XML complexity limits.');
    const closed = token.endsWith('/>');
    const body = token.slice(1, closed ? -2 : -1);
    const nameMatch = /^([^\s]+)([\s\S]*)$/.exec(body);
    if (!nameMatch || !ncname.test(nameMatch[1])) fail('Invalid MusicXML element name.');
    const [, qname, attrs] = nameMatch!;
    const node: XNode = { name: local(qname), qname, attributes: Object.create(null), children: [], text: '' };
    let rest = attrs.trim();
    while (rest) {
      const a = /^([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')(?=\s|$)/.exec(rest);
      if (!a || !ncname.test(a[1]) || Object.hasOwn(node.attributes, a[1])) fail('Invalid MusicXML attributes.');
      node.attributes[a![1]] = entities(a![2] ?? a![3]);
      rest = rest.slice(a![0].length).trimStart();
    }
    stack.at(-1)!.children.push(node);
    if (!closed) stack.push(node);
  }
  attachText(xml.slice(pos));
  if (stack.length !== 1 || doc.children.length !== 1) fail('The MusicXML document has an unclosed or missing root element.');
  return doc.children[0];
}

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const beatUnit: Record<string, number> = { whole: 4, half: 2, quarter: 1, eighth: .5, '16th': .25, '32nd': .125 };

export function parseMusicXmlScore(xml: string, fallbackTitle = 'Imported MusicXML'): ScoreImportResult {
  if (xml.length > FILE_LIMIT) fail('The MusicXML file exceeds 5 MiB.');
  // Standard MusicXML tools often insert the benign, exact public DTD locator. Strip only that
  // recognized external locator; arbitrary declarations, subsets and undeclared entities fail closed.
  const xmlWithoutKnownDocType = xml.replace(/<!DOCTYPE\s+score-partwise\s+PUBLIC\s+["']-\/\/Recordare\/\/DTD MusicXML [\d.]+ Partwise\/\/EN["']\s+["']https?:\/\/www\.musicxml\.org\/dtds\/partwise\.dtd["']\s*>/, '');
  const root = xmlTree(xmlWithoutKnownDocType);
  if (root.name !== 'score-partwise') fail('Only partwise, uncompressed MusicXML scores are supported.');
  const title = content(child(root, 'movement-title')) || content(child(child(root, 'work'), 'work-title')) || fallbackTitle;
  const notes: EventNote[] = [], tracks: ImportTrack[] = [], tempos: Tempo[] = [];
  const warnings = new Set<string>();
  const partNames = new Map(children(child(root, 'part-list'), 'score-part').map(n => [n.attributes.id, content(child(n, 'part-name'))]));
  const ids = new Set<string>();
  const parts = children(root, 'part');
  const measureLengths: number[] = [];
  let declaredBeats = 0;
  if (parts.length > TRACK_LIMIT) fail(`This MusicXML file exceeds ${TRACK_LIMIT} parts.`);
  for (const [index, part] of parts.entries()) {
    const partId = part.attributes.id || `p${index + 1}`;
    if (ids.has(partId)) fail('Duplicate MusicXML part IDs.');
    ids.add(partId);
    tracks.push({ key: partId, label: partNames.get(partId) || `Part ${index + 1}` });
    let measureStart = 0, divisions = 1, meterBeats = 4, dynamics = .74, transpose = 0;
    const ties = new Map<string, EventNote>();
    const measures = children(part, 'measure');
    if (index > 0 && measures.length !== measureLengths.length) fail('MusicXML parts must have the same count of aligned measures.');
    for (const [measureIndex, measure] of measures.entries()) {
      let cursor = 0, maxCursor = 0, prevOnset: number | undefined;
      for (const item of measure.children) {
        if (item.name === 'attributes') {
          const d = content(child(item, 'divisions'));
          if (d) {
            divisions = xmlNumber(d, 'divisions');
            if (divisions <= 0) fail('MusicXML divisions must be positive.');
          }
          const time = child(item, 'time');
          if (time) {
            const b = children(time, 'beats'), bt = children(time, 'beat-type');
            if (b.length !== bt.length) fail('Unsupported MusicXML time signature.');
            const meter = b.reduce((sum, n, i) => {
              const numerator = content(n).split('+').reduce((total, v) => total + xmlNumber(v.trim(), 'beats'), 0);
              const denominator = xmlNumber(content(bt[i]), 'beat type');
              if (numerator <= 0 || denominator <= 0) fail('Invalid MusicXML time signature.');
              return sum + numerator * 4 / denominator;
            }, 0);
            if (meter > 0) meterBeats = meter;
            if (meterBeats !== 4) warnings.add('Original rhythmic timing is kept; the Studio display uses a 4/4 grid.');
          }
          const trans = child(item, 'transpose');
          if (trans) {
            if (trans.attributes.number) fail('Staff-specific MusicXML transposition is unsupported.');
            const c = content(child(trans, 'chromatic')), octaves = content(child(trans, 'octave-change'));
            transpose = (c ? xmlNumber(c, 'transposition') : 0) + (octaves ? xmlNumber(octaves, 'octave transposition') * 12 : 0);
            if (child(trans, 'double')) fail('Doubled MusicXML transposition is unsupported.');
          }
          continue;
        }
        if (item.name === 'backup' || item.name === 'forward') {
          const duration = xmlNumber(content(child(item, 'duration')), 'cursor duration') / divisions;
          if (duration <= 0) fail('MusicXML cursor duration must be positive.');
          cursor += duration * (item.name === 'backup' ? -1 : 1);
          if (cursor < -.000001) fail('MusicXML voice cursor moved before the start of its measure.');
          cursor = Math.max(0, cursor);
          maxCursor = Math.max(maxCursor, cursor);
          prevOnset = undefined;
          continue;
        }
        if (item.name === 'direction' || item.name === 'sound') {
          const sound = item.name === 'sound' ? item : child(item, 'sound');
          const tempo = sound?.attributes.tempo;
          const metronome = child(child(item, 'direction-type'), 'metronome');
          const perMinute = content(child(metronome, 'per-minute'));
          const unit = beatUnit[content(child(metronome, 'beat-unit'))];
          const dotted = children(metronome, 'beat-unit-dot').length;
          const offset = content(child(item, 'offset'));
          const at = measureStart + cursor + (offset ? xmlNumber(offset, 'direction offset') / divisions : 0);
          if (tempo) tempos.push({ beat: at, bpm: xmlNumber(tempo, 'tempo') });
          else if (perMinute && unit && /^(?:\d+\.?\d*|\.\d+)$/.test(perMinute)) tempos.push({ beat: at, bpm: xmlNumber(perMinute, 'metronome tempo') * unit * (2 - Math.pow(.5, dotted)) });
          else if (metronome) warnings.add('A symbolic or ranged MusicXML metronome marking was not converted to a numeric tempo.');
          if (sound?.attributes.dynamics) dynamics = Math.max(.01, Math.min(1, xmlNumber(sound.attributes.dynamics, 'dynamics') / 100));
          if (sound && ['dacapo', 'dalsegno', 'tocoda', 'fine'].some(key => sound.attributes[key])) warnings.add('Score jumps and repeats are not unfolded; measures remain in written order.');
          continue;
        }
        if (item.name === 'barline' && (child(item, 'repeat') || child(item, 'ending'))) {
          warnings.add('Score jumps and repeats are not unfolded; measures remain in written order.');
        }
        if (item.name !== 'note') continue;
        if (child(item, 'grace')) { warnings.add('MusicXML grace notes are omitted.'); continue; }
        const duration = xmlNumber(content(child(item, 'duration')), 'note duration') / divisions;
        if (duration <= 0) fail('MusicXML note duration must be positive.');
        const chord = !!child(item, 'chord');
        if (chord && prevOnset === undefined) fail('A MusicXML chord has no preceding note.');
        const onset = chord ? prevOnset! : cursor;
        prevOnset = onset;
        if (!chord) cursor += duration;
        maxCursor = Math.max(maxCursor, onset + duration);
        if (child(item, 'rest')) continue;
        const pitch = child(item, 'pitch');
        if (!pitch) {
          if (child(item, 'unpitched')) { warnings.add('MusicXML unpitched percussion is omitted; pitched parts are unchanged.'); continue; }
          fail('A MusicXML note has no pitch or rest.');
        }
        const step = content(child(pitch, 'step')), octave = xmlNumber(content(child(pitch, 'octave')), 'octave');
        const alt = content(child(pitch, 'alter'));
        const midi = 12 * (octave + 1) + STEP[step] + (alt ? xmlNumber(alt, 'alteration') : 0) + transpose;
        if (!Number.isInteger(midi) || midi < 0 || midi > 127) fail('MusicXML pitches must map to whole MIDI notes 0–127; microtones are not supported.');
        const absolute = measureStart + onset;
        const tieKey = `${content(child(item, 'voice'))}:${content(child(item, 'staff'))}:${midi}`;
        const tieTypes = new Set([...children(item, 'tie'), ...children(child(item, 'notations'), 'tied')].map(node => node.attributes.type));
        const starts = tieTypes.has('start') || tieTypes.has('continue');
        const stops = tieTypes.has('stop') || tieTypes.has('continue');
        const pending = ties.get(tieKey);
        if (stops && pending) {
          if (Math.abs(pending.startBeat + pending.durationBeats - absolute) > .000001) fail('A MusicXML tie does not join contiguous notes.');
          pending.durationBeats = absolute + duration - pending.startBeat;
          if (!starts) ties.delete(tieKey);
          continue;
        }
        if (pending) fail('A MusicXML tie begins before the previous tie ended.');
        if (stops) warnings.add('A tie without its starting note was played as written.');
        if (notes.length >= NOTE_LIMIT) fail('The MusicXML file has too many notes.');
        const velocity = item.attributes.dynamics ? Math.max(.01, Math.min(1, xmlNumber(item.attributes.dynamics, 'note dynamics') / 100)) : dynamics;
        const note = { key: partId, midi, startBeat: absolute, durationBeats: duration, velocity };
        notes.push(note);
        if (starts) ties.set(tieKey, note);
      }
      const measureLength = maxCursor || meterBeats;
      if (index === 0) measureLengths.push(measureLength);
      else if (Math.abs(measureLengths[measureIndex] - measureLength) > .000001) fail('MusicXML parts have inconsistent measure lengths; export with explicit rests to align the parts.');
      measureStart += measureLengths[measureIndex];
    }
    if (ties.size) warnings.add('An ending tie had no continuation; its available duration was retained.');
    declaredBeats = Math.max(declaredBeats, measureStart);
  }
  return finish(title, notes, tracks, tempos, warnings, declaredBeats);
}

function decodeXml(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  try { return new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch { return fail('MusicXML must be UTF-8 or BOM-marked UTF-16 text.'); }
}

export async function importScore(file: File): Promise<ScoreImportResult> {
  if (!file.size || file.size > FILE_LIMIT) fail('Choose a non-empty MIDI or MusicXML file no bigger than 5 MiB.');
  const title = file.name.replace(/\.[^.]+$/, '');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.midi?$/i.test(file.name) || (bytes[0] === 77 && bytes[1] === 84 && bytes[2] === 104 && bytes[3] === 100)) return parseMidiScore(bytes, title);
  if (/\.(?:musicxml|xml)$/i.test(file.name)) return parseMusicXmlScore(decodeXml(bytes), title);
  if (/\.mxl$/i.test(file.name)) {
    const read = musicXmlZipReader(bytes);
    const manifest = xmlTree(decodeXml(await read('META-INF/container.xml')));
    if (manifest.name !== 'container') return fail('Invalid .mxl container manifest.');
    const roots = children(child(manifest, 'rootfiles'), 'rootfile');
    const root = roots.find(node => node.attributes['media-type'] === 'application/vnd.recordare.musicxml+xml') ??
      roots.find(node => /\.(?:musicxml|xml)$/i.test(node.attributes['full-path'] ?? ''));
    if (!root?.attributes['full-path']) return fail('The .mxl manifest does not name a MusicXML score.');
    return parseMusicXmlScore(decodeXml(await read(root.attributes['full-path'])), title);
  }
  return fail('Choose a Standard MIDI (.mid/.midi) or MusicXML (.musicxml/.xml/.mxl) file.');
}
