/** Whoever types goes on when the keyboard of a phone takes half of the window. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('a field as the keyboard of a phone comes up', async () => {
    const probe = isGjs ? await import('./typing-place.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: only a window has a focus')
      return
    }

    for (const phone of ['upright', 'on its side'] as const) {
      await it(`stays in sight and keeps cursor and keyboard, ${phone}`, async () => {
        expect(await probe.typeInRow(phone)).toStrictEqual({
          isTyping: true,
          cursor: 2,
          marked: false,
          isInSight: true,
        })
      })

      await it(`shows the line somebody writes in a long text, ${phone}`, async () => {
        expect(await probe.typeInText(phone)).toStrictEqual({ isTyping: true, isInSight: true })
      })
    }

    await it('leaves somebody on their button, where no keyboard comes up', async () => {
      expect(await probe.wentOnToButton()).toBe(true)
    })

    for (const ending of ['a press', 'a key', 'the timeout'] as const) {
      for (const going of ['to a button', 'to nobody', 'with the window'] as const) {
        await it(`lets go of a field that is disposed, before ${ending}: ${going}`, async () => {
          const { complaints, isOnButton } = await probe.closeWhileTyping(going, ending)
          expect(complaints).toStrictEqual([])
          if (going === 'to a button') expect(isOnButton).toBe(true)
        })
      }
    }
  })
}
