/** A press beside the map leaves the keyboard in the field. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a press on the canvas while somebody types', async () => {
    const probe = isGjs ? await import('./keep-typing.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display')
      return
    }
    const { BESIDE, ON_THE_MAP, pressCanvas } = probe

    await it('beside the map: the field keeps the keyboard, and the cursor its place in the word', async () => {
      expect(pressCanvas('field', BESIDE)).toStrictEqual({ atPress: 'field', has: 'field', cursor: 3 })
    })

    // At the press: what was typed is stored before the press chooses something else.
    await it('on the map: the keys are for the map at once', async () => {
      expect(pressCanvas('field', ON_THE_MAP).atPress).toBe('map')
    })

    await it('drawn from beside onto the map: that is work on the map', async () => {
      expect(pressCanvas('field', BESIDE, ON_THE_MAP).has).toBe('map')
    })

    await it('without a field the map takes the keyboard wherever it is pressed', async () => {
      expect(pressCanvas('button', BESIDE).has).toBe('map')
    })
  })
}
