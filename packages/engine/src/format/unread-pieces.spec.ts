/** One wrong picture of a sheet costs that picture: the sheet opens, says which one it is, and still has it after a save. */

import { describe, expect, it } from '@gjsify/unit'
import { applySpriteSetUpdate } from '../sync/project-operations.ts'
import type { SheetPiece } from '../types/data/SpriteSetData.ts'
import { withPiece } from '../resource/sheet-piece.ts'
import { SpriteSetFormat } from './SpriteSetFormat.ts'
import { keepingUnreadPieces, unreadPiecesOf } from './unread-pieces.ts'

const TREE = { col: 0, row: 0, columns: 2, rows: 3, above: 2 }
const HOUSE = { col: 4, row: 0, columns: 3, rows: 3 }
const FLAT = { col: 2, row: 1, columns: 1, rows: 0 }
const NOWHERE = { columns: 2, rows: 2 }

const file = (pieces: unknown) => ({
  version: '1.0.0',
  id: 'garden',
  name: 'Garden',
  spriteWidth: 16,
  spriteHeight: 16,
  columns: 8,
  rows: 4,
  sprites: [{ id: 0, col: 0, row: 0 }],
  pieces,
})
const open = (pieces: unknown) => SpriteSetFormat.open(JSON.stringify(file(pieces)))
const written = (sheet: ReturnType<typeof open>) => JSON.parse(SpriteSetFormat.serialize(sheet)).pieces

export default async () => {
  await describe('a sheet with a wrong picture', async () => {
    const all = [TREE, FLAT, HOUSE, NOWHERE, null]

    await it('opens with all the others, and says which ones are wrong', async () => {
      const sheet = open(all)
      expect(sheet.pieces).toStrictEqual([TREE, HOUSE])
      expect(unreadPiecesOf(sheet)).toStrictEqual([
        { index: 1, at: { col: 2, row: 1 }, piece: FLAT },
        { index: 3, at: null, piece: NOWHERE },
        { index: 4, at: null, piece: null },
      ])
      expect(unreadPiecesOf(open([TREE, HOUSE]))).toStrictEqual([])
    })

    await it('is saved with them, also after an edit, ours or that of a friend', async () => {
      const sheet = open(all)
      expect(written(sheet)).toStrictEqual(all)
      const renamed = JSON.parse(JSON.stringify({ ...sheet, name: 'Park' }))
      expect(written(keepingUnreadPieces(sheet, renamed))).toStrictEqual(all)
      const before = JSON.parse(JSON.stringify(sheet))
      expect(written(applySpriteSetUpdate(sheet, { data: renamed, before }))).toStrictEqual(all)
      expect(written(applySpriteSetUpdate(sheet, { data: renamed }))).toStrictEqual(all)
    })

    await it('is well again when somebody says anew that these tiles are one picture', async () => {
      const sheet = open([TREE, FLAT])
      const mended: SheetPiece = { ...FLAT, rows: 2 }
      const now = keepingUnreadPieces(sheet, { ...sheet, pieces: withPiece(sheet.pieces ?? [], mended) })
      expect(unreadPiecesOf(now)).toStrictEqual([])
      expect(written(now)).toStrictEqual([TREE, mended])
    })

    await it('is still refused when more than a picture is wrong', async () => {
      const isRefused = (json: string) => {
        try {
          SpriteSetFormat.open(json)
          return false
        } catch {
          return true
        }
      }
      const whole = file([TREE])
      const broken = [
        file({}),
        file('all'),
        { ...whole, id: undefined },
        { ...whole, sprites: undefined },
        { ...whole, version: undefined },
        { ...whole, worldHeight: -1 },
      ]
      expect(broken.map((sheet) => isRefused(JSON.stringify(sheet)))).toStrictEqual(broken.map(() => true))
      expect(isRefused(JSON.stringify(whole).slice(0, 40))).toBe(true)
      expect(isRefused(JSON.stringify(whole))).toBe(false)
    })
  })
}
