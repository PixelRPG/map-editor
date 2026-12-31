/** A game with a lot in it does not make the window slow. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

import { WALK_GIVES_UP_EARLIER } from './walk.test-data.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/**
 * Each widget costs time whenever the window is styled anew: a page that opens, another size of the letters, dark
 * instead of light. With every page of the example seen there were 12,443 of them on 29 December 2026, and 18,383
 * while the rows of the Game page held what is in them from the start. The room is for some more of the game.
 */
const MOST_WIDGETS = 15_000

/** For one stage of the way through the pages. */
const STAGE_LIMIT = 30_000

export default async () => {
  await describe('the window with a large game', async () => {
    const probe = isGjs ? await import('./large-game.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the window with a large game')
      return
    }

    // Too many? Look for a list whose closed rows are full (`fillOnceOpen`), or a page that is built before
    // somebody opens it (`UntilShown`).
    const tour = probe.widgetsOnTour(STAGE_LIMIT - WALK_GIVES_UP_EARLIER)
    for (const { name, most } of tour.stages) {
      await it(
        `holds no more widgets than it needs, with every page seen so far: ${name}`,
        async () => {
          const { count, place } = await most()
          expect(count > MOST_WIDGETS ? `${count} widgets at "${place}"` : 'few enough').toBe('few enough')
          // Else it counted an empty window.
          expect(count).toBeGreaterThan(5_000)
        },
        STAGE_LIMIT,
      )
    }
    tour.close()

    await it('makes the rows of a page when it is opened, and what is in a row when that is', async () => {
      const { before, isAllThere, closed, open } = await probe.rowsOfRemembered('chest-open')
      expect([before, isAllThere]).toStrictEqual([0, true])
      expect(closed).toBeLessThan(open / 2)
    }, 30_000)

    // On a phone it stayed empty for good.
    await it('fills a page that was asked for while the window was away for a moment', async () => {
      expect(await probe.rowsAfterAwayWindow()).toBeGreaterThan(50)
    }, 30_000)

    await it('shows what was changed here and by a friend while the page was shut, where one left it', async () => {
      const ids = ['chest-open', 'hide-and-seek-done', 'bridge-whole', 'king-met']
      const { isBehind, titles, isOpen, isSameRow, scrolled, rows } = await probe.rememberedAfterEditsElsewhere(ids)
      expect(isBehind).toBe(true)
      expect(titles).toStrictEqual(['Named here', 'Named there', 'Brought back'])
      expect([isOpen, isSameRow]).toStrictEqual([true, true])
      expect(scrolled).toStrictEqual([700, 700])
      expect(rows).toBeGreaterThan(50)
    }, 30_000)

    await it('has every place in a row that is opened after an edit', async () => {
      const { hasRename, places, uses } = await probe.openedAfterEdits('chest-open')
      expect(hasRename).toBe(true)
      expect(uses).toBeGreaterThan(0)
      expect(places).toBe(uses)
    }, 30_000)

    await it('leads the keyboard on a phone to the rows', async () => {
      // Where it starts depends on what had the focus before: on the row at once, or two buttons earlier.
      expect(await probe.tabsOnRemembered(4)).toContain('Granny waits for the cake things')
    }, 30_000)
  }, 160_000)
}
