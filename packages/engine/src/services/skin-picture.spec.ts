import { describe, expect, it } from '@gjsify/unit'

import { contrastRatio, paintSkinArt, type SkinPicture, textContrast, tintSkin } from './skin-picture.ts'
import {
  SKIN_ICON_SIZE,
  SKIN_PIECE_SIZE,
  SKIN_PIECES,
  SKIN_SHEET_SIZE,
  type SkinPiece,
  skinPieceRect,
} from './skin-sheet.ts'
import { BUILT_IN_SKIN_IDS, builtInSkinArt, resolveUiSkin } from './ui-skin.ts'

const TINTS = ['#d9572b', '#3f8fd0', '#2c2a4a', '#ffff00', '#000000', '#ffffff']

function pixelsIn(picture: SkinPicture, piece: SkinPiece, margin = 0): number[][] {
  const { x, y, width, height } = skinPieceRect(piece)
  const pixels: number[][] = []
  for (let row = y + margin; row < y + height - margin; row++) {
    for (let column = x + margin; column < x + width - margin; column++) {
      const i = (row * picture.width + column) * 4
      pixels.push([...picture.data.slice(i, i + 4)])
    }
  }
  return pixels
}

const shape = (picture: SkinPicture, piece: SkinPiece) =>
  pixelsIn(picture, piece)
    .map(([, , , alpha]) => (alpha ? '#' : '.'))
    .join('')

const contrastOn = (picture: SkinPicture, piece: SkinPiece, hex: string) =>
  textContrast(picture, piece, resolveUiSkin(undefined).insets, hex)

export default async () => {
  await describe('contrastRatio', async () => {
    await it('runs from 1 to 21', async () => {
      expect(contrastRatio([0, 0, 0], [0, 0, 0])).toBe(1)
      expect(Math.round(contrastRatio([0, 0, 0], [255, 255, 255]))).toBe(21)
    })
  })

  for (const id of BUILT_IN_SKIN_IDS) {
    const art = builtInSkinArt(id)
    const picture = paintSkinArt(art)
    const { palette } = resolveUiSkin({ base: id })

    await describe(`the skin "${id}"`, async () => {
      await it('is drawn in full: every row, every piece, no letter without a colour', async () => {
        const size = (rows: readonly string[]) => rows.map((row) => row.replaceAll(' ', '').length)
        expect(size(art.pieces)).toStrictEqual(new Array(SKIN_PIECE_SIZE).fill(SKIN_SHEET_SIZE.width))
        expect(size(art.icons)).toStrictEqual(new Array(SKIN_ICON_SIZE).fill(9 * SKIN_ICON_SIZE))
        const letters = (rows: readonly string[]) => [...new Set(rows.join('').replace(/[ .]/g, ''))].sort()
        expect(letters(art.pieces)).toStrictEqual(Object.keys(art.pieceColours).sort())
        expect(letters(art.icons)).toStrictEqual(Object.keys(art.iconColours).sort())
        expect(SKIN_PIECES.filter((piece) => !shape(picture, piece).includes('#'))).toStrictEqual([])
      })

      await it('tells a full heart from an empty one without its colour', async () => {
        const middle = (piece: SkinPiece) => pixelsIn(picture, piece)[7 * SKIN_ICON_SIZE + 7]
        const [[r, g, b, full], [er, eg, eb, empty]] = [middle('heart'), middle('heart-empty')]
        // No map shows through either.
        expect([full, empty]).toStrictEqual([255, 255])
        expect(contrastRatio([r, g, b], [er, eg, eb])).toBeGreaterThan(3)
      })

      await it('tells a pressed button by shape', async () => {
        expect(shape(picture, 'button') === shape(picture, 'button-down')).toBe(false)
      })

      await it('keeps its text readable, whatever the tint', async () => {
        for (const drawn of [picture, ...TINTS.map((tint) => tintSkin(picture, tint))]) {
          expect(contrastOn(drawn, 'window', palette.text)).toBeGreaterThan(7)
          expect(contrastOn(drawn, 'window', palette.dim)).toBeGreaterThan(4.5)
          expect(contrastOn(drawn, 'window', palette.accent)).toBeGreaterThan(4.5)
          expect(contrastOn(drawn, 'plate', palette.text)).toBeGreaterThan(7)
          for (const piece of ['button', 'button-down'] as const) {
            expect(contrastOn(drawn, piece, palette.text)).toBeGreaterThan(4.5)
          }
          for (const piece of ['tab', 'cursor'] as const) {
            expect(contrastOn(drawn, piece, palette.shadow)).toBeGreaterThan(4.5)
          }
        }
      })
    })
  }

  await describe('tintSkin', async () => {
    const picture = paintSkinArt(builtInSkinArt('wood'))

    await it('recolours the window pieces and leaves the icons and the original alone', async () => {
      const before = picture.data.slice()
      const blue = tintSkin(picture, '#3f8fd0')
      const icons = SKIN_PIECE_SIZE * picture.width * 4
      expect([...picture.data]).toStrictEqual([...before])
      expect([...blue.data.slice(icons)]).toStrictEqual([...before.slice(icons)])
      const [r, , b] = pixelsIn(blue, 'window', 8)[0]
      expect(b > r).toBe(true)
      expect(shape(blue, 'window')).toBe(shape(picture, 'window'))
    })
  })
}
