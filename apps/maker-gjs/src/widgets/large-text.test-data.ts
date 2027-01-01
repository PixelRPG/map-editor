/** Whoever needs large letters sees and reaches everything on a phone: the tests, for one language. */

import { describe, expect, it } from '@gjsify/unit'

import { STAGE_LIMIT, WALK_GIVES_UP_EARLIER, WALKS_LIMIT } from './walk.test-data.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** How many places each stage has: all of them were looked at. A new page counts here. */
const PLACES = { pages: [12, 14, 16], dialogs: [17, 24, 6, 16, 15] } as const

/** `newGame` is "New game" in `language`: words that stay English would find nothing. */
export async function largeLettersIn(language: string, newGame: string, isOnItsSide = false): Promise<void> {
  const phone = isOnItsSide ? 'a phone on its side' : 'a phone'
  const probe = isGjs ? await import('./large-text.probe.ts') : null
  for (const what of ['pages', 'dialogs'] as const) {
    await describe(
      `large letters on ${phone}, all ${what} (${language})`,
      async () => {
        if (!probe?.hasDisplay()) {
          await it.skip(`needs GJS + a display: large letters on ${phone}, all ${what} (${language})`)
          return
        }
        const size = isOnItsSide ? probe.ON_ITS_SIDE : probe.UPRIGHT
        const tour = probe.largeTextTour(language, what, STAGE_LIMIT - WALK_GIVES_UP_EARLIER, size)
        // Words in quotes end in "…": let them wrap, or give them a line of their own. "over the edge" names
        // the part that cannot get narrower. What each one means stands in `cut-off.probe.ts`.
        for (const [at, { name, look }] of tour.stages.entries()) {
          await it(
            `leave everything whole and in reach: ${what} of ${name} (${language})`,
            async () => {
              const { unseen, newGame: word, places } = await look()
              expect(unseen).toStrictEqual({})
              expect([word, places]).toStrictEqual([newGame, PLACES[what][at]])
            },
            STAGE_LIMIT,
          )
        }
        tour.close()
      },
      WALKS_LIMIT,
    )
  }
}
