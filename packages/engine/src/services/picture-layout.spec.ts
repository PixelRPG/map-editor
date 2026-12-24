/** Every picture size on the screens people play on, and what the in-game UI makes of it. */

import { describe, expect, it } from '@gjsify/unit'

import { deviceViewport, type UiViewport } from '../utils/pixel-scale.ts'
import { type AskLayout, askLayout } from './ask-layout.ts'
import { type DialogueGeometry, dialogueGeometry } from './dialogue-layout.ts'
import { type PictureLayout, pictureLayout } from './picture-layout.ts'
import { pixelAdvance } from './pixel-font.ts'
import { measureText } from './text-layout.ts'
import { SKIP_LABEL, skipLayout } from './skip-layout.ts'
import { overlaps, placeUi, type UiAnchor, type UiRect, uiSafeArea } from './ui-anchor.ts'
import { touchLayout } from './touch-layout.ts'
import { UI_RESOLUTIONS } from './ui-screen.ts'

const SCREENS = [
  { width: 360, height: 640 },
  { width: 640, height: 360 },
  { width: 1920, height: 1080 },
]
const RATIOS = [1, 1.25, 2, 3]
/** CSS pixels: none, and a notch with a home bar and rounded sides. */
const INSETS = [
  { top: 0, right: 0, bottom: 0, left: 0 },
  { top: 47, right: 21, bottom: 34, left: 13 },
]
const LONG = 'Ja, ich helfe dir gerne bei der Suche nach dem verlorenen Schlüssel im Wald'

const inside = (a: UiRect, b: UiRect): boolean =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height

const surfaceOf = ({ x, y, width, height, uiK }: PictureLayout): UiViewport => ({ x, y, width, height, k: uiK })

const boxRect = (g: DialogueGeometry): UiRect => ({
  x: g.originX,
  y: g.originY,
  width: g.boxWidth * g.k,
  height: (g.boxHeight + 14) * g.k,
})

const scale = ({ x, y, width, height }: UiRect, by: number): UiRect => ({
  x: x * by,
  y: y * by,
  width: width * by,
  height: height * by,
})

const apart = (ask: AskLayout): boolean =>
  ask.rows.every((row, i) => i === 0 || row.y >= ask.rows[i - 1].y + ask.rows[i - 1].height)

export default async () => {
  let narrowest = Number.POSITIVE_INFINITY
  await describe('picture layout', async () => {
    for (const [id, size] of Object.entries(UI_RESOLUTIONS)) {
      for (const screen of SCREENS) {
        for (const ratio of RATIOS) {
          for (const css of INSETS) {
            const viewport = deviceViewport(screen, ratio)
            const inset = {
              top: css.top * ratio,
              right: css.right * ratio,
              bottom: css.bottom * ratio,
              left: css.left * ratio,
            }
            const at = pictureLayout({ viewport, inset, size, ratio })
            const name = `${id} on ${screen.width}x${screen.height} at ${ratio}x, inset ${css.top}`

            await it(`has a whole scale and its place: ${name}`, async () => {
              expect([at.x, at.y, at.width, at.height, at.k].every(Number.isInteger)).toBe(true)
              const left = at.x - inset.left
              const top = at.y - inset.top
              const right = viewport.width - inset.right - at.x - at.width
              const bottom = viewport.height - inset.bottom - at.y - at.height
              expect(Math.min(left, top, right, bottom) >= 0).toBe(true)
              expect(Math.abs(left - right) <= 2).toBe(true)
              if (screen.height > screen.width) expect(top < 1).toBe(true)
              else expect(Math.abs(top - bottom) <= 2).toBe(true)
              // The next scale would not fit; this one shows all of it unless it is the first.
              const room = { width: left + at.width + right, height: top + at.height + bottom }
              expect(size.width * (at.k + 1) > room.width - 1 || size.height * (at.k + 1) > room.height - 1).toBe(true)
              if (at.k > 1) expect([at.width, at.height]).toStrictEqual([size.width * at.k, size.height * at.k])
              expect(at.below.y).toBe(at.y + at.height)
            })

            await it(`keeps the answers off the pause button: ${name}`, async () => {
              // The maker's run toolbar, on an upright screen and on a wide one.
              const toolbar = { x: screen.width - 196, y: 12, width: 184, height: 58 }
              for (const covered of [[], [toolbar]]) {
                const picture = pictureLayout({
                  viewport,
                  inset,
                  size,
                  ratio,
                  covered: covered.map((r) => scale(r, ratio)),
                })
                const box = dialogueGeometry(surfaceOf(picture))
                for (const mouse of [true, false]) {
                  const { pause } = touchLayout({ viewport, inset, covered, picture, ratio, verbs: [], mouse })
                  for (const label of ['Ja', LONG]) {
                    const ask = askLayout(box, Array(4).fill(label), pixelAdvance, [scale(pause, ratio)])
                    expect(ask.rows.filter((row) => overlaps(row, scale(pause, ratio)))).toStrictEqual([])
                    expect(ask.rows.every((row) => inside(row, picture) && row.lines[0].length > 0)).toBe(true)
                    expect(apart(ask)).toBe(true)
                    narrowest = Math.min(narrowest, ask.width / box.k)
                  }
                }
              }
            })

            await it(`holds all in-game UI: ${name}`, async () => {
              const surface = surfaceOf(at)
              const box = dialogueGeometry(surface)
              expect(inside(boxRect(box), at)).toBe(true)
              expect(box.textWidth >= 130).toBe(true)
              for (const label of Object.values(SKIP_LABEL)) {
                expect(inside(skipLayout(box, label, ratio, pixelAdvance), at)).toBe(true)
              }
              for (let count = 1; count <= 4; count++) {
                for (const label of ['Ja', LONG]) {
                  const ask = askLayout(box, Array(count).fill(label), pixelAdvance)
                  expect(ask.rows).toHaveLength(count)
                  expect(ask.rows.every((row) => inside(row, at))).toBe(true)
                  expect(apart(ask)).toBe(true)
                  if (ask.fits) expect(ask.y + ask.height <= box.originY).toBe(true)
                }
              }
              const { safe, originX, originY } = uiSafeArea(surface, at.uiK)
              for (const anchor of ['top-left', 'top-right', 'bottom', 'center'] as UiAnchor[]) {
                const rect = placeUi(anchor, { width: 88, height: 24 }, { x: 8, y: 8 }, safe)
                const drawn = {
                  x: originX + rect.x * at.uiK,
                  y: originY + rect.y * at.uiK,
                  width: rect.width * at.uiK,
                  height: rect.height * at.uiK,
                }
                expect(inside(drawn, at)).toBe(true)
              }
            })
          }
        }
      }
    }

    await it('leaves every answer the width of a few words beside the pause button', async () => {
      expect(narrowest >= 160).toBe(true)
    })

    const PHONE = { width: 360, height: 640 }

    await it('leaves the space under it free on an upright phone', async () => {
      const at = pictureLayout({ viewport: PHONE, size: UI_RESOLUTIONS['320x180'] })
      expect([at.x, at.y, at.k]).toStrictEqual([20, 0, 1])
      expect(at.below).toStrictEqual({ x: 0, y: 180, width: 360, height: 460 })
    })

    await it('starts below a toolbar at the top of an upright screen, at the same scale', async () => {
      const toolbar = { x: 164, y: 12, width: 184, height: 58 }
      const at = (rects: UiRect[], viewport = PHONE, inset = {}) => {
        const { y, k, below } = pictureLayout({ viewport, inset, covered: rects, size: UI_RESOLUTIONS['320x180'] })
        return [y, k, below.y]
      }
      expect(at([toolbar])).toStrictEqual([78, 1, 258])
      // Two of them, in any order; a button far below is not in the way.
      const second = { x: 0, y: 100, width: 60, height: 20 }
      expect(at([second, toolbar])).toStrictEqual([128, 1, 308])
      expect(at([{ x: 280, y: 560, width: 64, height: 64 }])).toStrictEqual([0, 1, 180])
      // No room to go down, and a wide screen, where the picture is in the middle.
      expect(at([toolbar], PHONE, { bottom: 400 })).toStrictEqual([0, 1, 180])
      expect(at([toolbar], { width: 1000, height: 500 })[0]).toBe(70)
    })

    await it('shows the middle of the picture at scale 1 where not even that fits', async () => {
      const at = pictureLayout({ viewport: { width: 300, height: 150 }, size: UI_RESOLUTIONS['384x216'] })
      expect([at.k, at.x, at.y, at.width, at.height]).toStrictEqual([1, 0, 0, 300, 150])
    })

    await it('has text as coarse as the picture, and coarser only where nobody could read that', async () => {
      const uiK = (size: keyof typeof UI_RESOLUTIONS, viewport: { width: number; height: number }, ratio: number) => {
        const at = pictureLayout({ viewport: deviceViewport(viewport, ratio), size: UI_RESOLUTIONS[size], ratio })
        return [at.k, at.uiK]
      }
      expect(uiK('320x180', { width: 1920, height: 1080 }, 1)).toStrictEqual([6, 6])
      expect(uiK('320x180', PHONE, 3)).toStrictEqual([3, 3])
      // Two device pixels per CSS pixel, and only one of them per game pixel.
      expect(uiK('384x216', PHONE, 2)).toStrictEqual([1, 2])
    })

    await it('ignores insets that leave nothing', async () => {
      const at = pictureLayout({ viewport: PHONE, inset: { bottom: 640 }, size: UI_RESOLUTIONS['320x180'] })
      expect([at.width, at.height]).toStrictEqual([320, 180])
    })
  })

  await describe('answers in little room', async () => {
    const box = (id: keyof typeof UI_RESOLUTIONS) =>
      dialogueGeometry(surfaceOf(pictureLayout({ viewport: UI_RESOLUTIONS[id], size: UI_RESOLUTIONS[id] })))

    await it('leaves two short ones at full size in the preset', async () => {
      const ask = askLayout(box('320x180'), ['Ja', 'Nein'], pixelAdvance)
      expect(ask.rows.map((row) => row.height)).toStrictEqual([44, 44])
    })

    await it('stacks four above the question in every size, on whole UI pixels', async () => {
      for (const id of Object.keys(UI_RESOLUTIONS) as (keyof typeof UI_RESOLUTIONS)[]) {
        const ask = askLayout(box(id), ['Ja', LONG, 'Nein', LONG], pixelAdvance)
        expect(ask.fits).toBe(true)
        for (const row of ask.rows) expect((row.height - row.lines.length * 16) % 2).toBe(0)
      }
    })

    await it('ends a cut answer in "…" and gives the chosen one its whole text', async () => {
      const g = box('320x180')
      const answers = (count: number) =>
        Array.from({ length: count }, (_, n) => `${LONG} and then some more about the old mill, number ${n + 1}`)
      const fits = (line: string, width: number) => measureText(line, pixelAdvance) <= width / g.k - 28
      const three = answers(3)
      for (const chosen of [0, 1, 2]) {
        const ask = askLayout(g, three, pixelAdvance, [], chosen)
        for (const [i, row] of ask.rows.entries()) {
          const text = row.lines.join(' ')
          expect(text.endsWith('…')).toBe(i !== chosen)
          if (i === chosen) expect(text).toBe(three[i])
          expect(row.lines.every((line) => fits(line, row.width))).toBe(true)
        }
        expect(ask.y >= 0 && ask.y + ask.height <= g.originY).toBe(true)
      }
      // Four of them need more than the picture has: the chosen one is cut too, and says so.
      for (const row of askLayout(g, answers(4), pixelAdvance, [], 0).rows) {
        expect(row.lines.join(' ').endsWith('…')).toBe(true)
      }
      const short = askLayout(g, ['Ja', 'Nein'], pixelAdvance)
      expect(short.rows.map((row) => row.lines)).toStrictEqual([['Ja'], ['Nein']])
    })

    await it('covers the question before it leaves the picture', async () => {
      const g = dialogueGeometry({ x: 0, y: 0, width: 192, height: 108, k: 1 })
      const ask = askLayout(g, ['Ja', 'Nein', 'Vielleicht', 'Später'], pixelAdvance)
      expect(ask.fits).toBe(false)
      expect(ask.y >= 0 && ask.y + ask.height <= 108).toBe(true)
    })
  })
}
