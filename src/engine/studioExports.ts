import { Color, Group, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import { sculptCoupling, sculptVoice } from '../components/scoreSculptureMaterial.ts';
import { FILAMENT_PALETTE } from './filamentMaterial.ts';
import type { SculptureModel } from './scoreSculpture.ts';
import { parseStudioOriginal, type StudioCamera, type StudioOriginal } from './studioOriginals.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const MAX_PIXELS = 32_000_000;
const encoder = new TextEncoder();

export interface StudioPrintOptions {
  /** Defaults to 3600 pixels on the longer edge (12 inches at 300 DPI). */
  longEdgePx?: number;
  printDpi?: number;
  includeOriginal?: boolean;
  background?: string;
}

function sourceViewBox(svg: SVGSVGElement): [number, number, number, number] {
  const parts = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some(v => !Number.isFinite(v)) || parts[2] <= 0 || parts[3] <= 0) {
    throw new Error('The artwork does not have a valid print frame.');
  }
  return parts as [number, number, number, number];
}

export function studioPrintDimensions(svg: SVGSVGElement, longEdgePx = 3600): { width: number; height: number } {
  const [, , w, h] = sourceViewBox(svg);
  if (!Number.isInteger(longEdgePx) || longEdgePx < 256 || longEdgePx > 10000) throw new Error('Choose a long edge from 256 to 10,000 pixels.');
  const scale = longEdgePx / Math.max(w, h);
  const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
  if (width * height > MAX_PIXELS) throw new Error('The requested print would exceed the 32-megapixel export limit.');
  return { width, height };
}

function stripTransientAndExternal(svg: SVGSVGElement) {
  svg.querySelectorAll('script,foreignObject,animate,animateTransform,animateMotion,set,[data-transient], [data-export-ignore], metadata').forEach(el => el.remove());
  const elements = [svg, ...Array.from(svg.querySelectorAll('*'))];
  const ids = new Map<string, string>();
  for (const node of elements) {
    const id = node.getAttribute('id');
    if (id) {
      const target = `harmoglyph-${ids.size + 1}`;
      if (!ids.has(id)) ids.set(id, target);
      node.setAttribute('id', ids.get(id)!);
    }
  }
  const rewriteUrls = (value: string) => value.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, (_, _quote, source: string) => {
    const target = source.trim();
    return target.startsWith('#') && ids.has(target.slice(1)) ? 'url(#' + ids.get(target.slice(1)) + ')' : 'none';
  });
  for (const node of elements) {
    for (const attr of Array.from(node.attributes)) {
      const key = attr.localName.toLowerCase();
      const value = attr.value.trim();
      if (key.startsWith('on') || key === 'src') {
        node.removeAttributeNode(attr);
      } else if (key === 'href') {
        if (value.startsWith('#') && ids.has(value.slice(1))) attr.value = `#${ids.get(value.slice(1))}`;
        else node.removeAttributeNode(attr);
      } else if (key === 'style') {
        // Inline local style is fine; external imports, fonts and sources are not.
        if (/@import|(?:https?:|data:|\/\/)/i.test(value)) node.removeAttributeNode(attr);
        else attr.value = rewriteUrls(value);
      } else if (/url\(/i.test(value)) {
        attr.value = rewriteUrls(value);
      } else if (key === 'aria-labelledby' || key === 'aria-describedby') {
        const localIds = value.split(/\s+/).flatMap(id => ids.get(id) ?? []);
        if (localIds.length) attr.value = localIds.join(' ');
        else node.removeAttributeNode(attr);
      }
    }
  }
  svg.querySelectorAll('style').forEach(el => el.remove());
}

/** Native vector SVG, with a fixed frame, stable IDs, no dependency on the app CSS and no runtime animation. */
export function serializeStudioSvg(svg: SVGSVGElement, original: StudioOriginal, options: StudioPrintOptions = {}): string {
  const clean = parseStudioOriginal(original);
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const [left, top, w, h] = sourceViewBox(clone);
  const { width, height } = studioPrintDimensions(clone, options.longEdgePx);
  stripTransientAndExternal(clone);
  clone.removeAttribute('class');
  // export dimensions override the browser's responsive inline sizing.
  clone.removeAttribute('style');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.removeAttribute('xmlns');
  clone.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns', SVG_NS);
  const metadata = clone.ownerDocument.createElementNS(SVG_NS, 'metadata');
  metadata.textContent = JSON.stringify(options.includeOriginal ? clean : {
    kind: 'harmoglyph-studio-print', originalVersion: clean.version, rendererVersion: clean.rendererVersion,
    title: clean.score.title, artwork: clean.artwork, width, height, printDpi: options.printDpi ?? 300,
  });
  clone.prepend(metadata);
  const background = options.background ?? (clean.artwork.mode === 'filament' ? '#100e0d' : undefined);
  if (background) {
    if (!/^#[0-9a-f]{3,8}$/i.test(background)) throw new Error('Choose a hex print background.');
    const ground = clone.ownerDocument.createElementNS(SVG_NS, clean.artwork.frame === 'round' ? 'ellipse' : 'rect');
    if (clean.artwork.frame === 'round') {
      ground.setAttribute('cx', String(left + w / 2)); ground.setAttribute('cy', String(top + h / 2));
      ground.setAttribute('rx', String(w / 2)); ground.setAttribute('ry', String(h / 2));
    } else {
      ground.setAttribute('x', String(left)); ground.setAttribute('y', String(top));
      ground.setAttribute('width', String(w)); ground.setAttribute('height', String(h));
    }
    ground.setAttribute('fill', background);
    metadata.after(ground);
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const value of bytes) {
    crc ^= value;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** PNG has real physical-resolution metadata, not only a filename saying “print”. */
export function pngWithPrintDensity(input: Uint8Array, printDpi = 300): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(printDpi) || printDpi < 72 || printDpi > 1200) throw new Error('Print density must be between 72 and 1200 DPI.');
  if (input.length < 33 || PNG_SIGNATURE.some((byte, i) => input[i] !== byte)) throw new Error('The rendered image is not PNG.');
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const chunk = new Uint8Array(21);
  const header = new DataView(chunk.buffer);
  header.setUint32(0, 9);
  chunk.set(encoder.encode('pHYs'), 4);
  const ppm = Math.round(printDpi / .0254);
  header.setUint32(8, ppm); header.setUint32(12, ppm);
  chunk[16] = 1; // metres
  header.setUint32(17, crc32(chunk.subarray(4, 17)));
  const blocks = [input.subarray(0, 8)];
  let position = 8;
  let seenHeader = false;
  let ended = false;
  while (position + 12 <= input.length) {
    const length = view.getUint32(position);
    const end = position + length + 12;
    if (end > input.length) throw new Error('The rendered PNG is truncated.');
    const type = String.fromCharCode(...input.subarray(position + 4, position + 8));
    if (!seenHeader && (type !== 'IHDR' || length !== 13)) throw new Error('The rendered PNG header is invalid.');
    if (type !== 'pHYs') blocks.push(input.subarray(position, end));
    if (type === 'IHDR' && !seenHeader) { blocks.push(chunk); seenHeader = true; }
    position = end;
    if (type === 'IEND') { ended = true; break; }
  }
  if (!ended || position !== input.length) throw new Error('The rendered PNG is incomplete.');
  const output = new Uint8Array(blocks.reduce((total, bytes) => total + bytes.byteLength, 0));
  let offset = 0;
  for (const block of blocks) { output.set(block, offset); offset += block.byteLength; }
  return output;
}

export async function rasterizeStudioPng(svg: SVGSVGElement, original: StudioOriginal, options: StudioPrintOptions = {}): Promise<Blob> {
  const { width, height } = studioPrintDimensions(svg, options.longEdgePx);
  const image = new Image();
  const markup = serializeStudioSvg(svg, original, options);
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
  const canvas = svg.ownerDocument.createElement('canvas');
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Could not render the standalone artwork.'));
      image.src = url;
    });
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser does not support PNG rendering.');
    ctx.drawImage(image, 0, 0, width, height);
    const raw = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('Could not encode the print.')), 'image/png'));
    const png = pngWithPrintDensity(new Uint8Array(await raw.arrayBuffer()), options.printDpi ?? 300);
    return new Blob([png.buffer], { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

export interface StudioExportMesh {
  name: string;
  positions: ArrayLike<number>;
  indices?: ArrayLike<number>;
  normals?: ArrayLike<number>;
  vertexColors?: ArrayLike<number>;
  color?: readonly [number, number, number];
  emissive?: readonly [number, number, number];
  roughness?: number;
  metalness?: number;
  opacity?: number;
  doubleSided?: boolean;
  mode?: 1 | 3 | 4; // LINES, LINE_STRIP, TRIANGLES
}

function pointNormals(verts: Float32Array, indices: Uint32Array): Float32Array {
  const values = new Float32Array(verts.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2];
    const ux = verts[b] - verts[a], uy = verts[b + 1] - verts[a + 1], uz = verts[b + 2] - verts[a + 2];
    const vx = verts[c] - verts[a], vy = verts[c + 1] - verts[a + 1], vz = verts[c + 2] - verts[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const j of [a,b,c]) { values[j] += x; values[j+1] += y; values[j+2] += z; }
  }
  return normalizeNormals(values);
}
function normalizeNormals(values: Float32Array): Float32Array {
  for (let i = 0; i < values.length; i += 3) {
    const len = Math.hypot(values[i], values[i+1], values[i+2]);
    if (len > 0) {
      values[i] /= len; values[i+1] /= len; values[i+2] /= len;
    } else { values[i] = 0; values[i+1] = 0; values[i+2] = 1; }
  }
  return values;
}
const align4 = (n: number) => Math.ceil(n / 4) * 4;
function floatBytes(values: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((value, i) => view.setFloat32(i * 4, value, true));
  return bytes;
}
function indexBytes(values: Uint32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((value, i) => view.setUint32(i * 4, value, true));
  return bytes;
}
function cameraNode(camera: StudioCamera) {
  const matrix = new Matrix4().lookAt(new Vector3(...camera.position), new Vector3(...camera.target), new Vector3(...camera.up));
  return {
    name: 'Original viewpoint', camera: 0, translation: camera.position,
    rotation: new Quaternion().setFromRotationMatrix(matrix).normalize().toArray(),
    extras: { focus: camera.target, up: camera.up },
  };
}
const finiteColor = (color: readonly number[]) => color.length === 3 && color.every(n => Number.isFinite(n) && n >= 0 && n <= 1);
const unit = (n: number | undefined, fallback: number) => Number.isFinite(n) && n! >= 0 && n! <= 1 ? n! : fallback;

/** glTF 2.0 binary with local buffers, PBR materials, indexed geometry and an optional camera. */
export function exportStudioGlb(input: StudioExportMesh | StudioExportMesh[], original?: StudioOriginal): Uint8Array<ArrayBuffer> {
  const meshes = Array.isArray(input) ? input : [input];
  if (!meshes.length || meshes.length > 512) throw new Error('There is no exportable 3D artwork.');
  const clean = original ? parseStudioOriginal(original) : undefined;
  const bufferViews: Array<{buffer:number;byteOffset:number;byteLength:number;target:number}> = [];
  const accessors: Array<{bufferView:number;componentType:number;count:number;type:string;min?:number[];max?:number[]}> = [];
  const chunks: Array<{offset:number;bytes:Uint8Array}> = [];
  let size = 0;
  function add(bytes: Uint8Array, target: number, type: 'SCALAR'|'VEC3', count: number, min?: number[], max?: number[]) {
    const offset = align4(size);
    chunks.push({ offset, bytes });
    const bufferView = bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, target }) - 1;
    size = offset + bytes.byteLength;
    return accessors.push({ bufferView, componentType: target === 34963 ? 5125 : 5126, count, type, min, max }) - 1;
  }

  const materials: object[] = [];
  const gltfMeshes = meshes.map((mesh, material) => {
    const vertexCount = mesh.positions.length / 3;
    const mode = mesh.mode ?? 4;
    if (!Number.isInteger(vertexCount) || vertexCount < (mode === 4 ? 3 : 2) || vertexCount > 400_000 || ![1,3,4].includes(mode)) {
      throw new Error('Invalid export mesh position count or type.');
    }
    const positions = Float32Array.from(mesh.positions);
    if (!positions.every(Number.isFinite)) throw new Error('Nonfinite export geometry.');
    const values = mesh.indices ? Array.from(mesh.indices) : Array.from({ length: vertexCount }, (_, i) => i);
    if (values.length === 0 || values.length > 2_400_000 || (mode === 4 && values.length % 3) || (mode === 1 && values.length % 2) ||
        values.some(n => !Number.isInteger(n) || n < 0 || n >= vertexCount)) throw new Error('Invalid export mesh indices.');
    const indices = Uint32Array.from(values);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    positions.forEach((v, i) => { const k = i % 3; lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); });
    const attributes: Record<string, number> = { POSITION: add(floatBytes(positions), 34962, 'VEC3', vertexCount, lo, hi) };
    if (mode === 4) {
      const normals = mesh.normals ? Float32Array.from(mesh.normals) : pointNormals(positions, indices);
      if (normals.length !== positions.length || !normals.every(Number.isFinite)) throw new Error('Invalid export mesh normals.');
      attributes.NORMAL = add(floatBytes(normalizeNormals(normals)), 34962, 'VEC3', vertexCount);
    }
    if (mesh.vertexColors) {
      const colors = Float32Array.from(mesh.vertexColors);
      if (colors.length !== positions.length || colors.some(n => !Number.isFinite(n) || n < 0 || n > 1)) throw new Error('Invalid vertex colors.');
      attributes.COLOR_0 = add(floatBytes(colors), 34962, 'VEC3', vertexCount);
    }
    const color = mesh.color ?? [.62, .34, .16];
    if (!finiteColor(color) || (mesh.emissive && !finiteColor(mesh.emissive))) throw new Error('Invalid export material color.');
    const opacity = unit(mesh.opacity, 1);
    materials.push({
      name: mesh.name, doubleSided: mesh.doubleSided ?? false,
      pbrMetallicRoughness: { baseColorFactor: [...color, opacity], roughnessFactor: unit(mesh.roughness, .595), metallicFactor: unit(mesh.metalness, 0) },
      alphaMode: opacity < 1 ? 'BLEND' : 'OPAQUE', ...(mesh.emissive ? { emissiveFactor: mesh.emissive } : {}),
    });
    const indexAccessor = add(indexBytes(indices), 34963, 'SCALAR', indices.length);
    if (size > 160_000_000) throw new Error('The 3D export is too large.');
    return { name: mesh.name, primitives: [{ attributes, indices: indexAccessor, material, mode }] };
  });

  const nodes: object[] = gltfMeshes.map((mesh, i) => ({ name: mesh.name, mesh: i }));
  if (clean?.camera) nodes.push(cameraNode(clean.camera));
  const binLength = align4(size);
  const gltf = {
    asset: { version: '2.0', generator: 'Harmoglyph Studio' }, scene: 0,
    scenes: [{ name: clean?.score.title ?? 'Harmoglyph sculpture', nodes: nodes.map((_, i) => i) }],
    nodes, meshes: gltfMeshes, materials, accessors, bufferViews, buffers: [{ byteLength: binLength }],
    ...(clean?.camera ? { cameras: [{ type: 'perspective', perspective: { yfov: clean.camera.fov * Math.PI / 180, znear: .01 } }] } : {}),
    ...(clean ? { extras: { kind: 'harmoglyph-sculpture', rendererVersion: clean.rendererVersion, artwork: clean.artwork } } : {}),
  };
  const json = encoder.encode(JSON.stringify(gltf));
  const jsonLength = align4(json.length);
  const headerLength = 12 + 8 + jsonLength + 8;
  const out = new Uint8Array(headerLength + binLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, out.length, true);
  view.setUint32(12, jsonLength, true); view.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + jsonLength); out.set(json, 20);
  view.setUint32(20 + jsonLength, binLength, true); view.setUint32(24 + jsonLength, 0x004e4942, true);
  for (const payload of chunks) out.set(payload.bytes, headerLength + payload.offset);
  return out;
}

interface RenderMaterial extends Material {
  color?: Color;
  emissive?: Color;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
}
const triples = (c: Color): [number,number,number] => [c.r, c.g, c.b];
export interface SculptureExportFinish { colors?: readonly string[]; roughness?: number; metalness?: number }

/** Flatten the existing CPU-only Three geometry used by the interactive Filament sculpture. */
export function sculptureExportMeshes(model: SculptureModel, finish: SculptureExportFinish = {}): StudioExportMesh[] {
  const out: StudioExportMesh[] = [];
  const center = model.bounds.min.map((n, i) => (n + model.bounds.max[i]) * .5);
  if (center.some(n => !Number.isFinite(n))) throw new Error('The sculpture has no finite geometry.');
  const palette = finish.colors?.length ? finish.colors : FILAMENT_PALETTE.voices;
  function convert(geometry: BufferGeometry, mat: RenderMaterial, name: string, line = false) {
    const position = geometry.getAttribute('position');
    if (!position || position.count < (line ? 2 : 3)) return;
    const positions = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      positions[i*3] = position.getX(i) - center[0];
      positions[i*3+1] = position.getY(i) - center[1];
      positions[i*3+2] = position.getZ(i) - center[2];
    }
    const color = mat.color ? triples(mat.color) : [1, 1, 1] as const;
    out.push({
      name, positions, indices: geometry.index?.array,
      normals: geometry.getAttribute('normal')?.array,
      color, vertexColors: mat.vertexColors ? geometry.getAttribute('color')?.array : undefined,
      emissive: mat.emissive ? triples(mat.emissive.clone().multiplyScalar(mat.emissiveIntensity ?? 1)) : undefined,
      roughness: finish.roughness ?? mat.roughness, metalness: finish.metalness ?? mat.metalness,
      doubleSided: mat.side === 2, opacity: mat.opacity, mode: line ? 3 : 4,
    });
  }
  for (const voice of model.voices) {
    if (voice.points.length < 2) continue;
    const group = new Group();
    const resources = sculptVoice(voice, new Color(palette[voice.trackIndex % palette.length]), group);
    try {
      for (const [i, child] of group.children.entries()) {
        if (!('geometry' in child) || !('material' in child)) continue;
        convert(child.geometry as BufferGeometry, child.material as RenderMaterial, `${voice.trackId} ${i ? `filament ${i}` : 'core'}`, child.type === 'Line');
      }
    } finally { resources.forEach(resource => resource.dispose()); }
  }
  const coupling = sculptCoupling(model.bridges);
  try { convert(coupling.geometry, coupling.material, 'Coupling surfaces'); }
  finally { coupling.geometry.dispose(); coupling.material.dispose(); }
  return out;
}
