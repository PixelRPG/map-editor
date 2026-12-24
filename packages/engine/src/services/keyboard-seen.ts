import type { Engine as ExcaliburEngine } from 'excalibur'
import { touchInUse } from './scene-touch.ts'

/** Engines a key was pressed for. Never taken back, like a finger: words that come and go with the hands are worse. */
const typed = new WeakSet<ExcaliburEngine>()

export function noteKeyboard(engine: ExcaliburEngine): void {
  typed.add(engine)
}

/** Whether somebody has pressed a key, so there is a keyboard for certain. */
export function keyboardInUse(engine: ExcaliburEngine): boolean {
  return typed.has(engine)
}

/**
 * Whether the game names its keys: to somebody who has used one, and to
 * somebody who has not touched the screen, who then has nothing else to play
 * with. A phone is told by its first finger and hears of no key.
 */
export function keysAreNamed(engine: ExcaliburEngine): boolean {
  return typed.has(engine) || !touchInUse(engine)
}

/** Notice the first key pressed for `engine`. */
export function watchKeyboard(engine: ExcaliburEngine): void {
  engine.input.keyboard?.on('press', () => noteKeyboard(engine))
}
