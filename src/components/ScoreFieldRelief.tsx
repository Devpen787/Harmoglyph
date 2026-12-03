import { useId, useMemo, useRef, useState, type Ref } from 'react';
import type { MusicalComposition } from '../engine/composition';
import { calculateScoreField, createScoreFieldEvaluator, FIELD_HEIGHT, FIELD_WIDTH, scoreFieldNodes } from '../engine/scoreField';
import { ARTWORK_MATERIALS, ARTWORK_PALETTES, DEFAULT_ARTWORK_SETTINGS, studioArtworkLayout, type StudioArtworkSettings } from '../engine/StudioArtwork';
import { DEFAULT_RELIEF_CAMERA, fieldReliefAzimuth, fieldReliefElevation, fieldReliefMesh, projectFieldRelief, RELIEF_HEIGHT, RELIEF_WIDTH, reliefPeak, type FieldReliefCamera } from '../engine/ScoreFieldRelief';
import { StudioArtworkFrame } from './StudioArtworkFrame';
import './StudioArtworkControls.css';

const mixColor = (a: string, b: string, amount: number) => {
  const value = (c: string, i: number) => Number.parseInt(c.slice(i, i + 2), 16);
  return '#' + [1, 3, 5].map(i => Math.round(value(a, i) * (1 - amount) + value(b, i) * amount).toString(16).padStart(2, '0')).join('');
};

export function ScoreFieldRelief({ piece, span, beat, settings = DEFAULT_ARTWORK_SETTINGS, camera, onCameraChange, onSelectNote, svgRef }: {
  piece: MusicalComposition; span: number; beat: number; settings?: StudioArtworkSettings;
  camera?: FieldReliefCamera; onCameraChange?: (camera: FieldReliefCamera) => void;
  onSelectNote?: (noteId: string) => void; svgRef?: Ref<SVGSVGElement>;
}) {
  const [ownCamera, setOwnCamera] = useState(DEFAULT_RELIEF_CAMERA);
  const pose = camera ?? ownCamera;
  const setPose = (next: FieldReliefCamera) => { setOwnCamera(next); onCameraChange?.(next); };
  const drag = useRef<{ x: number; y: number; pose: FieldReliefCamera; moved: boolean } | null>(null);
  const id = `hg-relief-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const nodes = useMemo(() => scoreFieldNodes(piece, span), [piece, span]);
  const evaluate = useMemo(() => createScoreFieldEvaluator(nodes), [nodes]);
  const peak = useMemo(() => reliefPeak(calculateScoreField(nodes, span)), [nodes, span]);
  const fieldBeat = beat >= span ? span : Math.floor(beat * 6) / 6;
  const field = useMemo(() => evaluate(fieldBeat), [evaluate, fieldBeat]);
  const mesh = useMemo(() => fieldReliefMesh(field, peak, settings), [field, peak, settings]);
  const layout = studioArtworkLayout(settings.frame, RELIEF_WIDTH, RELIEF_HEIGHT);
  const palette = ARTWORK_PALETTES[settings.palette], material = ARTWORK_MATERIALS[settings.material];
  const tiles = useMemo(() => {
    const { positions, indices } = mesh;
    const through = Array.from({ length: positions.length / 3 }, (_, i) => projectFieldRelief(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], pose));
    const tiles: { id: number; depth: number; height: number; shade: number; points: string }[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const ux = positions[3*b] - positions[3*a], uy = positions[3*b+1] - positions[3*a+1], uz = positions[3*b+2] - positions[3*a+2];
      const vx = positions[3*c] - positions[3*a], vy = positions[3*c+1] - positions[3*a+1], vz = positions[3*c+2] - positions[3*a+2];
      const nx = uy*vz - uz*vy, ny = uz*vx - ux*vz, nz = ux*vy - uy*vx;
      const shade = Math.max(0, (.34 * nx + .87 * ny + .35 * nz) / (Math.hypot(nx, ny, nz) || 1));
      tiles.push({ id: i, shade, depth: through[a][2] + through[b][2] + through[c][2], height: (positions[3 * a + 1] + positions[3 * b + 1] + positions[3 * c + 1]) / 3,
        points: [a, b, c].map(k => `${through[k][0].toFixed(1)},${through[k][1].toFixed(1)}`).join(' ') });
    }
    return tiles.sort((a, b) => a.depth - b.depth);
  }, [mesh, pose.azimuth, pose.elevation]);

  return <div className="hg-relief-shell">
    <svg ref={svgRef} className="hg-artwork" role="img" aria-label={`Rotatable Graphical Calculus field relief for ${piece.title}`}
      data-selectable="true" data-relief-model="" viewBox={`0 0 ${layout.width} ${layout.height}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        drag.current = { x: event.clientX, y: event.clientY, pose, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const from = drag.current;
        if (!from) return;
        const dx = event.clientX - from.x, dy = event.clientY - from.y;
        if (Math.hypot(dx, dy) < 4 && !from.moved) return;
        from.moved = true;
        setPose({ azimuth: fieldReliefAzimuth(from.pose.azimuth + dx * .65), elevation: fieldReliefElevation(from.pose.elevation - dy * .52) });
      }}
      onPointerCancel={() => { drag.current = null; }}
      onPointerUp={(event) => {
        const from = drag.current; drag.current = null;
        if (!from || from.moved || !onSelectNote) return;
        const ctm = event.currentTarget.getScreenCTM();
        if (!ctm) return;
        const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
        let best = 28, id: string | undefined;
        for (const node of nodes) {
          if (node.onset >= beat) continue;
          const x = Math.max(0, Math.min(FIELD_WIDTH - 1, Math.floor(node.x))), z = Math.max(0, Math.min(FIELD_HEIGHT - 1, Math.floor(node.y)));
          const point = projectFieldRelief(3 * (x / (FIELD_WIDTH - 1) - .5), .92 * field[z * FIELD_WIDTH + x] / peak, 1.82 * (z / (FIELD_HEIGHT - 1) - .5), pose);
          const d = Math.hypot(point[0] - (p.x - layout.x) / layout.scale, point[1] - (p.y - layout.y) / layout.scale);
          if (d < best) { best = d; id = node.id; }
        }
        if (id) onSelectNote(id);
      }}>
      <title>Graphical Calculus: 3D field relief</title>
      <StudioArtworkFrame id={id} settings={settings} width={RELIEF_WIDTH} height={RELIEF_HEIGHT}>
        {tiles.map(t => <polygon key={t.id} points={t.points} fill={mixColor(mixColor(palette.glow, palette.voices[t.height > .35 ? 0 : 2], Math.min(1, t.height * 1.24)),
            palette.highlight, Math.min(.53, t.shade * (settings.material === 'metal' ? .47 : .18)))}
          fillOpacity={.36 + Math.min(.59, t.height * material.ink)} stroke={palette.glow} strokeOpacity={settings.material === 'ink' ? .64 : .35}
          strokeWidth={settings.material === 'ink' ? .55 : .35} />)}
      </StudioArtworkFrame>
    </svg>
    <div className="hg-relief-controls" role="group" aria-label="Rotate the 3D relief">
      <label>Rotate horizontally<input aria-label="Rotate horizontally" type="range" min="-180" max="179" value={pose.azimuth} onChange={e => setPose({ ...pose, azimuth: Number(e.target.value) })} /></label>
      <label>Change elevation<input aria-label="Change elevation" type="range" min="12" max="80" value={pose.elevation} onChange={e => setPose({ ...pose, elevation: Number(e.target.value) })} /></label>
      <button type="button" className="hg-chip" onClick={() => setPose(DEFAULT_RELIEF_CAMERA)}>Reset view</button>
    </div>
  </div>;
}
