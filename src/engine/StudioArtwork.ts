export type ArtworkFrame = 'square' | 'portrait' | 'landscape' | 'round';
export type ArtworkPalette = 'ember' | 'glacier' | 'orchid' | 'mono';
export type ArtworkMaterial = 'ink' | 'light' | 'metal';

export interface StudioArtworkSettings {
  frame: ArtworkFrame;
  palette: ArtworkPalette;
  material: ArtworkMaterial;
  layout?: 'continuous' | 'phrases';
}

export const DEFAULT_ARTWORK_SETTINGS: StudioArtworkSettings = { frame: 'landscape', palette: 'ember', material: 'light' };

export const ARTWORK_PALETTES: Record<ArtworkPalette, { ground: string; glow: string; highlight: string; voices: string[] }> = {
  ember: { ground: '#160f15', glow: '#392026', highlight: '#fff0c9', voices: ['#ffbf76', '#f58275', '#a6b9ed', '#da83ae'] },
  glacier: { ground: '#081720', glow: '#193647', highlight: '#dffffa', voices: ['#8ae9dd', '#82b8ff', '#d6bbfa', '#a5e6ff'] },
  orchid: { ground: '#160f25', glow: '#322049', highlight: '#fff0f9', voices: ['#ef98e7', '#a5a0ff', '#f6ba9d', '#90dfd0'] },
  mono: { ground: '#141419', glow: '#2d2d37', highlight: '#fff9e9', voices: ['#c7c9d2', '#a4a8b5', '#e4d8c9', '#a0b9ba'] },
};

export const ARTWORK_MATERIALS: Record<ArtworkMaterial, { ink: number; glow: number; line: number }> = {
  ink: { ink: .95, glow: .03, line: 1.27 },
  light: { ink: .82, glow: .18, line: 1 },
  metal: { ink: .9, glow: .09, line: 1.5 },
};

/** Fit each artwork into its physical frame without cropping or stretching the model. */
export function studioArtworkLayout(frame: ArtworkFrame, naturalWidth: number, naturalHeight: number) {
  const [width, height] = frame === 'portrait' ? [400, 600] : frame === 'landscape' ? [600, 400] : [480, 480];
  const usable = frame === 'round' ? .68 : .9;
  const scale = Math.min(usable * width / naturalWidth, usable * height / naturalHeight);
  const x = (width - naturalWidth * scale) / 2, y = (height - naturalHeight * scale) / 2;
  return { width, height, scale, x, y, transform: `translate(${x} ${y}) scale(${scale})`, round: frame === 'round' };
}
