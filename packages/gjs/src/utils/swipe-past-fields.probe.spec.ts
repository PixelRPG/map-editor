/** A swipe that begins on a field scrolls, a tap opens the field. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('swipePastFields', async () => {
    const probe = isGjs ? await import('./swipe-past-fields.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: a swipe scrolls past a field')
      return
    }

    // An open dialog takes every finger for itself: the window hears none of them.
    await it('listens in a dialog too, as long as it is open', async () => {
      expect(probe.dialogListeners()).toStrictEqual({ open: 1, closed: 0 })
    })

    await it('steps by one when a finger lifts from +, and not when the page took it', async () => {
      expect(await probe.fingerOnPlus('released')).toStrictEqual({ down: 6, after: 7 })
      expect(await probe.fingerOnPlus('cancel')).toStrictEqual({ down: 6, after: 6 })
    })

    await it('goes on stepping under a finger that rests, and stops with it', async () => {
      const { down, after } = await probe.fingerOnPlus('released', 700)
      expect(down > 7).toBe(true)
      expect(after).toBe(down)
    })

    for (const on of ['text', 'number'] as const) {
      await it(`keeps a ${on} field shut while the page takes the finger`, async () => {
        expect(probe.finger(on, 'cancel')).toStrictEqual({
          heardBefore: true,
          heardWhileDown: 0,
          allBack: true,
          open: false,
          selected: false,
          cursor: 0,
        })
      })

      await it(`opens a ${on} field at a tap, with nothing selected that a key would replace`, async () => {
        expect(probe.finger(on, 'released')).toStrictEqual({
          heardBefore: true,
          heardWhileDown: 0,
          allBack: true,
          open: true,
          selected: false,
          cursor: 0,
        })
      })
    }

    await it('goes on writing where the finger was', async () => {
      expect([0, 1, 2, 3].map((before) => probe.finger('text', 'released', before).cursor)).toStrictEqual([0, 1, 2, 3])
    })
  })
}
