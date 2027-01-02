/** Pictures that move on a sheet and in a palette. Needs GTK and a display, so it skips (counted as ignored) without them. */

import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** What a picture that moves shows: its two steps, and never the blue one that stands still. */
const STEPS = ['clear', 'red']
const isStep = (colour: string) => STEPS.includes(colour)
const isStill = (colour: string) => colour === 'blue'

export default async () => {
  await describe('pictures that move in the Library and the palette', async () => {
    const probe = isGjs ? await import('./moving-tiles.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: pictures that move in the Library and the palette')
      return
    }
    const { openPalette, openSheet, withPage } = probe

    await it('go through their steps, where a step is clear as well, and leave the others alone', () =>
      withPage(openSheet([1, 12]), async (page) => {
        await page.shows(1, isStep)
        const seen = await Promise.all([1, 12, 0, 2, 11].map(page.seen))
        expect(seen).toStrictEqual([STEPS, STEPS, ['blue'], ['blue'], ['blue']])
      }))

    await it('stand still for whoever wants less motion, and go on when they want it again', () =>
      withPage(openSheet([1]), async (page) => {
        await page.shows(1, isStep)
        page.lessMotion(true)
        expect([await page.sleeps(), await page.shows(1, isStill)]).toStrictEqual([true, true])
        page.lessMotion(false)
        expect(await page.shows(1, isStep)).toBe(true)
      }))

    await it('cost nothing while they are scrolled away, and go on when they come back', () =>
      // Forty rows of tiles, and the one that moves is in the first.
      withPage(openSheet([1], 40), async (page) => {
        expect(await page.shows(1, isStep)).toBe(true)
        page.scrollTo(1000)
        expect(await page.sleeps()).toBe(true)
        page.scrollTo(0)
        expect(await page.goes()).toBe(true)
        expect(await page.seen(1)).toStrictEqual(STEPS)
      }))

    await it('are worked out only when somebody can see them', () =>
      withPage(openSheet([1, 395], 40), async (page) => {
        await page.seen(1)
        expect(page.asked).toStrictEqual([1])
        page.scrollTo(10_000)
        await until(() => page.asked.length > 1)
        expect(page.asked).toStrictEqual([1, 395])
      }))

    await it('cost nothing while their page is away or a dialog lies over it', () =>
      withPage(openSheet([1]), async (page) => {
        await page.shows(1, isStep)
        page.goTo('else')
        expect(await page.sleeps()).toBe(true)
        page.goTo('sheet')
        expect(await page.goes()).toBe(true)
        const close = page.openDialog()
        expect(await page.sleeps()).toBe(true)
        close()
        expect(await page.goes()).toBe(true)
      }))

    await it('let the clock go with their window', async () => {
      let isGoing = () => false
      await withPage(openSheet([1]), async (page) => {
        expect(await page.goes()).toBe(true)
        isGoing = page.isGoing
      })
      expect(isGoing()).toBe(false)
    })

    await it('stand still under a search, which draws the rest pale', () =>
      withPage(openSheet([1]), async (page) => {
        await page.shows(1, isStep)
        page.sheet.setFound(new Set([1]))
        expect([await page.shows(1, isStill), page.isGoing()]).toStrictEqual([true, false])
        page.sheet.setFound(null)
        expect(await page.shows(1, isStep)).toBe(true)
      }))

    await it('stay in colour under a search as a whole picture, also where one tile of it has the word', () =>
      withPage(openSheet([]), async (page) => {
        const colours = () => [1, 11, 2].map(page.tile)
        const shows = async (...expected: string[]) => {
          await until(() => `${colours()}` === `${expected}`)
          expect(colours()).toStrictEqual(expected)
        }
        page.sheet.setFound(new Set([11]))
        await shows('clear', 'blue', 'clear')
        page.sheet.setPieces([{ col: 1, row: 0, columns: 1, rows: 2 }])
        await shows('blue', 'blue', 'clear')
      }))

    await it('stand still under the walls, which are costly to paint again and again', () =>
      withPage(openSheet([1]), async (page) => {
        await page.shows(1, isStep)
        page.sheet.showWalls = true
        expect([await page.shows(1, isStill), page.isGoing()]).toStrictEqual([true, false])
        page.sheet.showWalls = false
        expect(await page.shows(1, isStep)).toBe(true)
      }))

    await it('leave alone what is picked when somebody drew on the sheet', () =>
      withPage(openSheet([1]), async (page) => {
        page.sheet.selectTile(5)
        page.drawnOn()
        await page.shows(1, isStep)
        expect([page.sheet.selectedSpan?.col, await page.seen(1)]).toStrictEqual([5, STEPS])
      }))

    await it('move in a palette, and not in a place that shows the same picture by itself', () =>
      withPage(openPalette(), async (page) => {
        await page.moves(0)
        expect([await page.seen(0), await page.seen(1), page.changesElsewhere()]).toStrictEqual([STEPS, ['blue'], 0])
        page.fillAgain()
        expect(await page.sleeps()).toBe(true)
      }))
  })
}
