import { describe, expect, it } from '@gjsify/unit'

import {
  beyondBorder,
  borderInto,
  borderOutOf,
  PinchToBorder,
  restInside,
  stepToBorder,
  WheelToBorder,
  type BorderStep,
} from './zoom-border.ts'

const RANGE = { min: 0.1, max: 8 }
const DESK = { width: 1280, height: 750 }
const PHONE = { width: 360, height: 640 }
const map = (columns: number, rows: number) => ({ width: columns * 16, height: rows * 16 })

/** Notches one after the other, `gap` ms apart; what each came to. */
function turn(
  wheel: WheelToBorder,
  from: number,
  border: number | null,
  notches: readonly number[],
  gap: number,
  at = 0,
) {
  let zoom = from
  const steps: BorderStep[] = []
  notches.forEach((notch, index) => {
    const step = wheel.turned(zoom, notch, border, at + index * gap)
    zoom = step.zoom
    steps.push(step)
  })
  return { zoom, came: steps.map(({ at }) => at ?? '-').join(' ') }
}

export default async () => {
  await describe('where the borders lie', async () => {
    await it('a map is entered where it fills the page, from 200 % to 400 %', async () => {
      expect(borderInto(map(30, 20), DESK)).toBe(3)
      expect(borderInto(map(30, 20), PHONE)).toBe(2)
      expect(borderInto(map(8, 6), DESK)).toBe(4)
      expect(borderInto(map(200, 200), DESK)).toBe(2)
    })

    await it('and left where all of it is seen, at 200 % or below', async () => {
      expect(borderOutOf(map(30, 20), DESK)).toBe(2)
      expect(borderOutOf(map(30, 20), PHONE)).toBe(0.75)
      expect(borderOutOf(map(8, 6), DESK)).toBe(2)
      expect(borderOutOf(map(40, 30), DESK)).toBe(1)
    })

    await it('never at the zoom it was entered at', async () => {
      // This one fills the page and is seen as a whole, both at 200 %.
      const page = { width: 640, height: 480 }
      expect(borderInto(map(20, 15), page)).toBe(2)
      expect(borderOutOf(map(20, 15), page)).toBe(1)
      for (let columns = 5; columns < 120; columns += 5)
        for (let rows = 5; rows < 120; rows += 5)
          for (const seen of [DESK, PHONE])
            expect(borderOutOf(map(columns, rows), seen) < borderInto(map(columns, rows), seen)).toBe(true)
    })

    await it('answers for a map or a page without a size', async () => {
      for (const [a, b] of [
        [map(0, 0), DESK],
        [map(30, 20), { width: 0, height: 0 }],
      ]) {
        expect(borderInto(a, b) >= 2 && borderInto(a, b) <= 4).toBe(true)
        expect(borderOutOf(a, b) > 0 && borderOutOf(a, b) <= 1).toBe(true)
      }
    })

    await it('a pinch goes on to the next zoom that can stay', async () => {
      expect([2, 3, 4].map((border) => beyondBorder(border, 1)).join(' ')).toBe('3 4 5')
      expect(beyondBorder(2, -1)).toBe(1)
      expect(beyondBorder(0.75, -1)).toBe(0.6)
    })
  })

  await describe('the wheel at a border', async () => {
    await it('stops there for as long as the turn goes on', async () => {
      const { zoom, came } = turn(new WheelToBorder(RANGE, 1), 1, 3, [1, 1, 1, 1, 1, 1], 60)
      expect(zoom).toBe(3)
      expect(came).toBe('- reached - - - -')
    })

    await it('and goes over it with the next turn, once', async () => {
      const wheel = new WheelToBorder(RANGE, 1)
      turn(wheel, 1, 3, [1, 1, 1], 60)
      expect(turn(wheel, 3, 3, [1, 1, 1], 60, 500).came).toBe('through - -')
    })

    await it('a touchpad has to go as far as a notch', async () => {
      const wheel = new WheelToBorder(RANGE, 1)
      expect(turn(wheel, 3, 3, [0.4, 0.4, 0.4], 16).came).toBe('- - through')
      // What was left of an earlier touch does not count.
      expect(turn(new WheelToBorder(RANGE, 1), 3, 3, [0.4, 0.4, 0.4], 400).came).toBe('- - -')
    })

    await it('turned back it moves at once', async () => {
      const wheel = new WheelToBorder(RANGE, 1)
      expect(turn(wheel, 2, 3, [1, 1, -1], 60).zoom).toBe(2)
    })

    await it('stops at the zoom at which a map is left, too, though that is no step', async () => {
      const wheel = new WheelToBorder(RANGE, -1)
      const down = turn(wheel, 1, 0.75, [-1, -1, -1, -1, -1], 60)
      expect(down.zoom).toBe(0.75)
      expect(down.came).toBe('- - - reached -')
      expect(turn(wheel, 0.75, 0.75, [-1], 60, 900).came).toBe('through')
    })

    await it('ends nowhere without a border', async () => {
      expect(turn(new WheelToBorder(RANGE, 1), 1, null, [1, 1, 1, 1, 1], 60).zoom).toBe(6)
    })

    await it('the rest of the turn that led to a page does nothing there', async () => {
      const wheel = new WheelToBorder(RANGE, -1)
      wheel.swallow(1)
      wheel.arrived(1000)
      wheel.arrived(1000)
      expect(turn(wheel, 3, 1, [1, 1, 1], 60, 1060).zoom).toBe(3)
      expect(turn(wheel, 3, 1, [1], 60, 1600).zoom).toBe(4)
      wheel.swallow(1)
      wheel.arrived(2000)
      wheel.arrived(2000)
      expect(turn(wheel, 3, 1, [-1], 60, 2060).zoom).toBe(2)
    })

    await it('that turn does nothing for as long as the page takes to come up', async () => {
      const wheel = new WheelToBorder(RANGE, -1)
      turn(wheel, 3, 1, [-1], 0, 1000)
      wheel.swallow(1)
      expect(turn(wheel, 3, 1, [1, 1], 900, 1900).zoom).toBe(3)
      expect(wheel.arrived(2500)).toBe(true)
      expect(turn(wheel, 3, 1, [1], 0, 2900).zoom).toBe(3)
      expect(wheel.arrived(3000)).toBe(false)
      expect(turn(wheel, 3, 1, [1], 0, 3100).zoom).toBe(3)
      // Each later frame says it again, which begins nothing.
      wheel.arrived(3300)
      expect(turn(wheel, 3, 1, [1], 0, 3400).zoom).toBe(4)
    })

    await it('a clock that begins anew does not stop it for ever', async () => {
      const wheel = new WheelToBorder(RANGE, 1)
      turn(wheel, 2, 3, [1], 0, 90_000)
      expect(turn(wheel, 3, 3, [1], 0, 5).came).toBe('through')
    })
  })

  await describe('a pinch at a border', async () => {
    await it('pulls against it, and is over it a quarter further', async () => {
      const pinch = new PinchToBorder(2, 3, 1)
      expect(pinch.to(2.9, 3).zoom).toBe(2.9)
      const pulled = pinch.to(3.3, 3)
      expect(pulled.at).toBe('reached')
      expect(pulled.zoom > 3 && pulled.zoom < 3.3).toBe(true)
      expect(pinch.to(3.7, 3).at).toBe('reached')
      expect(pinch.to(3.75, 3).at).toBe('through')
    })

    await it('the same on the way out', async () => {
      const pinch = new PinchToBorder(2, 1, -1)
      expect(pinch.to(1.2, 1).at).toBe(null)
      const pulled = pinch.to(0.9, 1)
      expect(pulled.at).toBe('reached')
      expect(pulled.zoom < 1 && pulled.zoom > 0.9).toBe(true)
      expect(pinch.to(0.8, 1).at).toBe('through')
    })

    await it('begins where one is, also beyond the border of another map', async () => {
      const pinch = new PinchToBorder(4, 2, 1)
      expect(pinch.to(4, 2).zoom).toBe(4)
      expect(pinch.to(4.5, 2).at).toBe('reached')
      expect(pinch.to(5, 2).at).toBe('through')
    })
  })

  await describe('a map let go by two fingers', async () => {
    await it('rests on whole px, or with all of it in sight', async () => {
      expect([0.7, 0.76, 0.98, 1.3, 2.6].map((zoom) => restInside(zoom, 0.75, RANGE)).join(' ')).toBe('0.75 0.75 1 1 3')
      expect(restInside(0.45, null, RANGE)).toBe(0.5)
    })
  })

  await describe('a key or a button at a border', async () => {
    const step = (zoom: number, held: boolean, border: number | null = 3) =>
      stepToBorder(zoom, { steps: 1, held }, RANGE, border, 1)

    await it('goes by the steps of the wheel and stops there', async () => {
      expect(step(0.9, false).zoom).toBe(1)
      expect(step(1, false).zoom).toBe(2)
      expect(step(2, false).at).toBe('reached')
      expect(step(3, false).at).toBe('through')
      expect(step(3, false, null).zoom).toBe(4)
    })

    await it('a key that is held stays at it', async () => {
      expect(step(3, true).at).toBe(null)
      expect(step(3, true).zoom).toBe(3)
    })
  })
}
