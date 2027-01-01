/** How fast the view goes along with what is dragged to its edge, and how far. */

import { describe, expect, it } from '@gjsify/unit'

import { EdgeZones, EDGE_ZONE_PX, freeRoom, scrollBy, TOP_SPEED_PX } from './edge-speed.ts'

/** A phone: its bars leave 60 to 560 free. */
const ROOM = { left: 0, top: 60, right: 360, bottom: 560 }
const MIDDLE = { x: 180, y: 300 }

export default async () => {
  await describe('the edge of what is seen', async () => {
    await it('does nothing in the middle, and pulls faster the nearer one is to the edge', async () => {
      const zones = new EdgeZones(MIDDLE, ROOM)
      const at = (y: number) => zones.speed({ x: 180, y }, ROOM).y
      expect([at(300), at(560 - EDGE_ZONE_PX)]).toStrictEqual([0, 0])
      const speeds = [520, 535, 550, 560].map(at)
      expect(speeds.every((speed, i) => speed > (speeds[i - 1] ?? 0))).toBe(true)
      expect(speeds.at(-1)).toBe(TOP_SPEED_PX)
      // Under the bar or beside the window it is no faster.
      expect(at(900)).toBe(TOP_SPEED_PX)
      expect([at(60), zones.speed({ x: 0, y: 300 }, ROOM).x]).toStrictEqual([-TOP_SPEED_PX, -TOP_SPEED_PX])
    })

    await it('goes both ways in a corner', async () => {
      const { x, y } = new EdgeZones(MIDDLE, ROOM).speed({ x: 359, y: 559 }, ROOM)
      expect([x > 0, y > 0]).toStrictEqual([true, true])
    })

    await it('waits for whoever took it there until they go nearer, or come back', async () => {
      const zones = new EdgeZones({ x: 180, y: 540 }, ROOM)
      const at = (y: number) => zones.speed({ x: 180, y }, ROOM).y
      expect([at(540), at(530), at(545)]).toStrictEqual([0, 0, 0])
      expect(at(558)).toBeGreaterThan(0)
      // The other edges have nothing to do with it.
      expect(new EdgeZones({ x: 180, y: 540 }, ROOM).speed({ x: 2, y: 540 }, ROOM).x).toBeLessThan(0)
      at(300)
      expect(at(540)).toBeGreaterThan(0)
    })

    await it('begins slowly also for whoever took it right at the edge', async () => {
      const at = (y: number) => new EdgeZones({ x: 180, y: 556 }, ROOM).speed({ x: 180, y }, ROOM).y
      expect(at(562)).toBeGreaterThan(0)
      expect(at(562)).toBeLessThan(TOP_SPEED_PX / 8)
      expect(at(580)).toBeGreaterThan(at(562))
      expect(at(900)).toBe(TOP_SPEED_PX)
    })

    await it('leaves a middle in a low window', async () => {
      const low = { left: 0, top: 50, right: 360, bottom: 110 }
      expect(new EdgeZones({ x: 180, y: 80 }, low).speed({ x: 180, y: 80 }, low)).toStrictEqual({ x: 0, y: 0 })
      const none = { ...low, bottom: 40 }
      expect(new EdgeZones({ x: 180, y: 45 }, none).speed({ x: 180, y: 45 }, none).y).toBe(0)
    })
  })

  await describe('how far the view goes', async () => {
    const map = { left: 0, top: 0, width: 1000, height: 1000 }
    const seen = { left: 400, top: 400, width: 100, height: 100 }

    await it('is the same on the screen in each zoom, and the same in a second with few frames', async () => {
      const speed = { x: 300, y: 0 }
      expect(scrollBy(speed, 10, 1, map, seen).x).toBe(3)
      expect(scrollBy(speed, 10, 3, map, seen).x).toBe(1)
      expect(scrollBy(speed, 40, 1, map, seen).x).toBe(4 * scrollBy(speed, 10, 1, map, seen).x)
    })

    await it('does not leap after a long frame', async () => {
      expect(scrollBy({ x: 300, y: 0 }, 5000, 1, map, seen).x).toBeLessThan(50)
    })

    await it('ends where the map does, and never pulls back what is beyond it', async () => {
      expect(scrollBy({ x: 600, y: -600 }, 16, 1, map, { ...seen, left: 898, top: 1 })).toStrictEqual({ x: 2, y: -1 })
      expect(scrollBy({ x: 600, y: -600 }, 16, 1, map, { ...seen, left: 950, top: -30 })).toStrictEqual({ x: 0, y: 0 })
    })
  })

  await describe('what the bars of the app leave free', async () => {
    const bar = (x: number, y: number, width: number) => ({ x, y, width, height: 36 })
    const size = { width: 360, height: 640 }

    await it('is between those at the top and those at the bottom', async () => {
      const inset = { top: 0, right: 0, bottom: 0, left: 0 }
      expect(freeRoom(size, inset, [])).toStrictEqual({ left: 0, top: 0, right: 360, bottom: 640 })
      const bars = [bar(8, 8, 160), bar(8, 596, 220), bar(8, 552, 190)]
      expect(freeRoom(size, inset, bars)).toStrictEqual({ left: 0, top: 44, right: 360, bottom: 552 })
    })

    await it('is above an open sheet', async () => {
      const inset = { top: 0, right: 0, bottom: 300, left: 0 }
      expect(freeRoom(size, inset, [bar(8, 8, 160)])).toStrictEqual({ left: 0, top: 44, right: 360, bottom: 340 })
    })
  })
}
