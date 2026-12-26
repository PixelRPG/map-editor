/** Pictures of more than one tile on a sheet: what counts as one, and two people saying it at once. */

import { describe, expect, it } from '@gjsify/unit'

import { SpriteSetFormat } from '../format/SpriteSetFormat.ts'
import { applySpriteSetUpdate, createSpriteSetUpdateOp } from '../sync/project-operations.ts'
import type { SheetPiece, SpriteSetData } from '../types/data/SpriteSetData.ts'
import { isAboveHero, pieceOfSprite, usualAbove, withoutPiece, withPiece } from './sheet-piece.ts'

const COLUMNS = 6
const block = (col: number, row: number, columns = 1, rows = 2, above = 1): SheetPiece => ({
  col,
  row,
  columns,
  rows,
  ...(above && { above }),
})
const [TREE, TENT] = [block(3, 0), block(0, 3, 3)]
const sheet = (pieces?: SheetPiece[]): SpriteSetData => ({
  version: '1.0.0',
  id: 'mine',
  name: 'Mine',
  spriteWidth: 16,
  spriteHeight: 16,
  columns: COLUMNS,
  rows: 5,
  sprites: Array.from({ length: COLUMNS * 5 }, (_, id) => ({ id, col: id % COLUMNS, row: Math.floor(id / COLUMNS) })),
  ...(pieces && { pieces }),
})

export default async () => {
  await describe('a picture of more than one tile', async () => {
    await it('has a tile in one picture only: a new one takes it from the others', async () => {
      const both = withPiece(withPiece([], TENT), TREE)
      expect(both).toStrictEqual([TREE, TENT])
      const wider = block(2, 0, 2, 2, 0)
      expect(withPiece(both, wider)).toStrictEqual([{ col: 2, row: 0, columns: 2, rows: 2 }, TENT])
      expect(withoutPiece(both, TREE)).toStrictEqual([TENT])
      // Side by side is not on each other.
      expect(withPiece([TREE], block(4, 0))).toHaveLength(2)
      expect(withPiece([TREE], block(3, 2))).toHaveLength(2)
    })

    await it('says which of its tiles are above the hero', async () => {
      const mine = sheet([TREE])
      expect([3, 9, 15].map((id) => isAboveHero(mine, id))).toStrictEqual([true, false, false])
      expect(pieceOfSprite(mine, 9)).toStrictEqual({ piece: TREE, x: 0, y: 1 })
    })

    await it('is none on a sheet that was cut narrower since, instead of beginning again on the left', async () => {
      const narrow = { ...sheet([block(3, 0, 2)]), columns: 4 }
      expect(Array.from({ length: 20 }, (_, id) => pieceOfSprite(narrow, id)).some(Boolean)).toBe(false)
    })

    await it('leaves at least its last row on the ground, or the file is not read', async () => {
      const read = (piece: object) => {
        try {
          return SpriteSetFormat.validate({ ...sheet(), pieces: [{ ...TREE, ...piece }] })
        } catch {
          return false
        }
      }
      expect([0, 1, 2, -1, 0.5, 'all'].map((above) => read({ above }))).toStrictEqual([
        true,
        true,
        false,
        false,
        false,
        false,
      ])
    })
  })

  await describe('two people saying what is one picture', async () => {
    const start = [block(5, 0)]
    /** What both have after each made `mine` and `theirs` of the same sheet, and heard of the other. */
    const bothAfter = (mine: SheetPiece[] | undefined, theirs: SheetPiece[] | undefined, from = start) => {
      const before = sheet(from)
      const [a, b] = [mine, theirs].map((pieces) => ({ ...before, pieces }))
      const heard = (own: SpriteSetData, data: SpriteSetData) => {
        const { payload } = createSpriteSetUpdateOp({ peerId: 'p', seq: 0, data, before })
        const merged = applySpriteSetUpdate(own, payload)
        expect(applySpriteSetUpdate(merged, payload)).toStrictEqual(merged)
        return merged.pieces
      }
      const [one, other] = [heard(a, b), heard(b, a)]
      expect(one).toStrictEqual(other)
      return one
    }

    await it('keeps the pictures of both, and leaves the walls and names alone', async () => {
      expect(bothAfter(withPiece(start, TREE), withPiece(start, TENT))).toStrictEqual([TREE, start[0], TENT])
    })

    await it('ends the same for both where their blocks lie on each other', async () => {
      const lower = block(3, 1)
      expect(bothAfter(withPiece(start, lower), withPiece(start, TREE))).toStrictEqual([TREE, start[0]])
    })

    await it('takes one apart while the friend moves its line', async () => {
      expect(bothAfter([], withPiece(start, block(5, 0, 1, 2, 0)))).toStrictEqual([])
    })

    await it('tells a sheet with no pictures from one nobody was asked about', async () => {
      const before = sheet()
      const said = applySpriteSetUpdate(before, { spriteSetId: 'mine', data: sheet([]), before } as never)
      expect(said.pieces).toStrictEqual([])
      const back = applySpriteSetUpdate(sheet([TREE]), {
        spriteSetId: 'mine',
        data: before,
        before: sheet([TREE]),
      } as never)
      expect(back.pieces).toBe(undefined)
    })

    await it('begins with the upper half above the hero, and leaves a picture of one row on the ground', async () => {
      expect([1, 2, 3, 4].map(usualAbove)).toStrictEqual([0, 1, 1, 2])
    })

    await it('takes no picture without an end from a friend, and is quick about one of a file', async () => {
      const endless = { ...TREE, rows: 1e9 }
      const before = sheet()
      const said = applySpriteSetUpdate(before, { spriteSetId: 'mine', data: sheet([endless, TENT]), before } as never)
      expect(said.pieces).toStrictEqual([TENT])
      expect(pieceOfSprite(sheet([endless]), 9)?.y).toBe(1)
    })
  })
}
