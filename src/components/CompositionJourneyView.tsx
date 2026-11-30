import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Box, Download, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { chimeraAudio } from '../engine/audioSynth';
import {
  COMPOSITION_PRESETS, MAX_COMPOSITION_BEATS, canProjectToSpreadsheet,
  cloneComposition, midiToHz, noteAsSynthStep, noteName, projectToSpreadsheet,
  sortedNotes, totalBeats, validateComposition, type CompositionNote, type MusicalComposition,
} from '../engine/composition';
import { beatAtAudioTime, CompositionLookaheadCursor, planCompositionTimeline } from '../engine/compositionTimeline';
import { computeCurrentFrame, describeCurrentNote } from '../engine/compositionCurrent';
import { ribbonSegments } from '../engine/compositionMotion';
import { buildFilamentLayer, FILAMENT_PALETTE, type FilamentLayer } from '../engine/filamentMaterial';
import { LEAP_DIALOGUE_ANCHOR_BEATS } from '../engine/scoreSculpture';
import { ScoreSculptureView } from './ScoreSculptureView';
import './CompositionJourneyView.css';

interface Props {
  composition: MusicalComposition;
  onChange: (next: MusicalComposition) => void;
  onOpenInstrument: (composition: MusicalComposition, projection: ReturnType<typeof projectToSpreadsheet>) => void;
}

interface ActiveTransport {
  originAudioSeconds: number;
  fromBeat: number;
  cursor: CompositionLookaheadCursor;
}

const featuredPiece = COMPOSITION_PRESETS.find((preset) => preset.id === 'leap-dialogue')!;
const NO_ANCHORS: number[] = [];
const MIDI_OPTIONS = Array.from({ length: 37 }, (_, i) => 48 + i);
const DURATION_OPTIONS = [.5, 1, 1.5, 2, 3, 4];
const fileStem = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'harmoglyph';

function frameArtwork(layer: FilamentLayer | null) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const strand of layer?.strands ?? []) {
    for (const [x, y] of strand.points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (!Number.isFinite(minX)) return '0 0 600 360';
  const width = Math.max(150, maxX - minX + 80);
  const height = Math.max(124, maxY - minY + 80);
  return `${(minX + maxX - width) / 2} ${(minY + maxY - height) / 2} ${width} ${height}`;
}

function download(data: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function CompositionJourneyView({ composition, onChange, onOpenInstrument }: Props) {
  const [editing, setEditing] = useState(false);
  const [selectedId, setSelectedId] = useState(composition.notes[0]?.id ?? '');
  const [activeTrack, setActiveTrack] = useState(composition.tracks[0]?.id ?? 'lead');
  const [addPitch, setAddPitch] = useState(67);
  const [addDuration, setAddDuration] = useState(1);
  const [sculpture, setSculpture] = useState(false);
  const [motionPaused, setMotionPaused] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [showComplete, setShowComplete] = useState(true);
  const [playhead, setPlayhead] = useState(0);
  const [audioError, setAudioError] = useState('');
  const transportRef = useRef<ActiveTransport | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const editorRef = useRef<HTMLElement | null>(null);
  const galleryButtonRef = useRef<HTMLButtonElement | null>(null);

  const piece = editing ? composition : featuredPiece;
  const notes = useMemo(() => sortedNotes(piece), [piece]);
  const invalid = useMemo(() => validateComposition(piece), [piece]);
  const span = totalBeats(piece);
  const progress = showComplete ? span : playhead;
  const selected = notes.find((note) => note.id === selectedId) ?? notes[0];
  const activeNotes = notes.filter((note) => note.trackId === activeTrack);
  const noteMotion = useMemo(() => editing && selected && !invalid.length ? describeCurrentNote(piece, selected.id) : null, [editing, piece, selected, invalid]);
  const completeFrame = useMemo(() => invalid.length ? null : computeCurrentFrame(piece, span), [piece, span, invalid]);
  const completeLayer = useMemo(() => completeFrame && buildFilamentLayer(piece, completeFrame, completeFrame, { variant: 'volume' }), [piece, completeFrame]);
  const viewBox = useMemo(() => frameArtwork(completeLayer), [completeLayer]);
  const frame = useMemo(() => showComplete ? completeFrame : completeFrame && computeCurrentFrame(piece, progress), [completeFrame, piece, progress, showComplete]);
  const layer = useMemo(() => showComplete ? completeLayer : frame && completeFrame && buildFilamentLayer(piece, frame, completeFrame, { variant: 'volume' }), [piece, frame, completeFrame, completeLayer, showComplete]);
  const segments = useMemo(() => editing ? frame?.tracks.flatMap(ribbonSegments) ?? [] : [], [editing, frame]);
  const ambient = !editing && showComplete && !motionPaused;
  const viewName = sculpture ? 'Artwork' : 'Sculpture';

  const stopTransport = () => {
    setPlaying(false);
    transportRef.current = null;
    chimeraAudio.stopScheduledNotes();
  };

  const commit = (next: MusicalComposition, fromPreset = false) => {
    stopTransport();
    setPlayhead(0);
    setShowComplete(true);
    onChange(fromPreset ? next : { ...next, id: 'custom' });
  };

  const updateNote = (id: string, change: Partial<CompositionNote>) => {
    commit({ ...composition, notes: composition.notes.map((note) => note.id === id ? { ...note, ...change } : note) });
  };

  const choosePreset = (id: string) => {
    const preset = COMPOSITION_PRESETS.find((item) => item.id === id);
    if (!preset) return;
    const next = cloneComposition(preset);
    commit(next, true);
    setSelectedId(next.notes[0]?.id ?? '');
    setActiveTrack(next.tracks[0].id);
  };

  const audition = (note: CompositionNote) => {
    setSelectedId(note.id);
    const track = composition.tracks.find((t) => t.id === note.trackId);
    chimeraAudio.triggerStep(noteAsSynthStep(note, composition.bpm), track?.voice ?? 'music-box', 'harmonic-sine', 0);
  };

  const addNote = () => {
    const trackNotes = notes.filter((note) => note.trackId === activeTrack);
    const startBeat = Math.max(0, ...trackNotes.map((note) => note.startBeat + note.durationBeats));
    if (startBeat + addDuration > MAX_COMPOSITION_BEATS) return;
    const id = `${activeTrack}-${Date.now()}-${composition.notes.length + 1}`;
    commit({ ...composition, notes: [...composition.notes, { id, trackId: activeTrack, midi: addPitch, startBeat, durationBeats: addDuration, velocity: .78 }] });
    setSelectedId(id);
  };

  const addTrack = () => {
    if (composition.tracks.length >= 3) return;
    const id = `voice-${composition.tracks.length + 1}`;
    commit({ ...composition, tracks: [...composition.tracks, { id, label: `Voice ${composition.tracks.length + 1}`, voice: 'celestial-chime' }] });
    setActiveTrack(id);
  };

  const play = () => {
    if (playing) { stopTransport(); return; }
    if (invalid.length || !notes.length) return;
    const start = showComplete || playhead >= span ? 0 : playhead;
    // Unlock the AudioContext in the explicit user gesture and reserve a short lead.
    const origin = chimeraAudio.preparePlayback(0.15);
    if (origin === null) {
      setAudioError('Audio could not start. Try Play again.');
      return;
    }
    setAudioError('');
    chimeraAudio.stopScheduledNotes();
    transportRef.current = {
      originAudioSeconds: origin,
      fromBeat: start,
      cursor: new CompositionLookaheadCursor(planCompositionTimeline(piece, start)),
    };
    setShowComplete(false);
    setPlayhead(start);
    setPlaying(true);
  };

  useEffect(() => {
    if (!playing) return;
    const session = transportRef.current;
    if (!session) return;

    const scheduleUpcoming = () => {
      const audioNow = chimeraAudio.getAudioClockTime();
      if (audioNow === null) return;
      // A 180ms look-ahead tolerates moderately delayed JS callbacks while
      // native Web Audio controls the actual onset timestamps.
      const upcoming = session.cursor.pull(audioNow - session.originAudioSeconds, 0.18);
      for (const event of upcoming) {
        const voice = piece.tracks.find((t) => t.id === event.note.trackId)?.voice ?? 'music-box';
        chimeraAudio.scheduleStepAt(
          noteAsSynthStep(event.note, piece.bpm),
          session.originAudioSeconds + event.startOffsetSeconds,
          voice,
          'harmonic-sine',
          0,
        );
      }
    };

    scheduleUpcoming();
    const scheduler = window.setInterval(scheduleUpcoming, 30);
    let frame = 0;
    const tick = () => {
      const audioNow = chimeraAudio.getAudioClockTime();
      if (audioNow !== null) {
        const beat = beatAtAudioTime(
          piece.bpm, session.fromBeat, session.originAudioSeconds, audioNow, span,
        );
        setPlayhead(beat);
        if (beat >= span) {
          transportRef.current = null;
          setPlaying(false);
          setShowComplete(true);
          return;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      window.clearInterval(scheduler);
      cancelAnimationFrame(frame);
    };
  }, [playing, piece, span]);

  useEffect(() => {
    if (!playing) return;
    const pause = () => { if (document.hidden) stopTransport(); };
    document.addEventListener('visibilitychange', pause);
    return () => document.removeEventListener('visibilitychange', pause);
    // The playback session is stable while playing. Editing the score calls commit().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  // Prevent scheduled notes from leaking into another route on unmount.
  useEffect(() => () => chimeraAudio.stopScheduledNotes(), []);

  const switchMode = (next: boolean) => {
    stopTransport();
    setAudioError('');
    setSculpture(false);
    setShowComplete(true);
    setPlayhead(0);
    setEditing(next);
    requestAnimationFrame(() => {
      const target = next ? editorRef.current : galleryButtonRef.current;
      target?.focus({ preventScroll: true });
      if (next && window.matchMedia('(max-width: 900px)').matches) target?.scrollIntoView({ block: 'nearest' });
    });
  };

  const saveArtwork = () => {
    if (!svgRef.current) return;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const [, , width, height] = viewBox.split(' ').map(Number);
    clone.setAttribute('width', '1600');
    clone.setAttribute('height', String(Math.round(1600 * height / width)));
    clone.removeAttribute('class');
    clone.querySelectorAll('[data-transient]').forEach((element) => element.remove());
    const [left, top] = viewBox.split(' ').map(Number);
    const ground = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    ground.setAttribute('x', String(left));
    ground.setAttribute('y', String(top));
    ground.setAttribute('width', String(width));
    ground.setAttribute('height', String(height));
    ground.setAttribute('fill', '#100e0d');
    clone.prepend(ground);
    download(new XMLSerializer().serializeToString(clone), 'image/svg+xml;charset=utf-8', `${fileStem(piece.title)}-artwork.svg`);
  };

  const selectVisualNote = (note: CompositionNote) => {
    setSelectedId(note.id);
    setActiveTrack(note.trackId);
  };

  return (
    <main className={`hg-composition ${editing ? 'hg-composition--editing' : ''}`}>
      <div className="hg-workspace">
        <section className="hg-exhibit" aria-label="Song-generated artwork and performance">
          <div className="hg-caption">
            {editing && <button className="hg-back" type="button" onClick={() => switchMode(false)}><ArrowLeft size={16} /> Gallery</button>}
            <h1>{piece.title || 'Untitled piece'}</h1>
            {!editing && <p>A melody and a counterline, woven into light.</p>}
          </div>

          <div className={`hg-artboard${sculpture ? ' hg-artboard--sculpture' : ''}`}>
            {!sculpture && <svg ref={svgRef} viewBox={viewBox} role={editing ? 'group' : 'img'} aria-label={`Score-generated artwork for ${piece.title}`} className={`hg-artwork${ambient ? ' hg-artwork--floating' : ''}`}>
              <defs>
                <radialGradient id="hg-light"><stop stopColor="#fff2c8" /><stop offset=".28" stopColor="#f6c878" stopOpacity=".64" /><stop offset="1" stopColor="#f3a351" stopOpacity="0" /></radialGradient>
              </defs>
              <g aria-hidden="true">
                {layer?.strands.map((strand) => <path key={strand.key} d={strand.d} fill="none" stroke={layer.voiceHue[strand.trackId]} strokeOpacity={strand.opacity} strokeWidth={strand.width} strokeLinecap="round" strokeDasharray={strand.kind === 'rest' ? '0.4 2.2' : undefined} />)}
                {layer?.cores.map((core) => <path key={core.key} d={core.d} fill="none" stroke={FILAMENT_PALETTE.bone} strokeOpacity=".32" strokeWidth=".5" />)}
              </g>
              {ambient && completeFrame?.tracks.map((track, index) => {
                const path = track.samples.filter((_, sampleIndex) => sampleIndex % 4 === 0).map((sample) => `${sample.x},${sample.y}`).join(' L');
                return path && <circle key={track.trackId} className="hg-ambient-light" data-transient="" aria-hidden="true" r={15 - index * 2} fill="url(#hg-light)">
                  <animateMotion path={`M${path}`} dur={`${span * 120 / piece.bpm}s`} repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0;0.66;0.5;0" keyTimes="0;0.12;0.8;1" dur={`${span * 120 / piece.bpm}s`} repeatCount="indefinite" />
                </circle>;
              })}
              {!showComplete && frame?.tracks.map((track) => track.head && <circle key={track.trackId} data-transient="" aria-hidden="true" cx={track.head.x} cy={track.head.y} r={10} fill="url(#hg-light)" />)}
              {segments.map((segment, index) => {
                const note = notes.find((item) => item.id === segment.noteId);
                if (!note) return null;
                const current = selected?.id === note.id;
                return <path key={`${note.id}-${index}`} data-transient="" d={segment.d} fill="transparent" className="hg-note-target" role="button" tabIndex={0} aria-pressed={current}
                  aria-label={`Inspect ${noteName(note.midi)} at beat ${note.startBeat + 1}`} onClick={() => selectVisualNote(note)}
                  onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectVisualNote(note); } }} />;
              })}
            </svg>}
            {sculpture && <ScoreSculptureView composition={piece} depth="separated" anchorBeats={editing && piece.id === 'leap-dialogue' ? LEAP_DIALOGUE_ANCHOR_BEATS : NO_ANCHORS} />}
            {editing && !notes.length && <p className="hg-artboard-message">Add a note to begin.</p>}
          </div>

          <div className="hg-player">
            <button type="button" className="hg-button" onClick={play} disabled={!!invalid.length || !notes.length}>
              {playing ? <Pause size={17} /> : <Play size={17} />} {playing ? 'Pause music' : showComplete || !playhead ? 'Play with sound' : 'Resume music'}
            </button>
            <button type="button" className="hg-button" onClick={() => setSculpture(!sculpture)} disabled={!!invalid.length || !notes.length}>
              <Box size={17} /> {viewName}
            </button>
            {!editing && <button ref={galleryButtonRef} type="button" className="hg-button hg-button--primary" onClick={() => switchMode(true)}>
              {composition.id === 'first-mark' ? 'Make your own' : 'Continue composing'} <ArrowRight size={17} />
            </button>}
            {editing && !sculpture && showComplete && <button type="button" className="hg-button" disabled={!!invalid.length || !notes.length} onClick={saveArtwork}><Download size={17} /> Export SVG</button>}
          </div>
          {audioError && <p className="hg-status" role="status">{audioError}</p>}
          {!editing && !sculpture && showComplete && <button type="button" className="hg-motion-control" onClick={() => setMotionPaused(!motionPaused)}>{motionPaused ? 'Resume visual motion' : 'Pause visual motion'}</button>}
          {editing && <label className="hg-scrubber">
            <span>Position <span>{progress.toFixed(1)} / {span} beats</span></span>
            <input aria-label="Song position" type="range" min="0" max={span} step=".25" value={progress} onChange={(event) => { stopTransport(); setShowComplete(false); setPlayhead(Number(event.target.value)); }} />
          </label>}
        </section>

        {editing && <section ref={editorRef} tabIndex={-1} className="hg-score" aria-label="Musical score editor">
          <header className="hg-score-heading"><h2>Your score</h2><button type="button" className="hg-icon" title="Download score JSON" aria-label="Download score JSON" disabled={!!invalid.length} onClick={() => download(JSON.stringify(piece, null, 2), 'application/json', `${fileStem(piece.title)}-score.json`)}><Download size={18} /></button></header>
          <div className="hg-fields hg-fields--title">
            <label>Title<input aria-label="Composition title" value={piece.title} maxLength={60} onChange={(event) => commit({ ...piece, title: event.target.value })} /></label>
            <label>BPM<input aria-label="Composition tempo" type="number" min="40" max="240" step="1" value={piece.bpm} onChange={(event) => commit({ ...piece, bpm: Number(event.target.value) })} /></label>
          </div>
          <div className="hg-voices" aria-label="Composition tracks">
            {piece.tracks.map((track, i) => <button type="button" key={track.id} className="hg-chip" aria-pressed={track.id === activeTrack} onClick={() => { setActiveTrack(track.id); setSelectedId(notes.find((note) => note.trackId === track.id)?.id ?? ''); }}>
              <span aria-hidden="true" style={{ color: FILAMENT_PALETTE.voices[i] }}>●</span> {track.label}
            </button>)}
            {piece.tracks.length < 3 && <button type="button" className="hg-chip" onClick={addTrack}><Plus size={15} /> Voice</button>}
          </div>
          <div className="hg-notes" aria-label="Editable note sequence">
            {activeNotes.map((note) => <button type="button" className="hg-note" key={note.id} onClick={() => audition(note)} aria-pressed={selected?.id === note.id} aria-label={`Select and hear ${noteName(note.midi)} at beat ${note.startBeat + 1}`}><strong>{noteName(note.midi)}</strong><span>Beat {note.startBeat + 1}</span></button>)}
            {!activeNotes.length && <p>Add the first note for this voice.</p>}
          </div>
          <div className="hg-fields hg-fields--add">
            <label>Pitch<select aria-label="Pitch of new note" value={addPitch} onChange={(event) => setAddPitch(Number(event.target.value))}>{MIDI_OPTIONS.map((midi) => <option key={midi} value={midi}>{noteName(midi)}</option>)}</select></label>
            <label>Beats<select aria-label="Duration of new note" value={addDuration} onChange={(event) => setAddDuration(Number(event.target.value))}>{DURATION_OPTIONS.map((duration) => <option key={duration} value={duration}>{duration}</option>)}</select></label>
            <button type="button" className="hg-button hg-button--primary" onClick={addNote} disabled={Math.max(0, ...activeNotes.map((note) => note.startBeat + note.durationBeats)) + addDuration > MAX_COMPOSITION_BEATS}><Plus size={15} /> Add note</button>
          </div>
          {selected && selected.trackId === activeTrack && <details className="hg-details">
            <summary>Edit {noteName(selected.midi)} · Beat {selected.startBeat + 1}</summary>
            <div className="hg-fields">
              <label>Pitch<select aria-label="Selected note pitch" value={selected.midi} onChange={(event) => updateNote(selected.id, { midi: Number(event.target.value) })}>{Array.from(new Set([...MIDI_OPTIONS, selected.midi])).sort((a, b) => a - b).map((midi) => <option key={midi} value={midi}>{noteName(midi)}</option>)}</select></label>
              <label>Duration<select aria-label="Selected note duration" value={selected.durationBeats} onChange={(event) => updateNote(selected.id, { durationBeats: Number(event.target.value) })}>{Array.from(new Set([...DURATION_OPTIONS, selected.durationBeats])).sort((a, b) => a - b).map((duration) => <option key={duration} value={duration}>{duration}</option>)}</select></label>
            </div>
            <label className="hg-note-energy">Energy · {Math.round(selected.velocity * 100)}%<input aria-label="Selected note velocity" type="range" min="0.1" max="1" step="0.05" value={selected.velocity} onChange={(event) => updateNote(selected.id, { velocity: Number(event.target.value) })} /></label>
            <div className="hg-voices">
              <button type="button" className="hg-chip" disabled={selected.startBeat <= 0} onClick={() => updateNote(selected.id, { startBeat: Math.max(0, selected.startBeat - .5) })}>Earlier</button>
              <button type="button" className="hg-chip" onClick={() => updateNote(selected.id, { startBeat: Math.min(MAX_COMPOSITION_BEATS - selected.durationBeats, selected.startBeat + .5) })}>Later</button>
              <button type="button" className="hg-icon" aria-label="Remove selected note" onClick={() => { commit({ ...piece, notes: piece.notes.filter((note) => note.id !== selected.id) }); setSelectedId(activeNotes.find((note) => note.id !== selected.id)?.id ?? ''); }}><Trash2 size={16} /></button>
            </div>
          </details>}
          {selected && !invalid.length && <details className="hg-details">
            <summary>How the score shapes the art</summary>
            <p>{noteName(selected.midi)} sounds at {midiToHz(selected.midi).toFixed(1)} Hz. Its pitch relative to the phrase steers the strand. Duration and energy set the bundle’s thickness.</p>
            {!!noteMotion?.couplings.length && <p>When the voices overlap, their interval determines how strongly the counterline bends toward the melody.</p>}
          </details>}
          <details className="hg-details">
            <summary>Examples and formula instrument</summary>
            <label>Load an example<select id="composition-preset" value={COMPOSITION_PRESETS.some((preset) => preset.id === piece.id) ? piece.id : 'custom'} onChange={(event) => choosePreset(event.target.value)}>
              {COMPOSITION_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.title}</option>)}
              {piece.id === 'custom' && <option value="custom">Your piece</option>}
            </select></label>
            {canProjectToSpreadsheet(piece) ? <button type="button" className="hg-button" onClick={() => onOpenInstrument(piece, projectToSpreadsheet(piece))}>Open in formula instrument</button> : <p>The formula instrument accepts single-voice scores it can represent.</p>}
          </details>
          {!!notes.length && !!invalid.length && <p className="hg-status" role="alert">{invalid[0]}</p>}
        </section>}
      </div>
    </main>
  );
}
