/** What all gamepads together say: the stick, the d-pad, the buttons, and which pads count. */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons } from 'excalibur'
import { gamepadsNow, watchGamepads } from '../services/gamepads.ts'
import { standInPad } from './gamepad.fixture.ts'
import { asOneGamepad, type GamepadLike, gamepadIntent, LEFT_STICK, readGamepad, withoutButtons } from './gamepad.ts'

const SLANT = 1 / Math.SQRT2
const readGamepads = (pads: (GamepadLike | null)[]) => asOneGamepad(pads.map(readGamepad))
const allNow = (engine: object) => asOneGamepad(gamepadsNow(engine))
const intentOf = (...pads: (GamepadLike | null)[]) => gamepadIntent(readGamepads(pads))
const wayOf = (...pads: (GamepadLike | null)[]) => {
  const { moveX, moveY } = intentOf(...pads)
  return [moveX, moveY]
}

export default async () => {
  await describe('the way a gamepad points', async () => {
    await it('is none while the stick rests, or nearly', async () => {
      for (const stick of [
        [0, 0],
        [0.2, 0],
        [-0.17, 0.17],
      ] as const) {
        expect(wayOf(standInPad([], stick))).toStrictEqual([0, 0])
        expect(readGamepads([standInPad([], stick)]).held.size).toBe(0)
      }
    })

    await it('is one of eight, at full speed from the dead zone on, like the stick on the screen', async () => {
      expect(wayOf(standInPad([], [0.3, 0]))).toStrictEqual([1, 0])
      expect(wayOf(standInPad([], [0.2, -0.95]))).toStrictEqual([0, -1])
      expect(wayOf(standInPad([], [-0.5, 0.6]))).toStrictEqual([-SLANT, SLANT])
      // The corner some sticks reach.
      expect(wayOf(standInPad([], [1, 1]))).toStrictEqual([SLANT, SLANT])
    })

    await it('is that of the d-pad too, slants included, and the stick goes first', async () => {
      const slant = [Buttons.DpadLeft, Buttons.DpadUp]
      expect(wayOf(standInPad([Buttons.DpadDown]))).toStrictEqual([0, 1])
      expect(wayOf(standInPad(slant))).toStrictEqual([-SLANT, -SLANT])
      expect(wayOf(standInPad([Buttons.DpadLeft, Buttons.DpadRight]))).toStrictEqual([0, 0])
      expect(wayOf(standInPad(slant, [1, 0]))).toStrictEqual([1, 0])
    })
  })

  await describe('the buttons of a gamepad', async () => {
    await it('act, hit, go back and pause, one each', async () => {
      const said = (button: Buttons) => {
        const { actionHeld, attackHeld, cancelHeld, pauseHeld } = intentOf(standInPad([button]))
        return Object.entries({ actionHeld, attackHeld, cancelHeld, pauseHeld })
          .filter(([, held]) => held)
          .map(([name]) => name)
          .join()
      }
      expect([Buttons.Face1, Buttons.Face3, Buttons.Face2, Buttons.Start, Buttons.Face4].map(said)).toStrictEqual([
        'actionHeld',
        'attackHeld',
        'cancelHeld',
        'pauseHeld',
        '',
      ])
    })

    await it('say nothing while they are muted, and nor does the stick', async () => {
      const state = readGamepads([standInPad([Buttons.Face3, Buttons.DpadUp], [1, 0])])
      const intent = gamepadIntent(withoutButtons(state, new Set([Buttons.Face3, LEFT_STICK])))
      expect([intent.attackHeld, intent.moveX, intent.moveY]).toStrictEqual([false, 0, -1])
    })
  })

  await describe('which gamepads count', async () => {
    await it('all of them, whatever their place', async () => {
      const second = standInPad([Buttons.Face1], [0, 1])
      expect(wayOf(null, second)).toStrictEqual([0, 1])
      const both = intentOf(standInPad([Buttons.Face3]), null, second)
      expect([both.attackHeld, both.actionHeld, both.moveY]).toStrictEqual([true, true, 1])
    })

    await it('one with a touchpad, whose button 17 stops nobody', async () => {
      const buttons = (held: Buttons[]) => [...standInPad(held).buttons, { pressed: true }]
      expect(wayOf(standInPad([], [0, 1], { buttons: buttons([]) }))).toStrictEqual([0, 1])
      expect(wayOf(standInPad([], [0, 0], { buttons: buttons([Buttons.DpadLeft]) }))).toStrictEqual([-1, 0])
      expect(wayOf(standInPad([], [0, 0], { buttons: buttons([]) }))).toStrictEqual([0, 0])
    })

    await it('two that lean make nobody faster or stand still', async () => {
      expect(wayOf(standInPad([], [1, 0]), standInPad([], [1, 0]))).toStrictEqual([1, 0])
      expect(wayOf(standInPad([], [1, 0]), standInPad([], [-1, 0]))).toStrictEqual([1, 0])
    })

    await it('none that is gone, or whose buttons are in unknown places', async () => {
      for (const rest of [{ connected: false }, { mapping: '' }]) {
        expect(readGamepads([standInPad([Buttons.Face1], [1, 1], rest)]).held.size).toBe(0)
      }
    })

    await it('those that are there now', async () => {
      const engine = {}
      expect(allNow(engine).held.size).toBe(0)
      let pads: (GamepadLike | null)[] = [null, standInPad([], [1, 0])]
      watchGamepads(engine, () => pads)
      expect(allNow(engine).moveX).toBe(1)
      pads = [null, null]
      expect([allNow(engine).moveX, allNow(engine).held.size]).toStrictEqual([0, 0])
    })

    await it('those of the platform, and none where a page may not ask', async () => {
      const before = Object.getOwnPropertyDescriptor(navigator, 'getGamepads')
      const platform = (getGamepads: () => unknown) =>
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, writable: true, value: getGamepads })
      const engine = {}
      watchGamepads(engine)
      try {
        platform(() => [null, standInPad([Buttons.Face1])])
        expect(allNow(engine).held.has(Buttons.Face1)).toBe(true)
        let asked = 0
        platform(() => {
          asked++
          throw new Error('SecurityError')
        })
        expect([allNow(engine).held.size, allNow(engine).held.size, asked]).toStrictEqual([0, 0, 1])
      } finally {
        if (before) Object.defineProperty(navigator, 'getGamepads', before)
        else delete (navigator as { getGamepads?: unknown }).getGamepads
      }
    })
  })
}
