/** Several pictures at one look. */

import { describe, expect, it } from '@gjsify/unit'
import { contactSheet } from './contact-sheet.ts'
import { drawing } from './drawing.ts'
import { colourAt, pictureOf } from './picture.ts'

const RED = '#ff0000'
const BLUE = '#0000ff'
const GROUND = '#ffffff'

const block = (width: number, height: number, colour: string) =>
  pictureOf(drawing(new Array<string>(height).fill('x'.repeat(width)), { x: colour }))

export default async () => {
  await describe('a contact sheet', async () => {
    await it('has every picture in its row and column, large, with ground between and around them', async () => {
      const sheet = contactSheet([[block(2, 2, RED), block(1, 2, BLUE)], [block(1, 1, BLUE)]], {
        scale: 3,
        gap: 1,
        ground: GROUND,
      })
      expect([sheet.width, sheet.height]).toStrictEqual([18, 18])
      const at = (column: number, row: number) => colourAt(sheet, column * 3 + 1, row * 3 + 1)
      expect([at(0, 0), at(1, 1), at(2, 2), at(3, 1), at(4, 1), at(5, 1)]).toStrictEqual([
        GROUND,
        RED,
        RED,
        GROUND,
        BLUE,
        GROUND,
      ])
      expect([at(1, 3), at(1, 4), at(4, 4)]).toStrictEqual([GROUND, BLUE, GROUND])
    })

    await it('puts smaller pictures at the lower edge of their row', async () => {
      const sheet = contactSheet([[block(1, 3, RED), block(1, 1, BLUE)]], { scale: 1, gap: 0, ground: GROUND })
      expect([0, 1, 2].map((y) => colourAt(sheet, 1, y))).toStrictEqual([GROUND, GROUND, BLUE])
    })

    await it('mixes what is half clear with the ground, and reads rows that are padded', async () => {
      const padded = { width: 1, height: 2, stride: 8, data: new Uint8Array([0, 0, 255, 255, 9, 9, 9, 9, 0, 0, 0, 0]) }
      const sheet = contactSheet([[block(1, 2, '#ff000080'), padded]], { scale: 1, gap: 0, ground: GROUND })
      expect([colourAt(sheet, 0, 0), colourAt(sheet, 1, 0), colourAt(sheet, 1, 1)]).toStrictEqual([
        '#ff7f7f',
        BLUE,
        GROUND,
      ])
    })
  })
}
