/** What the row "Picture" says of its set. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('pictureRow', async () => {
    const probe = isGjs ? await import('./picture-row.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the row')
      return
    }

    await it('calls only a set missing whose picture is not there', async () => {
      const cases = [
        { isListed: true, isThere: true },
        // Brought in while the page is open: its list is from before.
        { isListed: false, isThere: true },
        { isListed: false, isThere: false },
      ]
      expect(await Promise.all(cases.map(probe.saysOf))).toStrictEqual(['Bell', 'My bell', 'Missing pictures: bell'])
    })
  })
}
