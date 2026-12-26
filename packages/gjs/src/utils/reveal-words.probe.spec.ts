/** Leading to a line of a page. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('revealWords', async () => {
    const probe = isGjs ? await import('./reveal-words.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display')
      return
    }

    await it('opens the row the words are in, far down the page, and gives them the focus', async () => {
      expect(probe.leadTo('Line 31')).toStrictEqual({ open: ['Row 31'], focus: true })
    })

    await it('finds them in a row that only fills once it is open', async () => {
      expect(probe.leadTo('Line 31', true)).toStrictEqual({ open: ['Row 31'], focus: true })
    })

    await it('leaves a page that is not shown alone', async () => {
      expect(probe.leadTo('Only on the other page')).toStrictEqual({ open: [], focus: false })
    })
  })
}
