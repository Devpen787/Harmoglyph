import * as THREE from 'three';
import { DEFAULT_CURRENT_CONFIG } from '../engine/compositionCurrent';
import type { SculptureBridge, SculptureVoice } from '../engine/scoreSculpture';

/** Swirl the filament lanes around the score's original centreline. */
export function sculptVoice(voice: SculptureVoice, hue: THREE.Color, parent: THREE.Group) {
  const points = voice.points.map((point) => new THREE.Vector3(...point));
  const ringSides = 10;
  const lanes = 14;
  const corePositions: number[] = [];
  const coreIndices: number[] = [];
  const paths = Array.from({ length: lanes }, () => [] as THREE.Vector3[]);
  const z = new THREE.Vector3(0, 0, 1);

  points.forEach((point, index) => {
    const tangent = points[Math.min(index + 1, points.length - 1)].clone().sub(points[Math.max(0, index - 1)]).normalize();
    const normal = new THREE.Vector3().crossVectors(z, tangent).normalize();
    const binormal = new THREE.Vector3().crossVectors(tangent, normal).normalize();
    const radius = voice.radii[index];
    const beat = voice.beats[index];
    const rest = voice.kinds[index] === 'rest';
    const offset = (angle: number, spread: number) => point.clone()
      .addScaledVector(normal, Math.cos(angle) * spread)
      .addScaledVector(binormal, Math.sin(angle) * spread * .72);

    for (let side = 0; side < ringSides; side++) {
      const angle = side * 2 * Math.PI / ringSides;
      const position = offset(angle, radius * (rest ? .34 : .58));
      corePositions.push(position.x, position.y, position.z);
      if (!index) continue;
      const a = (index - 1) * ringSides + side;
      const b = (index - 1) * ringSides + (side + 1) % ringSides;
      coreIndices.push(a, b, a + ringSides, b, b + ringSides, a + ringSides);
    }
    paths.forEach((path, lane) => {
      const phase = lane * 2 * Math.PI / lanes;
      const angle = phase + beat * (.78 + .06 * lane) + .22 * Math.sin(beat * 2.3 + phase);
      const spread = radius * (rest ? .95 : 2.3 + .72 * Math.sin(beat * 1.65 + phase));
      path.push(offset(angle, spread));
    });
  });

  const core = new THREE.BufferGeometry();
  core.setAttribute('position', new THREE.Float32BufferAttribute(corePositions, 3));
  core.setIndex(coreIndices);
  core.computeVertexNormals();
  const finish = new THREE.MeshStandardMaterial({ color: hue, metalness: .72, roughness: .24, emissive: hue.clone().multiplyScalar(.20), side: THREE.DoubleSide });
  parent.add(new THREE.Mesh(core, finish));
  const resources: Array<{ dispose: () => void }> = [core, finish];
  paths.forEach((path, lane) => {
    const geometry = new THREE.BufferGeometry().setFromPoints(path);
    const material = new THREE.LineBasicMaterial({ color: hue.clone().lerp(new THREE.Color('#fff3d4'), (lane % 5) * .14), opacity: .30 + (lane % 5) * .11, transparent: true });
    parent.add(new THREE.Line(geometry, material));
    resources.push(geometry, material);
  });
  return resources;
}

/** Consecutive real coupling samples form a fine translucent surface. */
export function sculptCoupling(bridges: SculptureBridge[]) {
  const positions: number[] = [];
  const colours: number[] = [];
  const lastByTrack = new Map<string, SculptureBridge>();
  const tint = new THREE.Color('#b87353');
  const maximumGap = DEFAULT_CURRENT_CONFIG.sampleStep * 4 + 1e-6;
  for (const bridge of bridges) {
    const previous = lastByTrack.get(bridge.trackId);
    lastByTrack.set(bridge.trackId, bridge);
    if (!previous || bridge.beat - previous.beat > maximumGap) continue;
    positions.push(...previous.from, ...previous.to, ...bridge.from, ...previous.to, ...bridge.to, ...bridge.from);
    for (const value of [previous.strength, previous.strength, bridge.strength, previous.strength, bridge.strength, bridge.strength]) {
      colours.push(tint.r * value, tint.g * value, tint.b * value);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: .24, depthWrite: false });
  return new THREE.Mesh(geometry, material);
}
