/**
 * How large a sprite asks to be in a widget. Pixel art asks for its own
 * pixels. A drawing somebody made on a phone is wider than the phone, and a
 * page around it that has to give it that room has no place left for its
 * buttons. So a large cell asks for a small one; every widget that shows a
 * sprite goes through here.
 */

/** The longest edge a sprite asks for. No cell of pixel art is larger. */
const MAX_NATURAL_PX = 64
/** A pole or a snake asks for this much of its longer edge: a widget as wide as a card would make it ten times as tall. */
const MIN_SHAPE = 0.5

/** Whether the cell is too large to ask for its own pixels. */
export function isLargeCell(width: number, height: number): boolean {
  return Math.max(width, height) > MAX_NATURAL_PX
}

/** The size a sprite of `width` × `height` px asks for. */
export function naturalSize(width: number, height: number): { width: number; height: number } {
  if (!isLargeCell(width, height)) return { width, height }
  const scale = MAX_NATURAL_PX / Math.max(width, height)
  const edge = (length: number) => Math.round(Math.max(MIN_SHAPE * MAX_NATURAL_PX, length * scale))
  return { width: edge(width), height: edge(height) }
}
