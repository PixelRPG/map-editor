/** What a probe waits for when it waits for GTK. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a window at rest', async () => {
    const probe = isGjs ? await import('./at-rest-window.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: a window at rest')
      return
    }

    await it('has done all that was put off, also what was put off by that, however long it took', async () => {
      const { before, after } = await probe.putOff(40)
      expect(before).toStrictEqual([])
      expect(after).toStrictEqual(['a promise', 'a quiet moment', 'after that one'])
    })

    await it('has the size that came last', async () => {
      expect(await probe.widthAfter(300)).toBe(300)
    })

    await it('comes back also where the next picture is always ready, as while a world plays on a slow machine', async () => {
      expect(await probe.comesBackWhileDrawing(40, 5000)).toBe(true)
    })
  })
}
