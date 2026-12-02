import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { MusicalComposition } from '../engine/composition';
import {
  CALCULUS_GRID, calculusContours, calculusFieldAt, calculusFlowLines, calculusSurface, dominantNoteAt, frameWindow, heightColor,
  type CalculusFrameId, type FlowMode,
} from '../engine/graphicalCalculus';
import type { StudioCamera } from '../engine/studioOriginals';

export interface Wheel3DProps {
  /** Saved camera from the editable Original; null uses the default oblique view. */
  camera?: StudioCamera | null;
  onCameraChange?: (camera: StudioCamera) => void;
  /** Click (no drag) on the 3D model resolves to a score note ID. */
  onSelectNote?: (noteId: string) => void;
  /** Colour map for height h ∈ [0,1], shared with the 2D artwork. Defaults to the W3 map. */
  color?: (h: number) => string;
}

const rgbOf = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

interface FlatProps { score: MusicalComposition; beat: number; frame: CalculusFrameId; flow: FlowMode; label: string }

/** 2D artwork. Heat map, level sets and flow all come from one calculusFieldAt(score, beat, frame). */
export function CalculusArtwork({ score, beat, frame, flow, label }: FlatProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const w = frameWindow(frame);
  const spanX = w.x[1] - w.x[0], spanY = w.y[1] - w.y[0];
  const PX = 900;
  const W = PX, H = Math.round((PX * spanY) / spanX);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const field = calculusFieldAt(score, beat, frame);
    const sx = W / spanX, sy = H / spanY;
    const X = (x: number) => (x - w.x[0]) * sx;
    const Y = (y: number) => (w.y[1] - y) * sy;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (frame === 'circle') { ctx.beginPath(); ctx.arc(X(0), Y(0), sx, 0, Math.PI * 2); ctx.clip(); }
    ctx.fillStyle = '#100e0d';
    ctx.fillRect(0, 0, W, H);
    const cw = field.stepX * sx + 1, ch = field.stepY * sy + 1;
    for (let j = 0; j < field.ny; j++) {
      for (let i = 0; i < field.nx; i++) {
        const h = field.height[j * field.nx + i];
        if (h <= 0) continue;
        const [r, g, b] = heightColor(h);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(X(field.x0 + i * field.stepX) - cw / 2, Y(field.y0 + j * field.stepY) - ch / 2, cw, ch);
      }
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,243,214,.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const c of calculusContours(field)) { ctx.moveTo(X(c.points[0][0]), Y(c.points[0][1])); ctx.lineTo(X(c.points[1][0]), Y(c.points[1][1])); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(116,229,220,.6)';
    ctx.lineWidth = 1.6;
    for (const line of calculusFlowLines(field, flow)) {
      ctx.beginPath();
      line.points.forEach(([x, y], k) => (k ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
      ctx.stroke();
    }
    ctx.restore();
    if (frame === 'circle') { ctx.strokeStyle = 'rgba(255,243,214,.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X(0), Y(0), sx - 1, 0, Math.PI * 2); ctx.stroke(); }
    canvas.dataset.beat = String(beat);
    canvas.dataset.sounded = String(field.noteIds.length);
  }, [score, beat, frame, flow, W, H, spanX, spanY, w.x, w.y]);

  return <canvas ref={ref} width={W} height={H} role="img" aria-label={label} data-frame={frame} className="hg-calculus"
    style={{ aspectRatio: `${W} / ${H}`, borderRadius: frame === 'circle' ? '50%' : 4 }} />;
}

interface SurfaceProps extends Wheel3DProps { score: MusicalComposition; beat: number; label: string }
type ViewName = 'front' | 'side' | 'oblique' | 'top';
const HEIGHT_SCALE = 0.55;

/** Rotatable 3D height surface: z = tanh(F / scale) from calculusSurface, the same F as the colour map. */
export function CalculusSurfaceView({ score, beat, label, camera: savedCamera, onCameraChange, onSelectNote, color }: SurfaceProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<{ update: (s: MusicalComposition, b: number) => void; setView: (v: ViewName) => void; spin: (deg: number) => void } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const latest = useRef({ score, beat, savedCamera, onCameraChange, onSelectNote, color });
  latest.current = { score, beat, savedCamera, onCameraChange, onSelectNote, color };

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
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const key = new THREE.DirectionalLight(0xffe8c2, 2.2);
    key.position.set(-1.5, 2.5, 2);
    scene.add(key);

    const n = CALCULUS_GRID;
    const geometry = new THREE.PlaneGeometry(2, 2, n - 1, n - 1);
    geometry.rotateX(-Math.PI / 2); // plane lies in x/z, height on +y
    const colors = new Float32Array(n * n * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    const base = new THREE.GridHelper(2, 8, 0x3a2c22, 0x221a14);
    base.position.y = -0.002;
    scene.add(base);
    // Level sets of the same field, lifted onto the surface: the "carved" detail of the relief.
    const contourGeometry = new THREE.BufferGeometry();
    const contourMaterial = new THREE.LineBasicMaterial({ color: 0xfff3d6, transparent: true, opacity: 0.55 });
    const contourLines = new THREE.LineSegments(contourGeometry, contourMaterial);
    scene.add(contourLines);

    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const update = (s: MusicalComposition, b: number) => {
      const surf = calculusSurface(s, b);
      // After rotateX(-90°) PlaneGeometry row 0 is the far edge, i.e. the top of the 2D art (highest y); calculus row 0 is the lowest y.
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const v = j * n + i;
          const h = surf.height[(n - 1 - j) * n + i];
          pos.setY(v, h * HEIGHT_SCALE);
          const [r, g, bl] = latest.current.color ? rgbOf(latest.current.color(h)) : heightColor(h);
          // The untouched plate recedes into the ground (lit near-black reads as a brown slab otherwise).
          const fade = 0.18 + 0.82 * Math.min(1, h / 0.14) ** 2;
          colors[v * 3] = (r / 255) * fade; colors[v * 3 + 1] = (g / 255) * fade; colors[v * 3 + 2] = (bl / 255) * fade;
        }
      }
      pos.needsUpdate = true;
      (geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
      geometry.computeVertexNormals();
      const field = calculusFieldAt(s, b, 'square');
      const seg: number[] = [];
      for (const c of calculusContours(field)) {
        const lift = (c.level ?? 0) * HEIGHT_SCALE + 0.004;
        seg.push(c.points[0][0], lift, -c.points[0][1], c.points[1][0], lift, -c.points[1][1]);
      }
      contourGeometry.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
      contourGeometry.computeBoundingSphere();
      host.dataset.beat = String(b);
      host.dataset.peak = String(Math.max(...surf.height));
    };
    update(latest.current.score, latest.current.beat);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.05, 50);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.6;
    controls.maxDistance = 6;
    // Fit the 2×2 plate (and peak) with margin in either orientation.
    const dist = () => 3.6 / Math.min(1, camera.aspect) ** 0.9;
    const place = (azDeg: number, elDeg: number) => {
      const az = THREE.MathUtils.degToRad(azDeg), el = THREE.MathUtils.degToRad(elDeg), d = dist();
      camera.position.set(d * Math.sin(az) * Math.cos(el), d * Math.sin(el), d * Math.cos(az) * Math.cos(el));
      controls.target.set(0, 0.12, 0);
      controls.update();
    };
    if (latest.current.savedCamera) {
      const c = latest.current.savedCamera;
      camera.position.set(...c.position); controls.target.set(...c.target); camera.up.set(...c.up); camera.fov = c.fov; camera.updateProjectionMatrix(); controls.update();
    } else place(28, 32);
    const emitCamera = () => latest.current.onCameraChange?.({ position: camera.position.toArray() as [number, number, number], target: controls.target.toArray() as [number, number, number], up: camera.up.toArray() as [number, number, number], fov: camera.fov });
    // Save once damping has settled (OrbitControls keeps moving after 'end').
    let settle = 0;
    const onChange = () => { window.clearTimeout(settle); settle = window.setTimeout(emitCamera, 350); };
    controls.addEventListener('change', onChange);
    // Click without drag → nearest dominant note at that point of the surface.
    const ray = new THREE.Raycaster();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { down = null; return; }
      down = null;
      const rect = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
      const hit = ray.intersectObject(mesh)[0];
      if (!hit) return;
      const id = dominantNoteAt(latest.current.score, latest.current.beat, hit.point.x, -hit.point.z);
      host.dataset.lastPick = id ?? '';
      if (id) latest.current.onSelectNote?.(id);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    const setView = (v: ViewName) => { const [a, e] = v === 'front' ? [0, 8] : v === 'side' ? [90, 8] : v === 'top' ? [0, 88] : [28, 32]; place(a, e); emitCamera(); };
    const spin = (deg: number) => {
      const off = camera.position.clone().sub(controls.target);
      off.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(deg));
      camera.position.copy(controls.target).add(off);
      controls.update();
      emitCamera();
    };
    apiRef.current = { update, setView, spin };
    // Test/automation hook: project a 2D plane point to client coordinates on the canvas.
    (host as HTMLDivElement & { projectPlanePoint?: (x: number, y: number) => [number, number] | null }).projectPlanePoint = (x: number, y: number) => {
      ray.set(new THREE.Vector3(x, 5, -y), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObject(mesh)[0];
      if (!hit) return null;
      const p = hit.point.clone().project(camera);
      const rect = renderer.domElement.getBoundingClientRect();
      return [rect.left + ((p.x + 1) / 2) * rect.width, rect.top + ((1 - p.y) / 2) * rect.height];
    };

    const resize = new ResizeObserver(() => {
      width = Math.max(1, host.clientWidth); height = Math.max(1, host.clientHeight);
      camera.aspect = width / height; camera.updateProjectionMatrix(); renderer.setSize(width, height);
    });
    resize.observe(host);
    let raf = 0;
    const tick = () => {
      controls.update();
      renderer.render(scene, camera);
      host.dataset.azimuth = ((controls.getAzimuthalAngle() * 180) / Math.PI).toFixed(2);
      host.dataset.ready = '1';
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf); resize.disconnect(); controls.removeEventListener('change', onChange); window.clearTimeout(settle); controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onDown); renderer.domElement.removeEventListener('pointerup', onUp);
      geometry.dispose(); material.dispose(); contourGeometry.dispose(); contourMaterial.dispose(); base.geometry.dispose(); (base.material as THREE.Material).dispose();
      renderer.dispose(); renderer.domElement.remove(); apiRef.current = null;
    };
  }, []);

  useEffect(() => { apiRef.current?.update(score, beat); }, [score, beat, color]);

  return <div className="relative h-full w-full max-w-[1280px]">
    <div ref={hostRef} role="img" aria-label={label} className="absolute inset-0 overflow-hidden rounded-2xl cursor-grab" data-surface="calculus" />
    {unavailable ? <p role="status" className="absolute inset-0 grid place-items-center text-sm text-[#b7a89a]">3D is unavailable in this browser. Switch back to Artwork.</p> :
      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-center gap-2 text-[11px]" aria-label="Surface view">
        {(['oblique', 'front', 'side', 'top'] as ViewName[]).map((v) => <button key={v} type="button" onClick={() => apiRef.current?.setView(v)} className="rounded-full border border-[#EEEBE4]/30 px-3 py-1 capitalize text-[#EEEBE4] hover:bg-[#EEEBE4]/10">{v}</button>)}
        <button type="button" aria-label="Rotate left" onClick={() => apiRef.current?.spin(-30)} className="rounded-full border border-[#EEEBE4]/30 px-3 py-1 text-[#EEEBE4] hover:bg-[#EEEBE4]/10">↺ 30°</button>
        <button type="button" aria-label="Rotate right" onClick={() => apiRef.current?.spin(30)} className="rounded-full border border-[#EEEBE4]/30 px-3 py-1 text-[#EEEBE4] hover:bg-[#EEEBE4]/10">↻ 30°</button>
      </div>}
  </div>;
}
