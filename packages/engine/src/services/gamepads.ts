import { type GamepadLike, type GamepadNow, readGamepad } from '../utils/gamepad.ts'

type GamepadSource = () => Iterable<GamepadLike | null>

/** A page inside another one may be forbidden to ask, and would hear so every frame. */
let refused = false

function platformGamepads(): Iterable<GamepadLike | null> {
  if (refused || typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return []
  try {
    return navigator.getGamepads()
  } catch {
    refused = true
    return []
  }
}

const sources = new WeakMap<object, GamepadSource>()

/** From now on the pads play on `engine`: those of the platform, or stand-ins for them. */
export function watchGamepads(engine: object, source: GamepadSource = platformGamepads): void {
  sources.set(engine, source)
}

/**
 * The pads as they are now, each at its place. Not through Excalibur's `input.gamepads`: it hears
 * nothing of a pad while place 0 is empty, and keeps the buttons of one that was
 * pulled out. The platform tells no more than what is down: not when a button
 * went down, nor of one that is up again.
 */
export function gamepadsNow(engine: object): readonly (GamepadNow | null)[] {
  return Array.from(sources.get(engine)?.() ?? [], readGamepad)
}
