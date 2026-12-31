import { describe, expect, it } from '@gjsify/unit'

import { drawing } from './drawing.ts'
import { emptyPicture, partOf, scaledUp, sideBySide, tiled, withLaidOn } from './montage.ts'
import { colourAt, drawingOf, type Picture, pictureOf } from './picture.ts'

const C = { a: '#ff0000', b: '#0000ff', c: '#00ff00' }
const pair = pictureOf(drawing(['ab', 'b.'], C))
const rowsOf = (picture: Picture) => drawingOf(picture, C).rows

export default async () => {
  await describe('pictures put together', async () => {
    await it('makes every pixel a square', async () => {
      expect(rowsOf(scaledUp(pair, 2))).toStrictEqual(['aabb', 'aabb', 'bb..', 'bb..'])
    })

    await it('lays a tile side by side until the picture is full', async () => {
      expect(rowsOf(tiled(pair, { width: 3, height: 3 }))).toStrictEqual(['aba', 'b.b', 'aba'])
    })

    await it('lays one on the other, leaves out what goes over the edge and the one below as it was', async () => {
      const below = pictureOf(drawing(['cc', 'cc'], C))
      const laid = withLaidOn(below, [
        { place: { row: 0, column: 0 }, picture: pair },
        { place: { row: 1, column: -1 }, picture: pair },
      ])
      expect(rowsOf(laid)).toStrictEqual(['ab', 'bc'])
      expect(rowsOf(below)).toStrictEqual(['cc', 'cc'])
    })

    await it('mixes what one sees through', async () => {
      const veil = pictureOf(drawing(['v'], { v: '#00000080' }))
      const red = pictureOf(drawing(['a'], C))
      const [mixed, alone] = [red, emptyPicture({ width: 1, height: 1 })].map((below) =>
        colourAt(withLaidOn(below, [{ place: { row: 0, column: 0 }, picture: veil }]), 0, 0),
      )
      expect(mixed).toBe('#7f0000')
      expect(alone).toBe('#00000080')
    })

    await it('cuts a part out, also of a picture with padded rows', async () => {
      const padded = { data: Uint8Array.from([...Array(12).fill(9), 255, 0, 0, 255, 7, 7, 7, 7, 1, 1, 1, 1]) }
      const part = partOf(
        { ...padded, width: 2, height: 2, stride: 12 },
        { row: 1, column: 0 },
        { width: 1, height: 1 },
      )
      expect(rowsOf(part)).toStrictEqual(['a'])
      expect(rowsOf(scaledUp(partOf(pair, { row: 0, column: 1 }, { width: 1, height: 2 }), 1))).toStrictEqual([
        'b',
        '.',
      ])
    })

    await it('begins a new row where the next picture would be too far right', async () => {
      const wide = pictureOf(drawing(['aaa'], C))
      const sheet = sideBySide([pair, pair, wide], 5, 1)
      expect([sheet.width, sheet.height]).toStrictEqual([5, 4])
      expect(colourAt(sheet, 3, 0)).toBe('#ff0000')
      expect(colourAt(sheet, 2, 3)).toBe('#ff0000')
      expect(colourAt(sheet, 4, 3)).toBe('#fafafa')
    })
  })
}
