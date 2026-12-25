import type { GamepadLike } from '../utils/gamepad.ts'

/** Buttons of a standard gamepad. */
const BUTTONS = 17

/** A gamepad as the platform tells of it, with these buttons down and the left stick there. */
export function standInPad(
  held: Iterable<number> = [],
  stick: readonly [x: number, y: number] = [0, 0],
  rest: Partial<GamepadLike> = {},
): GamepadLike {
  const down = new Set(held)
  return {
    connected: true,
    mapping: 'standard',
    buttons: Array.from({ length: BUTTONS }, (_, button) => ({ pressed: down.has(button) })),
    axes: [...stick, 0, 0],
    ...rest,
  }
}
