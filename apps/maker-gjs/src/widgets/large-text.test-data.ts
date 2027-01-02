/** Whoever needs large letters sees and reaches everything on a phone: the tests, for one language. */

import { describe, expect, it } from '@gjsify/unit'

import { STAGE_LIMIT, WALK_GIVES_UP_EARLIER, WALKS_LIMIT } from './walk.test-data.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** How many places each stage has: all of them were looked at. A new page counts here. */
const PLACES = {
  pages: { 'the world and the game': [6, 6], 'the library': [6, 4, 4], 'a map, a guest and the start': [6, 10] },
  dialogs: {
    'the world': [8, 9],
    'the game': [6, 6, 10, 3],
    'people and things': [6],
    'every new thing': [8, 8],
    'graphics and a map': [6, 5, 4],
  },
} as const

/** `newGame` is "New game" in `language`: words that stay English would find nothing. */
export async function largeLettersIn(language: string, newGame: string, isOnItsSide = false): Promise<void> {
  const phone = isOnItsSide ? 'a phone on its side' : 'a phone'
  const probe = isGjs ? await import('./large-text.probe.ts') : null
  for (const what of ['pages', 'dialogs'] as const) {
    const title = `large letters on ${phone}, all ${what} (${language})`
    if (!probe?.hasDisplay()) {
      await describe(title, async () => {
        await it.skip(`needs GJS + a display: ${title}`)
      })
      continue
    }
    const size = isOnItsSide ? probe.ON_ITS_SIDE : probe.UPRIGHT
    const tour = probe.largeTextTour(language, what, STAGE_LIMIT - WALK_GIVES_UP_EARLIER, size)
    // A `describe` for each chapter, because each has a time of its own. They share the window of the tour.
    for (const [chapter, counts] of Object.entries(PLACES[what])) {
      await describe(
        `${title}: ${chapter}`,
        async () => {
          const stages = tour.stages.filter((stage) => stage.chapter === chapter)
          // Words in quotes end in "…": let them wrap, or give them a line of their own. "over the edge" names
          // the part that cannot get narrower. What each one means stands in `cut-off.probe.ts`.
          for (const [at, { name, look }] of stages.entries()) {
            await it(
              `leave everything whole and in reach: ${what} of ${name} (${language})`,
              async () => {
                const { unseen, newGame: word, places } = await look()
                expect(unseen).toStrictEqual({})
                expect([word, places]).toStrictEqual([newGame, counts[at]])
              },
              STAGE_LIMIT,
            )
          }
        },
        WALKS_LIMIT,
      )
    }
    await describe(title, async () => {
      await it('leave no chapter out', async () => {
        expect(Object.keys(PLACES[what])).toStrictEqual([...new Set(tour.stages.map(({ chapter }) => chapter))])
      })
    })
    tour.close()
  }
}
