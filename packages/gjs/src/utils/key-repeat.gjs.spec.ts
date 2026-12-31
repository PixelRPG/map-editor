import Gtk from '@girs/gtk-4.0'
import { describe, expect, it } from '@gjsify/unit'

import { hasDisplay } from './has-display.ts'
import { KeyRepeat } from './key-repeat.ts'

export default async () => {
  await describe('a key that is held', async () => {
    if (!hasDisplay()) {
      await it.skip('needs a display')
      return
    }
    await it('is told from one that is pressed again', async () => {
      const keys = new KeyRepeat(new Gtk.Window())
      const press = (code: number) => {
        keys.pressed(code)
        return keys.isRepeating
      }
      // Another key beside it, as Ctrl, is a new press.
      expect([press(20), press(20), press(37), press(20)]).toStrictEqual([false, true, false, true])
      keys.released(20)
      // A button that is clicked now is no key at all.
      expect(keys.isRepeating).toBe(false)
      expect(press(20)).toBe(false)
    })

    await it('is forgotten with the window, which does not hear it go', async () => {
      const window = new Gtk.Window()
      const keys = new KeyRepeat(window)
      keys.pressed(20)
      keys.pressed(20)
      expect(keys.isRepeating).toBe(true)
      // It was never shown, so it is not the active one.
      window.notify('is-active')
      expect(keys.isRepeating).toBe(false)
      keys.pressed(20)
      expect(keys.isRepeating).toBe(false)
      window.destroy()
    })
  })
}
