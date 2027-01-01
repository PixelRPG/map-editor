/** The view that goes along with a house or a thing held near its edge, by mouse, finger and keys. */

import { describe, expect, it } from '@gjsify/unit'
import type { Vector } from 'excalibur'

import { setCoveredAreas } from '../services/covered-areas.ts'
import { frame, HOME, house, openHamlet, tap } from './hamlet.fixture.ts'
import { DOM_AVAILABLE, type Hand } from './map-by-hand.fixture.ts'

const WIDTH = 160
const HEIGHT = 128

/** The hamlet of 14 by 10 tiles in a window that shows 10 by 8 of them, from the top left. Hands point at tiles of the window. */
async function openSmallWindow() {
  const t = await openHamlet()
  const { scene } = t
  const camera = scene.camera as unknown as { x: number; y: number; zoom: number; updateTransform(): void }
  // As in Excalibur: where a point of the screen is on the map is known from the last frame, until the camera is told.
  let known = { x: 0, y: 0 }
  const updateTransform = () => {
    known = { x: camera.x, y: camera.y }
  }
  Object.assign(camera, { x: WIDTH / 2, y: HEIGHT / 2, updateTransform })
  updateTransform()
  Object.assign(scene.engine.screen, {
    resolution: { width: WIDTH, height: HEIGHT },
    screenToWorldCoordinates: ({ x, y }: Vector) => ({
      x: known.x + (x - WIDTH / 2) / camera.zoom,
      y: known.y + (y - HEIGHT / 2) / camera.zoom,
    }),
  })
  return {
    ...t,
    /** Which point of the map is at the top left of the window. */
    view: () => [Math.round(camera.x - WIDTH / 2), Math.round(camera.y - HEIGHT / 2)],
    camera,
  }
}
type Small = Awaited<ReturnType<typeof openSmallWindow>>

const frames = (t: Small, count: number, ms = 16) => {
  for (let i = 0; i < count; i += 1) t.editing.onUpdate(ms)
}

/** The house is marked and taken by its left wall, and dragged to the right edge. */
async function heldAtTheEdge(hand: Hand = 'mouse') {
  const t = await openSmallWindow()
  tap(t, 1, 3, hand)
  t.press(hand, 1, 3)
  t.move(hand, 5, 3)
  t.move(hand, 9, 3)
  return { t, go: (count: number, ms?: number) => frames(t, count, ms) }
}

export default async () => {
  // The frame is drawn on a canvas.
  if (!DOM_AVAILABLE) return
  await describe('a house held at the edge of the view', async () => {
    for (const hand of ['mouse', 'finger'] as const) {
      await it(`is carried on under a ${hand} that lies still, to the edge of the map, in one step`, async () => {
        const { t, go } = await heldAtTheEdge(hand)
        expect(frame(t)).toBe('9,1')
        go(300)
        expect(t.view()).toStrictEqual([(14 - 10) * 16, 0])
        expect(frame(t)).toBe('11,1')
        expect(t.sent()).toBe(0)
        t.lift(hand, 9, 3)
        expect(house(t)).toBe('11,1 foot 11,4')
        t.history.undo()
        expect(house(t)).toBe(HOME)
      })
    }

    await it('is under the pointer in every frame, also in long ones', async () => {
      const { t, go } = await heldAtTheEdge()
      while (t.view()[0] < 60) {
        go(1, 50)
        expect(frame(t)).toBe(`${Math.min(11, Math.floor((t.camera.x - WIDTH / 2 + 9 * 16 + 8) / 16))},1`)
        // What Excalibur does once the systems are through.
        t.camera.updateTransform()
      }
    })

    await it('stops with Escape, and with a second finger', async () => {
      for (const stop of ['escape', 'finger'] as const) {
        const { t, go } = await heldAtTheEdge('finger')
        go(5)
        if (stop === 'escape') t.putBack()
        else t.press('finger', 3, 3, 1)
        const at = t.view()
        expect(at[0] > 0).toBe(true)
        go(50)
        expect(t.view()).toStrictEqual(at)
        expect([house(t), t.sent()]).toStrictEqual([HOME, 0])
      }
    })

    await it('does not go on once it is let go', async () => {
      const { t, go } = await heldAtTheEdge()
      go(5)
      t.lift('mouse', 9, 3)
      const at = t.view()
      go(50)
      expect(t.view()).toStrictEqual(at)
    })

    await it('leaves the view alone in the middle, and where it was taken at the edge', async () => {
      const t = await openSmallWindow()
      t.camera.x += 16
      t.camera.updateTransform()
      tap(t, 0, 3)
      expect(frame(t)).toBe('1,1')
      t.press('mouse', 0, 3)
      t.move('mouse', 0, 4)
      const at = t.view()
      frames(t, 50)
      expect(t.view()).toStrictEqual(at)
      t.move('mouse', 5, 4)
      frames(t, 50)
      expect(t.view()).toStrictEqual(at)
      t.move('mouse', 0, 4)
      frames(t, 50)
      expect(t.view()).toStrictEqual([0, at[1]])
    })

    await it('counts from a bar that lies over the map', async () => {
      const t = await openSmallWindow()
      setCoveredAreas(t.scene.engine, [{ x: 0, y: 80, width: 100, height: 48 }])
      tap(t, 1, 2)
      t.press('mouse', 1, 2)
      t.move('mouse', 4, 2)
      frames(t, 20)
      expect(t.view()).toStrictEqual([0, 0])
      t.move('mouse', 4, 5)
      frames(t, 300)
      // The last row of the map may be pulled out from under the bar.
      expect(t.view()).toStrictEqual([0, 160 - 80])
    })
  })

  await describe('other things held at the edge of the view', async () => {
    await it('are carried on as well: a thing', async () => {
      const t = await openSmallWindow()
      t.press('mouse', 2, 4)
      t.move('mouse', 5, 4)
      t.move('mouse', 9, 4)
      frames(t, 300)
      expect(t.view()).toStrictEqual([64, 0])
      expect(t.thingGhost()).toBe('13,4')
      t.lift('mouse', 9, 4)
      expect([t.things().join(), t.sent()]).toStrictEqual(['door 13,4', 1])
    })

    await it('are not a view that is moved, nor a stroke', async () => {
      for (const tool of ['select', 'pencil'] as const) {
        const t = await openSmallWindow()
        t.session.activeTool = tool
        t.press('mouse', 7, 6)
        t.move('mouse', 9, 6)
        const at = t.view()
        frames(t, 50)
        expect(t.view()).toStrictEqual(at)
      }
    })
  })

  await describe('a house held by the keys', async () => {
    await it('is kept in sight as a whole', async () => {
      const t = await openSmallWindow()
      t.goTo(1, 3)
      t.key({ kind: 'press' })
      for (let i = 0; i < 7; i += 1) t.step(1, 0, true)
      expect(frame(t)).toBe('8,1')
      // Up to its right edge, 11 tiles from the left of the map.
      expect(t.view()[0]).toBe((11 - 10) * 16)
    })
  })
}
