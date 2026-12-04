import type { SheetPreset } from '../types/chimera';

function originalCover(hue: number, spread: number): string {
  const rings = Array.from({ length: 13 }, (_, index) => {
    const phase = index * 13;
    return `<ellipse cx="320" cy="235" rx="${120 + phase}" ry="${48 + phase / 2}" transform="rotate(${(index - 6) * spread} 320 235)" fill="none" stroke="hsl(${hue + index * 2}, 76%, ${64 + index}%)" stroke-opacity="${0.22 + index / 90}" stroke-width="2"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 470"><rect width="640" height="470" fill="#100c17"/>${rings}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const PRESET_ARTWORK_URLS: Record<SheetPreset['artworkKey'], string> = {
  birthday: originalCover(28, 10),
  classical: originalCover(226, 9),
  spooky: originalCover(330, 17),
  spiral: originalCover(164, 14),
};
