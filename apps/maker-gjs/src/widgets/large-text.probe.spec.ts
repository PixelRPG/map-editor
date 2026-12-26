/** Whoever needs large letters sees and reaches everything on a phone. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** Each language, and "New game" in it: words that stay English would find nothing. */
const LANGUAGES = [
  ['de', 'Neues Spiel'],
  ['en', 'New game'],
] as const

export default async () => {
  await describe('large letters on a phone', async () => {
    const probe = isGjs ? await import('./large-text.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: large letters')
      return
    }

    // Words in quotes end in "…": let them wrap, or give them a line of their own. "over the edge" names
    // the part that cannot get narrower. What each one means stands in `cut-off.probe.ts`.
    for (const [language, word] of LANGUAGES) {
      await it(`leave every page whole and in reach (${language})`, async () => {
        const { unseen, newGame, places } = await probe.unseenWithLargeText(language, 'pages')
        expect(unseen).toStrictEqual({})
        expect([newGame, places]).toStrictEqual([word, 32])
      }, 40_000)

      await it(`leave every dialog whole and in reach (${language})`, async () => {
        const { unseen, newGame, places } = await probe.unseenWithLargeText(language, 'dialogs')
        expect(unseen).toStrictEqual({})
        expect(newGame).toBe(word)
        expect(places).toBeGreaterThan(45)
      }, 60_000)
    }
  }, 160_000)
}
