import { Buttons, Keys } from 'excalibur'

import type { GamepadLike } from '../utils/gamepad.ts'
import { type KeyboardPart, KEYS_OF_PART, type SeatSource } from '../utils/seats.ts'

/** What one can press, by what it is for. */
export type StageKey = 'use' | 'hit' | 'up' | 'down' | 'left' | 'right' | 'menu' | 'leave'

/** The whole keyboard is for whoever plays alone, and what it says on the screen names these. */
const WHOLE: Readonly<Record<StageKey, Keys>> = {
  use: Keys.Space,
  hit: Keys.X,
  up: Keys.Up,
  down: Keys.Down,
  left: Keys.Left,
  right: Keys.Right,
  menu: Keys.P,
  leave: Keys.Escape,
}
export const STAGE_KEYS = Object.keys(WHOLE) as readonly StageKey[]

const BUTTONS: Readonly<Record<StageKey, Buttons>> = {
  use: Buttons.Face1,
  hit: Buttons.Face3,
  up: Buttons.DpadUp,
  down: Buttons.DpadDown,
  left: Buttons.DpadLeft,
  right: Buttons.DpadRight,
  menu: Buttons.Start,
  leave: Buttons.Face2,
}
/** As many as a standard gamepad has. */
const BUTTON_COUNT = 17

/** The key for `key` on that part of the keyboard. */
export function keyOn(part: KeyboardPart, key: StageKey): Keys {
  if (part === 'whole' || key === 'menu' || key === 'leave') return WHOLE[key]
  const { action, attack, ...ways } = KEYS_OF_PART[part]
  const [first] = key === 'use' ? action : key === 'hit' ? attack : ways[key]
  return first
}

/** The gamepads of a stage. They are made up, so what lies on the desk of whoever runs it plays nobody. */
export class StagePads {
  private pads: readonly Set<Buttons>[] = []

  /** One for each seat that has a gamepad, and nothing is pressed on it. */
  layOut(sources: readonly SeatSource[]): void {
    this.pads = sources.filter(({ kind }) => kind === 'gamepad').map(() => new Set())
  }

  hold(place: number, key: StageKey, isDown: boolean): void {
    const pad = this.pads[place]
    if (isDown) pad?.add(BUTTONS[key])
    else pad?.delete(BUTTONS[key])
  }

  /** As the platform would tell of them. */
  now(): GamepadLike[] {
    return this.pads.map((held) => ({
      connected: true,
      mapping: 'standard',
      buttons: Array.from({ length: BUTTON_COUNT }, (_, button) => ({ pressed: held.has(button) })),
      axes: [0, 0, 0, 0],
    }))
  }
}
