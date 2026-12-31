import { type PointerEvent, PointerType } from 'excalibur'

/**
 * So far a finger may move and still mean what it came down on, in logical
 * pixels of the surface, not in those of the game or of a sharp screen. Half
 * of the lowest row of a menu (48): less than that is a finger that trembles
 * or rolls as it lifts, more is on its way to somewhere else.
 */
export const FINGER_STRAYS_PX = 24

interface Point {
  readonly x: number
  readonly y: number
}

/** Whether what came down at `from` is a finger that has gone too far for a press. A mouse does not tremble. */
export function fingerStrays({ pointerType, screenPos }: PointerEvent, from: Point): boolean {
  return pointerType === PointerType.Touch && Math.hypot(screenPos.x - from.x, screenPos.y - from.y) > FINGER_STRAYS_PX
}
