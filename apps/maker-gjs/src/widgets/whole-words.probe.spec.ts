/** No word ends in "…" where one draws and where one takes a brush. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

import { STAGE_LIMIT, WALK_GIVES_UP_EARLIER } from './walk.test-data.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe(
    'words where one draws',
    async () => {
      const probe = isGjs ? await import('./whole-words.probe.ts') : null
      if (!probe?.hasDisplay()) {
        await it.skip('needs GJS + a display: words where one draws')
        return
      }
      for (const screen of ['a phone with large letters', 'a desktop'] as const) {
        for (const language of ['de', 'en']) {
          await it(
            `are whole on ${screen} (${language})`,
            async () => {
              expect(await probe.wordsCutShort(language, screen, STAGE_LIMIT - WALK_GIVES_UP_EARLIER)).toStrictEqual({
                cut: {},
                places: 13,
              })
            },
            { timeout: STAGE_LIMIT },
          )
        }
      }
    },
    { timeout: 4 * STAGE_LIMIT },
  )
}
