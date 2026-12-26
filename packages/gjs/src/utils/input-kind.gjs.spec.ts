import Gtk from '@girs/gtk-4.0'
import { describe, expect, it } from '@gjsify/unit'

import { hasDisplay } from '../widgets/editor/pixel-probe.ts'
import { forInput, noteInput, onInputChanged } from './input-kind.ts'

export default async () => {
  await describe('the words of a hint', async () => {
    if (!hasDisplay()) {
      await it.skip('needs a display: a hint speaks of what is used')
      return
    }

    await it('follow the last press, and whoever shows one hears of a change once', async () => {
      const label = new Gtk.Label()
      const words = () => forInput(label, { mouse: 'Click', finger: 'Tap' })
      noteInput(true)
      let changes = 0
      const stop = onInputChanged(() => changes++)
      expect(words()).toBe('Tap')
      noteInput(false)
      noteInput(false)
      expect([words(), changes]).toStrictEqual(['Click', 1])
      stop()
      noteInput(true)
      expect([words(), changes]).toStrictEqual(['Tap', 1])
    })
  })
}
