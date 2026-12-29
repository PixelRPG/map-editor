/**
 * The sizes the import dialog starts with. Needs GTK and a display, so it
 * skips (counted as ignored) under headless runners.
 */

import { describe, expect, it } from '@gjsify/unit'

import type { SheetPicture } from './sheet-profile.ts'
import { type Colour, figureSheet, tileSheet, withGaps } from './sheet-pictures.test-data.ts'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
const STARTER = '../../games/blank-starter/spritesets/roguelike.png'
const VILLAGE = '../../games/harvest/spritesets/village.png'
const KITCHEN = '../../games/harvest/spritesets/kitchen.png'

/** `count` × `count` dark ovals with white paper around each. */
function onPaper(width: number, height: number, count: number): SheetPicture {
  const data = new Uint8Array(width * height * count * count * 4).fill(255)
  for (let y = 0; y < height * count; y++) {
    for (let x = 0; x < width * count; x++) {
      const across = ((x % width) + 0.5 - width / 2) / (width * 0.3)
      const down = ((y % height) + 0.5 - height / 2) / (height * 0.375)
      if (across ** 2 + down ** 2 < 1) data.fill(60, (y * width * count + x) * 4, (y * width * count + x) * 4 + 3)
    }
  }
  return { data, width: width * count, height: height * count }
}

/** A page with a dark figure from each `x`, `width` px wide, and white paper around them. */
function page(width: number, ...figures: [x: number, width: number][]): SheetPicture {
  const data = new Uint8Array(width * 700 * 4).fill(255)
  for (let y = 100; y < 600; y++) {
    for (const [x, w] of figures)
      for (let i = x; i < x + w; i++) data.fill(60, (y * width + i) * 4, (y * width + i) * 4 + 3)
  }
  return { data, width, height: 700 }
}

export default async () => {
  await describe('import dialog: starts on the guess', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    const probe = isGjs ? await import('./sprite-set-import-dialog.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the size fields')
      return
    }

    /** Twenty pictures in a row, each 16 × 32 px. */
    const aFigure = () => probe.pictureFile(figureSheet(20, 1, 16, 32))

    await it('takes over size and gutters, and opens the numbers for an unsure picture', async () => {
      const seen = probe.runImport('tileset', [STARTER, VILLAGE, KITCHEN])
      expect(seen.map(({ slicing }) => slicing)).toStrictEqual([
        [16, 16, 1, 0],
        [16, 16, 0, 0],
        [16, 16, 0, 0],
      ])
      expect(seen.map(({ byHandOpen }) => byHandOpen)).toStrictEqual([false, true, false])
    })

    await it('fits a figure and its collision box', async () => {
      expect(probe.runImport('character', [aFigure()])).toStrictEqual([
        { slicing: [16, 32, 0, 0], colliderHeight: 32, byHandOpen: false },
      ])
    })

    await it('stores the gaps and the border it found', async () => {
      const pink: Colour = [255, 0, 255, 255]
      const figure = withGaps(figureSheet(4, 4, 16, 16), 16, 16, { spacing: 1, margin: 0 })
      const tiles = tileSheet({ size: 16, columns: 8, rows: 6, spacingX: 2, spacingY: 2, margin: 2, gutter: pink })
      const stored = [probe.importPicture('character', figure), probe.importPicture('tileset', tiles)]
      expect(stored.map((set) => [set?.columns, set?.rows, set?.spriteWidth, set?.spacing, set?.margin])).toStrictEqual(
        [
          [4, 4, 16, 1, 0],
          [8, 6, 16, 2, 2],
        ],
      )
      expect(stored[0]?.characterAnimations?.length).toBe(8)
    })

    await it('makes one small figure of a large drawing', async () => {
      const drawing = { asksForSize: true, asksForCollision: false, grid: [1, 1], roles: 8 }
      // Without the air around it: a quarter of 1080 × three quarters of 1440.
      const small = { cell: [48, 192], stored: [48, 192] }
      expect(probe.importDrawing(1080, 1440)).toStrictEqual({ ...drawing, ...small, worldHeight: 24 })
      expect(probe.importDrawing(1080, 1440, 2)).toStrictEqual({ ...drawing, ...small, worldHeight: 48 })
    })

    await it('leaves pixel art its pixels, and its size until somebody says', async () => {
      const own = { asksForSize: true, asksForCollision: false, grid: [1, 1], roles: 8, cell: [32, 40], stored: null }
      expect(probe.importDrawing(32, 40)).toStrictEqual({ ...own, worldHeight: undefined })
      // "As it was drawn" comes before the usual sizes.
      expect(probe.importDrawing(32, 40, 4)).toStrictEqual({ ...own, worldHeight: 72 })
    })

    await it('takes the paper from a drawing, and leaves it when somebody says so', async () => {
      const asked = { asks: true, goes: true }
      // The oval is 24 × 36 px on a paper of 40 × 48 px, and stands on its feet.
      const gone = { ...asked, cell: [24, 36], worldHeight: undefined, stored: [24, 36], cornerIsClear: true }
      expect(probe.importOnPaper('character', onPaper(40, 48, 1))).toStrictEqual(gone)
      const kept = { ...asked, cell: [40, 48], worldHeight: undefined, stored: null, cornerIsClear: null }
      expect(probe.importOnPaper('character', onPaper(40, 48, 1), false)).toStrictEqual(kept)
    })

    await it('measures a large drawing without the air that is left where the paper was', async () => {
      // The oval is 120 × 180 px on a paper of 200 × 240 px: all of it stands as tall as the hero.
      const large = probe.importOnPaper('character', onPaper(200, 240, 1))
      expect(large).toMatchObject({ cell: [120, 180], stored: [120, 180], worldHeight: 24 })
    })

    await it('never takes it from tiles, and from a sheet only when somebody says so', async () => {
      const sheet = onPaper(16, 24, 4)
      const kept = { goes: false, stored: null, cornerIsClear: null }
      expect(probe.importOnPaper('tileset', sheet)).toMatchObject({ ...kept, asks: false })
      expect(probe.importOnPaper('character', sheet)).toMatchObject({ ...kept, asks: true })
      const gone = { cell: [16, 24], stored: [64, 96], cornerIsClear: true }
      expect(probe.importOnPaper('character', sheet, true)).toMatchObject(gone)
    })

    await it('makes an upright PNG of a photo, and says when it cannot read a file', async () => {
      for (const kind of ['character', 'tileset'] as const) {
        const [photo, nonsense] = probe.importPhoto(kind)
        expect(photo).toStrictEqual({ png: [20, 40], isUnreadable: false })
        // The photo from before is still there.
        expect(nonsense).toStrictEqual({ png: [20, 40], isUnreadable: true })
      }
    })

    await it('is never wider than a phone, however large the picture', async () => {
      for (const [width, height] of [
        [1080, 1440],
        [3000, 300],
        [300, 3000],
      ]) {
        expect(probe.importWidth('character', width, height) <= 360).toBe(true)
        expect(probe.importWidth('tileset', width, height) <= 360).toBe(true)
      }
    })

    await it('hands out eight roles that walk', async () => {
      const animations = probe.importFigure(aFigure())
      expect(animations.length).toBe(8)
      const walkDown = animations.find(({ id }) => id === 'walk-down')
      expect(walkDown?.frames.map((frame) => frame.spriteId)).toStrictEqual([6, 7, 8, 9])
    })

    await it('turns the directions when the figure looks the wrong way', async () => {
      const walkDown = probe.importFigure(aFigure(), 1).find(({ id }) => id === 'walk-down')
      expect(walkDown?.frames[0].spriteId).not.toBe(6)
    })

    const strip = { grid: [2, 1], isSmall: true, fits: true }
    const steps = (...sprites: number[]) => sprites.map((spriteId) => ({ spriteId, duration: 200 }))

    await it('makes one figure that walks of two files, chosen at once or one after the other', async () => {
      const files = [page(500, [100, 250]), page(500, [80, 300])]
      const one = { ...strip, name: 'Dog', summary: '2 pictures', walk: steps(0, 1) }
      expect(probe.importDrawings(files)).toMatchObject(one)
      expect(probe.importDrawings(files, { first: 1 })).toMatchObject(one)
    })

    await it('sees two figures on one page, and offers one drawing beside it', async () => {
      const both = page(1200, [100, 200], [600, 480])
      expect(probe.importDrawings([both])).toMatchObject({ ...strip, others: 1, walk: steps(0, 1) })
      const whole = { others: 1, summary: 'One drawing', grid: [1, 1], isSmall: true, walk: steps(0) }
      expect(probe.importDrawings([both], { other: 0 })).toMatchObject({ ...whole, walk: [{ spriteId: 0 }] })
    })

    await it('keeps the paper away and the picture small when the size is set by hand', async () => {
      // One figure, so it starts as one drawing; the cut goes through the middle of the page.
      const seen = probe.importDrawings([page(1000, [150, 250], [620, 60])], { width: 500 })
      expect(seen).toMatchObject({ ...strip, summary: '2 pictures' })
      const file = probe.importDrawings([page(1000, [150, 250], [620, 60])])
      expect(file).toMatchObject({ summary: 'One drawing', isSmall: true })
      expect(seen.cornerIsClear).toBe(true)
    })

    await it('offers no cut of a large page into crumbs', async () => {
      // A house and three narrow trees: neither one drawing nor pictures of one figure.
      const seen = probe.importDrawings([page(2160, [100, 600], [900, 200], [1300, 200], [1700, 200])])
      // Four pictures as they stand, or one: no cut through any of them.
      expect(seen.others).toBe(1)
    })

    await it('shows a typed number after a moment, and Enter only takes it', async () => {
      expect(await probe.typeWidth(page(1000, [150, 250], [620, 60]), '500', '250')).toStrictEqual({
        typing: 'One drawing',
        typed: '2 pictures',
        isTaken: true,
        entered: '4 pictures',
        imported: 0,
      })
    })

    await it('leaves a size typed by hand alone', async () => {
      expect(probe.runImport('tileset', [STARTER], 24)[0].slicing).toStrictEqual([24, 16, 0, 0])
    })
  })
}
