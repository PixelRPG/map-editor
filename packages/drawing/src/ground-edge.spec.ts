import { describe, expect, it } from '@gjsify/unit'

import { CLEAR, type Drawing, drawing, sizeOf } from './drawing.ts'
import { cutOut, withRows } from './edits.ts'
import { GROUND_PIECES, groundSheet } from './ground.ts'
import { GroundEdge, groundWithEdge, withEdge, withTileChanged } from './ground-edge.ts'

const LOOKS = Object.values(GroundEdge)
const C = { a: '#d9592b', b: '#b8401f', y: '#f6c445' }
/** A tile of `side` pixels without a pattern that could hide a mistake: every pixel says where it is. */
const tileOf = (side: number): Drawing =>
  drawing(
    Array.from({ length: side }, (_, y) =>
      Array.from({ length: side }, (_, x) => 'aby'[(x + 2 * y + ((x * y) % 5)) % 3]).join(''),
    ),
    C,
  )
const LAVA = tileOf(16)

const BITS = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
] as const

const pieceOf = (sheet: Drawing, side: number, mask: number): Drawing => {
  const at = GROUND_PIECES.indexOf(mask)
  return cutOut(sheet, { row: Math.floor(at / 8) * side, column: (at % 8) * side, width: side, height: side })
}

/** What the brush lays for a rectangle of ground, as colours. */
function painted(sheet: Drawing, side: number, columns: number, rows: number): string[][] {
  const isIn = (x: number, y: number) => x >= 0 && y >= 0 && x < columns && y < rows
  return Array.from({ length: rows * side }, (_, row) =>
    Array.from({ length: columns * side }, (_, column) => {
      const [x, y] = [Math.floor(column / side), Math.floor(row / side)]
      const mask = BITS.reduce((sum, [dx, dy], i) => sum + (isIn(x + dx, y + dy) ? 1 << i : 0), 0)
      const known = GROUND_PIECES.includes(mask) ? mask : sidesOnly(mask)
      const piece = pieceOf(sheet, side, known)
      return piece.colours[piece.rows[row % side][column % side]] ?? CLEAR
    }),
  )
}
/** A corner counts only between two sides. */
function sidesOnly(mask: number): number {
  const has = (i: number) => (mask & (1 << i)) > 0
  return [0, 1, 2, 3, 4, 5, 6, 7].reduce(
    (sum, i) => sum + (has(i) && (i % 2 === 0 || (has(i - 1) && has((i + 1) % 8))) ? 1 << i : 0),
    0,
  )
}
const seen = ({ rows, colours }: Drawing) => rows.map((row) => [...row].map((letter) => colours[letter] ?? CLEAR))

export default async () => {
  await describe('the edge the app draws around a ground', async () => {
    for (const edge of LOOKS) {
      await it(`is ${edge} on all pieces but the one in the middle, which stays as it was drawn`, async () => {
        const sheet = groundWithEdge(LAVA, edge)
        expect(sizeOf(sheet)).toStrictEqual({ width: 128, height: 96 })
        expect(seen(pieceOf(sheet, 16, 255))).toStrictEqual(seen(LAVA))
        const plain = groundSheet(
          drawing(
            [...LAVA.rows, ...LAVA.rows].map((row) => row + row),
            C,
          ),
          LAVA,
        )
        const same = GROUND_PIECES.filter(
          (mask) => JSON.stringify(seen(pieceOf(sheet, 16, mask))) === JSON.stringify(seen(pieceOf(plain, 16, mask))),
        )
        expect(same).toStrictEqual([255])
      })

      for (const side of [8, 16, 32]) {
        await it(`is ${edge} without a seam, whatever the size of the ground, with tiles of ${side}`, async () => {
          const tile = tileOf(side)
          // What was put together from pieces is what one drawing of the whole would be.
          expect(painted(groundWithEdge(tile, edge), side, 4, 3)).toStrictEqual(
            seen(withEdge(tile, edge, { width: 4, height: 3 })),
          )
        })
      }

      await it(`is ${edge} and goes on from every piece to every one beside it`, async () => {
        const sheet = groundWithEdge(LAVA, edge)
        const has = (mask: number, i: number) => (mask & (1 << i)) > 0
        const broken: string[] = []
        // Only what is seen of the ground: which pixels are clear where two pieces touch.
        const clear = (mask: number, at: (i: number) => [row: number, column: number]) => {
          const { rows } = pieceOf(sheet, 16, mask)
          return Array.from({ length: 16 }, (_, i) => rows[at(i)[0]][at(i)[1]] === CLEAR)
        }
        for (const one of GROUND_PIECES) {
          for (const other of GROUND_PIECES) {
            // `other` to the right of `one`: each is the neighbour of the other, and they agree on those they share.
            const beside = has(one, 2) && has(other, 6)
            const agree = (a: number, b: number, c: number, d: number) =>
              (!has(one, a) || has(other, b)) && (!has(other, c) || has(one, d))
            if (beside && agree(1, 0, 7, 0) && agree(3, 4, 5, 4)) {
              const [left, right] = [clear(one, (i) => [i, 15]), clear(other, (i) => [i, 0])]
              // A ragged edge jumps by one pixel, above and below.
              if (left.filter((is, i) => is !== right[i]).length > 2) broken.push(`${one} ${other}`)
            }
            if (has(one, 4) && has(other, 0) && agree(5, 6, 7, 6) && agree(3, 2, 1, 2)) {
              const [up, down] = [clear(one, (i) => [15, i]), clear(other, (i) => [0, i])]
              if (up.filter((is, i) => is !== down[i]).length > 2) broken.push(`${one} over ${other}`)
            }
          }
        }
        expect(broken).toStrictEqual([])
      })
    }
  })

  await describe('a ground whose tile is drawn on later', async () => {
    const before = LAVA
    const after = withRows(LAVA, { 7: 'yyyyyyyyyyyyyyyy' })

    await it('gets all its pieces anew, in the look it has', async () => {
      for (const edge of LOOKS) {
        const now = withTileChanged(groundWithEdge(before, edge), before, after)
        expect(now.changed.length).toBe(47)
        expect(seen(now.sheet)).toStrictEqual(seen(groundWithEdge(after, edge)))
      }
    })

    await it('keeps the pieces somebody drew on', async () => {
      const made = groundWithEdge(before, GroundEdge.Stones)
      // The first pixel row of the sheet: one pixel of the piece that stands alone.
      const byHand = withRows(made, { 8: `b${made.rows[8].slice(1)}` })
      const now = withTileChanged(byHand, before, after)
      expect(now.changed.includes(0)).toBe(false)
      expect(now.changed.length).toBe(46)
      expect(seen(pieceOf(now.sheet, 16, 0))).toStrictEqual(seen(pieceOf(byHand, 16, 0)))
      expect(seen(pieceOf(now.sheet, 16, 4))).toStrictEqual(
        seen(pieceOf(groundWithEdge(after, GroundEdge.Stones), 16, 4)),
      )
    })

    await it('changes the tile alone where the edge is none of ours', async () => {
      const patch = withEdge(before, GroundEdge.Soft)
      const own = groundSheet({ ...patch, rows: patch.rows.map((row) => row.replaceAll(CLEAR, 'y')) }, before)
      const now = withTileChanged(own, before, after)
      expect(now.changed).toStrictEqual([46])
      expect(seen(pieceOf(now.sheet, 16, 255))).toStrictEqual(seen(after))
      expect(seen(pieceOf(now.sheet, 16, 0))).toStrictEqual(seen(pieceOf(own, 16, 0)))
    })

    await it('counts colours and not letters, which a picture from a file gets anew', async () => {
      const made = groundWithEdge(before, GroundEdge.Line)
      const letters = Object.fromEntries(Object.keys(made.colours).map((letter, i) => [letter, 'ABCDEFGH'[i]]))
      const renamed = {
        rows: made.rows.map((row) => [...row].map((letter) => letters[letter] ?? letter).join('')),
        colours: Object.fromEntries(Object.entries(made.colours).map(([letter, colour]) => [letters[letter], colour])),
      }
      expect(withTileChanged(renamed, before, after).changed.length).toBe(47)
    })
  })
}
