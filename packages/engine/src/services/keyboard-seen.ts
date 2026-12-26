import { type Engine as ExcaliburEngine, PointerType } from 'excalibur'
import { touchInUse } from './scene-touch.ts'

/** What somebody holds in their hands to play. */
export type PlayingHand = 'keys' | 'pad' | 'finger'

/** What was used last. A name that does not fit the hand is worse than one that changes with it. */
const devices = new WeakMap<ExcaliburEngine, PlayingHand>()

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

/** Notice the keys pressed for `engine`, and the fingers on its canvas. */
export function watchHands(engine: ExcaliburEngine): void {
  engine.input.keyboard?.on('press', () => noteKeyboard(engine))
  engine.input.pointers.on('down', ({ pointerType }) => {
    if (pointerType === PointerType.Touch) devices.set(engine, 'finger')
  })
}
