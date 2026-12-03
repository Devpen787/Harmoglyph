function bigEndian(n: number, width: number): number[] {
  return Array.from({ length: width }, (_, index) => (n >>> ((width - 1 - index) * 8)) & 255);
}
function vlq(n: number): number[] {
  const bytes = [n & 127];
  while (n >>= 7) bytes.unshift((n & 127) | 128);
  return bytes;
}
const asci = (s: string) => Array.from(s, c => c.charCodeAt(0));
const hex = (n: number) => [n >>> 16, (n >>> 8) & 255, n & 255];
const midiEvent = (delta: number, data: number[]) => [...vlq(delta), ...data];
const tempo = (micros: number) => [0xff, 0x51, 3, ...hex(micros)];
export const eot = [0xff, 0x2f, 0];
export const makeMidiFile = (format: number, tracks: number[][], ppq = 480) => new Uint8Array([
  ...asci('MThd'), ...bigEndian(6, 4), ...bigEndian(format, 2), ...bigEndian(tracks.length, 2), ...bigEndian(ppq, 2),
  ...tracks.flatMap(t => [...asci('MTrk'), ...bigEndian(t.length, 4), ...t]),
]);

export function longMidiFixture() {
  const conductor = [
    ...midiEvent(0, tempo(500000)),
    ...midiEvent(192 * 480, tempo(600000)),
    ...midiEvent(192 * 480, eot),
  ];
  const melody = [...midiEvent(0, [0xff, 3, 4, ...asci('Lead')])];
  for (let i = 0; i < 95; i++) {
    melody.push(...midiEvent(i === 0 ? 60 : 4 * 480 - 180, [0x90, 60 + i % 8, 100]),
      ...midiEvent(0, [64 + i % 8, 80]), // Running status, simultaneous chord.
      ...midiEvent(180, [0x80, 60 + i % 8, 0]),
      ...midiEvent(0, [64 + i % 8, 0]));
  }
  melody.push(...midiEvent(0, eot));
  const answer = [
    ...midiEvent(120, [0x91, 48, 86]),
    ...midiEvent(240, [0x91, 48, 0]),
    ...midiEvent(0, eot),
  ];
  return makeMidiFile(1, [conductor, melody, answer]);
}

const pitch = (step: string, octave = 4) => `<pitch><step>${step}</step><octave>${octave}</octave></pitch>`;
const n = (step: string, units: number, extras = '', voice = 1) => `<note>${pitch(step)}<duration>${units}</duration><voice>${voice}</voice>${extras}</note>`;
const rest = (units: number) => `<note><rest/><duration>${units}</duration></note>`;
export function longMusicXmlFixture() {
  const attrs = '<attributes><divisions>12</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
  const lead: string[] = [], harmony: string[] = [];
  for (let i = 0; i < 96; i++) {
    const first = i === 0 ? `${attrs}<direction><sound tempo="120"/></direction>` : '';
    const changedTempo = i === 48 ? '<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>100</per-minute></metronome></direction-type></direction>' : '';
    const line = i === 0 ? n('C', 4) + n('E', 4, '<chord/>') + n('F', 44, '<tie type="start"/>')
      : i === 1 ? n('F', 12, '<tie type="stop"/>') + rest(36)
      : i === 95 ? rest(48) : n('G', 24) + rest(24);
    lead.push(`<measure number="${i+1}">${first}${changedTempo}${line}</measure>`);
    const answer = i === 0 ? `${attrs}${rest(48)}<backup><duration>48</duration></backup>${n('D', 12, '', 2)}${rest(36)}` : n('A', 48);
    harmony.push(`<measure number="${i+1}">${answer}</measure>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><work><work-title>Two &amp; a score</work-title></work>
<part-list><score-part id="P1"><part-name>Lead</part-name></score-part><score-part id="P2"><part-name>Answer</part-name></score-part></part-list>
<part id="P1">${lead.join('')}</part><part id="P2">${harmony.join('')}</part></score-partwise>`;
}
