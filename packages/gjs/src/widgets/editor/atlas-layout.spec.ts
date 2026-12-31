import { describe, expect, it } from '@gjsify/unit'

import type { SceneRect } from './atlas-canvas.geometry.ts'
import {
  closeness,
  droppedAt,
  type LaidMap,
  layMaps,
  namesWithRoom,
  newMapAt,
  savedCorner,
  steppedAside,
} from './atlas-layout.ts'

/** A map of `w` x `h` px on the world, saved at `x`, `y`. */
const map = (x: number, y: number, w = 40, h = 30, more: Partial<LaidMap> = {}): LaidMap => ({
  ...{ x, y, tilePx: 2, rows: [], cols: w / 2, previewRows: h / 2, placed: true },
  ...more,
})

const overlaps = (rects: readonly SceneRect[]) =>
  rects.flatMap((a, i) =>
    rects.flatMap((b, j) =>
      i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h ? [`${i} on ${j}`] : [],
    ),
  )

const others = (rects: readonly SceneRect[], index: number) => rects.filter((_rect, at) => at !== index)

/** Rows of maps with a lot of room between them, as most games are saved. */
const world = Array.from({ length: 9 }, (_, i) => map((i % 3) * 360, Math.floor(i / 3) * 240))

export default async () => {
  await describe('atlas-layout', async () => {
    await describe('closeness', async () => {
      await it('brings the maps as close as the tightest pair allows', async () => {
        // 360 px from one to the next, and each needs 45; 240 px down, and each needs 40.
        expect(closeness(world)).toBe(6)
      })

      await it('goes by what is usual where one pair is much tighter than the others', async () => {
        const rooms = [map(2000, 2000, 20, 20), map(2030, 2000, 20, 20)]
        expect(closeness([...world, ...rooms])).toBe(6)
      })

      await it('never draws maps farther apart than they are saved', async () => {
        expect(closeness([map(0, 0), map(10, 0)])).toBe(1)
        expect(closeness([map(50, 50)])).toBe(1)
        expect(closeness([])).toBe(1)
      })

      await it('leaves out a map without tiles, and a place that is no number', async () => {
        expect(closeness([...world, map(1, 1, 0, 0)])).toBe(6)
        expect(Number.isFinite(closeness([...world, map(Infinity, 0)]))).toBe(true)
      })
    })

    await describe('layMaps', async () => {
      await it('keeps every map in its true size and at its place among the others', async () => {
        const laid = layMaps(world, 6)
        expect(laid[4]).toStrictEqual({ x: 60, y: 40, w: 40, h: 30 })
        expect(overlaps(laid)).toStrictEqual([])
      })

      await it('lets the smaller of two maps step aside', async () => {
        const [large, small] = layMaps([map(0, 0, 200, 100), map(60, 20, 20, 20)], 1)
        expect(large).toStrictEqual({ x: 0, y: 0, w: 200, h: 100 })
        expect(overlaps([large, small])).toStrictEqual([])
      })

      await it('lets a map that nobody placed step aside, however large it is', async () => {
        const [, small] = layMaps([map(0, 0, 200, 100, { placed: false }), map(60, 20, 20, 20)], 1)
        expect(small).toStrictEqual({ x: 60, y: 20, w: 20, h: 20 })
      })

      await it('never lets one map lie on another, also where all are saved at one place', async () => {
        const heap = Array.from({ length: 30 }, (_, i) => map(0, 0, 20 + 2 * (i % 7), 20 + 2 * (i % 5)))
        expect(overlaps(layMaps(heap, 1))).toStrictEqual([])
      })

      await it('keeps what is on a map in place when it gets room on the left', async () => {
        // Three tiles more on the left: the card begins 6 px further out, whatever the closeness.
        const grown = map(360 - 6, 240, 46, 30, { origin: { x: -3, y: 0 } })
        expect(layMaps([grown], 6)[0].x).toBe(60 - 6)
      })
    })

    await describe('a map that is moved', async () => {
      const laid = layMaps(world, 6)
      const drop = (index: number, at: SceneRect) => {
        const corner = savedCorner(world[index], at, 6)
        return layMaps(
          world.map((one, i) => (i === index ? { ...one, ...corner } : one)),
          6,
        )
      }
      const isNear = (a: SceneRect, b: SceneRect) => Math.hypot(a.x - b.x, a.y - b.y) <= 0.2

      await it('lies where it was let go, and no other map moves', async () => {
        const wanted = { ...laid[4], x: 207.3, y: 61.8 }
        const at = droppedAt(wanted, others(laid, 4))
        expect(at).toStrictEqual(wanted)
        const now = drop(4, at)
        expect(isNear(now[4], wanted)).toBe(true)
        expect(others(now, 4)).toStrictEqual(others(laid, 4))
      })

      await it('may lie left of and above all others', async () => {
        const at = droppedAt({ ...laid[4], x: -90, y: -70 }, others(laid, 4))
        expect(isNear(drop(4, at)[4], { ...laid[4], x: -90, y: -70 })).toBe(true)
      })

      await it('goes to the nearest free place where it is let go on another one, and stays there', async () => {
        const at = droppedAt({ ...laid[4], x: laid[8].x + 12, y: laid[8].y + 3 }, others(laid, 4))
        const now = drop(4, at)
        expect(isNear(now[4], at)).toBe(true)
        expect(others(now, 4)).toStrictEqual(others(laid, 4))
        expect(overlaps(now)).toStrictEqual([])
      })

      await it('comes back to the same place from what is saved, with room added on the left', async () => {
        const grown = map(300, 200, 46, 30, { origin: { x: -3, y: -2 } })
        const corner = savedCorner(grown, { x: 80, y: 70 }, 6)
        const [back] = layMaps([{ ...grown, ...corner }], 6)
        expect(isNear(back, { ...back, x: 80, y: 70 })).toBe(true)
      })

      await it('takes one step with an arrow, and passes a map that lies there', async () => {
        const one = { x: 0, y: 0, w: 40, h: 30 }
        expect(steppedAside(one, [1, 0], 8, [])).toStrictEqual({ ...one, x: 8 })
        const passed = steppedAside(one, [1, 0], 8, [
          { x: 45, y: 0, w: 40, h: 30 },
          { x: 90, y: 0, w: 40, h: 30 },
        ])
        expect(passed).toStrictEqual({ ...one, x: 135 })
        expect(steppedAside(one, [0, -1], 8, [{ x: 0, y: -40, w: 40, h: 30 }])).toStrictEqual({ ...one, y: -80 })
      })
    })

    await describe('newMapAt', async () => {
      await it('puts a new map in the middle of what one sees', async () => {
        expect(newMapAt({ w: 40, h: 30 }, { x: 500, y: 300 }, layMaps(world, 6))).toStrictEqual({
          ...{ x: 480, y: 285, w: 40, h: 30 },
        })
      })

      await it('puts it into a gap of just its size, as close as the maps lie', async () => {
        const laid = layMaps(world, 6)
        const at = newMapAt({ w: 40, h: 30 }, { x: laid[4].x + 25, y: laid[4].y + 20 }, others(laid, 4))
        expect(overlaps([...others(laid, 4), at])).toStrictEqual([])
        expect(Math.hypot(at.x - laid[4].x, at.y - laid[4].y) < 20).toBe(true)
      })
    })

    await describe('namesWithRoom', async () => {
      const name = { w: 60, h: 20 }
      const card = (x: number, y: number, w: number, h: number, isFirst = false) => ({
        body: { x, y, w, h },
        name,
        isFirst,
      })

      await it('names a map that has free room above it', async () => {
        expect(namesWithRoom([card(0, 100, 80, 60), card(200, 100, 20, 20)])).toStrictEqual([true, true])
      })

      await it('leaves out a name that would lie on a map', async () => {
        expect(namesWithRoom([card(0, 0, 80, 60), card(0, 70, 80, 60)])).toStrictEqual([true, false])
      })

      await it('leaves out one that would make its card reach over the map beside it', async () => {
        // The name would be free, 20 px above both, but the lower map lies beside the room and not beside its name.
        expect(namesWithRoom([card(0, 100, 20, 60), card(25, 125, 80, 90)])).toStrictEqual([false, true])
      })

      await it('gives the room to the larger of two maps, and first of all to the start', async () => {
        const two = [card(0, 100, 30, 30), card(46, 100, 50, 30)]
        expect(namesWithRoom(two)).toStrictEqual([false, true])
        expect(namesWithRoom([{ ...two[0], isFirst: true }, two[1]])).toStrictEqual([true, false])
      })
    })
  })
}
