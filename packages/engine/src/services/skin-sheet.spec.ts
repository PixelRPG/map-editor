import { describe, expect, it } from '@gjsify/unit'

import { SKIN_PIECES, SKIN_SHEET_SIZE, skinPieceRect } from './skin-sheet.ts'

export default async () => {
  await describe('skin sheet', async () => {
    await it('has the size the layout is drawn at', async () => {
      expect(SKIN_SHEET_SIZE).toStrictEqual({ width: 144, height: 40 })
      expect(skinPieceRect('window')).toStrictEqual({ x: 0, y: 0, width: 24, height: 24 })
      expect(skinPieceRect('cursor')).toStrictEqual({ x: 120, y: 0, width: 24, height: 24 })
      expect(skinPieceRect('heart')).toStrictEqual({ x: 0, y: 24, width: 16, height: 16 })
      expect(skinPieceRect('more')).toStrictEqual({ x: 112, y: 24, width: 16, height: 16 })
    })

    await it('keeps every piece inside the sheet', async () => {
      const outside = SKIN_PIECES.filter((piece) => {
        const { x, y, width, height } = skinPieceRect(piece)
        return x < 0 || y < 0 || x + width > SKIN_SHEET_SIZE.width || y + height > SKIN_SHEET_SIZE.height
      })
      expect(outside).toStrictEqual([])
    })

    await it('lets no two pieces overlap', async () => {
      const overlaps: string[] = []
      SKIN_PIECES.forEach((first, i) => {
        for (const second of SKIN_PIECES.slice(i + 1)) {
          const a = skinPieceRect(first)
          const b = skinPieceRect(second)
          const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
          if (!apart) overlaps.push(`${first}/${second}`)
        }
      })
      expect(overlaps).toStrictEqual([])
    })
  })
}
