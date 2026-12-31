/** Everything the keyboard reaches has a name a screen reader can say. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

import { STAGE_LIMIT, WALK_GIVES_UP_EARLIER, WALKS_LIMIT } from './walk.test-data.ts'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const GIVES_UP = STAGE_LIMIT - WALK_GIVES_UP_EARLIER

export default async () => {
  const probe = isGjs ? await import('./names.probe.ts') : null

  await describe(
    'the names of what the keyboard reaches',
    async () => {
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
      const tour = probe.namesOnPages(GIVES_UP)
      for (const { name, look } of tour.stages) {
        await it(
          `are there on every page: ${name}`,
          async () => {
            expect(await look()).toStrictEqual({})
          },
          STAGE_LIMIT,
        )
      }
      tour.close()
    },
    WALKS_LIMIT,
  )

  await describe(
    'the names of what the keyboard reaches in a dialog',
    async () => {
      if (!probe?.hasDisplay()) {
        await it.skip('needs GJS + a display: names in dialogs')
        return
      }
      const tour = probe.namesInDialogs(GIVES_UP)
      for (const { name, look } of tour.stages) {
        await it(
          `are there in every dialog: ${name}`,
          async () => {
            const { unnamed, mute } = await look()
            expect(unnamed).toStrictEqual({})
            // See `speakInDialogs`: what is said now is said there.
            expect(mute).toStrictEqual([])
          },
          STAGE_LIMIT,
        )
      }

      // Something on one of its parts still reaches the dialog: see `discardWhenClosed`.
      await it('are free to go with a dialog that was closed', async () => {
        const { kept, of } = await tour.kept()
        expect(kept).toStrictEqual([])
        expect(of).toBeGreaterThan(45)
      })
      tour.close()
    },
    WALKS_LIMIT,
  )
}
