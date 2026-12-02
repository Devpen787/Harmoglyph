import { type ChangeEvent } from 'react';
import { ARTWORK_MATERIALS, ARTWORK_PALETTES, type StudioArtworkSettings } from '../engine/StudioArtwork';
import './StudioArtworkControls.css';

export { DEFAULT_ARTWORK_SETTINGS, type StudioArtworkSettings } from '../engine/StudioArtwork';

const frames: Record<StudioArtworkSettings['frame'], string> = { landscape: 'Landscape · 3:2', portrait: 'Portrait · 2:3', square: 'Square · 1:1', round: 'Round' };
const title = (text: string) => text[0].toUpperCase() + text.slice(1);

export function StudioArtworkControls({ settings, onChange }: { settings: StudioArtworkSettings; onChange: (value: StudioArtworkSettings) => void }) {
  const update = (key: 'frame' | 'palette' | 'material' | 'layout') => (event: ChangeEvent<HTMLSelectElement>) => onChange({ ...settings, [key]: event.target.value });
  return <div className="hg-art-settings" role="group" aria-label="Artwork appearance">
    <label>Frame<select value={settings.frame} onChange={update('frame')}>{Object.entries(frames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label>Palette<select value={settings.palette} onChange={update('palette')}>{Object.keys(ARTWORK_PALETTES).map((key) => <option key={key} value={key}>{title(key)}</option>)}</select></label>
    <label>Material<select value={settings.material} onChange={update('material')}>{Object.keys(ARTWORK_MATERIALS).map((key) => <option key={key} value={key}>{title(key)}</option>)}</select></label>
    <label>Layout<select value={settings.layout ?? 'continuous'} onChange={update('layout')}><option value="continuous">Continuous</option><option value="phrases">Phrase guides</option></select></label>
  </div>;
}
