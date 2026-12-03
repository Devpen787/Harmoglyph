import { useId, useMemo, useRef, type Ref } from 'react';
import { contours, geoPath } from 'd3';
import type { MusicalComposition } from '../engine/composition';
import { createScoreFieldEvaluator, FIELD_HEIGHT, FIELD_WIDTH, fieldFlow, fieldNoteWeight, nearestFieldNote, scoreFieldNodes } from '../engine/scoreField';
import { DEFAULT_ARTWORK_SETTINGS, ARTWORK_MATERIALS, ARTWORK_PALETTES, studioArtworkLayout, type StudioArtworkSettings } from '../engine/StudioArtwork';
import { StudioArtworkFrame } from './StudioArtworkFrame';

export type FieldStyle = 'gradient' | 'contours' | 'flow';
const levels = [.12, .22, .34, .49, .68, .91, 1.18, 1.51];
const pathFor = geoPath().digits(2);

export function ScoreFieldArtwork({ piece, span, beat, complete, style, svgRef, settings = DEFAULT_ARTWORK_SETTINGS, onSelectNote }: {
  piece: MusicalComposition;
  span: number;
  beat: number;
  complete: boolean;
  style: FieldStyle;
  svgRef: Ref<SVGSVGElement>;
  settings?: StudioArtworkSettings;
  onSelectNote?: (noteId: string) => void;
}) {
  const id = `hg-field-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const keyboard = useRef(-1);
  const nodes = useMemo(() => scoreFieldNodes(piece, span), [piece, span]);
  const evaluate = useMemo(() => createScoreFieldEvaluator(nodes), [nodes]);
  const fieldBeat = complete ? span : Math.floor(beat * 12) / 12;
  const dense = nodes.length > 180;
  const values = useMemo(() => style !== 'gradient' || dense ? evaluate(fieldBeat) : null, [evaluate, fieldBeat, style, dense]);
  const lines = useMemo(() => {
    if (!values || style === 'flow') return [];
    const max = Math.max(...values);
    if (max < .08) return [];
    const ink = dense ? Math.max(1, max / 2.3) : 1;
    return contours().size([FIELD_WIDTH, FIELD_HEIGHT]).thresholds(levels.map((n) => n * ink))(Array.from(values));
  }, [values, style, dense]);
  const flow = useMemo(() => style === 'flow' && values ? fieldFlow(values) : '', [values, style]);
  const palette = ARTWORK_PALETTES[settings.palette];
  const material = ARTWORK_MATERIALS[settings.material];
  const layout = studioArtworkLayout(settings.frame, FIELD_WIDTH, FIELD_HEIGHT);
  const phraseWidth = piece.beatsPerBar * 2 * Math.max(1, Math.ceil(span / (piece.beatsPerBar * 40)));
  const guideCount = Math.max(0, Math.ceil(span / phraseWidth) - 1);
  return <svg ref={svgRef} className="hg-artwork hg-score-field"
    viewBox={`0 0 ${layout.width} ${layout.height}`} data-selectable={!!onSelectNote}
    tabIndex={onSelectNote ? 0 : undefined} aria-describedby={onSelectNote ? `${id}-interaction` : undefined}
    onKeyDown={onSelectNote ? (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      const visible = nodes.filter(n => n.onset < beat);
      if (!visible.length) return;
      event.preventDefault();
      keyboard.current = (keyboard.current < 0 ? event.key === 'ArrowRight' ? 0 : visible.length - 1
        : (keyboard.current + (event.key === 'ArrowRight' ? 1 : -1)) % visible.length + visible.length) % visible.length;
      onSelectNote(visible[keyboard.current].id);
    } : undefined}
    role="img" aria-label={`Graphical Calculus ${style} for ${piece.title}`} data-field-style={style}
    onClick={onSelectNote ? (event) => {
      const transform = event.currentTarget.getScreenCTM();
      if (!transform) return;
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
      const note = nearestFieldNote(nodes, beat, (p.x - layout.x) / layout.scale, (p.y - layout.y) / layout.scale);
      if (note) onSelectNote(note);
    } : undefined}
  >
    <title>Graphical Calculus: {style}</title>
    {onSelectNote && <desc id={`${id}-interaction`}>Click the artwork or use the left and right arrow keys to inspect its source notes.</desc>}
    <StudioArtworkFrame id={id} settings={settings} width={FIELD_WIDTH} height={FIELD_HEIGHT}>
      <defs>{palette.voices.map((color, index) =>
        <radialGradient key={color} id={`${id}-${index}`}>
          <stop stopColor={palette.highlight} stopOpacity=".92" />
          <stop offset=".24" stopColor={color} stopOpacity=".78" />
          <stop offset=".64" stopColor={color} stopOpacity={material.glow + .07} />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>,
      )}</defs>
      {settings.layout === 'phrases' && Array.from({ length: guideCount }, (_, i) => {
        const x = 7 + (FIELD_WIDTH - 14) * ((i + 1) * phraseWidth / span);
        return <line key={i} x1={x} x2={x} y1="2" y2={FIELD_HEIGHT - 2} stroke={palette.highlight} strokeOpacity=".26" strokeDasharray=".2 .5" strokeWidth=".13" />;
      })}
      {style !== 'contours' && !dense && <g aria-hidden="true">
        {nodes.map((node) => {
          const strength = fieldNoteWeight(node, beat);
          return strength > 0 && <ellipse key={node.id} data-field-note="" data-note-id={node.id} cx={node.x} cy={node.y}
            rx={node.rx * 2.3} ry={node.ry * 2.3} opacity={strength * (style === 'flow' ? .46 : material.ink)}
            fill={`url(#${id}-${node.voice % palette.voices.length})`} />;
        })}
      </g>}
      {(style === 'contours' || (dense && style === 'gradient')) && <g aria-hidden="true">
        {lines.map((line, i) => {
          const d = pathFor(line);
          return d && <path key={line.value} data-field-level="" d={d} fill={palette.voices[i % palette.voices.length]}
            fillOpacity={style === 'contours' ? .035 + material.glow / 4 : .15}
            stroke={i > 5 ? palette.highlight : palette.voices[i % palette.voices.length]}
            strokeOpacity={.36 + i * .065} strokeWidth={.14 * material.line} />;
        })}
      </g>}
      {style === 'flow' && flow && <path data-field-flow="" d={flow} fill="none" stroke={palette.highlight}
        strokeOpacity={material.ink} strokeLinecap="round" strokeWidth={.12 * material.line} />}
    </StudioArtworkFrame>
  </svg>;
}
