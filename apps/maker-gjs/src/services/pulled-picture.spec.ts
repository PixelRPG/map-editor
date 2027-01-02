/** A picture somebody drew, as it gets larger: guessed, said anew tap by tap, and kept. */

import { describe, expect, it } from '@gjsify/unit'
import { colourAt, isSamePicture, type Picture, pictureOf, withChange } from '@pixelrpg/drawing'
import { hut as bigHut } from '@pixelrpg/drawing/huts'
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
  takesTurns,
  trimmed,
  withColumn,
  withDoor,
  withPieces,
  withRow,
  withTurns,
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

    await it('has no piece at its outer edge, beside a door in the first or the last column', async () => {
      const house = draw('owwddr', 'owwddr')
      const pieces = (x: number) => {
        const pulled = guessedPull(house, TILE, 0, { x, y: 0 })
        return [piecesOf(pulled).all, pulled.plan.columns, pulled.plan.door]
      }
      expect(pieces(0)).toStrictEqual([[1], [0, 2, 3], { x: 0, y: 0 }])
      expect(pieces(2)).toStrictEqual([[2], [0, 1, 3], { x: 3, y: 0 }])
    })

    await it('is no plain one with a second layer, which the page could not show', async () => {
      const { plan } = hut()
      expect([isPlainPull(plan), isPlainPull({ ...plan, tiles: [...plan.tiles, ...plan.tiles] })]).toStrictEqual([
        true,
        false,
      ])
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

    await it('is whole after any tap on a handle: as wide as it says, and in its smallest size as it was drawn', async () => {
      const columns = piecesOf(hut()).all.length + 3
      for (const picked of Array.from({ length: 2 ** columns }, (_, at) => at)) {
        let pulled = hut()
        for (let x = 0; x < columns; x++) {
          const isPicked = ((picked >> x) & 1) === 1
          if (isPicked !== !!pulled.plan.wider?.includes(x)) pulled = withColumn(pulled, x)
        }
        expect(isSamePicture(pulledTo(pulled, { wider: 0, taller: 0 }), HUT)).toBe(true)
        const wide = pulledTo(pulled, { wider: 1, taller: 0 })
        expect(wide.width).toBe((3 + (pulled.plan.wider?.length ?? 0)) * TILE.width)
        // Row by row it ends as it does on the right.
        expect(letters(wide).map((row) => row.at(-1))).toStrictEqual(letters(HUT).map((row) => row.at(-1)))
      }
    })
  })

  await describe('a picture whose windows come again', async () => {
    const drawn = bigHut({ columns: 5, rows: 4, door: 2, windows: [1] })
    const big = { width: 16, height: 16 }
    const plain = guessedPull(drawn, big, 1, { x: 2, y: 3 })
    const turns = { window: 1, wall: 3 }
    const pulled = withTurns(plain, turns)
    /** How many windows, in the line of dots through their glass. */
    const windowsIn = (picture: Picture) => {
      const line = Array.from({ length: picture.width }, (_, x) => colourAt(picture, x, 30) === '#84c4e2')
      return line.filter((isGlass, x) => isGlass && !line[x - 1]).length
    }

    await it('is as it was in its smallest size, and gets a wall and a window with each step', async () => {
      expect(isSamePicture(pulledTo(pulled, { wider: 0, taller: 0 }), drawn)).toBe(true)
      for (const wider of [1, 2, 3]) {
        const picture = pulledTo(pulled, { wider, taller: 0 })
        expect([picture.width, windowsIn(picture)]).toStrictEqual([(5 + 2 * wider) * 16, 1 + wider])
        expect(windowsIn(pulledTo(plain, { wider, taller: 0 }))).toBe(1)
      }
    })

    await it('needs no piece and no tile more, and comes back from its sheet the same', async () => {
      expect([takesTurns(plain), takesTurns(pulled), piecesOf(pulled).all]).toStrictEqual([false, true, []])
      expect([pulled.tiles.length, pulled.plan.door]).toStrictEqual([20, { x: 4, y: 3 }])
      const ids = pulled.tiles.map((_tile, at) => 7 + at)
      const building = buildingOfPull(trimmed(pulled), 'Hut', 'picture-7', ids)
      expect(isSheetBuilding(building)).toBe(true)
      const again = pullOf(building, ids, new Map(pulled.tiles.map((tile, at) => [ids[at], tile])))
      expect(again && takesTurns(again)).toBe(true)
      expect(again && windowsIn(pulledTo(again, { wider: 2, taller: 0 }))).toBe(3)
    })

    await it('may have had pieces the app painted, which are gone then', async () => {
      const small = bigHut({ columns: 5, rows: 4, door: 1, windows: [2], hasPlanks: true })
      const before = guessedPull(small, big, 1, { x: 1, y: 3 })
      const after = withTurns(before, { window: 2, wall: 3 })
      expect([piecesOf(after).all, after.plan.door]).toStrictEqual([[], { x: 1, y: 3 }])
      expect(isSamePicture(pulledTo(after, { wider: 0, taller: 0 }), small)).toBe(true)
    })

    await it('is without the turns again when their handles are tapped', async () => {
      const off = withColumn(withColumn(pulled, 2), 3)
      expect([takesTurns(off), trimmed(withColumn(off, 5)).plan.tiles[0][0].length]).toStrictEqual([false, 5])
    })
  })
}
