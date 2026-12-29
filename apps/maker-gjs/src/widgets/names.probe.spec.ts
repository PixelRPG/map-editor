/** Everything the keyboard reaches has a name a screen reader can say. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

import { WALK_GIVES_UP_EARLIER, WALK_LIMIT, WALKS_LIMIT } from './walk.test-data.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe(
    'the names of what the keyboard reaches',
    async () => {
      const probe = isGjs ? await import('./names.probe.ts') : null
      if (!probe?.hasDisplay()) {
        await it.skip('needs GJS + a display: names of the controls')
        return
      }

      await it('can be read here (GTK_A11Y=test, see run-display-tests.mjs)', async () => {
        expect(probe.canReadNames()).toBe(true)
      })

      // Give the control a tooltip, a `labelled-by` or an accessible label, or
      // write into `unnamed-controls.probe.ts` why it needs none. A menu button
      // that is told for its tip wants `quietTip`.
      await it(
        'are there on every page',
        async () => {
          expect(await probe.unnamedOnPages(WALK_LIMIT.pages - WALK_GIVES_UP_EARLIER)).toStrictEqual({})
        },
        WALK_LIMIT.pages,
      )

      await it(
        'are there in every dialog, and a closed dialog is free to go',
        async () => {
          const { unnamed, kept, mute } = await probe.lookAtDialogs(WALK_LIMIT.dialogs - WALK_GIVES_UP_EARLIER)
          expect(unnamed).toStrictEqual({})
          // Something on one of its parts still reaches the dialog: see `discardWhenClosed`.
          expect(kept).toStrictEqual([])
          // See `speakInDialogs`: what is said now is said there.
          expect(mute).toStrictEqual([])
        },
        WALK_LIMIT.dialogs,
      )
    },
    WALKS_LIMIT,
  )
}
