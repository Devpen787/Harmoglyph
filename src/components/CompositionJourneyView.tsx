import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Box, Download, LibraryBig, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { chimeraAudio } from '../engine/audioSynth';
import {
  MAX_COMPOSITION_BEATS, MAX_FULL_SCORE_BEATS, MAX_FULL_SCORE_NOTES, MAX_FULL_SCORE_TRACKS, cloneComposition, midiToHz, noteName,
  sortedNotes, totalBeats, validateComposition, type CompositionNote, type MusicalComposition,
} from '../engine/composition';
import { createCompositionTimebase, CompositionLookaheadCursor, planCompositionRange, scoreNoteAsSynthStep, timedNoteAsSynthStep } from '../engine/compositionTimeline';
import { computeCurrentFrame, describeCurrentNote } from '../engine/compositionCurrent';
import { ribbonSegments } from '../engine/compositionMotion';
import { buildFilamentLayer, FILAMENT_PALETTE, type FilamentLayer } from '../engine/filamentMaterial';
import { buildScoreSculpture, LEAP_DIALOGUE_ANCHOR_BEATS } from '../engine/scoreSculpture';
import { ScoreSculptureView } from './ScoreSculptureView';
import { ScoreFieldArtwork, type FieldStyle } from './ScoreFieldArtwork';
import { ScoreOrnamentArtwork, ORNAMENT_LABEL } from './ScoreOrnamentArtwork';
import type { OrnamentMode } from '../engine/scoreOrnaments';
import { PieceLibraryDialog } from './PieceLibraryDialog';
import { EXHIBIT_PIECES, PIECE_LIBRARY_KEY, makeNewPiece, recoverPieceLibrary, studioState, type SavedPiece, type SavedStudio } from '../engine/pieceLibrary';
import { StudioArtworkControls } from './StudioArtworkControls';
import { ScoreFieldRelief } from './ScoreFieldRelief';
import { buildScoreFieldRelief, fieldReliefCameraToPose, fieldReliefPoseToCamera } from '../engine/ScoreFieldRelief';
import { resolveScorePassage, type ScorePassage } from '../engine/scorePassage';
import { PassageInspector } from './PassageInspector';
import { createStudioOriginal, serializeStudioOriginal, type StudioSourceLink } from '../engine/studioOriginals';
import { serializeStudioSvg, rasterizeStudioPng, exportStudioGlb, sculptureExportMeshes } from '../engine/studioExports';
import { WheelArtwork, wheelHeightColor, wheelVoiceColor, type WheelFieldStyle } from './WheelArtwork';
import { CalculusSurfaceView } from './CalculusArtwork';
import { MathSceneSpace } from './MathSceneViews';
import { calculusSurfaceMesh, wheelSceneMeshes } from '../engine/wheelExports';
import { ARTWORK_PALETTES } from '../engine/StudioArtwork';
import type { MathScene } from '../engine/mathScenes';
import './CompositionJourneyView.css';

interface ActiveTransport {
  originAudioSeconds: number;
  fromBeat: number;
  toBeat: number;
  isPassage: boolean;
  timebase: ReturnType<typeof createCompositionTimebase>;
  cursor: CompositionLookaheadCursor;
}

const featuredPiece = EXHIBIT_PIECES[0];
const emptyDraft = makeNewPiece(0);
const NO_ANCHORS: number[] = [];
const MIDI_OPTIONS = Array.from({ length: 61 }, (_, i) => 36 + i);
const FULL_MIDI_OPTIONS = Array.from({ length: 128 }, (_, i) => i);
const NOTE_PAGE = 36;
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

function download(data: string | Blob | ArrayBuffer, type: string, filename: string) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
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
  const [addAt, setAddAt] = useState('');
  const [jumpBeat, setJumpBeat] = useState('');
  const [onsetDraft, setOnsetDraft] = useState('');
  const [studio, setStudio] = useState<SavedStudio>(() => studioState(createStudioOriginal(featuredPiece.score)));
  const { artwork } = studio;
  const { mode: artMode, fieldStyle, view } = artwork;
  const variant = artwork.variant ?? 'studio';
  /** Kiro W3 implementation of the selected math family (not used for Filament). */
  const wheel = variant === 'wheel' && artMode !== 'filament';
  const studioFieldStyle = (fieldStyle === 'flow-along' ? 'flow' : fieldStyle) as FieldStyle;
  const sculpture = view !== 'artwork';
  const wheelColor = useMemo(() => (h: number) => wheelHeightColor(artwork, h), [artwork]);
  const wheelRecolor = useMemo(() => {
    if (artwork.palette === 'ember') return undefined;
    return (scene: MathScene): MathScene => {
      const voiceOf = new Map(piece.notes.map((n) => [n.id, Math.max(0, piece.tracks.findIndex((t) => t.id === n.trackId))]));
      const hl = ARTWORK_PALETTES[artwork.palette].highlight;
      const pick = (ids: string[]) => ids.length ? wheelVoiceColor(artwork, voiceOf.get(ids[ids.length - 1]) ?? 0) : hl;
      return { ...scene, strokes: scene.strokes.map((st) => ({ ...st, color: st.kind === 'recurrence' ? hl : pick(st.noteIds) })), dots: scene.dots.map((d) => ({ ...d, color: d.noteId ? pick([d.noteId]) : hl })) };
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artwork.palette]);
  const [passageTarget, setPassageTarget] = useState<string | number | null>(null);
  const [notePage, setNotePage] = useState(0);
  const [inspectBeat, setInspectBeat] = useState('1');
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [exportError, setExportError] = useState('');
  const [exportNote, setExportNote] = useState('');
  const [pickHint, setPickHint] = useState('');
  const picked = useRef(false);
  const [transportRevision, setTransportRevision] = useState(0);
  const rangeEnd = useRef<number | null>(null);
  const [motionPaused, setMotionPaused] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [showComplete, setShowComplete] = useState(true);
  const [playhead, setPlayhead] = useState(0);
  const [audioError, setAudioError] = useState('');
  const transportRef = useRef<ActiveTransport | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const editorRef = useRef<HTMLElement | null>(null);
  const inspectorRef = useRef<HTMLDetailsElement | null>(null);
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
  const scoreClock = useMemo(() => invalid.length ? null : createCompositionTimebase(piece), [piece, invalid]);
  const noteIndex = useMemo(() => new Map(notes.map((note) => [note.id, note])), [notes]);
  const selected = noteIndex.get(selectedId) ?? notes[0];
  const activeNotes = useMemo(() => notes.filter((note) => note.trackId === activeTrack), [notes, activeTrack]);
  const visibleNotes = activeNotes.slice(notePage * NOTE_PAGE, (notePage + 1) * NOTE_PAGE);
  const isFull = piece.format === 'full-song';
  const beatLimit = isFull ? MAX_FULL_SCORE_BEATS : MAX_COMPOSITION_BEATS;
  const pitchOptions = isFull ? FULL_MIDI_OPTIONS : MIDI_OPTIONS;
  const passage = useMemo(() => passageTarget === null || invalid.length ? null : resolveScorePassage(piece, passageTarget), [piece, passageTarget, invalid]);
  const noteMotion = useMemo(() => editing && !isFull && selected && !invalid.length ? describeCurrentNote(piece, selected.id) : null, [editing, isFull, piece, selected, invalid]);
  const renderFilament = artMode === 'filament' && !sculpture && !isFull;
  const completeFrame = useMemo(() => !renderFilament || invalid.length ? null : computeCurrentFrame(piece, span), [piece, span, invalid, renderFilament]);
  const completeLayer = useMemo(() => completeFrame && buildFilamentLayer(piece, completeFrame, completeFrame, { variant: 'volume' }), [piece, completeFrame]);
  const viewBox = useMemo(() => frameArtwork(completeLayer), [completeLayer]);
  const frame = useMemo(() => showComplete ? completeFrame : completeFrame && computeCurrentFrame(piece, progress), [completeFrame, piece, progress, showComplete]);
  const layer = useMemo(() => showComplete ? completeLayer : frame && completeFrame && buildFilamentLayer(piece, frame, completeFrame, { variant: 'volume' }), [piece, frame, completeFrame, completeLayer, showComplete]);
  const segments = useMemo(() => frame?.tracks.flatMap(ribbonSegments) ?? [], [frame]);
  const ambient = !editing && showComplete && !motionPaused && !libraryOpen;
  const viewName = sculpture ? 'Artwork' : wheel ? (artMode === 'field' ? '3D surface' : '3D view') : artMode === 'field' || isFull ? 'Field relief' : 'Sculpture';
  const [viewLeft, , viewWidth] = viewBox.split(' ').map(Number);
  const voiceIndex = useMemo(() => new Map(piece.tracks.map((track, index) => [track.id, index])), [piece.tracks]);

  const stopTransport = () => {
    setPlaying(false);
    transportRef.current = null;
    chimeraAudio.stopScheduledNotes();
  };

  const updateStudio = (next: SavedStudio) => {
    setStudio(next);
    if (editing) setLibrary((current) => ({ ...current, pieces: current.pieces.map((entry) => entry.key === current.activeKey ? { ...entry, studio: next } : entry) }));
  };
  const updateArt = (next: Partial<SavedStudio['artwork']>) => updateStudio({
    ...studio, artwork: { ...artwork, ...next },
    // Each 3D view has its own camera space: reset when the variant changes or a wheel view changes family.
    camera: (next.variant !== undefined && next.variant !== variant) || (wheel && next.mode !== undefined && next.mode !== artMode) ? null
      : next.mode !== undefined && (next.mode === 'field') !== (artwork.mode === 'field') && !isFull ? null : studio.camera,
  });

  const commit = (next: MusicalComposition) => {
    stopTransport();
    rangeEnd.current = null;
    setPlayhead(0);
    setShowComplete(true);
    const score = { ...next, id: 'custom' };
    setComposition(score);
    if (!validateComposition(score).length) {
      const refs = new Map<string, StudioSourceLink>();
      for (const link of studio.sourceLinks) {
        const found = link.noteIds.map((id) => resolveScorePassage(score, id)).find((entry) => entry);
        if (found) refs.set(sourceLink(found, link.mapping).regionId, sourceLink(found, link.mapping));
      }
      const nextStudio = { ...studio, sourceLinks: [...refs.values()] };
      setStudio(nextStudio);
      setLibrary((current) => ({ ...current, pieces: current.pieces.map((entry) => entry.key === current.activeKey ? { ...entry, score, studio: nextStudio } : entry) }));
    }
  };

  const updateNote = (id: string, change: Partial<CompositionNote>) => {
    commit({ ...composition, notes: composition.notes.map((note) => note.id === id ? { ...note, ...change } : note) });
  };

  const audition = (note: CompositionNote) => {
    selectVisualNote(note);
    const track = composition.tracks.find((t) => t.id === note.trackId);
    chimeraAudio.triggerStep(scoreNoteAsSynthStep(composition, note), track?.voice ?? 'music-box', 'harmonic-sine', 0);
  };

  const addNote = () => {
    const trackNotes = notes.filter((note) => note.trackId === activeTrack);
    const typed = Number(addAt);
    const startBeat = addAt.trim() !== '' && Number.isFinite(typed) && typed >= 1 ? Math.round((typed - 1) * 4) / 4 : Math.max(0, ...trackNotes.map((note) => note.startBeat + note.durationBeats));
    if (startBeat + addDuration > beatLimit || notes.length >= MAX_FULL_SCORE_NOTES) return;
    const id = `${activeTrack}-${Date.now()}-${composition.notes.length + 1}`;
    const lengthBeats = composition.format === 'full-song' ? Math.max(composition.lengthBeats ?? 0, startBeat + addDuration) : undefined;
    commit({ ...composition, ...(lengthBeats ? { lengthBeats } : {}), notes: [...composition.notes, { id, trackId: activeTrack, midi: addPitch, startBeat, durationBeats: addDuration, velocity: .78 }] });
    setSelectedId(id);
    const index = [...trackNotes, { startBeat, id }].sort((a, b) => a.startBeat - b.startBeat || a.id.localeCompare(b.id)).findIndex((n) => n.id === id);
    setNotePage(Math.max(0, Math.floor(index / NOTE_PAGE)));
  };

  /** Keep every note, ID, voice and tempo; lift the 24-beat cap. Filament is short-score only, so switch to Graphical Calculus. */
  const extendToFullSong = () => {
    if (isFull) return;
    commit({ ...composition, format: 'full-song', lengthBeats: totalBeats(composition) });
    if (artMode === 'filament') updateArt({ mode: 'field', view: 'artwork' });
  };

  const tempoPoints = piece.tempoMap?.length ? piece.tempoMap : [{ beat: 0, bpm: piece.bpm }];
  const setTempoMap = (points: Array<{ beat: number; bpm: number }>) => {
    const sorted = [...points].sort((a, b) => a.beat - b.beat).filter((p, i, all) => i === 0 || p.beat !== all[i - 1].beat);
    const [first, ...rest] = sorted;
    commit({ ...composition, bpm: first.bpm, tempoMap: rest.length ? [{ beat: 0, bpm: first.bpm }, ...rest] : undefined });
  };
  const addTempoChange = () => {
    const beat = Math.max(1, Math.min(span - 1, Math.round(progress >= span ? span / 2 : progress)));
    if (tempoPoints.some((p) => p.beat === beat)) return;
    setTempoMap([...tempoPoints, { beat, bpm: tempoPoints.filter((p) => p.beat <= beat).at(-1)?.bpm ?? piece.bpm }]);
  };

  const goToBeat = () => {
    const typed = Number(jumpBeat);
    if (!Number.isFinite(typed) || typed < 1) return;
    const beat = typed - 1;
    const voice = notes.filter((note) => note.trackId === activeTrack);
    const index = voice.findIndex((note) => note.startBeat + note.durationBeats > beat);
    const target = voice[index >= 0 ? index : voice.length - 1];
    if (!target) return;
    setNotePage(Math.max(0, Math.floor((index >= 0 ? index : voice.length - 1) / NOTE_PAGE)));
    setSelectedId(target.id);
    stopTransport(); rangeEnd.current = null;
    setShowComplete(beat >= span); setPlayhead(Math.min(span, beat));
  };

  const addTrack = () => {
    if (composition.tracks.length >= (isFull ? MAX_FULL_SCORE_TRACKS : 3)) return;
    const id = `voice-${crypto.randomUUID()}`;
    commit({ ...composition, tracks: [...composition.tracks, { id, label: `Voice ${composition.tracks.length + 1}`, voice: 'celestial-chime' }] });
    setActiveTrack(id);
  };

  const startTransport = (start: number, end: number, isPassage = false) => {
    if (invalid.length || !notes.length || !(end > start)) return;
    if (playing) chimeraAudio.stopScheduledNotes();
    const origin = chimeraAudio.preparePlayback(0.15);
    if (origin === null) {
      setAudioError('Audio could not start. Try Play again.');
      return;
    }
    setAudioError('');
    chimeraAudio.stopScheduledNotes();
    rangeEnd.current = isPassage ? end : null;
    transportRef.current = {
      originAudioSeconds: origin, fromBeat: start, toBeat: end, isPassage,
      timebase: createCompositionTimebase(piece),
      cursor: new CompositionLookaheadCursor(planCompositionRange(piece, start, end)),
    };
    setShowComplete(false);
    setPlayhead(start);
    setPlaying(true);
    setTransportRevision((current) => current + 1);
  };
  const play = () => {
    if (playing) { stopTransport(); return; }
    const start = showComplete || playhead >= span ? 0 : playhead;
    const end = rangeEnd.current !== null && rangeEnd.current > start ? rangeEnd.current : span;
    startTransport(start, end, rangeEnd.current !== null && rangeEnd.current > start);
  };
  const playPassage = (selection: ScorePassage) => startTransport(selection.startBeat, Math.min(span, selection.endBeat), true);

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
          timedNoteAsSynthStep(event),
          session.originAudioSeconds + event.startOffsetSeconds,
          voice,
          'harmonic-sine',
          0,
          isFull || session.isPassage ? event.durationSeconds : undefined,
        );
      }
    };

    scheduleUpcoming();
    const scheduler = window.setInterval(scheduleUpcoming, 30);
    let frame = 0;
    const tick = () => {
      const audioNow = chimeraAudio.getAudioClockTime();
      if (audioNow !== null) {
        const beat = session.timebase.beatAtAudioTime(session.fromBeat, session.originAudioSeconds, audioNow, session.toBeat);
        setPlayhead(beat);
        if (beat >= session.toBeat) {
          transportRef.current = null;
          rangeEnd.current = null;
          setPlaying(false);
          if (session.isPassage) chimeraAudio.stopScheduledNotes();
          setShowComplete(session.toBeat >= span);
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
  }, [playing, piece, span, transportRevision, isFull]);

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
    rangeEnd.current = null;
    setPassageTarget(null);
    setNotePage(0);
    setShowComplete(true);
    setPlayhead(0);
    setEditing(next);
    requestAnimationFrame(() => {
      const target = next ? editorRef.current : galleryButtonRef.current;
      target?.focus({ preventScroll: true });
      if (next && window.matchMedia('(max-width: 900px)').matches) target?.scrollIntoView({ block: 'nearest' });
      // Desktop shows art and score side by side: start the editor at the top so the title and art are in view.
      else if (next) target?.closest('.hg-composition')?.scrollTo({ top: 0 });
    });
  };

  const openPiece = (entry: SavedPiece, create = false) => {
    setLibrary((current) => ({ activeKey: entry.key, pieces: create ? [entry, ...current.pieces] : current.pieces }));
    setComposition(entry.score);
    setSelectedId(entry.score.notes[0]?.id ?? '');
    setActiveTrack(entry.score.tracks[0].id);
    const saved = entry.studio ?? studioState(createStudioOriginal(entry.score, { mode: entry.score.format === 'full-song' ? 'field' : 'filament' }));
    setStudio(entry.score.format === 'full-song' && saved.artwork.mode === 'filament' ? { ...saved, artwork: { ...saved.artwork, mode: 'field' } } : saved);
    setLibraryOpen(false);
    setImportWarnings([]);
    switchMode(true);
    setPassageTarget(saved.sourceLinks.at(-1)?.noteIds[0] ?? null);
  };

  const createPiece = (source?: MusicalComposition, sourceStudio?: SavedStudio, warnings: string[] = []) => {
    const score = source ? cloneComposition(source) : makeNewPiece(library.pieces.length);
    openPiece({ key: crypto.randomUUID(), score, studio: sourceStudio }, true);
    setImportWarnings(warnings);
  };

  const browsePiece = (score: MusicalComposition) => {
    const entry = EXHIBIT_PIECES.find((item) => item.score.id === score.id);
    if (!entry) return;
    setLibraryOpen(false);
    setExhibit(entry);
    setStudio(studioState(createStudioOriginal(entry.score)));
    setImportWarnings([]);
    switchMode(false);
  };

  const getOriginal = () => createStudioOriginal(piece, artwork, {
    camera: studio.camera, seed: studio.seed, sourceLinks: studio.sourceLinks,
  });
  const saveArtwork = async (format: 'svg' | 'png' | 'glb' | 'original') => {
    setExportError('');
    setExportNote('');
    try {
      const original = getOriginal();
      const stem = fileStem(piece.title);
      if (format === 'original') {
        download(serializeStudioOriginal(original), 'application/json', stem + '-original.json');
        setExportNote(`Saved ${stem}-original.json. Open it again from Pieces → Import to keep editing.`);
      } else if (format === 'glb') {
        const meshes = wheel
          ? artMode === 'field' ? [calculusSurfaceMesh(piece, span, wheelColor)] : wheelSceneMeshes(artMode as 'curves' | 'dynamics' | 'structures', piece, span)
          : view === 'field-relief' || (view === 'artwork' && (isFull || artMode === 'field'))
          ? buildScoreFieldRelief(piece, span, span, artwork)
          : sculptureExportMeshes(buildScoreSculpture(piece, 'separated'));
        const glb = exportStudioGlb(meshes, original);
        download(Uint8Array.from(glb).buffer, 'model/gltf-binary', stem + '-sculpture.glb');
        setExportNote(`Downloaded ${stem}-sculpture.glb.`);
      } else if (svgRef.current && format === 'svg') {
        download(serializeStudioSvg(svgRef.current, original), 'image/svg+xml;charset=utf-8', stem + '-artwork.svg');
        setExportNote(`Downloaded ${stem}-artwork.svg.`);
      } else if (svgRef.current && format === 'png') {
        setExportNote('Rendering the print PNG…');
        download(await rasterizeStudioPng(svgRef.current, original), 'image/png', stem + '-print.png');
        setExportNote(`Downloaded ${stem}-print.png (300 dpi).`);
      }
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Could not export this artwork.');
    }
  };

  const sourceLink = (next: ScorePassage, mapping: string): StudioSourceLink => ({
    regionId: `region:${next.startBeat.toFixed(6)}:${next.endBeat.toFixed(6)}`,
    fromBeat: next.startBeat, toBeat: next.endBeat,
    noteIds: next.notes.map((entry) => entry.noteId), mapping,
  });
  const rememberSelection = (next: ScorePassage) => {
    const region = sourceLink(next, wheel ? `${artMode}.wheel${view === 'field-relief' ? '-3d' : ''}.v1` : view === 'sculpture' ? 'filament.current-xy-thickness.v1' : view === 'field-relief' ? 'field.gaussian-height.v1' : `${artMode}.studio.v1`);
    updateStudio({ ...studio, sourceLinks: [...studio.sourceLinks.filter((entry) => entry.regionId !== region.regionId), region].slice(-100) });
  };
  const selectVisualNote = (note: CompositionNote) => {
    setSelectedId(note.id);
    setActiveTrack(note.trackId);
    setPassageTarget(note.id);
    if (inspectorRef.current) inspectorRef.current.open = true;
    const voiceNotes = notes.filter((entry) => entry.trackId === note.trackId);
    const index = voiceNotes.findIndex((entry) => entry.id === note.id);
    setNotePage(Math.max(0, Math.floor(index / NOTE_PAGE)));
    const next = resolveScorePassage(piece, note.id);
    if (next) rememberSelection(next);
  };
  const selectNoteId = (noteId: string) => {
    picked.current = true;
    setPickHint('');
    const note = noteIndex.get(noteId);
    if (note) selectVisualNote(note);
  };

  const inspectAtBeat = () => {
    const inputBeat = Number(inspectBeat);
    if (!Number.isFinite(inputBeat) || inputBeat < 1 || inputBeat >= span + 1) return;
    const beat = inputBeat - 1;
    setPassageTarget(beat);
    const next = resolveScorePassage(piece, beat);
    if (next) rememberSelection(next);
  };
  const secondsLabel = (seconds: number) => {
    const rounded = Math.floor(seconds);
    return Math.floor(rounded / 60) + ':' + String(rounded % 60).padStart(2, '0');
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

          <div className={`hg-artboard${sculpture ? ' hg-artboard--sculpture' : ''}`} onClick={(event) => {
            // The art's own click handler runs first; if it found no sounded note, say so instead of doing nothing.
            const target = event.target as Element;
            if (!picked.current && target.closest?.('svg.hg-artwork[tabindex]')) {
              if (inspectorRef.current) inspectorRef.current.open = true;
              setPickHint('No sounded note under that point yet. Choose a brighter mark, or focus the artwork and use the arrow keys.');
            }
            picked.current = false;
          }}>
            {!sculpture && wheel && !invalid.length && <WheelArtwork piece={piece} beat={progress} mode={artMode as 'field'} fieldStyle={fieldStyle as WheelFieldStyle} svgRef={svgRef} settings={artwork} onSelectNote={selectNoteId} selectedNoteId={passage ? selectedId : undefined} />}
            {!sculpture && !wheel && artMode === 'field' && !invalid.length && <ScoreFieldArtwork piece={piece} span={span} beat={progress} complete={showComplete} style={studioFieldStyle} svgRef={svgRef} settings={artwork} onSelectNote={selectNoteId} />}
            {!sculpture && !wheel && artMode !== 'filament' && artMode !== 'field' && !invalid.length && <ScoreOrnamentArtwork piece={piece} span={span} beat={progress} mode={artMode} svgRef={svgRef} settings={artwork} onSelectNote={selectNoteId} />}
            {!sculpture && artMode === 'filament' && <svg ref={svgRef} viewBox={viewBox} role="group" aria-label={`Score-generated artwork for ${piece.title}`} className={`hg-artwork${ambient ? ' hg-artwork--floating' : ''}`}>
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
              {ambient && completeFrame?.tracks.map((track, index) => {
                const path = track.samples.filter((_, sampleIndex) => sampleIndex % 4 === 0).map((sample) => `${sample.x},${sample.y}`).join(' L');
                return path && <circle key={track.trackId} className="hg-ambient-light" data-transient="" aria-hidden="true" r={15 - index * 2} fill="url(#hg-light)">
                  <animateMotion path={`M${path}`} dur={`${span * 120 / piece.bpm}s`} repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0;0.66;0.5;0" keyTimes="0;0.12;0.8;1" dur={`${span * 120 / piece.bpm}s`} repeatCount="indefinite" />
                </circle>;
              })}
              {!showComplete && frame?.tracks.map((track) => track.head && <circle key={track.trackId} data-transient="" aria-hidden="true" cx={track.head.x} cy={track.head.y} r={10} fill="url(#hg-light)" />)}
              {segments.map((segment, index) => {
                const note = segment.noteId === null ? undefined : noteIndex.get(segment.noteId);
                if (!note) return null;
                const current = selected?.id === note.id;
                return <path key={`${note.id}-${index}`} data-transient="" d={segment.d} fill="transparent" className="hg-note-target" role="button" tabIndex={0} aria-pressed={current}
                  aria-label={`Inspect ${noteName(note.midi)} at beat ${note.startBeat + 1}`} onClick={() => selectVisualNote(note)}
                  onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectVisualNote(note); } }} />;
              })}
            </svg>}
            {view === 'sculpture' && !invalid.length && <ScoreSculptureView composition={piece} depth="separated" anchorBeats={piece.id === 'leap-dialogue' ? LEAP_DIALOGUE_ANCHOR_BEATS : NO_ANCHORS} selectedNoteId={selectedId} onSelectNote={selectNoteId} cameraPose={studio.camera} onCameraPose={(camera) => updateStudio({ ...studio, camera })} />}
            {view === 'field-relief' && wheel && artMode === 'field' && !invalid.length && <CalculusSurfaceView key={piece.id + artwork.palette} score={piece} beat={progress} color={wheelColor} camera={studio.camera} onCameraChange={(camera) => updateStudio({ ...studio, camera })} onSelectNote={selectNoteId} label={`3D height surface of ${piece.title}, the same field as the 2D map. Drag to rotate; click to find the music.`} />}
            {view === 'field-relief' && wheel && artMode !== 'field' && !invalid.length && <MathSceneSpace key={piece.id + artMode + artwork.palette} language={artMode as 'curves'} score={piece} beat={progress} recolor={wheelRecolor} camera={studio.camera} onCameraChange={(camera) => updateStudio({ ...studio, camera })} onSelectNote={selectNoteId} label={`3D view of ${artMode} for ${piece.title}. Drag to rotate; click to find the music.`} />}
            {view === 'field-relief' && !wheel && !invalid.length && <ScoreFieldRelief piece={piece} span={span} beat={progress} settings={artwork} onSelectNote={selectNoteId} svgRef={svgRef} camera={studio.camera ? fieldReliefPoseToCamera(studio.camera) : undefined} onCameraChange={(camera) => updateStudio({ ...studio, camera: fieldReliefCameraToPose(camera) })} />}
            {editing && !notes.length && <p className="hg-artboard-message">Add a note to begin.</p>}
          </div>

          <div className="hg-player">
            <button type="button" className="hg-button" onClick={play} disabled={!!invalid.length || !notes.length}>
              {playing ? <Pause size={17} /> : <Play size={17} />} {playing ? 'Pause music' : showComplete || !playhead ? 'Play with sound' : 'Resume music'}
            </button>
            <button type="button" className="hg-button" onClick={() => {
              const target = sculpture ? 'artwork' : wheel || artMode === 'field' || isFull ? 'field-relief' : 'sculpture';
              updateStudio({ ...studio, artwork: { ...artwork, view: target }, camera: studio.camera });
            }} disabled={!!invalid.length || !notes.length}>
              <Box size={17} /> {viewName}
            </button>
            {!editing && <button ref={galleryButtonRef} type="button" className="hg-button hg-button--primary" onClick={() => activeDraft ? openPiece(activeDraft) : createPiece()}>
              {activeDraft ? 'Continue composing' : 'Make your own'} <ArrowRight size={17} />
            </button>}

          </div>
          {!sculpture && <div className="hg-field-controls" role="group" aria-label="Artwork interpretation">
            {!isFull && <button type="button" className="hg-chip" aria-pressed={artMode === 'filament'} onClick={() => updateArt({ mode: 'filament' })}>Filament</button>}
            <button type="button" className="hg-chip" aria-pressed={artMode === 'field'} onClick={() => updateArt({ mode: 'field' })}>Graphical Calculus</button>
            {(Object.keys(ORNAMENT_LABEL) as OrnamentMode[]).map((mode) => <button key={mode} type="button" className="hg-chip" aria-pressed={artMode === mode} onClick={() => updateArt({ mode })}>{ORNAMENT_LABEL[mode]}</button>)}
            {artMode !== 'filament' && <label>Variant <select aria-label="Math variant" value={variant} onChange={(event) => updateArt({ variant: event.target.value as 'studio' | 'wheel' })}>
              <option value="studio">Score map (time × pitch)</option>
              <option value="wheel">Pitch wheel</option>
            </select></label>}
            {artMode === 'field' && <label>Field view <select aria-label="Field view" value={fieldStyle} onChange={(event) => updateArt({ fieldStyle: event.target.value as FieldStyle })}>
              <option value="gradient">Gradient</option>
              <option value="contours">Contours</option>
              <option value="flow">Flow uphill</option>
              {wheel && <option value="flow-along">Flow along contours</option>}
            </select></label>}
          </div>}
          {(artMode !== 'filament' || view === 'field-relief') && <StudioArtworkControls settings={artwork} onChange={(settings) => updateArt(settings)} />}
          <details ref={inspectorRef} className="hg-studio-panel">
            <summary>Find the music in the artwork</summary>
            <div className="hg-beat-picker">
              <label>Beat<input aria-label="Inspect beat" type="number" min="1" max={span} step="any" value={inspectBeat} onChange={(event) => setInspectBeat(event.target.value)} /></label>
              <button type="button" className="hg-chip" onClick={inspectAtBeat}>Inspect beat</button>
            </div>
            {pickHint && <p className="hg-status" role="status">{pickHint}</p>}
            <PassageInspector passage={passage} onPlay={playPassage}
              mapping={wheel ? (artMode === 'field' ? 'Pitch class sets the angle, register the radius; each note grows while it sounds.' : `Score-derived selection in ${artMode} (pitch wheel).`) : view === 'field-relief' ? 'Pitch, onset and duration shape the field surface.' : `Score-derived selection in ${artMode === 'field' ? 'Graphical Calculus' : artMode}.`}
              playing={playing && rangeEnd.current !== null} onStop={stopTransport} />
          </details>
          {!invalid.length && <details className="hg-studio-panel" open>
            <summary>Keep or export this artwork</summary>
            <div className="hg-export-actions">
              <button type="button" className="hg-chip" onClick={() => void saveArtwork('original')}>Save editable original</button>
              {view !== 'sculpture' && <button type="button" className="hg-chip" disabled={!showComplete} onClick={() => void saveArtwork('svg')}>Export SVG</button>}
              {view !== 'sculpture' && <button type="button" className="hg-chip" disabled={!showComplete} onClick={() => void saveArtwork('png')}>Export print PNG</button>}
              <button type="button" className="hg-chip" onClick={() => void saveArtwork('glb')}>Export 3D GLB</button>
            </div>
            {!showComplete && view !== 'sculpture' && <p>Finish playback or seek to the end for a finished 2D export.</p>}
          </details>}
          {exportError && <p className="hg-status" role="alert">{exportError}</p>}
          <p className="hg-status" role="status" aria-live="polite">{exportNote}</p>
          {audioError && <p className="hg-status" role="status">{audioError}</p>}
          {!editing && !sculpture && artMode === 'filament' && showComplete && <button type="button" className="hg-motion-control" onClick={() => setMotionPaused(!motionPaused)}>{motionPaused ? 'Resume visual motion' : 'Pause visual motion'}</button>}
          {notes.length > 0 && <label className="hg-scrubber">
            <span>Song position <span>{scoreClock ? secondsLabel(scoreClock.secondsAtBeat(progress)) + ' / ' + secondsLabel(scoreClock.secondsAtBeat(span)) : progress.toFixed(1) + ' / ' + span + ' beats'}</span></span>
            <input aria-label="Song position" type="range" min="0" max={span} step={isFull ? 'any' : '.25'} value={progress} onChange={(event) => {
              const beat = Number(event.target.value);
              stopTransport(); rangeEnd.current = null; setShowComplete(beat >= span); setPlayhead(beat);
            }} />
          </label>}
        </section>

        {editing && <section ref={editorRef} tabIndex={-1} className="hg-score" aria-label="Musical score editor">
          {!!importWarnings.length && <details className="hg-details"><summary>Import notes</summary><ul>{importWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></details>}
          <header className="hg-score-heading"><h2>Your score</h2><button type="button" className="hg-icon" title="Download score JSON" aria-label="Download score JSON" disabled={!!invalid.length} onClick={() => download(JSON.stringify(piece, null, 2), 'application/json', `${fileStem(piece.title)}-score.json`)}><Download size={18} /></button></header>
          <div className="hg-fields hg-fields--title">
            <label>Title<input aria-label="Composition title" value={piece.title} maxLength={60} onChange={(event) => commit({ ...piece, title: event.target.value })} /></label>
            <label>{piece.tempoMap?.length ? 'Initial BPM' : 'BPM'}<input aria-label="Composition tempo" type="number" min={isFull ? 10 : 40} max={isFull ? 400 : 240} step="any" value={piece.bpm} onChange={(event) => {
              const bpm = Number(event.target.value);
              commit({ ...piece, bpm, tempoMap: piece.tempoMap?.map((p) => p.beat === 0 ? { ...p, bpm } : p) });
            }} /></label>
          </div>
          <div className="hg-voices" aria-label="Composition tracks">
            {piece.tracks.map((track, i) => <button type="button" key={track.id} className="hg-chip" aria-pressed={track.id === activeTrack} onClick={() => { setActiveTrack(track.id); setNotePage(0); setSelectedId(notes.find((note) => note.trackId === track.id)?.id ?? ''); }}>
              <span aria-hidden="true" style={{ color: FILAMENT_PALETTE.voices[i % FILAMENT_PALETTE.voices.length] }}>●</span> {track.label}
            </button>)}
            {piece.tracks.length < (isFull ? MAX_FULL_SCORE_TRACKS : 3) && <button type="button" className="hg-chip" onClick={addTrack}><Plus size={15} /> Voice</button>}
          </div>
          <details className="hg-details hg-long-score">
            <summary>Song length and tempo · {span} beats{piece.tempoMap?.length ? ` · ${piece.tempoMap.length - 1} tempo change${piece.tempoMap.length === 2 ? '' : 's'}` : ''}</summary>
            {!isFull && <p>This piece uses the short composer ({MAX_COMPOSITION_BEATS} beats, 3 voices). <button type="button" className="hg-chip" onClick={extendToFullSong}>Extend into a full song</button> keeps every note, voice and ID and allows up to {MAX_FULL_SCORE_BEATS} beats and {MAX_FULL_SCORE_TRACKS} voices.</p>}
            {isFull && <p>Full song: up to {MAX_FULL_SCORE_BEATS} beats, {MAX_FULL_SCORE_NOTES} notes, {MAX_FULL_SCORE_TRACKS} voices. Every art mode and the audio read this same tempo map.</p>}
            <ul className="hg-tempo-list" aria-label="Tempo map">
              {tempoPoints.map((point, i) => <li key={point.beat}>
                <span>{i === 0 ? 'Start' : `Beat ${point.beat + 1}`}</span>
                <input aria-label={i === 0 ? 'Initial tempo' : `Tempo from beat ${point.beat + 1}`} type="number" min={isFull ? 10 : 40} max={isFull ? 400 : 240} step="1" value={point.bpm}
                  onChange={(event) => { const bpm = Number(event.target.value); if (Number.isFinite(bpm)) setTempoMap(tempoPoints.map((p) => p.beat === point.beat ? { ...p, bpm } : p)); }} /> BPM
                {i > 0 && <button type="button" className="hg-icon" aria-label={`Remove tempo change at beat ${point.beat + 1}`} onClick={() => setTempoMap(tempoPoints.filter((p) => p.beat !== point.beat))}><Trash2 size={14} /></button>}
              </li>)}
            </ul>
            <button type="button" className="hg-chip" onClick={addTempoChange} disabled={span < 2}><Plus size={14} /> Tempo change at {Math.max(1, Math.min(span - 1, Math.round(progress >= span ? span / 2 : progress))) + 1}</button>
          </details>
          <div className="hg-beat-picker" role="group" aria-label="Go to beat">
            <label>Go to beat<input aria-label="Go to beat" type="number" min="1" max={span} step="any" value={jumpBeat} onChange={(event) => setJumpBeat(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') goToBeat(); }} /></label>
            <button type="button" className="hg-chip" onClick={goToBeat}>Go</button>
          </div>
          <div className="hg-notes" aria-label="Editable note sequence">
            {visibleNotes.map((note) => <button type="button" className="hg-note" key={note.id} onClick={() => audition(note)} aria-pressed={selected?.id === note.id} aria-label={`Select and hear ${noteName(note.midi)} at beat ${note.startBeat + 1}`}><strong>{noteName(note.midi)}</strong><span>Beat {note.startBeat + 1}</span></button>)}
            {!activeNotes.length && <p>Add the first note for this voice.</p>}
          </div>
          {activeNotes.length > NOTE_PAGE && <div className="hg-note-pages" aria-label="Notes pages">
            <button type="button" className="hg-chip" disabled={notePage <= 0} onClick={() => setNotePage(notePage - 1)}>Previous notes</button>
            <span>Page {notePage + 1} of {Math.ceil(activeNotes.length / NOTE_PAGE)}</span>
            <button type="button" className="hg-chip" disabled={(notePage + 1) * NOTE_PAGE >= activeNotes.length} onClick={() => setNotePage(notePage + 1)}>Next notes</button>
          </div>}
          <div className="hg-fields hg-fields--add">
            <label>Pitch<select aria-label="Pitch of new note" value={addPitch} onChange={(event) => setAddPitch(Number(event.target.value))}>{pitchOptions.map((midi) => <option key={midi} value={midi}>{noteName(midi)}</option>)}</select></label>
            <label>Beats<select aria-label="Duration of new note" value={addDuration} onChange={(event) => setAddDuration(Number(event.target.value))}>{DURATION_OPTIONS.map((duration) => <option key={duration} value={duration}>{duration}</option>)}</select></label>
            <label>At beat<input aria-label="Beat of new note" type="number" min="1" step=".25" placeholder="end" value={addAt} onChange={(event) => setAddAt(event.target.value)} /></label>
            <button type="button" className="hg-button hg-button--primary" onClick={addNote} disabled={(addAt.trim() !== '' ? Math.max(0, Number(addAt) - 1) : Math.max(0, ...activeNotes.map((note) => note.startBeat + note.durationBeats))) + addDuration > beatLimit || notes.length >= MAX_FULL_SCORE_NOTES}><Plus size={15} /> Add note</button>
          </div>
          {selected && selected.trackId === activeTrack && <details className="hg-details">
            <summary>Edit {noteName(selected.midi)} · Beat {selected.startBeat + 1}</summary>
            <div className="hg-fields">
              <label>Pitch<select aria-label="Selected note pitch" value={selected.midi} onChange={(event) => updateNote(selected.id, { midi: Number(event.target.value) })}>{Array.from(new Set([...pitchOptions, selected.midi])).sort((a, b) => a - b).map((midi) => <option key={midi} value={midi}>{noteName(midi)}</option>)}</select></label>
              <label>Duration<select aria-label="Selected note duration" value={selected.durationBeats} onChange={(event) => updateNote(selected.id, { durationBeats: Number(event.target.value) })}>{Array.from(new Set([...DURATION_OPTIONS, selected.durationBeats])).sort((a, b) => a - b).map((duration) => <option key={duration} value={duration}>{duration}</option>)}</select></label>
            </div>
            <label className="hg-onset">Starts at beat<input aria-label="Selected note onset" type="number" min="1" step=".25" value={onsetDraft !== '' ? onsetDraft : String(selected.startBeat + 1)}
              onChange={(event) => setOnsetDraft(event.target.value)}
              onBlur={() => { const b = Number(onsetDraft) - 1; if (onsetDraft !== '' && Number.isFinite(b) && b >= 0 && b + selected.durationBeats <= beatLimit) updateNote(selected.id, { startBeat: Math.round(b * 4) / 4 }); setOnsetDraft(''); }}
              onKeyDown={(event) => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur(); }} /></label>
            <label className="hg-note-energy">Energy · {Math.round(selected.velocity * 100)}%<input aria-label="Selected note velocity" type="range" min="0.1" max="1" step="0.05" value={selected.velocity} onChange={(event) => updateNote(selected.id, { velocity: Number(event.target.value) })} /></label>
            <div className="hg-voices">
              <button type="button" className="hg-chip" disabled={selected.startBeat <= 0} onClick={() => updateNote(selected.id, { startBeat: Math.max(0, selected.startBeat - .5) })}>Earlier</button>
              <button type="button" className="hg-chip" onClick={() => updateNote(selected.id, { startBeat: Math.min(beatLimit - selected.durationBeats, selected.startBeat + .5) })}>Later</button>
              <button type="button" className="hg-icon" aria-label="Remove selected note" onClick={() => { commit({ ...piece, notes: piece.notes.filter((note) => note.id !== selected.id) }); setSelectedId(activeNotes.find((note) => note.id !== selected.id)?.id ?? ''); }}><Trash2 size={16} /></button>
            </div>
          </details>}
          {selected && !invalid.length && <details className="hg-details">
            <summary>How the score shapes the art</summary>
            <p>{noteName(selected.midi)} is encoded at {midiToHz(selected.midi).toFixed(1)} Hz. {artMode === 'filament'
              ? 'Pitch relative to the phrase steers the strand; duration and energy affect its thickness.'
              : 'Pitch, onset, duration and energy feed the chosen mathematical view; a style change does not change the score.'}</p>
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
