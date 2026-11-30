import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { MusicalComposition } from '../engine/composition';
import { buildScoreSculpture, type SculptureDepth, type SculptureModel } from '../engine/scoreSculpture';
import { FILAMENT_PALETTE } from '../engine/filamentMaterial';
import { sculptCoupling, sculptVoice } from './scoreSculptureMaterial';

/**
 * Static, rotatable 3D sculpture of a score's completed motion paths.
 * Follows HarmonicThreeStage's three.js conventions (OrbitControls, RoomEnvironment,
 * auto-rotate) but renders the polyphonic score directly instead of the monophonic sheet.
 * The model never changes with playback; rotation runs independently of the transport.
 */
interface Props {
  composition: MusicalComposition;
  depth: SculptureDepth;
  anchorBeats: number[];
}

type ViewName = 'front' | 'side' | 'oblique';

export function ScoreSculptureView({ composition, depth, anchorBeats }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<{ setView: (v: ViewName) => void; setAutoRotate: (on: boolean) => void } | null>(null);
  const [autoRotate, setAutoRotate] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [rendererUnavailable, setRendererUnavailable] = useState(false);
  const model: SculptureModel = useMemo(() => buildScoreSculpture(composition, depth, { anchorBeats }), [composition, depth, anchorBeats]);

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
    for (const voice of model.voices) {
      const hue = new THREE.Color(FILAMENT_PALETTE.voices[voice.trackIndex % FILAMENT_PALETTE.voices.length]);
      disposables.push(...sculptVoice(voice, hue, group));
    }
    if (model.bridges.length) {
      const veil = sculptCoupling(model.bridges);
      group.add(veil);
      disposables.push(veil.geometry, veil.material);
    }
    const anchorWorld: Array<{ beat: number; pos: THREE.Vector3 }> = [];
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
      if (ps.length) anchorWorld.push({ beat: a.beat, pos: ps.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / ps.length).sub(centre) });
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
      drifting = value;
      angle = controls.getAzimuthalAngle();
      elevation = Math.PI / 2 - controls.getPolarAngle();
      driftStart = performance.now();
    };
    const pauseDrift = () => { setDrifting(false); setAutoRotate(false); };
    controls.addEventListener('start', pauseDrift);
    const setView = (name: ViewName) => {
      const [az, tilt] = name === 'front' ? [0, 0] : name === 'side' ? [90, 0] : [25, 16];
      positionCamera(THREE.MathUtils.degToRad(az), THREE.MathUtils.degToRad(tilt));
      controls.update();
      setDrifting(drifting);
    };
    setView('oblique');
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
      renderer.render(scene, camera);
      host.dataset.azimuth = ((controls.getAzimuthalAngle() * 180) / Math.PI).toFixed(2);
      host.dataset.polar = ((controls.getPolarAngle() * 180) / Math.PI).toFixed(2);
      host.dataset.ready = '1';
      const labels = labelsRef.current;
      if (labels) anchorWorld.forEach((a, i) => {
        const el = labels.children[i] as HTMLElement | undefined;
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
      {rendererUnavailable ? <p role="status" className="absolute inset-0 grid place-items-center text-sm text-[#b7a89a]">3D is unavailable in this browser. Switch back to Artwork.</p> :
      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-center gap-2 text-[11px]">
        <div className="flex gap-1" aria-label="Sculpture view">
          {(['front', 'side', 'oblique'] as ViewName[]).map((v) => <button key={v} type="button" onClick={() => apiRef.current?.setView(v)} className="rounded-full border border-[#EEEBE4]/30 px-3 py-1 capitalize text-[#EEEBE4] hover:bg-[#EEEBE4]/10">{v}</button>)}
        </div>
        <button type="button" aria-pressed={autoRotate} onClick={() => setAutoRotate((x) => !x)} className="rounded-full border border-[#EEEBE4]/30 px-3 py-1 text-[#EEEBE4] hover:bg-[#EEEBE4]/10">{autoRotate ? 'Pause rotation' : 'Resume rotation'}</button>
      </div>}
    </div>
  );
}
