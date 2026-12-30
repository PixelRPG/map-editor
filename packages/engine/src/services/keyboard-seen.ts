import { type Engine as ExcaliburEngine, PointerType } from 'excalibur'
import { isShared, type Seat } from '../utils/seats.ts'
import { hasTouch, noteKeys, noteMouse, noteTouch, touchInUse } from './scene-touch.ts'
import { keyboardParts, seatsOf } from './seats.ts'

/** What somebody holds in their hands to play. */
export type PlayingHand = 'keys' | 'mouse' | 'pad' | 'finger'

/** What was used last. A name that does not fit the hand is worse than one that changes with it. */
const devices = new WeakMap<ExcaliburEngine, PlayingHand>()

/** Where a key or a mouse was seen. */
const keyboards = new WeakSet<ExcaliburEngine>()

/** Whether there is a keyboard, as far as anybody can tell. A device without a touch screen has nothing else to play with. */
export function hasKeyboard(engine: ExcaliburEngine): boolean {
  return keyboards.has(engine) || !hasTouch(engine)
}

const HAND_OF: Readonly<Record<Seat['source']['kind'], PlayingHand>> = {
  keyboard: 'keys',
  gamepad: 'pad',
  touch: 'finger',
  // Nobody asks: they are at another device.
  line: 'keys',
}

/** What somebody holds who plays with `source`. */
export function handOf(source: Seat['source']): PlayingHand {
  return HAND_OF[source.kind]
}

/** The players sat down anew: the words are for the first one, whatever another one used last. */
export function noteSeats(engine: ExcaliburEngine): void {
  const seats = seatsOf(engine)
  if (isShared(seats)) devices.set(engine, handOf(seats[0].source))
}

/** A key was pressed. Where several play and the first has no keys, it says nothing about that one. */
export function noteKeyboard(engine: ExcaliburEngine): void {
  keyboards.add(engine)
  const seats = seatsOf(engine)
  if (isShared(seats) && seats[0].source.kind !== 'keyboard') return
  devices.set(engine, 'keys')
  noteKeys(engine)
}

/** A finger is on the screen, also beside the canvas. */
export function noteFinger(engine: ExcaliburEngine): void {
  devices.set(engine, 'finger')
  noteTouch(engine)
}

/** Something was clicked, also beside the canvas. */
export function noteClick(engine: ExcaliburEngine): void {
  keyboards.add(engine)
  devices.set(engine, 'mouse')
  noteMouse(engine)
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

/** Whether the game lists its keys: whoever has a mouse has a keyboard beside it, and of several one with keys is enough. */
export function keysAreNamed(engine: ExcaliburEngine): boolean {
  if (isShared(seatsOf(engine))) return keyboardParts(engine).length > 0
  const hand = playingHand(engine)
  return hand === 'keys' || hand === 'mouse'
}

/** Notice the keys pressed for `engine`, and the fingers and clicks on its canvas. */
export function watchHands(engine: ExcaliburEngine): void {
  engine.input.keyboard?.on('press', () => noteKeyboard(engine))
  engine.input.pointers.on('down', ({ pointerType }) => {
    if (pointerType === PointerType.Touch) devices.set(engine, 'finger')
    else if (pointerType === PointerType.Mouse) {
      devices.set(engine, 'mouse')
      keyboards.add(engine)
    }
  })
}
