import { Buttons } from 'excalibur'
import { STICK_MAX_TRAVEL_PX, stickVector } from '../services/virtual-stick.ts'
import { type InputIntent, unitVector } from './player-input.ts'

/** What the platform tells of a gamepad (`navigator.getGamepads()`), narrowed to what a run reads. */
export interface GamepadLike {
  readonly connected: boolean
  /** `standard` = every button and axis is where {@link Buttons} says. */
  readonly mapping: string
  readonly buttons: readonly { readonly pressed: boolean }[]
  readonly axes: readonly number[]
}

/** The left stick among the buttons, held while it leans. No button has this number: a pad with a touchpad has more than the usual 17. */
export const LEFT_STICK = -1

/** All pads together, as if they were one. */
export interface GamepadState {
  /** Every button that is down, and {@link LEFT_STICK}. */
  readonly held: ReadonlySet<number>
  /** Where the stick leans. */
  readonly moveX: number
  readonly moveY: number
}

/** What the pads want: the {@link InputIntent}, and what only a menu and the pause hear. */
export interface GamepadIntent extends InputIntent {
  readonly cancelHeld: boolean
  readonly pauseHeld: boolean
}

/**
 * Read every pad there is, whichever place it has. One whose buttons are in
 * unknown places is left out, or its trigger might be what walks. Of two sticks
 * the first that leans counts, so two of them make nobody faster.
 */
export function readGamepads(pads: Iterable<GamepadLike | null>): GamepadState {
  const held = new Set<number>()
  let stick = { moveX: 0, moveY: 0 }
  for (const pad of pads) {
    if (!pad?.connected || pad.mapping !== 'standard') continue
    pad.buttons.forEach(({ pressed }, button) => {
      if (pressed) held.add(button)
    })
    if (held.has(LEFT_STICK)) continue
    stick = leaning(pad)
    if (stick.moveX || stick.moveY) held.add(LEFT_STICK)
  }
  return { held, ...stick }
}

/** The same eight ways, dead zone and speed as the stick on the screen. */
function leaning({ axes: [x = 0, y = 0] }: GamepadLike): { moveX: number; moveY: number } {
  return stickVector({ x: x * STICK_MAX_TRAVEL_PX, y: y * STICK_MAX_TRAVEL_PX })
}

/**
 * What `state` means, without the buttons in `muted`. The lower of the four
 * buttons (A, cross) acts, the right one (B, circle) goes back, and the left one
 * (X, square) hits. A menu listens only to the first two, so taking a row never strikes.
 */
export function gamepadIntent(state: GamepadState, muted?: ReadonlySet<number>): GamepadIntent {
  const isHeld = (button: number) => state.held.has(button) && !muted?.has(button)
  const axis = (back: Buttons, forth: Buttons) => Number(isHeld(forth)) - Number(isHeld(back))
  const cross = unitVector(axis(Buttons.DpadLeft, Buttons.DpadRight), axis(Buttons.DpadUp, Buttons.DpadDown))
  const { moveX, moveY } = isHeld(LEFT_STICK) ? state : { moveX: cross.dx, moveY: cross.dy }
  return {
    moveX,
    moveY,
    actionHeld: isHeld(Buttons.Face1),
    attackHeld: isHeld(Buttons.Face3),
    cancelHeld: isHeld(Buttons.Face2),
    pauseHeld: isHeld(Buttons.Start),
  }
}
