/** A child's own drawing never makes a page wider than the phone. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a game with very large pictures', async () => {
    const probe = isGjs ? await import('./large-picture.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the Library stays as wide as the window')
      return
    }

    const fits = async () => {
      const seen = await probe.libraryTooWide(360)
      expect(Object.keys(seen).length).toBe(12)
      expect(Object.entries(seen).filter(([, found]) => found.length > 0)).toStrictEqual([])
    }
    // Millions of pixels, drawn without a GPU: seconds of work, more on a busy machine.
    await it('has a Library that fits a phone', fits, 20_000)
  })
}
