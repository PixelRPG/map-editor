/** Whoever is asked for a name can type it at once. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('A dialog that asks for a name', async () => {
    const rig = isGjs ? await import('../editor/pixel-probe.ts') : null
    const probe = isGjs ? await import('./dialogs.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: the field has the keyboard')
      return
    }

    await it('starts in its field, with the old name marked', async () => {
      expect(probe.nameDialogs()).toStrictEqual([
        ['rename', 'text', 'Hall'],
        ['name', 'text', ''],
        ['flag', 'text', ''],
        ['character', 'text', ''],
      ])
    })
  })
}
