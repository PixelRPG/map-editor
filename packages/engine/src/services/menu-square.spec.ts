import { describe, expect, it } from '@gjsify/unit'

import { type MenuLayout, menuLayout, menuRowRect, menuRowsShown, type MenuWords } from './menu-layout.ts'
import { drawMenuSquare, menuSquareRow } from './menu-square.ts'
import { pixelAdvance } from './pixel-font.ts'

const CAMERA = 'Haltet die Kamera vom Handy auf dieses Bild.'
const SMALL = 'Macht das Fenster größer, dann ist hier ein Bild für die Kamera vom Handy.'
const DETAILS = [
  '',
  'Oder öffnet im Browser:',
  '192.168.178.161:4280',
  'Code: k7m2 x9pq',
  '',
  'Ihr braucht dasselbe WLAN.',
]
const PAGE: MenuWords = {
  title: 'An einem anderen Gerät',
  rows: [
    { label: 'Zurück' },
    { label: CAMERA, details: DETAILS.map((text) => ({ text })), square: { fields: 25, instead: SMALL } },
    { label: 'Mit dem Maker? Dann steht das Spiel dort auf der Startseite.' },
    { label: 'Wir warten auf jemanden …' },
  ],
}
const lay = (width: number, height: number, ratio = 1): MenuLayout =>
  menuLayout({ viewport: { width, height }, ratio }, PAGE, pixelAdvance)
/** CSS pixels a field is wide; 0 without a square. */
const field = (layout: MenuLayout, ratio = 1) => ((layout.rows[1].square?.field ?? 0) * layout.k) / ratio

export default async () => {
  await describe('the row with a square for a camera', async () => {
    await it('has its words beside it on a wide screen and below on a narrow one', async () => {
      const [wide, phone] = [lay(1280, 720), lay(360, 640)]
      expect(wide.rows[1].square?.words.isBeside).toBe(true)
      expect(phone.rows[1].square?.words.isBeside).toBe(false)
      for (const layout of [wide, phone]) {
        expect(layout.lastFirst).toBe(0)
        expect(layout.rows[1].label.at(-1)).toBe('Ihr braucht dasselbe WLAN.')
      }
      expect([field(wide), field(phone)]).toStrictEqual([12, 6])
      // A phone draws three of its own for each.
      expect(field(lay(1080, 1920, 3), 3)).toBe(6)
    })

    await it('is whole or not there at all, and the way back stays, however small the window', async () => {
      const seen: string[] = []
      for (let width = 200; width <= 1000; width += 40)
        for (let height = 120; height <= 800; height += 40) {
          const layout = lay(width, height)
          const { square, label, height: high } = layout.rows[1]
          const back = menuRowRect(layout, 0, 0)
          if (back.y < 0 || back.y + back.height > height) seen.push(`${width}x${height}: no way back`)
          if (!square) {
            if (!label.join(' ').startsWith('Macht das Fenster')) seen.push(`${width}x${height}: nobody says why`)
            continue
          }
          const row = menuRowRect(layout, 1, 0)
          const [x, y] = [row.x + square.x * layout.k, row.y + square.y * layout.k]
          const size = square.size * layout.k
          const isWhole = x >= 0 && y >= 0 && x + size <= width && y + size <= height && square.y + square.size <= high
          if (!isWhole || menuRowsShown(layout, 0) < 2) seen.push(`${width}x${height}: cut`)
          if (square.size !== 33 * square.field) seen.push(`${width}x${height}: no edge`)
        }
      expect(seen).toStrictEqual([])
    })

    await it('lets the words go before it gets small, and is gone before it cannot be read', async () => {
      const request = { fields: 25, words: [CAMERA, ...DETAILS], width: 300, wrap: (text: string) => [text] }
      const at = (height: number) => {
        const row = menuSquareRow({ ...request, room: { withAll: height, alone: height } })
        return row && [row.square.field, row.lines.length]
      }
      expect([400, 240, 180, 130, 100, 70, 60].map(at)).toStrictEqual([
        [6, 7],
        [4, 7],
        [4, 7],
        [3, 1],
        [3, 1],
        [2, 0],
        null,
      ])
    })

    await it('is black on white, with four light fields around it', async () => {
      const drawn: unknown[] = []
      const ctx = {
        fillStyle: '',
        fillRect(...at: number[]) {
          drawn.push([this.fillStyle, ...at])
        },
      } as unknown as CanvasRenderingContext2D
      const square = { field: 3, size: 30, x: 10, y: 5, words: { x: 0, y: 0, width: 0, isBeside: false } }
      drawMenuSquare(ctx, ['# ', '##'], square, 2)
      expect(drawn).toStrictEqual([
        ['#ffffff', 20, 10, 60, 60],
        ['#000000', 44, 34, 6, 6],
        ['#000000', 44, 40, 12, 6],
      ])
    })
  })
}
