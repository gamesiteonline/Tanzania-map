/**
 * Runtime-generated facade texture for signature towers (`fill-extrusion-pattern`).
 *
 * MapLibre samples extrusion patterns with wall UVs of
 * (edge_distance, elevation * height_factor), so a plain grid image tiles
 * correctly across floors and bays of a facade.
 *
 * The look follows the real PSPF Commercial Towers in Dar es Salaam:
 * deep teal curtain-wall glass, dark floor bands, slim mullions and a
 * cream vertical feature strip (the towers' signature accent).
 */

const SIZE = 64;
const CELL = 16; // 4 window bays/floors per tile edge

function shade(hex: string, factor: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) =>
    Math.max(0, Math.min(255, Math.round(v * factor))),
  );
  return `rgb(${ch[0]},${ch[1]},${ch[2]})`;
}

/** A 64×64 ImageData with a glass-tower window grid. */
export function makeFacadeImage(): ImageData {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const g = canvas.getContext('2d')!;

  // Base: deep teal glass.
  g.fillStyle = '#2f5f6a';
  g.fillRect(0, 0, SIZE, SIZE);

  // Window panes — subtle per-pane brightness variation reads as reflections.
  for (let row = 0; row < SIZE / CELL; row++) {
    for (let col = 0; col < SIZE / CELL; col++) {
      const variant = (row * 7 + col * 3) % 4;
      g.fillStyle = shade('#47919f', 0.82 + variant * 0.09);
      g.fillRect(col * CELL + 3, row * CELL + 3, CELL - 5, CELL - 5);
    }
  }

  // Floor bands (horizontal, slightly heavier — slabs read from a distance).
  g.fillStyle = '#1c3a42';
  for (let y = 0; y < SIZE; y += CELL) g.fillRect(0, y + CELL - 3, SIZE, 3);

  // Vertical mullions.
  g.fillStyle = '#26505a';
  for (let x = 0; x < SIZE; x += CELL) g.fillRect(x + CELL - 2, 0, 2, SIZE);

  // Cream feature strip — the PSPF towers' signature accent.
  g.fillStyle = '#d8cdac';
  g.fillRect(0, 0, 3, SIZE);

  return g.getImageData(0, 0, SIZE, SIZE);
}

export const FACADE_IMAGE_ID = 'tower-facade';
