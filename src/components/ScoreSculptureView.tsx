import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { noteName, totalBeats, type MusicalComposition } from '../engine/composition';
import { DEFAULT_CURRENT_CONFIG } from '../engine/compositionCurrent';
import { buildScoreSculpture, type SculptureDepth, type SculptureModel, type SculptureVoice } from '../engine/scoreSculpture';
import { FILAMENT_PALETTE } from '../engine/filamentMaterial';
import { sculptCoupling, sculptVoice } from './scoreSculptureMaterial';

/**
 * Static, rotatable 3D sculpture of a score's completed motion paths.
 * Follows HarmonicThreeStage's three.js conventions (OrbitControls, RoomEnvironment,
 * auto-rotate) but renders the polyphonic score directly instead of the monophonic sheet.
 * The model never changes with playback; rotation runs independently of the transport.
 */
export interface SculptureCameraPose {
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  fov: number;
}

interface Props {
  composition: MusicalComposition;
  depth: SculptureDepth;
  anchorBeats: number[];
  onSelectNote?: (noteId: string) => void;
  selectedNoteId?: string;
  cameraPose?: SculptureCameraPose | null;
  onCameraPose?: (pose: SculptureCameraPose) => void;
}

type ViewName = 'front' | 'side' | 'oblique';

const MAX_RENDER_SAMPLES = 12_000;

function reducedVoice(voice: SculptureVoice, scale: number): SculptureVoice {
  if (scale <= 1) return voice;
  const indices = voice.points.map((_, i) => i).filter(
    (i) => i % scale === 0 || i === voice.points.length - 1,
  );
  return { ...voice, points: indices.map((i) => voice.points[i]), radii: indices.map((i) => voice.radii[i]),
    beats: indices.map((i) => voice.beats[i]), noteIds: indices.map((i) => voice.noteIds[i]),
    kinds: indices.map((i) => voice.kinds[i]) };
}

function compactModel(composition: MusicalComposition, depth: SculptureDepth, anchorBeats: number[]) {
  const steps = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2];
  const workload = totalBeats(composition) * composition.tracks.length;
  const sampleStep = steps.find((step) => workload / step <= MAX_RENDER_SAMPLES) ?? .5;
  return buildScoreSculpture(composition, depth, { anchorBeats, config: { ...DEFAULT_CURRENT_CONFIG, sampleStep } });
}

const finiteVector = (vector: unknown): vector is [number, number, number] =>
  Array.isArray(vector) && vector.length === 3 && vector.every(Number.isFinite);
const goodPose = (pose: SculptureCameraPose | null | undefined): pose is SculptureCameraPose =>
  !!pose && finiteVector(pose.position) && finiteVector(pose.target) && finiteVector(pose.up)
    && pose.up.some((n) => n !== 0) && pose.position.some((n, i) => n !== pose.target[i])
    && Number.isFinite(pose.fov) && pose.fov >= 15 && pose.fov <= 80;

export function ScoreSculptureView({ composition, depth, anchorBeats, onSelectNote, selectedNoteId, cameraPose, onCameraPose }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<{ setView: (v: ViewName) => void; setAutoRotate: (on: boolean) => void } | null>(null);
  const [autoRotate, setAutoRotate] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [rendererUnavailable, setRendererUnavailable] = useState(false);
  const callbacks = useRef({ onSelectNote, cameraPose, onCameraPose });
  callbacks.current = { onSelectNote, cameraPose, onCameraPose };
  const model: SculptureModel = useMemo(() => compactModel(composition, depth, anchorBeats), [composition, depth, anchorBeats]);
  const availableNotes = useMemo(() => {
    const labels = new Map(composition.tracks.map((track) => [track.id, track.label]));
    return [...composition.notes].sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi || a.id.localeCompare(b.id))
      .map((note) => ({ id: note.id, text: `Beat ${+(note.startBeat + 1).toFixed(2)} · ${noteName(note.midi)} (${labels.get(note.trackId) ?? note.trackId})` }));
  }, [composition]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let width = host.clientWidth || 600;
    let height = host.clientHeight || 600;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setRendererUnavailable(true);
      return;
    }
    setRendererUnavailable(false);
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.domElement.setAttribute('aria-hidden', 'true');
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const environment = pmrem.fromScene(room, 0.04);
    scene.environment = environment.texture;
    room.dispose();
    scene.add(new THREE.AmbientLight(0xd7c7b9, .42));
    const key = new THREE.DirectionalLight(0xffe8c2, 2.8);
    key.position.set(-140, 230, 350);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xf78969, 1.6);
    rim.position.set(200, -70, -260);
    scene.add(rim);

    // Model, centred on its bounds.
    const group = new THREE.Group();
    const { min, max } = model.bounds;
    const centre = new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    group.position.copy(centre).multiplyScalar(-1);
    scene.add(group);
    const disposables: Array<{ dispose: () => void }> = [];
    const stride = Math.max(1, Math.ceil(model.voices.reduce((n, v) => n + v.points.length, 0) / MAX_RENDER_SAMPLES));
    const drawnVoices = model.voices.map((voice) => reducedVoice(voice, stride));
    for (const voice of drawnVoices) {
      const hue = new THREE.Color(FILAMENT_PALETTE.voices[voice.trackIndex % FILAMENT_PALETTE.voices.length]);
      disposables.push(...sculptVoice(voice, hue, group));
    }
    if (model.bridges.length) {
      const veil = sculptCoupling(model.bridges);
      group.add(veil);
      disposables.push(veil.geometry, veil.material);
    }
    const anchorWorld: Array<{ beat: number; noteId: string; pos: THREE.Vector3 }> = [];
    const sphere = new THREE.SphereGeometry(3.2, 16, 12);
    const sphereMat = new THREE.MeshStandardMaterial({ color: FILAMENT_PALETTE.bone, emissive: new THREE.Color(FILAMENT_PALETTE.bone).multiplyScalar(0.6) });
    disposables.push(sphere, sphereMat);
    for (const a of model.anchors) {
      for (const n of a.notes) {
        if (!n.position.every(Number.isFinite)) continue;
        const m = new THREE.Mesh(sphere, sphereMat);
        m.position.set(...n.position);
        group.add(m);
      }
      const ps = a.notes.filter((n) => n.position.every(Number.isFinite)).map((n) => new THREE.Vector3(...n.position));
      if (ps.length) anchorWorld.push({ beat: a.beat, noteId: a.notes[0].noteId,
        pos: ps.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / ps.length).sub(centre) });
    }

    // Camera framed on the bounding sphere.
    const radius = Math.max(60, new THREE.Vector3(max[0] - min[0], max[1] - min[1], max[2] - min[2]).length() / 2);
    const camera = new THREE.PerspectiveCamera(38, width / height, 1, radius * 20);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    let drifting = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let angle = 0;
    let elevation = 0;
    let driftStart = performance.now();
    const dist = () => radius * 2.12 / Math.min(1, camera.aspect);
    const positionCamera = (azimuth: number, tilt: number) => {
      const distance = dist();
      camera.position.set(distance * Math.sin(azimuth) * Math.cos(tilt), distance * Math.sin(tilt), distance * Math.cos(azimuth) * Math.cos(tilt));
      controls.target.set(0, 0, 0);
    };
    const setDrifting = (value: boolean) => {
      if (value) pendingPose = null;
      drifting = value;
      angle = controls.getAzimuthalAngle();
      elevation = Math.PI / 2 - controls.getPolarAngle();
      driftStart = performance.now();
    };
    const capturePose = (): SculptureCameraPose => ({
      position: camera.position.toArray(), target: controls.target.toArray(), up: camera.up.toArray(), fov: camera.fov,
    });
    const publishPose = () => callbacks.current.onCameraPose?.(capturePose());
    let dragStarted: SculptureCameraPose | null = null;
    let pendingPose: { last: SculptureCameraPose; stable: number; frames: number } | null = null;
    const travel = (a: SculptureCameraPose, b: SculptureCameraPose) => Math.max(
      Math.hypot(...a.position.map((axis, index) => axis - b.position[index])),
      Math.hypot(...a.target.map((axis, index) => axis - b.target[index])),
    );
    const pauseDrift = () => {
      setDrifting(false);
      setAutoRotate(false);
      pendingPose = null;
      dragStarted = capturePose();
    };
    const finishDrag = () => {
      const before = dragStarted;
      dragStarted = null;
      const after = capturePose();
      if (before && travel(before, after) > .03) pendingPose = { last: after, stable: 0, frames: 0 };
    };
    controls.addEventListener('start', pauseDrift);
    controls.addEventListener('end', finishDrag);
    const setView = (name: ViewName, report = true) => {
      const [az, tilt] = name === 'front' ? [0, 0] : name === 'side' ? [90, 0] : [25, 16];
      positionCamera(THREE.MathUtils.degToRad(az), THREE.MathUtils.degToRad(tilt));
      controls.update();
      setDrifting(drifting);
      if (report) {
        pendingPose = null;
        publishPose();
      }
    };
    const initial = callbacks.current.cameraPose;
    if (goodPose(initial)) {
      camera.position.set(...initial.position);
      camera.up.set(...initial.up).normalize();
      camera.fov = initial.fov;
      camera.updateProjectionMatrix();
      controls.target.set(...initial.target);
      controls.update();
      drifting = false;
      setAutoRotate(false);
    } else {
      setView('oblique', false);
    }

    // A short pointer gesture selects the nearest visible centreline sample, not a
    // rotated camera gesture. Including rest samples avoids snapping silence to a note.
    let pointer: { id: number; x: number; y: number } | null = null;
    const canvas = renderer.domElement;
    const onPointerDown = (event: PointerEvent) => {
      pointer = event.isPrimary && event.button === 0
        ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
    };
    const onPointerCancel = () => { pointer = null; };
    const projected = new THREE.Vector3();
    const onPointerUp = (event: PointerEvent) => {
      const start = pointer;
      pointer = null;
      const select = callbacks.current.onSelectNote;
      if (!select || !start || start.id !== event.pointerId
        || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
      const bounds = canvas.getBoundingClientRect();
      const x = event.clientX - bounds.left;
      const y = event.clientY - bounds.top;
      let lowest = event.pointerType === 'touch' ? 17 ** 2 : 10 ** 2;
      let pick: string | null = null;
      for (const anchor of anchorWorld) {
        projected.copy(anchor.pos).project(camera);
        const d = (((projected.x + 1) / 2 * bounds.width) - x) ** 2
          + (((1 - projected.y) / 2 * bounds.height) - y) ** 2;
        if (projected.z >= -1 && projected.z <= 1 && d < 8 ** 2 && d < lowest) {
          lowest = d;
          pick = anchor.noteId;
        }
      }
      for (const voice of drawnVoices) {
        for (let i = 0; i < voice.points.length; i++) {
          projected.set(...voice.points[i]).sub(centre).project(camera);
          if (projected.z < -1 || projected.z > 1) continue;
          const dx = (projected.x + 1) / 2 * bounds.width - x;
          const dy = (1 - projected.y) / 2 * bounds.height - y;
          const distance = dx ** 2 + dy ** 2;
          if (distance < lowest) {
            lowest = distance;
            pick = voice.noteIds[i];
          }
        }
      }
      if (pick) select(pick);
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    const resize = new ResizeObserver(() => {
      width = Math.max(1, host.clientWidth);
      height = Math.max(1, host.clientHeight);
      const previousDistance = dist();
      camera.aspect = width / height;
      camera.position.multiplyScalar(dist() / previousDistance);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    });
    resize.observe(host);
    apiRef.current = { setView, setAutoRotate: setDrifting };

    let raf = 0;
    const tick = (now: number) => {
      if (drifting) {
        const phase = (now - driftStart) / 3100;
        positionCamera(angle + Math.sin(phase) * .28, elevation + Math.sin(phase * .75) * .09);
      }
      controls.update();
      // Damping is still moving the view after pointer-up. Store it once, after
      // it settles, rather than emitting drifting camera state every frame.
      if (pendingPose && !drifting) {
        const pose = capturePose();
        pendingPose.stable = travel(pendingPose.last, pose) < .012 ? pendingPose.stable + 1 : 0;
        pendingPose.last = pose;
        if (pendingPose.stable >= 3 || ++pendingPose.frames >= 75) {
          pendingPose = null;
          callbacks.current.onCameraPose?.(pose);
        }
      }
      renderer.render(scene, camera);
      host.dataset.azimuth = ((controls.getAzimuthalAngle() * 180) / Math.PI).toFixed(2);
      host.dataset.polar = ((controls.getPolarAngle() * 180) / Math.PI).toFixed(2);
      host.dataset.ready = '1';
      const labels = labelsRef.current;
      if (labels) anchorWorld.forEach((a) => {
        const el = labels.querySelector<HTMLElement>(`[data-anchor-beat="${a.beat}"]`);
        if (!el) return;
        const p = a.pos.clone().project(camera);
        el.style.transform = `translate(${((p.x + 1) / 2) * width}px, ${((1 - p.y) / 2) * height}px)`;
      });
      raf = requestAnimationFrame(tick);
    };
    tick(performance.now());
    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      controls.removeEventListener('start', pauseDrift);
      controls.removeEventListener('end', finishDrag);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      controls.dispose();
      disposables.forEach((d) => d.dispose());
      environment.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      apiRef.current = null;
    };
  }, [model]);

  useEffect(() => { apiRef.current?.setAutoRotate(autoRotate); }, [autoRotate, model]);

  return (
    <div className="relative h-full w-full max-w-[1280px]">
      <div ref={hostRef} role="img" aria-label={`3D sculpture of ${composition.title}, ${depth === 'relief' ? 'shallow relief' : 'voices separated in depth'}. Drag to rotate.`} className="absolute inset-0 rounded-2xl overflow-hidden cursor-grab" data-depth={depth}/>
      <div ref={labelsRef} className="pointer-events-none absolute inset-0" aria-hidden="true">
        {model.anchors.map((a) => (
          <div key={a.beat} data-anchor-beat={a.beat} data-note-ids={a.notes.map((n) => n.noteId).join(',')} className="absolute left-0 top-0 -translate-x-1/2 text-[10px] tracking-[.18em] uppercase text-[#EEEBE4]/80 whitespace-nowrap" style={{ marginTop: '-26px' }}>
            beat {a.beat + 1} · {a.notes.map((n) => n.name).join(' + ')}
          </div>
        ))}
      </div>
      {rendererUnavailable && <p role="status" className="absolute inset-0 grid place-items-center text-sm text-[#b7a89a]">
        {onSelectNote ? '3D is unavailable here. The source note picker still works.' : '3D is unavailable in this browser. Switch back to Artwork.'}
      </p>}
      {onSelectNote && <div aria-label="Sculpture source notes" className="absolute top-2 left-2 right-2 flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
        {model.anchors.filter((a) => a.notes.length > 0).map((a) =>
          <button key={a.beat} type="button" aria-pressed={a.notes.some((n) => n.noteId === selectedNoteId)}
            className="rounded-full border border-[#EEEBE4]/30 bg-[#191411] px-2.5 py-1.5 text-[#EEEBE4]"
            onClick={() => onSelectNote(a.notes[0].noteId)}>
            Beat {a.beat + 1} · {a.notes.map((n) => n.name).join(' + ')}
          </button>,
        )}
        {!!availableNotes.length && <select aria-label="Select a source note in the sculpture"
          className="min-w-0 max-w-full rounded-full border border-[#EEEBE4]/30 bg-[#191411] px-2.5 py-1.5 text-[#EEEBE4]"
          value={selectedNoteId ?? ''} onChange={(event) => {
            if (event.target.value) onSelectNote(event.target.value);
          }}>
          <option value="">Source notes</option>
          {availableNotes.map((note) => <option key={note.id} value={note.id}>{note.text}</option>)}
        </select>}
      </div>}
      {!rendererUnavailable &&
      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-center gap-2 text-[11px]">
        <div className="flex gap-1" aria-label="Sculpture view">
          {(['front', 'side', 'oblique'] as ViewName[]).map((v) => <button key={v} type="button" onClick={() => apiRef.current?.setView(v)} className="rounded-full border border-[#EEEBE4]/30 px-3 py-1 capitalize text-[#EEEBE4] hover:bg-[#EEEBE4]/10">{v}</button>)}
        </div>
        <button type="button" aria-pressed={autoRotate} onClick={() => setAutoRotate((x) => !x)} className="rounded-full border border-[#EEEBE4]/30 px-3 py-1 text-[#EEEBE4] hover:bg-[#EEEBE4]/10">{autoRotate ? 'Pause rotation' : 'Resume rotation'}</button>
      </div>}
    </div>
  );
}
