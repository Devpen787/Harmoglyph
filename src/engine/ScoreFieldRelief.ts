import type { MusicalComposition } from './composition';
import { calculateScoreField, FIELD_HEIGHT, FIELD_WIDTH, scoreFieldNodes } from './scoreField';
import { ARTWORK_PALETTES, DEFAULT_ARTWORK_SETTINGS, type StudioArtworkSettings } from './StudioArtwork';

export interface FieldReliefCamera { azimuth: number; elevation: number }
export const DEFAULT_RELIEF_CAMERA: FieldReliefCamera = { azimuth: -25, elevation: 47 };
export const RELIEF_WIDTH = 480;
export const RELIEF_HEIGHT = 360;
export interface FieldReliefPose { position: [number, number, number]; target: [number, number, number]; up: [number, number, number]; fov: number }
export interface FieldReliefMesh {
  name: string;
  positions: Float32Array;
  indices: Uint16Array;
  color: readonly [number, number, number];
  roughness: number;
  metalness: number;
}

const CAMERA_RADIUS = 6.2;
const radians = (angle: number) => angle * Math.PI / 180;
const degrees = (angle: number) => angle * 180 / Math.PI;
export const fieldReliefElevation = (e: number) => Math.max(12, Math.min(80, e));
export const fieldReliefAzimuth = (e: number) => ((e + 180) % 360 + 360) % 360 - 180;

export function fieldReliefCameraToPose(camera: FieldReliefCamera): FieldReliefPose {
  const a = radians(camera.azimuth), e = radians(camera.elevation);
  return { position: [CAMERA_RADIUS * Math.sin(a) * Math.cos(e), CAMERA_RADIUS * Math.sin(e), CAMERA_RADIUS * Math.cos(a) * Math.cos(e)], target: [0, 0, 0], up: [0, 1, 0], fov: 40 };
}

export function fieldReliefPoseToCamera(pose: Pick<FieldReliefPose, 'position' | 'target'>): FieldReliefCamera {
  const [x, y, z] = pose.position.map((v, i) => v - pose.target[i]);
  return { azimuth: fieldReliefAzimuth(degrees(Math.atan2(x, z))), elevation: fieldReliefElevation(degrees(Math.atan2(y, Math.hypot(x, z)))) };
}

const columns = 32, rows = 19;
export const reliefPeak = (field: Float64Array) => Math.max(.001, ...field);

/** A sampled z=F height field. World y is up, so GLB and on-screen projections use the same mesh. */
export function fieldReliefMesh(field: Float64Array, peak: number, settings: StudioArtworkSettings = DEFAULT_ARTWORK_SETTINGS): FieldReliefMesh {
  const positions = new Float32Array(columns * rows * 3);
  const indices = new Uint16Array((columns - 1) * (rows - 1) * 6);
  const color = ARTWORK_PALETTES[settings.palette].voices[0];
  const linear = (n: number) => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4;
  const rgb = [1, 3, 5].map(i => linear(Number.parseInt(color.slice(i, i + 2), 16) / 255)) as [number, number, number];
  let k = 0;
  for (let y = 0; y < rows; y++) {
    const sy = Math.round(y * (FIELD_HEIGHT - 1) / (rows - 1));
    for (let x = 0; x < columns; x++) {
      const sx = Math.round(x * (FIELD_WIDTH - 1) / (columns - 1));
      const i = (y * columns + x) * 3;
      positions[i] = 3 * (x / (columns - 1) - .5);
      positions[i + 1] = .92 * field[sy * FIELD_WIDTH + sx] / Math.max(peak, .001);
      positions[i + 2] = 1.82 * (y / (rows - 1) - .5);
      if (x < columns - 1 && y < rows - 1) {
        const top = y * columns + x;
        indices.set([top, top + columns, top + 1, top + 1, top + columns, top + columns + 1], k);
        k += 6;
      }
    }
  }
  return { name: 'Harmoglyph graphical calculus field relief', positions, indices, color: rgb,
    roughness: settings.material === 'ink' ? .93 : settings.material === 'metal' ? .32 : .59,
    metalness: settings.material === 'metal' ? .72 : .11 };
}

export function buildScoreFieldRelief(piece: MusicalComposition, span: number, beat: number, settings?: StudioArtworkSettings): FieldReliefMesh {
  const nodes = scoreFieldNodes(piece, span);
  const peak = reliefPeak(calculateScoreField(nodes, span));
  return fieldReliefMesh(calculateScoreField(nodes, beat), peak, settings);
}

export function projectFieldRelief(x: number, y: number, z: number, camera: FieldReliefCamera): readonly [number, number, number] {
  const a = radians(camera.azimuth), e = radians(camera.elevation);
  const depth = x * Math.sin(a) + z * Math.cos(a);
  const right = x * Math.cos(a) - z * Math.sin(a);
  const up = y * Math.cos(e) - depth * Math.sin(e);
  const near = y * Math.sin(e) + depth * Math.cos(e);
  // Perspective with the same world target/radius/FOV as the export pose.
  const scale = ((RELIEF_HEIGHT / 2) / Math.tan(radians(20))) / (CAMERA_RADIUS - near);
  return [RELIEF_WIDTH / 2 + scale * right, RELIEF_HEIGHT / 2 - scale * up, near];
}
