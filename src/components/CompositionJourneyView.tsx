import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Box, Download, LibraryBig, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { chimeraAudio } from '../engine/audioSynth';
import {
  MAX_COMPOSITION_BEATS, cloneComposition, midiToHz, noteAsSynthStep, noteName,
  sortedNotes, totalBeats, validateComposition, type CompositionNote, type MusicalComposition,
} from '../engine/composition';
import { beatAtAudioTime, CompositionLookaheadCursor, planCompositionTimeline } from '../engine/compositionTimeline';
import { computeCurrentFrame, describeCurrentNote } from '../engine/compositionCurrent';
import { ribbonSegments } from '../engine/compositionMotion';
import { buildFilamentLayer, FILAMENT_PALETTE, type FilamentLayer } from '../engine/filamentMaterial';
import { LEAP_DIALOGUE_ANCHOR_BEATS } from '../engine/scoreSculpture';
import { ScoreSculptureView } from './ScoreSculptureView';
import { CalculusArtwork, CalculusSurfaceView } from './CalculusArtwork';
import { CALCULUS_FRAMES, MATH_LANGUAGES, calculusSvg, frameWindow, type CalculusFrameId, type FlowMode } from '../engine/graphicalCalculus';
import { sceneSvg } from '../engine/mathScenes';
import { MathSceneArtwork, MathSceneSpace } from './MathSceneViews';
import { PieceLibraryDialog } from './PieceLibraryDialog';
import { EXHIBIT_PIECES, PIECE_LIBRARY_KEY, makeNewPiece, recoverPieceLibrary, type SavedPiece } from '../engine/pieceLibrary';
import './CompositionJourneyView.css';

interface ActiveTransport {
  originAudioSeconds: number;
  fromBeat: number;
  cursor: CompositionLookaheadCursor;
}

const featuredPiece = EXHIBIT_PIECES[0];
const emptyDraft = makeNewPiece(0);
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
  const width = Math.max(150, maxX - minX + 34);
  const height = Math.max(124, maxY - minY + 34);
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

export function CompositionJourneyView() {
  const [library, setLibrary] = useState(recoverPieceLibrary);
  const activeDraft = library.pieces.find((entry) => entry.key === library.activeKey);
  const [composition, setComposition] = useState(() => activeDraft?.score ?? emptyDraft);
  const [exhibit, setExhibit] = useState(featuredPiece);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [selectedId, setSelectedId] = useState(composition.notes[0]?.id ?? '');
  const [activeTrack, setActiveTrack] = useState(composition.tracks[0]?.id ?? 'lead');
  const [addPitch, setAddPitch] = useState(67);
  const [addDuration, setAddDuration] = useState(1);
  const [sculpture, setSculpture] = useState(false);
  const [look, setLook] = useState<'filament' | 'curves' | 'calculus' | 'dynamics' | 'structures'>('filament');
  const [calcFrame, setCalcFrame] = useState<CalculusFrameId>('square');
  const [calcFlow, setCalcFlow] = useState<FlowMode>('gradient');
  const [motionPaused, setMotionPaused] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [showComplete, setShowComplete] = useState(true);
  const [playhead, setPlayhead] = useState(0);
  const [audioError, setAudioError] = useState('');
  const transportRef = useRef<ActiveTransport | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const editorRef = useRef<HTMLElement | null>(null);
  const galleryButtonRef = useRef<HTMLButtonElement | null>(null);

  const piece = editing ? composition : exhibit.score;

  useEffect(() => {
    try {
      window.localStorage.setItem(PIECE_LIBRARY_KEY, JSON.stringify(library));
      setSaveError(false);
    } catch {
      setSaveError(true);
    }
  }, [library]);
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
  const ambient = !editing && showComplete && !motionPaused && !libraryOpen;
  const calculus = look === 'calculus';
  const filament = look === 'filament';
  const mathScene = look === 'curves' || look === 'dynamics' || look === 'structures' ? look : null;
  const viewName = sculpture ? 'Artwork' : calculus ? '3D surface' : mathScene ? '3D view' : 'Sculpture';
  const [viewLeft, , viewWidth] = viewBox.split(' ').map(Number);
  const voiceIndex = useMemo(() => new Map(piece.tracks.map((track, index) => [track.id, index])), [piece.tracks]);

  const stopTransport = () => {
    setPlaying(false);
    transportRef.current = null;
    chimeraAudio.stopScheduledNotes();
  };

  const commit = (next: MusicalComposition) => {
    stopTransport();
    setPlayhead(0);
    setShowComplete(true);
    const score = { ...next, id: 'custom' };
    setComposition(score);
    if (!validateComposition(score).length) {
      setLibrary((current) => ({ ...current, pieces: current.pieces.map((entry) => entry.key === current.activeKey ? { ...entry, score } : entry) }));
    }
  };

  const updateNote = (id: string, change: Partial<CompositionNote>) => {
    commit({ ...composition, notes: composition.notes.map((note) => note.id === id ? { ...note, ...change } : note) });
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

  const openPiece = (entry: SavedPiece, create = false) => {
    setLibrary((current) => ({ activeKey: entry.key, pieces: create ? [entry, ...current.pieces] : current.pieces }));
    setComposition(entry.score);
    setSelectedId(entry.score.notes[0]?.id ?? '');
    setActiveTrack(entry.score.tracks[0].id);
    setLibraryOpen(false);
    switchMode(true);
  };

  const createPiece = (source?: MusicalComposition) => {
    const score = source ? cloneComposition(source) : makeNewPiece(library.pieces.length);
    openPiece({ key: crypto.randomUUID(), score }, true);
  };

  const browsePiece = (score: MusicalComposition) => {
    const entry = EXHIBIT_PIECES.find((item) => item.score.id === score.id);
    if (!entry) return;
    setLibraryOpen(false);
    setExhibit(entry);
    switchMode(false);
  };

  const saveArtwork = () => {
    if (mathScene) {
      download(sceneSvg(mathScene, piece, span, frameWindow(calcFrame), calcFrame === 'circle'), 'image/svg+xml;charset=utf-8', `${fileStem(piece.title)}-${mathScene}-${calcFrame}.svg`);
      return;
    }
    if (calculus) {
      download(calculusSvg(piece, span, { frame: calcFrame, flow: calcFlow }), 'image/svg+xml;charset=utf-8', `${fileStem(piece.title)}-calculus-${calcFrame}.svg`);
      return;
    }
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

  return <>
    <header className="hg-bar">
      <button type="button" className="hg-wordmark" onClick={() => browsePiece(featuredPiece.score)}>Harmoglyph</button>
      <button type="button" className="hg-button hg-library-button" onClick={() => setLibraryOpen(true)}><LibraryBig size={17} /> Pieces</button>
    </header>
    <main className={`hg-composition ${editing ? 'hg-composition--editing' : ''}`}>
      <div className="hg-workspace">
        <section className="hg-exhibit" aria-label="Song-generated artwork and performance">
          <div className="hg-caption">
            {editing && <button className="hg-back" type="button" onClick={() => switchMode(false)}><ArrowLeft size={16} /> Gallery</button>}
            <h1>{piece.title || 'Untitled piece'}</h1>
            {!editing && <p>{exhibit.caption}</p>}
          </div>

          <div className={`hg-artboard${sculpture ? ' hg-artboard--sculpture' : ''}`}>
            {!sculpture && calculus && !invalid.length && <CalculusArtwork score={piece} beat={progress} frame={calcFrame} flow={calcFlow} label={`Graphical Calculus artwork for ${piece.title}`} />}
            {!sculpture && mathScene && !invalid.length && <MathSceneArtwork language={mathScene} score={piece} beat={progress} frame={calcFrame} label={`${look} artwork for ${piece.title}`} />}
            {!sculpture && filament && <svg ref={svgRef} viewBox={viewBox} role={editing ? 'group' : 'img'} aria-label={`Score-generated artwork for ${piece.title}`} className={`hg-artwork${ambient ? ' hg-artwork--floating' : ''}`}>
              <defs>
                <radialGradient id="hg-light"><stop stopColor="#fff7dd" /><stop offset=".2" stopColor="#ffe4aa" stopOpacity=".78" /><stop offset="1" stopColor="#f3a351" stopOpacity="0" /></radialGradient>
                <filter id="hg-halo" x="-30%" y="-55%" width="160%" height="210%"><feGaussianBlur stdDeviation="6" /></filter>
                <filter id="hg-bloom" x="-20%" y="-45%" width="140%" height="190%"><feGaussianBlur stdDeviation="1.8" /></filter>
                {(layer ? piece.tracks : []).map((track, index) => <linearGradient key={track.id} id={`hg-voice-${index}`} gradientUnits="userSpaceOnUse" x1={viewLeft} x2={viewLeft + viewWidth} y1="0" y2="0">
                  <stop stopColor={layer?.voiceHue[track.id]} stopOpacity=".55" /><stop offset=".40" stopColor={index === 0 ? '#fff0bf' : layer?.voiceHue[track.id]} /><stop offset=".72" stopColor={layer?.voiceHue[track.id]} /><stop offset="1" stopColor={layer?.voiceHue[track.id]} stopOpacity=".58" />
                </linearGradient>)}
              </defs>
              {layer && <g aria-hidden="true">
                <g filter="url(#hg-halo)">{layer.cores.map((core) => <path key={core.key} d={core.d} fill="none" stroke={layer.voiceHue[core.trackId]} strokeOpacity=".32" strokeWidth="11" strokeLinecap="round" />)}</g>
                <g filter="url(#hg-bloom)">{layer.strands.filter((strand) => strand.kind === 'note' && strand.lane % 10 === 0).map((strand) => <path key={strand.key} d={strand.d} fill="none" stroke={layer.voiceHue[strand.trackId]} strokeOpacity=".24" strokeWidth="2.5" />)}</g>
                {layer.strands.map((strand) => <path key={strand.key} d={strand.d} fill="none" stroke={`url(#hg-voice-${voiceIndex.get(strand.trackId)})`} strokeOpacity={strand.kind === 'rest' ? strand.opacity * .56 : Math.min(.94, strand.opacity * 1.54)} strokeWidth={strand.width * (strand.kind === 'note' ? 1.12 : .87)} strokeLinecap="round" strokeDasharray={strand.kind === 'rest' ? '0.4 2.2' : undefined} />)}
                {layer.cores.map((core) => <path key={core.key} d={core.d} fill="none" stroke={FILAMENT_PALETTE.bone} strokeOpacity=".50" strokeWidth=".55" />)}
              </g>}
              {filament && ambient && completeFrame?.tracks.map((track, index) => {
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
            {sculpture && calculus && <CalculusSurfaceView score={piece} beat={progress} label={`3D height surface of ${piece.title}, the same field as the colour map. Drag to rotate.`} />}
            {sculpture && mathScene && <MathSceneSpace language={mathScene} score={piece} beat={progress} label={`3D view of the ${look} artwork for ${piece.title}. Drag to rotate.`} />}
            {sculpture && filament && <ScoreSculptureView composition={piece} depth="separated" anchorBeats={editing && piece.id === 'leap-dialogue' ? LEAP_DIALOGUE_ANCHOR_BEATS : NO_ANCHORS} />}
            {editing && !notes.length && <p className="hg-artboard-message">Add a note to begin.</p>}
          </div>

          <div className="hg-player">
            <button type="button" className="hg-button" onClick={play} disabled={!!invalid.length || !notes.length}>
              {playing ? <Pause size={17} /> : <Play size={17} />} {playing ? 'Pause music' : showComplete || !playhead ? 'Play with sound' : 'Resume music'}
            </button>
            <button type="button" className="hg-button" onClick={() => setSculpture(!sculpture)} disabled={!!invalid.length || !notes.length}>
              <Box size={17} /> {viewName}
            </button>
            {!editing && <button ref={galleryButtonRef} type="button" className="hg-button hg-button--primary" onClick={() => activeDraft ? switchMode(true) : createPiece()}>
              {activeDraft ? 'Continue composing' : 'Make your own'} <ArrowRight size={17} />
            </button>}
            {editing && !sculpture && showComplete && <button type="button" className="hg-button" disabled={!!invalid.length || !notes.length} onClick={saveArtwork}><Download size={17} /> Export SVG</button>}
          </div>
          <div className="hg-languages" role="group" aria-label="Math language">
            <button type="button" className="hg-chip" aria-pressed={filament} onClick={() => setLook('filament')}>Filament</button>
            {MATH_LANGUAGES.map((lang) => <button key={lang.id} type="button" className="hg-chip" title={lang.note} aria-pressed={look === lang.id} onClick={() => setLook(lang.id)}>{lang.label}</button>)}
          </div>
          {!filament && <details className="hg-details hg-calculus-settings">
            <summary>Frame and flow</summary>
            <div className="hg-voices" role="group" aria-label="Frame">
              {(Object.keys(CALCULUS_FRAMES) as CalculusFrameId[]).map((id) => <button key={id} type="button" className="hg-chip" aria-pressed={calcFrame === id} onClick={() => setCalcFrame(id)}>{CALCULUS_FRAMES[id].label}</button>)}
            </div>
            {calculus && <div className="hg-voices" role="group" aria-label="Flow">
              {([['gradient', 'Flow uphill'], ['rotated', 'Flow along contours'], ['off', 'No flow']] as Array<[FlowMode, string]>).map(([id, text]) => <button key={id} type="button" className="hg-chip" aria-pressed={calcFlow === id} onClick={() => setCalcFlow(id)}>{text}</button>)}
            </div>}
            <p>{calculus ? 'Each note adds a bump where its pitch class and register sit, growing while it sounds. The colour, contour lines, flow and 3D surface all read the same field.' : MATH_LANGUAGES.find((l) => l.id === look)?.note}</p>
          </details>}
          {audioError && <p className="hg-status" role="status">{audioError}</p>}
          {!editing && !sculpture && filament && showComplete && <button type="button" className="hg-motion-control" onClick={() => setMotionPaused(!motionPaused)}>{motionPaused ? 'Resume visual motion' : 'Pause visual motion'}</button>}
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
          {saveError && <p className="hg-status" role="status">Browser storage is unavailable. Download your score to keep it.</p>}
          {!!notes.length && !!invalid.length && <p className="hg-status" role="alert">{invalid[0]}</p>}
        </section>}
      </div>
    </main>
    {libraryOpen && <PieceLibraryDialog pieces={library.pieces} activeKey={library.activeKey} onClose={() => setLibraryOpen(false)} onBrowse={browsePiece} onOpen={openPiece} onCreate={createPiece} />}
  </>;
}
