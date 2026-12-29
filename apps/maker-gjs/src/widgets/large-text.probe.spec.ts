/** Whoever needs large letters sees and reaches everything on a phone. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

import { WALK_GIVES_UP_EARLIER, WALK_LIMIT, WALKS_LIMIT } from './walk.test-data.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** Each language, and "New game" in it: words that stay English would find nothing. */
const LANGUAGES = [
  ['de', 'Neues Spiel'],
  ['en', 'New game'],
] as const

export default async () => {
  const probe = isGjs ? await import('./large-text.probe.ts') : null
  for (const [language, word] of LANGUAGES) {
    await describe(
      `large letters on a phone (${language})`,
      async () => {
        if (!probe?.hasDisplay()) {
          await it.skip(`needs GJS + a display: large letters (${language})`)
          return
        }

        // Words in quotes end in "…": let them wrap, or give them a line of their own. "over the edge" names
        // the part that cannot get narrower. What each one means stands in `cut-off.probe.ts`.
        await it(
          `leave every page whole and in reach (${language})`,
          async () => {
            const { unseen, newGame, places } = await probe.unseenWithLargeText(
              language,
              'pages',
              WALK_LIMIT.pages - WALK_GIVES_UP_EARLIER,
            )
            expect(unseen).toStrictEqual({})
            expect([newGame, places]).toStrictEqual([word, 32])
          },
          WALK_LIMIT.pages,
        )

        await it(
          `leave every dialog whole and in reach (${language})`,
          async () => {
            const { unseen, newGame, places } = await probe.unseenWithLargeText(
              language,
              'dialogs',
              WALK_LIMIT.dialogs - WALK_GIVES_UP_EARLIER,
            )
            expect(unseen).toStrictEqual({})
            expect(newGame).toBe(word)
            expect(places).toBeGreaterThan(45)
          },
          WALK_LIMIT.dialogs,
        )
      },
      WALKS_LIMIT,
    )
  }
}
