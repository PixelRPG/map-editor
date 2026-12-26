/** A page of a menu on every kind of screen: in the middle, whole, with rows a thumb can hit. */
import { describe, expect, it } from '@gjsify/unit'

import { pauseMenu } from './menu-build.ts'
import {
  type MenuLayout,
  type MenuLayoutRequest,
  menuFirstDragged,
  menuFirstFor,
  MENU_ICON_GAP,
  MENU_PICTURE_SIZE,
  MENU_PICTURE_X,
  menuLayout,
  menuLineWidth,
  menuRowLines,
  menuRowRect,
  menuRowsShown,
  menuStep,
  type MenuStep,
  type MenuWords,
  roomyMenuLayout,
} from './menu-layout.ts'
import { pixelAdvance } from './pixel-font.ts'
import { SKIN_ICON_SIZE } from './skin-sheet.ts'
import { TOUCH_MIN_TARGET } from './touch-layout.ts'
import { overlaps, type UiRect } from './ui-anchor.ts'

const SIZES = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 640, height: 360 },
  { width: 1280, height: 720 },
]

const text = (words: unknown, language: 'en' | 'de') => (words as Record<string, string>)[language]
const paused = (language: 'en' | 'de'): MenuWords => {
  const { title, rows } = pauseMenu()
  return { title: text(title, language), rows: rows.map(({ label }) => ({ label: text(label, language) })) }
}
const REASON = 'You can do this as soon as everybody in the room has stopped talking'
const long = (count = 12): MenuWords => ({
  title: 'A long page',
  rows: Array.from({ length: count }, (_, i) => ({ label: `Row ${i + 1}`, reason: i === 4 ? REASON : undefined })),
})
const lay = (request: MenuLayoutRequest, words: MenuWords) => menuLayout(request, words, pixelAdvance)

/** The rows on screen while `first` is the first. */
const shown = (layout: MenuLayout, first: number): UiRect[] =>
  Array.from({ length: menuRowsShown(layout, first) }, (_, i) => menuRowRect(layout, first + i, first))
const inside = (inner: UiRect, outer: UiRect) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

export default async () => {
  await describe('menu layout', async () => {
    await it('makes the words of a page on its own large where the screen has room', async () => {
      const title: MenuWords = {
        title: 'Wo ist Pünktchen?',
        rows: ['Neues Spiel', 'Einstellungen', 'Mitwirkende'].map((label) => ({ label })),
      }
      const roomy = (viewport: { width: number; height: number }, ratio: number, words = title) => {
        const layout = roomyMenuLayout({ viewport, ratio }, words, pixelAdvance)
        expect(inside(layout.window, { x: 0, y: 0, ...viewport })).toBe(true)
        return layout.k
      }
      expect(SIZES.map((size) => roomy(size, 1))).toStrictEqual([2, 2, 2, 2])
      expect(roomy({ width: 1080, height: 1920 }, 3)).toBe(5)
      // Rows that would have to move, or a name that would need a second line.
      expect(roomy({ width: 360, height: 640 }, 1, long())).toBe(1)
      expect(roomy({ width: 360, height: 640 }, 1, { ...title, title: 'The long way home to the old mill' })).toBe(1)
    })

    await it('keeps the place of the pictures free of words, on every screen', async () => {
      for (const viewport of SIZES) {
        const words = { ...long(3), rows: [{ label: 'A very long name for a thing in a bag, longer than a line' }] }
        const layout = lay({ viewport, ratio: 1 }, { ...words, hasPictures: true })
        const widest = Math.max(...menuRowLines(layout.rows[0]).map((line) => menuLineWidth(line, pixelAdvance)))
        const left = (layout.list.width / layout.k - widest) / 2
        expect(left >= MENU_PICTURE_X + MENU_PICTURE_SIZE).toBe(true)
        expect(layout.rows[0].height >= MENU_PICTURE_SIZE).toBe(true)
      }
    })

    await it('keeps a small page off what the host has in the corner of a low picture', async () => {
      const viewport = { x: 20, y: 0, width: 320, height: 180, k: 1 }
      const free = lay({ viewport, ratio: 1 }, paused('en')).window
      const toolbar = { x: 160, y: 0, width: 200, height: 70 }
      const { window } = lay({ viewport, ratio: 1, reserved: [toolbar] }, paused('en'))
      expect(free.y < 70).toBe(true)
      expect([window.x, window.y]).toStrictEqual([free.x, 70])
      expect(window.y + window.height <= 180).toBe(true)
    })

    for (const { width, height } of SIZES) {
      for (const language of ['en', 'de'] as const) {
        await it(`has the whole pause page in the middle at ${width}×${height} in ${language}`, async () => {
          for (const ratio of [1, 1.5, 2, 3]) {
            for (const bottom of [0, 60]) {
              const viewport = { width: width * ratio, height: height * ratio }
              const inset = { bottom: bottom * ratio }
              const layout = lay({ viewport, inset, ratio }, paused(language))
              const { k, window, lastFirst } = layout
              const [row, ...others] = shown(layout, 0)
              expect([others.length, lastFirst]).toStrictEqual([0, 0])
              expect(row.height >= TOUCH_MIN_TARGET * ratio && row.width >= TOUCH_MIN_TARGET * ratio).toBe(true)
              expect(row.x > window.x && row.y > window.y && inside(row, window)).toBe(true)
              expect(inside(window, { x: 0, y: 0, ...viewport, height: viewport.height - inset.bottom })).toBe(true)
              // In the middle, but for the pixels that keep it on the grid.
              expect(Math.abs(2 * window.x + window.width - viewport.width) <= 3 * k).toBe(true)
              expect(Math.abs(2 * window.y + window.height - viewport.height + inset.bottom) <= 3 * k).toBe(true)
            }
          }
        })
      }

      await it(`moves twelve rows through a window that stays in the safe area at ${width}×${height}`, async () => {
        for (const ratio of [1, 1.5, 2, 3]) {
          const viewport = { width: width * ratio, height: height * ratio }
          const inset = { top: 20 * ratio, bottom: 40 * ratio }
          const layout = lay({ viewport, inset, ratio }, long())
          const safe = { x: 0, y: inset.top, width: viewport.width, height: viewport.height - inset.top - inset.bottom }
          expect(inside(layout.window, safe)).toBe(true)
          expect(layout.lastFirst > 0).toBe(true)
          const seen = new Set<number>()
          for (let first = 0; first <= layout.lastFirst; first++) {
            const rows = shown(layout, first)
            rows.forEach((row, i) => {
              seen.add(first + i)
              expect(inside(row, layout.list) && inside(row, layout.window)).toBe(true)
              expect(row.height >= TOUCH_MIN_TARGET * ratio).toBe(true)
              expect(rows.some((other, j) => j !== i && overlaps(row, other))).toBe(false)
            })
          }
          expect(seen.size).toBe(12)
        }
      })
    }

    await it('makes a long page lower rather than putting it under the toolbar of the host', async () => {
      const viewport = { width: 360, height: 640 }
      const toolbar = { x: 0, y: 0, width: 360, height: 120 }
      const free = lay({ viewport, ratio: 1 }, long())
      const layout = lay({ viewport, ratio: 1, reserved: [toolbar] }, long())
      expect(overlaps(free.window, toolbar)).toBe(true)
      expect(overlaps(layout.window, toolbar)).toBe(false)
      expect(menuRowsShown(layout, 0) > 1).toBe(true)
    })

    await it('writes the whole reason under a label, and shows at least one row in the lowest picture', async () => {
      const { rows } = lay({ viewport: { width: 360, height: 640 }, ratio: 1 }, long())
      expect(rows[4].reason.join(' ')).toBe(REASON)
      expect(rows[4].height > rows[3].height).toBe(true)
      const low = lay({ viewport: { width: 160, height: 90, k: 1 }, ratio: 1 }, long())
      for (let first = 0; first <= low.lastFirst; first++) expect(menuRowsShown(low, first)).toBe(1)
      expect(low.lastFirst).toBe(11)
    })

    await it('has a line for what else there is about a row, its icon in the width, before a long label', async () => {
      const hero = (label: string) => ({
        rows: [{ label, details: [{ icon: 'heart' as const, text: '12/20, Level 3' }, { text: 'Spear' }] }],
      })
      const phone = { viewport: { width: 360, height: 640 }, ratio: 1 }
      const [row] = lay(phone, hero('Ana')).rows
      expect(menuRowLines(row)).toStrictEqual([
        { text: 'Ana' },
        { icon: 'heart', text: '12/20, Level 3' },
        { text: 'Spear' },
      ])
      expect(
        menuLineWidth(row.details[0], pixelAdvance) - menuLineWidth({ text: '12/20, Level 3' }, pixelAdvance),
      ).toBe(SKIN_ICON_SIZE + MENU_ICON_GAP)
      const low = lay({ viewport: { width: 200, height: 110, k: 1 }, ratio: 1 }, hero(REASON)).rows[0]
      expect(low.details.length > 0 && low.label.length > 0).toBe(true)
      expect(low.height <= 110).toBe(true)
    })

    await it('has four heroes in a phone without a finger to move them', async () => {
      const worn = 'Holzstock, Grüner Umhang, Glücksklee'
      const heroes = ['Ana', 'Ben', 'Cleo', 'Dilan'].map((label) => ({
        label,
        details: [{ icon: 'heart' as const, text: '12/20, Stufe 12' }, { text: worn }],
      }))
      const words = { title: 'Team', rows: [{ label: 'Zurück' }, ...heroes] }
      const layout = lay({ viewport: { width: 360, height: 640 }, ratio: 1 }, words)
      expect(layout.lastFirst).toBe(0)
      for (const row of layout.rows.slice(1)) {
        const [, ...lines] = row.details
        expect(lines.map(({ text }) => text).join(' ')).toBe(worn)
      }
    })

    await it('moves the rows no further than the cursor needs', async () => {
      const layout = lay({ viewport: { width: 640, height: 360 }, ratio: 1 }, long())
      const count = menuRowsShown(layout, 0)
      expect(menuFirstFor(layout, 0, count - 1)).toBe(0)
      expect(menuFirstFor(layout, 0, 11)).toBe(layout.lastFirst)
      expect(menuFirstFor(layout, layout.lastFirst, 11)).toBe(layout.lastFirst)
      expect(menuFirstFor(layout, layout.lastFirst, 0)).toBe(0)
    })

    await it('follows a finger by whole rows, and stops at both ends', async () => {
      const layout = lay({ viewport: { width: 640, height: 360 }, ratio: 1 }, long())
      const pitch = layout.rows[1].top * layout.k
      expect(menuFirstDragged(layout, 0, -pitch * 0.4)).toBe(0)
      expect(menuFirstDragged(layout, 0, -pitch)).toBe(1)
      expect(menuFirstDragged(layout, 1, pitch)).toBe(0)
      expect(menuFirstDragged(layout, 0, 500)).toBe(0)
      expect(menuFirstDragged(layout, 0, -5000)).toBe(layout.lastFirst)
    })
  })

  await describe('a press up or down', async () => {
    const small = { viewport: { width: 640, height: 360 }, ratio: 1 }
    /** Every row that was on screen, and the rows the cursor stood on in sight, for `presses` presses. */
    const walk = (layout: MenuLayout, stops: readonly number[], from: MenuStep, by: -1 | 1, presses: number) => {
      const see = (first: number) => Array.from({ length: menuRowsShown(layout, first) }, (_, i) => first + i)
      const seen = new Set(see(from.first))
      const stood: number[] = []
      let at = from
      for (let i = 0; i < presses; i++) {
        at = menuStep(layout, at, by, (row) => stops.includes(row))
        const now = see(at.first)
        for (const row of now) seen.add(row)
        if (now.includes(at.cursor) && at.cursor !== stood.at(-1)) stood.push(at.cursor)
      }
      return { at, seen: seen.size, stood }
    }

    await it('goes past words, around both ends', async () => {
      const layout = lay({ viewport: { width: 1280, height: 720 }, ratio: 1 }, long(5))
      expect(layout.lastFirst).toBe(0)
      const start = { cursor: 1, first: 0 }
      expect(walk(layout, [1, 3], start, 1, 3).stood).toStrictEqual([3, 1, 3])
      expect(walk(layout, [1, 3], start, -1, 2).stood).toStrictEqual([3, 1])
      expect(walk(layout, [1], start, 1, 2).at).toStrictEqual(start)
      expect(walk(layout, [], { cursor: 0, first: 0 }, 1, 2).at).toStrictEqual({ cursor: 0, first: 0 })
    })

    await it('shows all words of a long page, and comes back to its only button', async () => {
      const layout = lay(small, long(12))
      expect(layout.lastFirst > 2).toBe(true)
      const start = { cursor: 0, first: 0 }
      const down = walk(layout, [0], start, 1, layout.lastFirst)
      expect([down.at.first, down.seen]).toStrictEqual([layout.lastFirst, 12])
      expect(menuStep(layout, down.at, 1, (row) => row === 0)).toStrictEqual(start)
      expect(walk(layout, [0], down.at, -1, layout.lastFirst).at).toStrictEqual(start)
      expect(menuStep(layout, start, -1, (row) => row === 0)).toStrictEqual({ cursor: 0, first: layout.lastFirst })
    })

    await it('jumps over no words it has not shown, both ways', async () => {
      const layout = lay(small, long(12))
      for (const [from, to, by] of [
        [{ cursor: 0, first: 0 }, 11, 1],
        [{ cursor: 11, first: layout.lastFirst }, 0, -1],
      ] as const) {
        let presses = 1
        while (walk(layout, [0, 11], from, by, presses).at.cursor !== to && presses < 12) presses++
        expect([walk(layout, [0, 11], from, by, presses).seen, presses < 12]).toStrictEqual([12, true])
      }
    })

    await it('takes one press per button, however long the page is', async () => {
      const layout = lay(small, long(12))
      const all = Array.from({ length: 12 }, (_, i) => i)
      expect(walk(layout, all, { cursor: 0, first: 0 }, 1, 12).stood).toStrictEqual([...all.slice(1), 0])
      expect(walk(layout, all, { cursor: 0, first: 0 }, -1, 11).stood).toStrictEqual(all.slice(1).reverse())
    })
  })
}
