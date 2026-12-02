import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { MusicalComposition } from '../engine/composition';
import {
  CALCULUS_GRID, calculusContours, calculusFieldAt, calculusFlowLines, calculusSurface, frameWindow, heightColor,
  type CalculusFrameId, type FlowMode,
} from '../engine/graphicalCalculus';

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

interface SurfaceProps { score: MusicalComposition; beat: number; label: string }
type ViewName = 'front' | 'side' | 'oblique' | 'top';
const HEIGHT_SCALE = 0.55;

/** Rotatable 3D height surface: z = tanh(F / scale) from calculusSurface, the same F as the colour map. */
export function CalculusSurfaceView({ score, beat, label }: SurfaceProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<{ update: (s: MusicalComposition, b: number) => void; setView: (v: ViewName) => void; spin: (deg: number) => void } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const latest = useRef({ score, beat });
  latest.current = { score, beat };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let width = host.clientWidth || 600, height = host.clientHeight || 400;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { setUnavailable(true); return; }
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
    const base = new THREE.GridHelper(2, 8, 0x4b3a2a, 0x2a2018);
    base.position.y = -0.002;
    scene.add(base);

    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const update = (s: MusicalComposition, b: number) => {
      const surf = calculusSurface(s, b);
      // After rotateX(-90°) PlaneGeometry row 0 is the far edge, i.e. the top of the 2D art (highest y); calculus row 0 is the lowest y.
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const v = j * n + i;
          const h = surf.height[(n - 1 - j) * n + i];
          pos.setY(v, h * HEIGHT_SCALE);
          const [r, g, bl] = heightColor(h);
          colors[v * 3] = r / 255; colors[v * 3 + 1] = g / 255; colors[v * 3 + 2] = bl / 255;
        }
      }
      pos.needsUpdate = true;
      (geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
      geometry.computeVertexNormals();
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
    const dist = () => 3.2 / Math.min(1, camera.aspect);
    const place = (azDeg: number, elDeg: number) => {
      const az = THREE.MathUtils.degToRad(azDeg), el = THREE.MathUtils.degToRad(elDeg), d = dist();
      camera.position.set(d * Math.sin(az) * Math.cos(el), d * Math.sin(el), d * Math.cos(az) * Math.cos(el));
      controls.target.set(0, 0.12, 0);
      controls.update();
    };
    place(28, 32);
    const setView = (v: ViewName) => { const [a, e] = v === 'front' ? [0, 8] : v === 'side' ? [90, 8] : v === 'top' ? [0, 88] : [28, 32]; place(a, e); };
    const spin = (deg: number) => {
      const off = camera.position.clone().sub(controls.target);
      off.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(deg));
      camera.position.copy(controls.target).add(off);
      controls.update();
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
      renderer.render(scene, camera);
      host.dataset.azimuth = ((controls.getAzimuthalAngle() * 180) / Math.PI).toFixed(2);
      host.dataset.ready = '1';
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf); resize.disconnect(); controls.dispose();
      geometry.dispose(); material.dispose(); base.geometry.dispose(); (base.material as THREE.Material).dispose();
      renderer.dispose(); renderer.domElement.remove(); apiRef.current = null;
    };
  }, []);

  useEffect(() => { apiRef.current?.update(score, beat); }, [score, beat]);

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
