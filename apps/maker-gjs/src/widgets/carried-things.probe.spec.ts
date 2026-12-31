/** The list of what the hero can carry. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the list of what can be carried', async () => {
    const probe = isGjs ? await import('./carried-things.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: its switches change the game', async () => {})
      return
    }

    await it('changes one thing, or all that is loose, and shows what the game has', async () => {
      expect(await probe.throughTheList()).toStrictEqual({
        first: { sign: [false, false], bale: [true, true], all: false },
        withSign: { sign: [true, true], bale: [true, true], all: false },
        areTheSame: true,
        withAll: { sign: [true, true], bale: [true, true], all: true },
        withNone: { sign: [false, false], bale: [false, false], all: false },
      })
    }, 20_000)
  })
}
