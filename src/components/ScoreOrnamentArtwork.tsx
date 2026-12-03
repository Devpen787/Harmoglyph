import { useId, useMemo, useRef, type Ref } from 'react';
import type { MusicalComposition } from '../engine/composition';
import { ORNAMENT_HEIGHT, ORNAMENT_WIDTH, ornamentPath, scoreOrnaments, type OrnamentMode } from '../engine/scoreOrnaments';
import { ARTWORK_MATERIALS, ARTWORK_PALETTES, DEFAULT_ARTWORK_SETTINGS, studioArtworkLayout, type StudioArtworkSettings } from '../engine/StudioArtwork';
import { StudioArtworkFrame } from './StudioArtworkFrame';

export const ORNAMENT_LABEL: Record<OrnamentMode, string> = { curves: 'Curves', dynamics: 'Dynamics', structures: 'Structures' };

export function ScoreOrnamentArtwork({ piece, span, beat, mode, svgRef, settings = DEFAULT_ARTWORK_SETTINGS, onSelectNote }: {
  piece: MusicalComposition; span: number; beat: number; mode: OrnamentMode; svgRef: Ref<SVGSVGElement>;
  settings?: StudioArtworkSettings; onSelectNote?: (noteId: string) => void;
}) {
  const id = `hg-ornament-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const keyboard = useRef(-1);
  const marks = useMemo(() => scoreOrnaments(piece, span, mode), [piece, span, mode]);
  const layout = studioArtworkLayout(settings.frame, ORNAMENT_WIDTH, ORNAMENT_HEIGHT);
  const palette = ARTWORK_PALETTES[settings.palette];
  const material = ARTWORK_MATERIALS[settings.material];
  const dense = marks.length > 180;
  const finalizedThrough = dense ? (beat >= span ? span : Math.floor(beat / 8) * 8) : -1;
  const paths = useMemo(() => {
    const byVoice = new Map<number, string>();
    for (const mark of marks) {
      if (mark.start + mark.duration > finalizedThrough) continue;
      const voice = mark.voice % palette.voices.length;
      byVoice.set(voice, (byVoice.get(voice) ?? '') + ornamentPath(mark, finalizedThrough));
    }
    return Array.from(byVoice);
  }, [marks, finalizedThrough, palette]);
  const phraseWidth = piece.beatsPerBar * 2 * Math.max(1, Math.ceil(span / (piece.beatsPerBar * 40)));
  const guides = settings.layout === 'phrases' && mode !== 'dynamics' ? Math.max(0, Math.ceil(span / phraseWidth) - 1) : 0;
  return <svg ref={svgRef} className="hg-artwork hg-score-field" role="img"
    aria-label={`${ORNAMENT_LABEL[mode]} for ${piece.title}`} data-selectable={!!onSelectNote}
    tabIndex={onSelectNote ? 0 : undefined} aria-describedby={onSelectNote ? `${id}-interaction` : undefined}
    onKeyDown={onSelectNote ? (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      const visible = marks.filter(mark => mark.start < beat);
      if (!visible.length) return;
      event.preventDefault();
      keyboard.current = (keyboard.current < 0 ? event.key === 'ArrowRight' ? 0 : visible.length - 1
        : (keyboard.current + (event.key === 'ArrowRight' ? 1 : -1)) % visible.length + visible.length) % visible.length;
      onSelectNote(visible[keyboard.current].id);
    } : undefined}
    data-ornament-mode={mode} viewBox={`0 0 ${layout.width} ${layout.height}`}
    onClick={onSelectNote ? (event) => {
      const ctm = event.currentTarget.getScreenCTM();
      if (!ctm) return;
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
      const x = (p.x - layout.x) / layout.scale, y = (p.y - layout.y) / layout.scale;
      let distance = 14, note: string | undefined;
      for (const mark of marks) {
        if (mark.start >= beat) break;
        const limit = Math.min(1, (beat - mark.start) / mark.duration) * (mark.points.length - 1);
        for (let k = 0; k <= limit; k += dense ? 3 : 1) {
          const [px, py] = mark.points[k];
          const d = Math.hypot(px - x, py - y);
          if (d < distance) { distance = d; note = mark.id; }
        }
      }
      if (note) onSelectNote(note);
    } : undefined}>
    <title>{ORNAMENT_LABEL[mode]}: {piece.title}</title>
    {onSelectNote && <desc id={`${id}-interaction`}>Click the artwork or use the left and right arrow keys to inspect its source notes.</desc>}
    <StudioArtworkFrame id={id} settings={settings} width={ORNAMENT_WIDTH} height={ORNAMENT_HEIGHT}>
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        {guides > 0 && Array.from({ length: guides }, (_, i) => {
          const x = 40 + 520 * ((i + 1) * phraseWidth / span);
          return <line key={i} x1={x} x2={x} y1="45" y2="315" stroke={palette.highlight} strokeOpacity=".18" strokeDasharray="2 5" />;
        })}
        {paths.map(([voice, path]) => <path key={voice} data-ornament-voice={voice} d={path} stroke={palette.voices[voice]}
          strokeWidth={material.line * .85} strokeOpacity={material.ink * .78} />)}
        {marks.map((mark) => {
          if (mark.start + mark.duration <= finalizedThrough || mark.start >= beat) return null;
          const path = ornamentPath(mark, beat);
          if (!path) return null;
          const hue = palette.voices[mark.voice % palette.voices.length];
          return <g key={mark.id} data-ornament-mark="" data-note-id={mark.id}>
            <path d={path} stroke={hue} strokeWidth={mark.width * 3.9} strokeOpacity={material.glow} />
            <path d={path} stroke={hue} strokeWidth={mark.width * material.line} strokeOpacity={material.ink} />
            {(mode === 'structures' || settings.material === 'metal') && <path d={path} stroke={palette.highlight} strokeWidth=".47" strokeOpacity=".75" />}
          </g>;
        })}
      </g>
    </StudioArtworkFrame>
  </svg>;
}
