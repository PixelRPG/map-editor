import type { Engine as ExcaliburEngine } from 'excalibur'
import { touchInUse } from './scene-touch.ts'

/** What somebody holds in their hands to play. */
export type PlayingHand = 'keys' | 'pad' | 'finger'

/**
 * Whether a key or a gamepad was used last. Neither is taken back for a finger:
 * words that come and go with the hands are worse. Between the two it changes,
 * because the name of a key is wrong for a pad.
 */
const devices = new WeakMap<ExcaliburEngine, 'keys' | 'pad'>()

export function noteKeyboard(engine: ExcaliburEngine): void {
  devices.set(engine, 'keys')
}

/** A button of a gamepad is down, or its stick leans. */
export function noteGamepad(engine: ExcaliburEngine): void {
  devices.set(engine, 'pad')
}

/** Whether somebody plays with the keys, so there is a keyboard for certain. */
export function keyboardInUse(engine: ExcaliburEngine): boolean {
  return devices.get(engine) === 'keys'
}

/**
 * Whom the words of the game are for. Somebody who has used nothing yet and
 * has not touched the screen has the keys, for there is nothing else to play
 * with. A phone is told by its first finger and hears of no key.
 */
export function playingHand(engine: ExcaliburEngine): PlayingHand {
  return devices.get(engine) ?? (touchInUse(engine) ? 'finger' : 'keys')
}

/** Whether the game names its keys. */
export function keysAreNamed(engine: ExcaliburEngine): boolean {
  return playingHand(engine) === 'keys'
}

/** Notice the keys pressed for `engine`. */
export function watchKeyboard(engine: ExcaliburEngine): void {
  engine.input.keyboard?.on('press', () => noteKeyboard(engine))
}
