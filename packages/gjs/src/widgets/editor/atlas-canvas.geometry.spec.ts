import { describe, expect, it } from '@gjsify/unit'

import {
  isTap,
  nearestFreePlace,
  neighbourOf,
  rectExtent,
  type SceneBox,
  type SceneRect,
  sceneGeometry,
  sceneRects,
  scrollClearOfBottom,
  seenPart,
  separateCardRects,
  snapToGrid,
  survivingSelection,
} from './atlas-canvas.geometry.ts'

/** A sample-world scene: terrain rows decide its size. */
const terrain: SceneBox = { x: 10, y: 20, tilePx: 8, rows: ['....', '....', '....'] }

/** A real-project scene: no terrain, so the card geometry decides. */
const project: SceneBox = { x: 100, y: 0, tilePx: 4, rows: [], cols: 20, previewRows: 10 }

export default async () => {
  await describe('atlas-canvas.geometry', async () => {
    await describe('sceneGeometry', async () => {
      await it('measures a terrain scene from its rows', async () => {
        expect(sceneGeometry(terrain)).toStrictEqual({ w: 32, h: 24 })
      })

      await it('falls back to the card geometry without terrain', async () => {
        expect(sceneGeometry(project)).toStrictEqual({ w: 80, h: 40 })
      })

      await it('is zero for a scene with neither', async () => {
        expect(sceneGeometry({ x: 0, y: 0, tilePx: 8, rows: [] })).toStrictEqual({ w: 0, h: 0 })
      })

      await it('prefers terrain over a stale card geometry', async () => {
        expect(sceneGeometry({ x: 0, y: 0, tilePx: 8, rows: ['..'], cols: 99, previewRows: 99 })).toStrictEqual({
          w: 16,
          h: 8,
        })
      })

      await it('measures the FIRST row only — a ragged scene under-reports', async () => {
        expect(sceneGeometry({ x: 0, y: 0, tilePx: 8, rows: ['..', '.....'] })).toStrictEqual({ w: 16, h: 16 })
      })

      await it('falls back per axis when the first row is empty', async () => {
        expect(sceneGeometry({ x: 0, y: 0, tilePx: 4, rows: [''], cols: 5, previewRows: 9 })).toStrictEqual({
          w: 20,
          h: 4,
        })
      })

      await it('is zero-area for a zero tile size', async () => {
        expect(sceneGeometry({ x: 0, y: 0, tilePx: 0, rows: ['....'] })).toStrictEqual({ w: 0, h: 0 })
      })
    })

    await describe('sceneRects', async () => {
      await it('carries each scene position through with its size', async () => {
        expect(sceneRects([terrain])).toStrictEqual([{ x: 10, y: 20, w: 32, h: 24 }])
      })

      await it('is empty for an empty world', async () => {
        expect(sceneRects([])).toStrictEqual([])
      })

      await it('preserves scene order — the overview draws them in it', async () => {
        expect(sceneRects([project, terrain]).map((r) => r.x)).toStrictEqual([100, 10])
      })
    })

    await describe('rectExtent', async () => {
      await it('unions a set of rects', async () => {
        expect(
          rectExtent([
            { x: 0, y: 0, w: 10, h: 40 },
            { x: 30, y: 5, w: 10, h: 10 },
          ]),
        ).toStrictEqual({ width: 40, height: 40 })
      })

      await it('is zero for no rects', async () => {
        expect(rectExtent([])).toStrictEqual({ width: 0, height: 0 })
      })

      await it('never reports a negative extent', async () => {
        expect(rectExtent([{ x: -100, y: -100, w: 16, h: 8 }])).toStrictEqual({ width: 0, height: 0 })
      })

      await it('measures the atlas world through sceneRects', async () => {
        // A card dragged past 0 in atlas space counts as the FAR edge
        // only, so the surface never shrinks below the origin.
        expect(rectExtent(sceneRects([terrain, project]))).toStrictEqual({ width: 180, height: 44 })
      })
    })

    await describe('snapToGrid', async () => {
      await it('rounds to the nearest step', async () => {
        expect(snapToGrid(11, 8)).toBe(8)
        expect(snapToGrid(13, 8)).toBe(16)
      })

      await it('never lands off the surface', async () => {
        expect(snapToGrid(-40, 8)).toBe(0)
      })

      await it('rounds a half-step UP', async () => {
        expect(snapToGrid(12, 8)).toBe(16)
      })

      await it('leaves an already-aligned value alone', async () => {
        expect(snapToGrid(64, 8)).toBe(64)
      })

      await it('clamps a small negative to the origin rather than -0', async () => {
        expect(snapToGrid(-1, 8)).toBe(0)
      })
    })

    await describe('separateCardRects', async () => {
      /** Two 40x40 cards overlapping by 10 px horizontally. */
      const overlapping: SceneRect[] = [
        { x: 0, y: 0, w: 40, h: 40 },
        { x: 30, y: 0, w: 40, h: 40 },
      ]

      const hold = (...floored: boolean[]) => floored.map((one) => ({ floored: one }))
      const apart = (rects: SceneRect[], floored: boolean) =>
        separateCardRects(rects, hold(...rects.map(() => floored)), 8).map(({ dx, dy }, index) => ({
          ...rects[index],
          x: rects[index].x + dx,
          y: rects[index].y + dy,
        }))
      const overlaps = (rects: SceneRect[]) =>
        rects.flatMap((a, i) =>
          rects.flatMap((b, j) =>
            i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h ? [`${i} on ${j}`] : [],
          ),
        )

      await it('leaves cards that already clear each other alone', async () => {
        const rects: SceneRect[] = [
          { x: 0, y: 0, w: 40, h: 40 },
          { x: 50, y: 0, w: 40, h: 40 },
        ]
        expect(separateCardRects(rects, hold(true, true))).toStrictEqual([
          { dx: 0, dy: 0 },
          { dx: 0, dy: 0 },
        ])
      })

      await it('pushes the later card out along the shallower axis', async () => {
        expect(separateCardRects(overlapping, hold(true, true))).toStrictEqual([
          { dx: 0, dy: 0 },
          { dx: 10, dy: 0 },
        ])
      })

      await it('opens the asked-for gap on top of the overlap', async () => {
        expect(separateCardRects(overlapping, hold(true, true), 8)[1]).toStrictEqual({ dx: 18, dy: 0 })
      })

      await it('never moves a card drawn at its true scale', async () => {
        // The atlas is an arrangement the user made: only a card the
        // minimum-size floor enlarged may be pushed aside.
        expect(separateCardRects(overlapping, hold(false, false))).toStrictEqual([
          { dx: 0, dy: 0 },
          { dx: 0, dy: 0 },
        ])
      })

      await it('moves the one card that may when the other may not', async () => {
        expect(separateCardRects(overlapping, hold(true, false))).toStrictEqual([
          { dx: -10, dy: 0 },
          { dx: 0, dy: 0 },
        ])
      })

      await it('pushes vertically when that is the shorter way out', async () => {
        const rects: SceneRect[] = [
          { x: 0, y: 0, w: 40, h: 40 },
          { x: 2, y: 36, w: 40, h: 40 },
        ]
        expect(separateCardRects(rects, hold(true, true))).toStrictEqual([
          { dx: 0, dy: 0 },
          { dx: 0, dy: 4 },
        ])
      })

      await it('separates a stack of three in one result', async () => {
        const rects: SceneRect[] = [
          { x: 0, y: 0, w: 40, h: 40 },
          { x: 10, y: 0, w: 40, h: 40 },
          { x: 20, y: 0, w: 40, h: 40 },
        ]
        expect(overlaps(apart(rects, true))).toStrictEqual([])
      })

      await it('ignores a degenerate rect instead of dividing by it', async () => {
        const rects: SceneRect[] = [
          { x: 0, y: 0, w: 0, h: 0 },
          { x: 0, y: 0, w: 40, h: 40 },
        ]
        expect(separateCardRects(rects, hold(true, true))).toStrictEqual([
          { dx: 0, dy: 0 },
          { dx: 0, dy: 0 },
        ])
      })

      await it('never lets one card lie on another, wherever they push each other', async () => {
        // A phone, all maps in view: the last one lay across the third after six rounds of pushing.
        const world = [
          { x: 12, y: 0, w: 88, h: 88 },
          { x: 60, y: 3, w: 76, h: 88 },
          { x: 116, y: 3, w: 76, h: 88 },
          { x: 2, y: 41, w: 90, h: 88 },
          { x: 58, y: 40, w: 90, h: 88 },
          { x: 116, y: 40, w: 90, h: 88 },
        ]
        const placed = apart(world, true)
        expect(overlaps(placed)).toStrictEqual([])
      })

      await it('lets the others go out of the way of one that somebody placed', async () => {
        const holds = [{ floored: true }, { floored: true, placed: true }]
        expect(separateCardRects(overlapping, holds)).toStrictEqual([
          { dx: -10, dy: 0 },
          { dx: 0, dy: 0 },
        ])
      })

      await it('takes a card to the nearest free place, aslant too, and not a long way along one side', async () => {
        const wall = [0, 1, 2, 3].map((i) => ({ x: i * 100, y: 0, w: 100, h: 40 }))
        const beside = { x: 400, y: -30, w: 100, h: 40 }
        const rects = [...wall, beside, { x: 390, y: 5, w: 100, h: 40 }]
        const [shift] = separateCardRects(rects, hold(false, false, false, false, false, true)).slice(-1)
        expect(shift).toStrictEqual({ dx: 10, dy: 5 })
      })

      await it('returns one shift per input, in input order', async () => {
        expect(separateCardRects([], []).length).toBe(0)
        expect(separateCardRects(overlapping, hold(true, true)).length).toBe(2)
      })
    })

    await describe('survivingSelection', async () => {
      await it('keeps a selection the new world still holds', async () => {
        expect(survivingSelection('cave', ['forest', 'cave'])).toBe('cave')
      })

      await it('drops a selection whose scene is gone', async () => {
        expect(survivingSelection('cave', ['forest'])).toBe(null)
      })

      await it('drops everything when the world empties', async () => {
        expect(survivingSelection('cave', [])).toBe(null)
      })

      await it('stays empty when nothing was selected', async () => {
        expect(survivingSelection(null, ['forest'])).toBe(null)
      })

      await it('treats the empty id as no selection', async () => {
        expect(survivingSelection('', ['forest'])).toBe(null)
      })
    })

    await describe('isTap', async () => {
      await it('treats a press that did not move as a tap', async () => {
        expect(isTap(0, 0)).toBe(true)
      })

      await it('treats jitter under the slop as a tap', async () => {
        expect(isTap(3, -4)).toBe(true)
      })

      await it('treats travel past the slop as a pan', async () => {
        expect(isTap(8, 0)).toBe(false)
        expect(isTap(6, 6)).toBe(false)
      })

      await it('measures along the diagonal, not per axis', async () => {
        expect(isTap(5, 5)).toBe(true)
      })

      await it('honours a custom slop', async () => {
        expect(isTap(10, 0, 12)).toBe(true)
      })
    })

    await describe('neighbourOf', async () => {
      const at = (x: number, y: number): SceneRect => ({ x, y, w: 10, h: 10 })
      const maps = new Map([
        ['home', at(0, 0)],
        ['right', at(40, 5)],
        ['far right', at(90, 0)],
        ['below', at(5, 40)],
        ['corner', at(30, 80)],
      ])

      await it('goes to the nearest map on that side, one straight ahead first', async () => {
        expect(neighbourOf(maps, 'home', [1, 0])).toBe('right')
        expect(neighbourOf(maps, 'right', [1, 0])).toBe('far right')
        expect(neighbourOf(maps, 'home', [0, 1])).toBe('below')
        expect(neighbourOf(maps, 'below', [0, -1])).toBe('home')
      })

      await it('stays where there is none', async () => {
        expect(neighbourOf(maps, 'home', [-1, 0])).toBe(null)
        expect(neighbourOf(maps, 'gone', [1, 0])).toBe(null)
      })
    })

    await describe('nearestFreePlace', async () => {
      const card = { w: 100, h: 80 }
      const room = { gap: 20, min: { x: 0, y: 0 } }
      const at = (x: number, y: number, w = 100, h = 80) => ({ x, y, w, h })

      await it('is the middle itself where nothing lies there', async () => {
        expect(nearestFreePlace(card, { x: 500, y: 400 }, [at(0, 0)], room)).toStrictEqual(at(450, 360))
      })

      await it('is right beside a card that lies there', async () => {
        expect(nearestFreePlace(card, { x: 500, y: 400 }, [at(450, 360)], room)).toStrictEqual(at(450, 260))
        expect(nearestFreePlace(card, { x: 500, y: 400 }, [at(450, 360, 100, 300)], room)).toStrictEqual(at(450, 260))
      })

      await it('goes into a corner between two', async () => {
        const wide = at(300, 360, 400, 400)
        const high = at(450, 0, 400, 340)
        expect(nearestFreePlace(card, { x: 500, y: 400 }, [wide, high], room)).toStrictEqual(at(330, 260))
      })

      await it('never lies on another card or beyond the edge of the world', async () => {
        const others = Array.from({ length: 40 }, (_, i) => at((i % 7) * 130, Math.floor(i / 7) * 100))
        const place = nearestFreePlace(card, { x: 200, y: 200 }, others, room)
        const isOn = (other: typeof place) =>
          place.x < other.x + other.w + 20 &&
          other.x < place.x + place.w + 20 &&
          place.y < other.y + other.h + 20 &&
          other.y < place.y + place.h + 20
        expect(others.some(isOn)).toBe(false)
        expect(place.x >= 0 && place.y >= 0).toBe(true)
        expect(nearestFreePlace(card, { x: 10, y: 10 }, [], room)).toStrictEqual(at(0, 0))
      })
    })

    await describe('scrollClearOfBottom', async () => {
      await it('leaves a span that already clears the band', async () => {
        expect(scrollClearOfBottom(0, 100, 100, 600, 2000, 140)).toBe(0)
      })

      await it('scrolls just far enough to clear the band', async () => {
        expect(scrollClearOfBottom(0, 400, 150, 600, 2000, 140)).toBe(90)
      })

      await it('keeps the top of a span taller than the free area', async () => {
        expect(scrollClearOfBottom(0, 300, 500, 600, 2000, 140)).toBe(300)
      })

      await it('stays inside the adjustment range', async () => {
        expect(scrollClearOfBottom(0, 400, 150, 600, 620, 140)).toBe(20)
      })

      await it('never scrolls back up', async () => {
        expect(scrollClearOfBottom(50, 60, 100, 600, 2000, 140)).toBe(50)
      })
    })

    await describe('seenPart', async () => {
      const view = { x: 100, y: 100, w: 400, h: 200 }

      await it('says which part of a card the window shows', async () => {
        expect(seenPart({ x: 0, y: 0, w: 200, h: 400 }, view)).toStrictEqual({ x: 0.5, y: 0.25, w: 0.5, h: 0.5 })
        expect(seenPart({ x: 150, y: 150, w: 50, h: 50 }, view)).toStrictEqual({ x: 0, y: 0, w: 1, h: 1 })
      })

      await it('counts what comes next, and nothing of a card that is far off', async () => {
        const below = { x: 100, y: 310, w: 100, h: 100 }
        expect(seenPart(below, view)).toBe(null)
        expect(seenPart(below, view, 60)).toStrictEqual({ x: 0, y: 0, w: 1, h: 0.5 })
      })
    })
  })
}
