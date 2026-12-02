import type { ReactNode } from 'react';
import { ARTWORK_PALETTES, studioArtworkLayout, type StudioArtworkSettings } from '../engine/StudioArtwork';

export function StudioArtworkFrame({ settings, width, height, id, children }: {
  settings: StudioArtworkSettings; width: number; height: number; id: string; children: ReactNode;
}) {
  const layout = studioArtworkLayout(settings.frame, width, height);
  const palette = ARTWORK_PALETTES[settings.palette];
  const relief = layout.round ? <circle cx={layout.width / 2} cy={layout.height / 2} r={layout.width / 2 - 5} /> : <rect x="4" y="4" width={layout.width - 8} height={layout.height - 8} rx="9" />;
  return <>
    <defs>
      <radialGradient id={`${id}-frame-ground`}><stop stopColor={palette.glow} /><stop offset="1" stopColor={palette.ground} /></radialGradient>
      <clipPath id={`${id}-frame-clip`}>{relief}</clipPath>
    </defs>
    <g clipPath={`url(#${id}-frame-clip)`}>
      <rect width={layout.width} height={layout.height} fill={`url(#${id}-frame-ground)`} />
      <g transform={layout.transform}>{children}</g>
    </g>
    <g fill="none" stroke={palette.highlight} strokeOpacity=".28" strokeWidth="1.35">{relief}</g>
  </>;
}
