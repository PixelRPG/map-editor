/** A picture somebody drew, as it gets larger: guessed, said anew tap by tap, and kept. */

import { describe, expect, it } from '@gjsify/unit'
import { colourAt, isSamePicture, type Picture, pictureOf, withChange } from '@pixelrpg/drawing'
import { buildingsIn, isSheetBuilding } from '@pixelrpg/engine'

import {
  arePiecesOfApp,
  buildingOfPull,
  getsLarger,
  guessedPull,
  isPlainPull,
  ownPicture,
  pieceAt,
  piecesOf,
  pulledTo,
  pullOf,
  redrawn,
  trimmed,
  withColumn,
  withDoor,
  withPieces,
  withRow,
} from './pulled-picture.ts'

const TILE = { width: 2, height: 2 }
const COLOURS = { o: '#111111', w: '#eeeeee', d: '#884422', r: '#cc2222', x: '#22cc22' }
const draw = (...rows: string[]): Picture => pictureOf({ rows, colours: COLOURS })
const letters = (picture: Picture) =>
  Array.from({ length: picture.height }, (_r, y) =>
    Array.from({ length: picture.width }, (_c, x) => {
      const colour = colourAt(picture, x, y)
      return Object.entries(COLOURS).find(([, one]) => one === colour)?.[0] ?? '.'
    }).join(''),
  )
const DOOR = { x: 1, y: 1 }
/** Three tiles wide with its door in the middle, as everybody draws one: no column of it comes again. */
const HUT = draw('.orro.', 'orrrro', 'owddwo', 'owddwo')
/** Its second column can. */
const WALL = draw('orrrrrro', 'orrrrrro', 'owwwddwo', 'owwwddwo')

const hut = () => guessedPull(HUT, TILE, 1, DOOR)

export default async () => {
  await describe('a picture that is pulled larger', async () => {
    await it('has pieces the app painted where none of its columns fits, and is itself as it was', async () => {
      const pulled = hut()
      expect(piecesOf(pulled)).toStrictEqual({ all: [1, 3], used: [1, 3] })
      expect([pulled.plan.columns, pulled.plan.door, pulled.plan.above]).toStrictEqual([[0, 2, 4], { x: 2, y: 1 }, 1])
      expect(letters(pulledTo(pulled, { wider: 0, taller: 0 }))).toStrictEqual(letters(HUT))
      expect(isSamePicture(ownPicture(pulled), HUT)).toBe(true)
      expect(letters(pulledTo(pulled, { wider: 1, taller: 0 })).slice(2)).toStrictEqual(['owwwddwwwo', 'owwwddwwwo'])
      expect([getsLarger(pulled), arePiecesOfApp(pulled)]).toStrictEqual([true, true])
    })

    await it('has none where a column fits, and one in the middle of a picture without a door', async () => {
      const wall = guessedPull(WALL, TILE, 0, { x: 2, y: 1 })
      expect([piecesOf(wall).all, wall.plan.wider]).toStrictEqual([[], [1]])
      expect(piecesOf(guessedPull(draw('oxrw', 'xowr'), TILE, 0, null)).all).toStrictEqual([1])
    })

    await it('has nothing to begin with where it is one tile wide, and says so', async () => {
      const post = guessedPull(draw('ox', 'xr', 'rw', 'dx'), TILE, 1, null)
      expect([getsLarger(post), piecesOf(post).all]).toStrictEqual([false, []])
      // A tap is enough then.
      expect(getsLarger(withRow(post, 1))).toBe(true)
    })

    await it('changes with a tap on a handle and back, and never lets the door come twice', async () => {
      const pulled = hut()
      expect(withColumn(pulled, 1).plan.wider).toStrictEqual([3])
      expect(withColumn(withColumn(pulled, 1), 1).plan.wider).toStrictEqual([1, 3])
      expect(withRow(pulled, 0).plan.taller).toStrictEqual([0])
      expect([withColumn(pulled, 2), withRow(pulled, 1)].every((one) => one === pulled)).toBe(true)
    })

    await it('moves the door to another tile, and takes it away where it was', async () => {
      const pulled = withRow(withColumn(hut(), 0), 0)
      const moved = withDoor(pulled, { x: 0, y: 0 })
      // What it stands in comes once from then on.
      expect([moved.plan.door, moved.plan.wider, moved.plan.taller]).toStrictEqual([{ x: 0, y: 0 }, [1, 3], []])
      expect(withDoor(moved, { x: 0, y: 0 }).plan.door).toBe(undefined)
      // A piece is not in the picture as it stands there first.
      expect(withDoor(pulled, { x: 1, y: 1 })).toBe(pulled)
    })

    await it('makes its pieces anew when the picture is another one, but not one somebody drew', async () => {
      const own = draw('xx', 'xx', 'xx', 'xx')
      const pulled = withPieces(hut(), new Map([[3, own]]))
      expect(arePiecesOfApp(pulled)).toBe(false)
      const blue = withChange(HUT, {
        cells: [
          [1, 2, COLOURS.r],
          [4, 2, COLOURS.r],
        ],
      })
      const next = redrawn(pulled, blue)
      expect(isSamePicture(ownPicture(next), blue)).toBe(true)
      expect(letters(pieceAt(next, 1))).toStrictEqual(['oo', 'rr', 'rr', 'ww'])
      expect(letters(pieceAt(next, 3))).toStrictEqual(letters(own))
    })

    await it('is kept without the pieces nobody wanted', async () => {
      const one = trimmed(withColumn(hut(), 1))
      expect([
        one.plan.tiles[0].map((row) => row.length),
        one.plan.columns,
        one.plan.wider,
        one.plan.door,
      ]).toStrictEqual([[4, 4], [0, 1, 3], [2], { x: 1, y: 1 }])
      expect(one.tiles.length).toBe(8)
      const none = trimmed(withRow(withColumn(withColumn(hut(), 1), 3), 0))
      expect([none.plan.columns, none.plan.tiles[0][0].length, none.tiles.length]).toStrictEqual([undefined, 3, 6])
      expect(isSamePicture(pulledTo(none, { wider: 0, taller: 0 }), HUT)).toBe(true)
    })

    await it('is a building of its sheet, and comes back from there the same', async () => {
      const pulled = hut()
      const ids = pulled.tiles.map((_tile, at) => 40 + at)
      const building = buildingOfPull(pulled, 'Hut', 'picture-40', ids)
      expect([isSheetBuilding(building), isPlainPull(building)]).toStrictEqual([true, true])
      expect(buildingsIn({ buildings: [JSON.parse(JSON.stringify(building))] })).toStrictEqual([building])
      const again = pullOf(building, ids.slice(0, 6), new Map(pulled.tiles.map((tile, at) => [ids[at], tile])))
      if (!again) throw new Error('It did not come back')
      expect(isSamePicture(pulledTo(again, { wider: 2, taller: 0 }), pulledTo(pulled, { wider: 2, taller: 0 }))).toBe(
        true,
      )
    })
  })
}
