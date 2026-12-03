/**
 * GLB geometry for the Kiro W3 "Wheel" variants, in the same 3D coordinates their viewers draw.
 * Calculus: the height surface z = height(F) on [-1,1]², shown as (x, height·0.55, -y), vertex-coloured by the same colour map.
 * Curves / Dynamics / Structures: their strokes as LINES and their note dots as small triangles, at (x, z, -y).
 */
import type { MusicalComposition } from './composition.ts';
import { CALCULUS_GRID, calculusSurface } from './graphicalCalculus.ts';
import { mathScene, type MathScene } from './mathScenes.ts';
import type { StudioExportMesh } from './studioExports.ts';

export const WHEEL_HEIGHT_SCALE = 0.55;
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

export function calculusSurfaceMesh(score: MusicalComposition, beat: number, color: (h: number) => string): StudioExportMesh {
  const n = CALCULUS_GRID;
  const surf = calculusSurface(score, beat);
  const positions = new Float32Array(n * n * 3);
  const vertexColors = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = j * n + i, h = surf.height[v];
    const x = -1 + (2 * i) / (n - 1), y = -1 + (2 * j) / (n - 1);
    positions.set([x, h * WHEEL_HEIGHT_SCALE, -y], v * 3);
    vertexColors.set(rgb(color(h)), v * 3);
  }
  const indices = new Uint32Array((n - 1) * (n - 1) * 6);
  let k = 0;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    indices.set([a, b, d, a, d, c], k);
    k += 6;
  }
  return { name: 'Calculus_surface', positions, indices, vertexColors, roughness: 0.55, metalness: 0.05, doubleSided: true, mode: 4 };
}

export function sceneMeshes(scene: MathScene): StudioExportMesh[] {
  const byColor = new Map<string, number[]>();
  for (const s of scene.strokes) {
    const list = byColor.get(s.color) ?? [];
    for (let i = 1; i < s.points.length; i++) {
      const a = s.points[i - 1], b = s.points[i];
      list.push(a[0], a[2], -a[1], b[0], b[2], -b[1]);
    }
    byColor.set(s.color, list);
  }
  const meshes: StudioExportMesh[] = [...byColor].filter(([, v]) => v.length).slice(0, 500).map(([color, v], i) => ({
    name: `${scene.language}_lines_${i}`, positions: new Float32Array(v), color: rgb(color), mode: 1 as const,
  }));
  const dots = scene.dots.filter((d) => d.noteId);
  if (dots.length) {
    const r = 0.018, positions: number[] = [], vertexColors: number[] = [], indices: number[] = [];
    for (const d of dots) {
      const base = positions.length / 3, [x, y, z] = [d.x, d.z, -d.y], c = rgb(d.color);
      for (const [dx, dy, dz] of [[r, 0, 0], [-r, 0, 0], [0, r, 0], [0, -r, 0], [0, 0, r], [0, 0, -r]]) { positions.push(x + dx, y + dy, z + dz); vertexColors.push(...c); }
      for (const [a, b, c2] of [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]]) indices.push(base + a, base + b, base + c2);
    }
    meshes.push({ name: `${scene.language}_notes`, positions: new Float32Array(positions), vertexColors: new Float32Array(vertexColors), indices: new Uint32Array(indices), mode: 4 });
  }
  return meshes;
}

export const wheelSceneMeshes = (language: MathScene['language'], score: MusicalComposition, beat: number) => sceneMeshes(mathScene(language, score, beat));
