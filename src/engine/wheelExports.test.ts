import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, type Mesh } from 'three';
import { COMPOSITION_PRESETS } from './composition.ts';
import { calculusSurface, CALCULUS_GRID } from './graphicalCalculus.ts';
import { exportStudioGlb } from './studioExports.ts';
import { createStudioOriginal, parseStudioOriginal, serializeStudioOriginal } from './studioOriginals.ts';
import { calculusSurfaceMesh, wheelSceneMeshes, WHEEL_HEIGHT_SCALE } from './wheelExports.ts';

const leap = COMPOSITION_PRESETS.find((p) => p.id === 'leap-dialogue')!;
const load = (data: Uint8Array<ArrayBuffer>) => new GLTFLoader().parseAsync(data.buffer, '');

test('calculus GLB is the same height field the viewer and 2D map use, and loads in an independent GLTF loader', async () => {
  const mesh = calculusSurfaceMesh(leap, 8, () => '#ff8800');
  const surf = calculusSurface(leap, 8);
  const pos = mesh.positions as Float32Array;
  for (const v of [0, 500, 1200, CALCULUS_GRID * CALCULUS_GRID - 1]) assert.ok(Math.abs(pos[v * 3 + 1] - surf.height[v] * WHEEL_HEIGHT_SCALE) < 1e-6);
  const original = createStudioOriginal(leap, { mode: 'field', variant: 'wheel', view: 'field-relief' });
  const glb = await load(exportStudioGlb(mesh, original));
  const model = glb.scene.children.find((n) => (n as Mesh).isMesh)!;
  const box = new Box3().setFromObject(model);
  assert.ok(box.max.y > 0.3 && box.max.y <= WHEEL_HEIGHT_SCALE && box.min.x >= -1.0001 && box.max.x <= 1.0001);
});

for (const lang of ['curves', 'dynamics', 'structures'] as const) {
  test(`${lang} GLB has line geometry (and note dots where the scene has them) and loads`, async () => {
    const meshes = wheelSceneMeshes(lang, leap, 8);
    assert.ok(meshes.some((m) => m.mode === 1));
    const glb = await load(exportStudioGlb(meshes));
    assert.ok(glb.scene.children.some((n) => n.type === 'LineSegments'));
    if (lang === 'structures') assert.ok(glb.scene.children.some((n) => n.type === 'Mesh'));
  });
}

test('the wheel variant round-trips in an editable Original, and older Originals without it default to studio', () => {
  const o = createStudioOriginal(leap, { mode: 'curves', variant: 'wheel', frame: 'round' });
  const back = parseStudioOriginal(JSON.parse(serializeStudioOriginal(o)));
  assert.equal(back.artwork.variant, 'wheel');
  assert.equal(back.artwork.frame, 'round');
  const legacy = JSON.parse(serializeStudioOriginal(o));
  delete legacy.artwork.variant;
  assert.equal(parseStudioOriginal(legacy).artwork.variant, 'studio');
  legacy.artwork.variant = 'other';
  assert.throws(() => parseStudioOriginal(legacy));
});
