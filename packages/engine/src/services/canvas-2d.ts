/**
 * The 2D context of a canvas that is drawn once and uploaded as a texture:
 * map chunks, windows, text. It stays in ordinary memory, because a browser
 * that loses its graphics process empties every canvas it kept there, and
 * the picture could not be uploaded again.
 */
export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  return canvas.getContext('2d', { willReadFrequently: true })
}
