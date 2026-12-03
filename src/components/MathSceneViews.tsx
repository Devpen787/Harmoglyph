import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { MusicalComposition } from '../engine/composition';
import { frameWindow, type CalculusFrameId } from '../engine/graphicalCalculus';
import { mathScene, type MathScene } from '../engine/mathScenes';
import type { Wheel3DProps } from './CalculusArtwork';

type Language = MathScene['language'];

/** 2D view of a Curves / Dynamics / Structures scene, windowed by the chosen frame. */
export function MathSceneArtwork({ language, score, beat, frame, label }: { language: Language; score: MusicalComposition; beat: number; frame: CalculusFrameId; label: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const win = frameWindow(frame);
  const spanX = win.x[1] - win.x[0], spanY = win.y[1] - win.y[0];
  const W = 900, H = Math.round((900 * spanY) / spanX);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const scene = mathScene(language, score, beat);
    const X = (x: number) => ((x - win.x[0]) / spanX) * W;
    const Y = (y: number) => ((win.y[1] - y) / spanY) * H;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (frame === 'circle') { ctx.beginPath(); ctx.arc(X(0), Y(0), (W / spanX), 0, Math.PI * 2); ctx.clip(); }
    ctx.fillStyle = '#100e0d';
    ctx.fillRect(0, 0, W, H);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of scene.strokes) {
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = s.alpha;
      ctx.lineWidth = s.width * 1.4;
      ctx.setLineDash(s.dashed ? [7, 6] : []);
      ctx.beginPath();
      s.points.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const d of scene.dots) {
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(X(d.x), Y(d.y), d.r * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    if (frame === 'circle') { ctx.strokeStyle = 'rgba(255,243,214,.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X(0), Y(0), W / spanX - 1, 0, Math.PI * 2); ctx.stroke(); }
    canvas.dataset.beat = String(beat);
    canvas.dataset.sounded = String(scene.noteIds.length);
    canvas.dataset.strokes = String(scene.strokes.length);
  }, [language, score, beat, frame, W, H, spanX, spanY, win.x, win.y]);
  return <canvas ref={ref} width={W} height={H} role="img" aria-label={label} data-frame={frame} data-language={language} className="hg-calculus"
    style={{ aspectRatio: `${W} / ${H}`, borderRadius: frame === 'circle' ? '50%' : 4 }} />;
}

type ViewName = 'front' | 'side' | 'oblique' | 'top';

/** Rotatable 3D view of the same scene (x, y, z as returned by the engine). */
export function MathSceneSpace({ language, score, beat, label, camera: savedCamera, onCameraChange, onSelectNote, recolor }: { language: Language; score: MusicalComposition; beat: number; label: string; recolor?: (scene: MathScene) => MathScene } & Omit<Wheel3DProps, 'color'>) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<{ update: (s: MusicalComposition, b: number) => void; setView: (v: ViewName) => void; spin: (d: number) => void } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const latest = useRef({ score, beat, savedCamera, onCameraChange, onSelectNote, recolor });
  latest.current = { score, beat, savedCamera, onCameraChange, onSelectNote, recolor };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let width = host.clientWidth || 600, height = host.clientHeight || 400;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch { setUnavailable(true); return; }
    setUnavailable(false);
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(width, height);
    renderer.domElement.setAttribute('aria-hidden', 'true');
    host.appendChild(renderer.domElement);
    const scene3 = new THREE.Scene();
    const content = new THREE.Group();
    scene3.add(content);
    const grid = new THREE.GridHelper(2, 8, 0x4b3a2a, 0x2a2018);
    grid.position.y = -0.8;
    scene3.add(grid);
    const clear = () => {
      for (const child of [...content.children]) {
        content.remove(child);
        const m = child as THREE.Line | THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      }
    };
    const dotGeometry = new THREE.SphereGeometry(0.018, 10, 8);
    const update = (s: MusicalComposition, b: number) => {
      clear();
      const raw = mathScene(language, s, b);
      const sc = latest.current.recolor ? latest.current.recolor(raw) : raw;
      for (const st of sc.strokes) {
        const g = new THREE.BufferGeometry().setFromPoints(st.points.map((p) => new THREE.Vector3(p[0], p[2], -p[1])));
        const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: st.color, transparent: true, opacity: st.alpha }));
        line.userData.noteId = st.noteIds[st.noteIds.length - 1] ?? null;
        content.add(line);
      }
      for (const d of sc.dots) {
        const m = new THREE.Mesh(dotGeometry, new THREE.MeshBasicMaterial({ color: d.color }));
        m.position.set(d.x, d.z, -d.y);
        m.scale.setScalar(d.r / 4);
        m.userData.noteId = d.noteId;
        content.add(m);
      }
      host.dataset.beat = String(b);
      host.dataset.strokes = String(sc.strokes.length);
    };
    update(latest.current.score, latest.current.beat);
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.05, 50);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    const dist = () => 3.6 / Math.min(1, camera.aspect);
    const place = (azDeg: number, elDeg: number) => {
      const az = THREE.MathUtils.degToRad(azDeg), el = THREE.MathUtils.degToRad(elDeg), d = dist();
      camera.position.set(d * Math.sin(az) * Math.cos(el), d * Math.sin(el), d * Math.cos(az) * Math.cos(el));
      controls.target.set(0, 0, 0);
      controls.update();
    };
    if (latest.current.savedCamera) {
      const c = latest.current.savedCamera;
      camera.position.set(...c.position); controls.target.set(...c.target); camera.up.set(...c.up); camera.fov = c.fov; camera.updateProjectionMatrix(); controls.update();
    } else place(28, 24);
    const emitCamera = () => latest.current.onCameraChange?.({ position: camera.position.toArray() as [number, number, number], target: controls.target.toArray() as [number, number, number], up: camera.up.toArray() as [number, number, number], fov: camera.fov });
    // Save once damping has settled (OrbitControls keeps moving after 'end').
    let settle = 0;
    const onChange = () => { window.clearTimeout(settle); settle = window.setTimeout(emitCamera, 350); };
    controls.addEventListener('change', onChange);
    const ray = new THREE.Raycaster();
    ray.params.Line = { threshold: 0.03 };
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { down = null; return; }
      down = null;
      const rect = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
      const hit = ray.intersectObjects(content.children, false).find((h) => h.object.userData.noteId);
      const id = hit?.object.userData.noteId as string | undefined;
      host.dataset.lastPick = id ?? '';
      if (id) latest.current.onSelectNote?.(id);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    (host as HTMLDivElement & { projectNote?: (id: string) => [number, number] | null }).projectNote = (id: string) => {
      const obj = content.children.find((c) => c.userData.noteId === id && (c as THREE.Mesh).isMesh) ?? content.children.find((c) => c.userData.noteId === id);
      if (!obj) return null;
      const box = new THREE.Box3().setFromObject(obj);
      const p = ((obj as THREE.Mesh).isMesh ? obj.position.clone() : box.getCenter(new THREE.Vector3())).project(camera);
      const rect = renderer.domElement.getBoundingClientRect();
      return [rect.left + ((p.x + 1) / 2) * rect.width, rect.top + ((1 - p.y) / 2) * rect.height];
    };
    const setView = (v: ViewName) => { const [a, e] = v === 'front' ? [0, 6] : v === 'side' ? [90, 6] : v === 'top' ? [0, 88] : [28, 24]; place(a, e); emitCamera(); };
    const spin = (deg: number) => {
      const off = camera.position.clone().sub(controls.target);
      off.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(deg));
      camera.position.copy(controls.target).add(off);
      controls.update();
      emitCamera();
    };
    apiRef.current = { update, setView, spin };
    const resize = new ResizeObserver(() => {
      width = Math.max(1, host.clientWidth); height = Math.max(1, host.clientHeight);
      camera.aspect = width / height; camera.updateProjectionMatrix(); renderer.setSize(width, height);
    });
    resize.observe(host);
    let raf = 0;
    const tick = () => {
      controls.update();
      renderer.render(scene3, camera);
      host.dataset.azimuth = ((controls.getAzimuthalAngle() * 180) / Math.PI).toFixed(2);
      host.dataset.ready = '1';
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf); resize.disconnect(); controls.removeEventListener('change', onChange); window.clearTimeout(settle); controls.dispose(); clear();
      renderer.domElement.removeEventListener('pointerdown', onDown); renderer.domElement.removeEventListener('pointerup', onUp); dotGeometry.dispose();
      grid.geometry.dispose(); (grid.material as THREE.Material).dispose();
      renderer.dispose(); renderer.domElement.remove(); apiRef.current = null;
    };
  }, [language]);

  useEffect(() => { apiRef.current?.update(score, beat); }, [score, beat, language, recolor]);

  return <div className="relative h-full w-full max-w-[1280px]">
    <div ref={hostRef} role="img" aria-label={label} className="absolute inset-0 overflow-hidden rounded-2xl cursor-grab" data-surface={language} />
    {unavailable ? <p role="status" className="absolute inset-0 grid place-items-center text-sm text-[#b7a89a]">3D is unavailable in this browser. Switch back to Artwork.</p> :
      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-center gap-2 text-[11px]" aria-label="3D view">
        {(['oblique', 'front', 'side', 'top'] as ViewName[]).map((v) => <button key={v} type="button" onClick={() => apiRef.current?.setView(v)} className="rounded-full border border-[#EEEBE4]/30 px-3 py-1 capitalize text-[#EEEBE4] hover:bg-[#EEEBE4]/10">{v}</button>)}
        <button type="button" aria-label="Rotate left" onClick={() => apiRef.current?.spin(-30)} className="rounded-full border border-[#EEEBE4]/30 px-3 py-1 text-[#EEEBE4] hover:bg-[#EEEBE4]/10">↺ 30°</button>
        <button type="button" aria-label="Rotate right" onClick={() => apiRef.current?.spin(30)} className="rounded-full border border-[#EEEBE4]/30 px-3 py-1 text-[#EEEBE4] hover:bg-[#EEEBE4]/10">↻ 30°</button>
      </div>}
  </div>;
}
