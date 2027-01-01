/** What may come again as a house gets larger, guessed from its picture. */

import { describe, expect, it } from '@gjsify/unit'

import { jumpsAtEdges } from './comes-again.ts'
import { fence, type Hut, hut } from './huts.test-data.ts'
import { colourAt, type Picture, pictureOf } from './picture.ts'
import { joinedPicture } from './tiled-picture.ts'
import { likelyDoor, likelyTaller, likelyTurns, likelyWider, pulledLine } from './what-fits.ts'

const TILE = { width: 16, height: 16 }

const guess = (picture: Picture) => {
  const door = likelyDoor(picture, TILE)
  return {
    door: door && [door.x, door.y],
    wider: likelyWider(picture, TILE, door ? [door.x] : []),
    taller: likelyTaller(picture, TILE, door ? [door.y] : []),
  }
}

export default async () => {
  await describe('what may come again in a picture', async () => {
    for (const [what, it_, door, wider, taller] of [
      ['the wall on both sides of the door', { columns: 5, rows: 4, door: 2 }, [2, 3], [1, 3], [2]],
      ['the wall beside a door that is not in the middle', { columns: 4, rows: 3, door: 1 }, [1, 2], [2], []],
      ['a plain wall rather than one with a window', { columns: 6, rows: 4, door: 2, windows: [1] }, [2, 3], [3], []],
      ['the middle of a house without a door', { columns: 3, rows: 4 }, null, [1], [2]],
      ['nothing in the width of the smallest hut', { columns: 3, rows: 3, door: 1 }, [1, 2], [], []],
    ] as const satisfies readonly (readonly [
      string,
      Hut,
      readonly number[] | null,
      readonly number[],
      readonly number[],
    ])[]) {
      await it(`is ${what}`, async () => {
        expect(guess(hut(it_))).toStrictEqual({ door: door && [...door], wider: [...wider], taller: [...taller] })
      })
    }

    await it('is the rail of a fence, which has no door', async () => {
      expect(guess(fence())).toStrictEqual({ door: null, wider: [1], taller: [] })
    })

    await it('is never the air beside it', async () => {
      const clear = { data: new Uint8Array(16 * 16 * 4), ...TILE }
      const post = pictureOf({
        rows: Array.from({ length: 16 }, (_, y) => (y % 2 ? 'ab' : 'ba').repeat(8)),
        colours: { a: '#111111', b: '#222222' },
      })
      expect(guess(joinedPicture([clear, clear, post], 3)).wider).toStrictEqual([])
    })
  })

  await describe('a window and a wall that take turns', async () => {
    const turns = (drawn: Hut) => likelyTurns(hut(drawn), TILE, drawn.door === undefined ? [] : [drawn.door])

    await it('are the window and the plain wall beside it', async () => {
      expect(turns({ columns: 5, rows: 4, door: 2, windows: [1] })).toStrictEqual({ window: 1, wall: 3 })
      expect(turns({ columns: 7, rows: 4, door: 3, windows: [5], hasPlanks: true })).toStrictEqual({
        window: 5,
        wall: 4,
      })
    })

    await it('are not there without a window, without a plain wall, or where the window is at the corner', async () => {
      for (const drawn of [
        { columns: 5, rows: 4, door: 2 },
        { columns: 5, rows: 4, door: 2, windows: [1, 3] },
        { columns: 3, rows: 3, door: 1 },
        { columns: 5, rows: 4, door: 2, windows: [0] },
      ]) {
        expect(turns(drawn)).toBe(null)
      }
      expect(likelyTurns(fence(), TILE)).toBe(null)
    })
  })

  await describe('a piece that is painted where nothing fits', async () => {
    await it('fits on both sides of itself and beside the line it is made of', async () => {
      const small = hut({ columns: 3, rows: 3, door: 1, hasPlanks: true })
      const line = TILE.width - 1
      const piece = pulledLine(small, line, TILE.width)
      expect([piece.width, piece.height]).toStrictEqual([16, 48])
      const beside = Array.from({ length: 48 }, (_, y) => colourAt(small, line, y))
      for (const x of [0, 7, 15]) {
        expect(Array.from({ length: 48 }, (_, y) => colourAt(piece, x, y))).toStrictEqual(beside)
      }
      expect(jumpsAtEdges(piece, [[0, 0]], { along: 'columns', long: 16 })).toStrictEqual([])
    })
  })
}
