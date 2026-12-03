import { useId, useMemo, useRef, type Ref } from 'react';
import type { MusicalComposition } from '../engine/composition';
import { calculusContours, calculusFieldAt, calculusFlowLines, dominantNoteAt, heightColor, noteCentre, type FlowMode } from '../engine/graphicalCalculus';
import { mathScene, VOICE_COLORS, type MathScene } from '../engine/mathScenes';
import { ARTWORK_MATERIALS, ARTWORK_PALETTES, DEFAULT_ARTWORK_SETTINGS, studioArtworkLayout, type StudioArtworkSettings } from '../engine/StudioArtwork';
import { StudioArtworkFrame } from './StudioArtworkFrame';

/**
 * Kiro W3 "Wheel" variant of each math family, drawn as SVG inside the Studio frame so the Studio's
 * SVG/PNG export, palette, material and frame apply unchanged. The plane [-1, 1]² maps to a 600 × 600 box.
 * Ember keeps the original W3 colours; other palettes recolour from the palette.
 */
export type WheelMode = 'field' | 'curves' | 'dynamics' | 'structures';
export type WheelFieldStyle = 'gradient' | 'contours' | 'flow' | 'flow-along';
export const WHEEL_SIZE = 600;
const S = WHEEL_SIZE / 2;
const X = (x: number) => S + x * S;
const Y = (y: number) => S - y * S;

const hex = (n: number) => n.toString(16).padStart(2, '0');
const parse = (c: string) => [1, 3, 5].map((i) => Number.parseInt(c.slice(i, i + 2), 16));
// Minimum total contour length per level, in field units (the wheel spans -1..1). A level that only clips
// a peak draws a ring of radius < ~0.08 whose marching-squares facets read as a polygon; the gradient covers it.
const MIN_RING_LENGTH = 0.5;
function ringsOnly<T extends { level?: number; points: Array<[number, number]> }>(segments: T[]): T[] {
  const length = new Map<number | undefined, number>();
  for (const s of segments) {
    const [[ax, ay], [bx, by]] = s.points;
    length.set(s.level, (length.get(s.level) ?? 0) + Math.hypot(bx - ax, by - ay));
  }
  return segments.filter((s) => (length.get(s.level) ?? 0) >= MIN_RING_LENGTH);
}
function ramp(stops: string[], t: number): string {
  const u = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(u));
  const a = parse(stops[i]), b = parse(stops[i + 1]), f = u - i;
  return '#' + a.map((v, k) => hex(Math.round(v + (b[k] - v) * f))).join('');
}

export function wheelHeightColor(settings: StudioArtworkSettings, h: number): string {
  if (settings.palette === 'ember') return '#' + heightColor(h).map(hex).join('');  // W3 colours, unchanged
  const p = ARTWORK_PALETTES[settings.palette];
  return ramp([p.ground, p.glow, p.voices[1], p.voices[0], p.highlight], h);
}

export function wheelVoiceColor(settings: StudioArtworkSettings, voice: number): string {
  return settings.palette === 'ember' ? VOICE_COLORS[voice % VOICE_COLORS.length] : ARTWORK_PALETTES[settings.palette].voices[voice % 4];
}

export const flowFor = (style: WheelFieldStyle): FlowMode => (style === 'flow' ? 'gradient' : style === 'flow-along' ? 'rotated' : 'off');

/** Map a scene's pre-coloured strokes to the chosen palette, by the voice of their last note. */
function recolor(scene: MathScene, piece: MusicalComposition, settings: StudioArtworkSettings) {
  if (settings.palette === 'ember') return scene;
  const voiceOf = new Map(piece.notes.map((n) => [n.id, Math.max(0, piece.tracks.findIndex((t) => t.id === n.trackId))]));
  const color = (ids: string[], fallback: string) => (ids.length ? wheelVoiceColor(settings, voiceOf.get(ids[ids.length - 1]) ?? 0) : fallback);
  const hl = ARTWORK_PALETTES[settings.palette].highlight;
  return {
    ...scene,
    strokes: scene.strokes.map((s) => ({ ...s, color: s.kind === 'recurrence' ? hl : s.kind === 'transposed' ? ARTWORK_PALETTES[settings.palette].voices[2] : color(s.noteIds, hl) })),
    dots: scene.dots.map((d) => ({ ...d, color: d.noteId ? color([d.noteId], hl) : hl })),
  };
}

export function WheelArtwork({ piece, beat, mode, fieldStyle, settings = DEFAULT_ARTWORK_SETTINGS, svgRef, onSelectNote, selectedNoteId }: {
  piece: MusicalComposition; beat: number; mode: WheelMode; fieldStyle: WheelFieldStyle; settings?: StudioArtworkSettings;
  svgRef?: Ref<SVGSVGElement>; onSelectNote?: (noteId: string) => void; selectedNoteId?: string;
}) {
  const id = `hg-wheel-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const keyboard = useRef(-1);
  const layout = studioArtworkLayout(settings.frame, WHEEL_SIZE, WHEEL_SIZE);
  const material = ARTWORK_MATERIALS[settings.material];
  const field = useMemo(() => (mode === 'field' ? calculusFieldAt(piece, beat, 'square') : null), [piece, beat, mode]);
  const scene = useMemo(() => (mode === 'field' ? null : recolor(mathScene(mode, piece, beat), piece, settings)), [piece, beat, mode, settings]);
  const cells = useMemo(() => {
    if (!field || fieldStyle === 'contours') return [];
    const out: Array<{ x: number; y: number; w: number; h: number; c: string; o: number }> = [];
    const w = field.stepX * S, h = field.stepY * S;
    for (let j = 0; j < field.ny; j++) for (let i = 0; i < field.nx; i++) {
      const v = field.height[j * field.nx + i];
      if (v <= 0.002) continue;
      // Low values fade into the frame ground instead of painting the colour map's near-black start (which read as a dark hole).
      const t = Math.min(1, v / 0.16), o = t * t * (3 - 2 * t);
      out.push({ x: X(field.x0 + i * field.stepX) - w / 2, y: Y(field.y0 + j * field.stepY) - h / 2, w: w + 0.6, h: h + 0.6, c: wheelHeightColor(settings, v), o });
    }
    return out;
  }, [field, fieldStyle, settings]);
  // A level that only just clips a peak yields a handful of marching-squares segments that read as a
  // polygon (a hexagon on the hottest spot); levels shorter than MIN_RING_LENGTH are left to the gradient.
  const contourPath = useMemo(() => (field ? ringsOnly(calculusContours(field)).map((c) => `M${X(c.points[0][0]).toFixed(1)} ${Y(c.points[0][1]).toFixed(1)}L${X(c.points[1][0]).toFixed(1)} ${Y(c.points[1][1]).toFixed(1)}`).join('') : ''), [field]);
  const flowPaths = useMemo(() => (field ? calculusFlowLines(field, flowFor(fieldStyle)).map((l) => 'M' + l.points.map(([x, y]) => `${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join('L')) : []), [field, fieldStyle]);
  const sounded = field?.noteIds ?? scene?.noteIds ?? [];
  const palette = ARTWORK_PALETTES[settings.palette];
  const label = mode === 'field' ? 'Graphical Calculus (wheel)' : `${mode[0].toUpperCase()}${mode.slice(1)} (wheel)`;

  const pick = (px: number, py: number): string | null => {
    const x = (px - S) / S, y = (S - py) / S;
    if (mode === 'field') return dominantNoteAt(piece, beat, x, y);
    if (!scene) return null;
    let best: string | null = null, d = 0.08;
    for (const dot of scene.dots) if (dot.noteId) { const e = Math.hypot(dot.x - x, dot.y - y); if (e < d) { d = e; best = dot.noteId; } }
    if (best) return best;
    for (const st of scene.strokes) {
      if (!st.noteIds.length) continue;
      for (let k = 0; k < st.points.length; k += st.points.length > 200 ? 3 : 1) {
        const e = Math.hypot(st.points[k][0] - x, st.points[k][1] - y);
        if (e < d) { d = e; best = st.noteIds[st.noteIds.length - 1]; }
      }
    }
    return best;
  };

  return <svg ref={svgRef} className="hg-artwork hg-score-field" role="img" aria-label={`${label} for ${piece.title}`} data-wheel-mode={mode}
    data-sounded={sounded.length} data-beat={beat} viewBox={`0 0 ${layout.width} ${layout.height}`}
    tabIndex={onSelectNote ? 0 : undefined} aria-describedby={onSelectNote ? `${id}-interaction` : undefined}
    onKeyDown={onSelectNote ? (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      if (!sounded.length) return;
      event.preventDefault();
      const order = piece.notes.filter((n) => sounded.includes(n.id)).sort((a, b) => a.startBeat - b.startBeat || a.id.localeCompare(b.id)).map((n) => n.id);
      keyboard.current = (keyboard.current < 0 ? event.key === 'ArrowRight' ? 0 : order.length - 1
        : (keyboard.current + (event.key === 'ArrowRight' ? 1 : -1)) % order.length + order.length) % order.length;
      onSelectNote(order[keyboard.current]);
    } : undefined}
    onClick={onSelectNote ? (event) => {
      const ctm = event.currentTarget.getScreenCTM();
      if (!ctm) return;
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
      const hit = pick((p.x - layout.x) / layout.scale, (p.y - layout.y) / layout.scale);
      if (hit) onSelectNote(hit);
    } : undefined}>
    <title>{label}: {piece.title}</title>
    {onSelectNote && <desc id={`${id}-interaction`}>Click the artwork or use the left and right arrow keys to inspect its source notes.</desc>}
    <StudioArtworkFrame id={id} settings={settings} width={WHEEL_SIZE} height={WHEEL_SIZE}>
      {field && <>
        {/* Cells are the exact field samples; a local blur of ~0.7 cell interpolates them smoothly for display and print. */}
        <filter id={`${id}-smooth`} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB"><feGaussianBlur stdDeviation={(field.stepX * S * 0.7).toFixed(2)} /></filter>
        <g filter={`url(#${id}-smooth)`}>{cells.map((c, i) => <rect key={i} x={c.x} y={c.y} width={c.w} height={c.h} fill={c.c} fillOpacity={c.o.toFixed(3)} />)}</g>
      </>}
      {field && contourPath && <path d={contourPath} fill="none" stroke={palette.highlight} strokeOpacity={fieldStyle === 'contours' ? .85 : .5} strokeWidth={1.2 * material.line} strokeLinecap="round" />}
      {field && flowPaths.map((d, i) => <path key={i} d={d} fill="none" stroke={settings.palette === 'ember' ? '#74e5dc' : palette.voices[1]} strokeOpacity=".6" strokeWidth={1.5 * material.line} strokeLinecap="round" />)}
      {scene && <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        {scene.strokes.map((s, i) => <path key={i} d={'M' + s.points.map(([x, y]) => `${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join('L')} stroke={s.color}
          strokeOpacity={s.alpha * material.ink} strokeWidth={s.width * 1.4 * material.line} strokeDasharray={s.dashed ? '7 6' : undefined}
          data-note-ids={s.noteIds.join(' ')} />)}
        {scene.dots.map((d, i) => <circle key={i} cx={X(d.x)} cy={Y(d.y)} r={d.r * 1.5} fill={d.color} fillOpacity=".9" stroke="none" data-note-id={d.noteId ?? undefined}
          data-transient={d.noteId === null ? '' : undefined} />)}
      </g>}
      {selectedNoteId && sounded.includes(selectedNoteId) && (() => {
        const n = piece.notes.find((x) => x.id === selectedNoteId);
        if (!n) return null;
        let at: [number, number] | null = null;
        if (mode === 'field') at = noteCentre(piece, n);
        else {
          const dot = scene?.dots.find((d) => d.noteId === n.id);
          const st = scene?.strokes.find((x) => x.noteIds[x.noteIds.length - 1] === n.id);
          const p = st?.points[st.points.length - 1];
          at = dot ? [dot.x, dot.y] : p ? [p[0], p[1]] : null;
        }
        if (!at) return null;
        return <circle data-transient="" data-selected-note={n.id} cx={X(at[0])} cy={Y(at[1])} r="13" fill="none" stroke={palette.highlight} strokeWidth="2" />;
      })()}
    </StudioArtworkFrame>
  </svg>;
}
