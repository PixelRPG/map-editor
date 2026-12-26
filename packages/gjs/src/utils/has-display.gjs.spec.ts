/** Whether there is a display, asked by more than one suite in a process. CI runs this without one. */

import { describe, expect, it, on } from '@gjsify/unit'

export default async () => {
  await on('Gjs', async () => {
    const { default: Gdk } = await import('@girs/gdk-4.0')
    const { default: Gtk } = await import('@girs/gtk-4.0')
    const { hasDisplay } = await import('./has-display.ts')

    await describe('hasDisplay', async () => {
      await it('says the truth also when somebody has asked GTK before', async () => {
        Gtk.init_check()
        expect(hasDisplay()).toBe(Gdk.Display.get_default() !== null)
      })
    })
  })
}
