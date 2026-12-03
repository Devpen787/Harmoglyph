import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, Mesh, PerspectiveCamera, Vector3, type MeshStandardMaterial } from 'three';
import { COMPOSITION_PRESETS } from './composition.ts';
import { buildScoreSculpture } from './scoreSculpture.ts';
import { exportStudioGlb, pngWithPrintDensity, sculptureExportMeshes, studioPrintDimensions } from './studioExports.ts';
import { createStudioOriginal } from './studioOriginals.ts';

const triangle = {
  name: 'Copper relief', positions: [0, 0, -1, 4, 0, -1, 0, 3, 1], indices: [0, 1, 2],
  color: [.4,.2,.1] as const, roughness: .32, metalness: .7,
};
const little = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const load = (data: Uint8Array<ArrayBuffer>) => new GLTFLoader().parseAsync(data.buffer, '');

test('GLB round-trips bounds, PBR material, and projection through an independent Three GLTF loader', async () => {
  const original = createStudioOriginal(COMPOSITION_PRESETS[0], { view: 'field-relief' }, {
    camera: { position: [12,7,19], target: [0,0,0], up: [0,1,0], fov: 42 },
  });
  const bytes = exportStudioGlb(triangle, original);
  assert.equal(little(bytes).getUint32(0, true), 0x46546c67);
  assert.equal(little(bytes).getUint32(8, true), bytes.length);
  assert.deepEqual(exportStudioGlb(triangle, original), bytes);
  const glb = await load(bytes);
  const model = glb.scene.getObjectByName('Copper_relief') ?? glb.scene.children.find(n => (n as Mesh).isMesh);
  assert.ok(model instanceof Mesh);
  assert.deepEqual(new Box3().setFromObject(model).min.toArray(), [0,0,-1]);
  assert.deepEqual(new Box3().setFromObject(model).max.toArray(), [4,3,1]);
  const material = model.material as MeshStandardMaterial;
  assert.equal(material.roughness, .32);
  assert.equal(material.metalness, .7);
  assert.deepEqual(material.color.toArray(), [.4,.2,.1]);
  const view = glb.cameras[0] as PerspectiveCamera;
  assert.ok(view instanceof PerspectiveCamera);
  assert.deepEqual(view.position.toArray(), [12,7,19]);
  assert.ok(Math.abs(view.fov - 42) < 1e-8);
  assert.ok(view.getWorldDirection(new Vector3()).distanceTo(view.position.clone().normalize().negate()) < 1e-8);
  assert.throws(() => exportStudioGlb({ ...triangle, indices: [0,1,99] }), /indices/);
});

test('GLB contains the completed sculpture model and discrete Filament strands', async () => {
  const sculpture = buildScoreSculpture(COMPOSITION_PRESETS[4], 'separated');
  const meshes = sculptureExportMeshes(sculpture);
  assert.ok(meshes.some(mesh => mesh.name.includes('core') && mesh.indices!.length > 20));
  assert.ok(meshes.some(mesh => mesh.mode === 3));
  assert.ok(meshes.some(mesh => mesh.name.includes('Coupling')));
  const glb = await load(exportStudioGlb(meshes));
  assert.ok(glb.scene.children.some(n => n.type === 'Mesh'));
  assert.ok(glb.scene.children.some(n => n.type === 'Line'));
});

test('portrait print dimensions preserve frame, and PNG metadata records 300 DPI exactly to the pHYs unit', () => {
  const fakeSvg = { getAttribute: () => '0 0 400 600' } as unknown as SVGSVGElement;
  assert.deepEqual(studioPrintDimensions(fakeSvg), { width: 2400, height: 3600 });
  assert.throws(() => studioPrintDimensions(fakeSvg, 9999), /32-megapixel/);
  const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=', 'base64'));
  const updated = pngWithPrintDensity(png);
  const view = little(updated);
  assert.deepEqual(Array.from(updated.slice(0,33)), Array.from(png.slice(0,33)));
  assert.equal(new TextDecoder().decode(updated.subarray(37,41)), 'pHYs');
  assert.equal(view.getUint32(41), 11811);
  assert.equal(view.getUint32(45), 11811);
  assert.equal(updated[49], 1);
  assert.deepEqual(updated.subarray(54), png.subarray(33));
  assert.equal(pngWithPrintDensity(updated, 600).length, updated.length);
});
