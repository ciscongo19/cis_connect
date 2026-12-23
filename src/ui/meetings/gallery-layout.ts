export const TILE_GAP = 8;
export const TILE_RATIO = 16 / 9;

/** Mosaïque : le nombre de colonnes qui donne les plus grandes vignettes 16:9 dans la place disponible. */
export function bestTileWidth(count: number, width: number, height: number, gap = TILE_GAP): number {
  let best = 0;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const maxWidth = (width - gap * (cols - 1)) / cols;
    const maxHeight = (height - gap * (rows - 1)) / rows;
    best = Math.max(best, Math.min(maxWidth, maxHeight * TILE_RATIO));
  }
  return Math.floor(best);
}
