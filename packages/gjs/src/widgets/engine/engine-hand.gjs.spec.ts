import Gtk from '@girs/gtk-4.0'
import { describe, expect, it } from '@gjsify/unit'

import { noteInput } from '../../utils/input-kind.ts'
import { hasDisplay } from '../editor/pixel-probe.ts'
import { Engine } from './engine.ts'

/** What an engine hears of the hand whose widget comes into a window that was pressed before. */
function toldAfter(finger: boolean): string[] {
  noteInput(finger)
  const told: string[] = []
  const engine = new Engine()
  const inner = engine as unknown as { _excalibur: unknown }
  inner._excalibur = {
    noteTouchscreen: () => {},
    noteTouch: () => void told.push('finger'),
    noteClick: () => void told.push('mouse'),
  }
  const window = new Gtk.Window({ child: engine })
  inner._excalibur = null
  window.destroy()
  return told
}

export default async () => {
  await describe('the hand of a run', async () => {
    if (!hasDisplay()) {
      await it.skip('needs a display: the engine is a widget')
      return
    }

    await it('is known from the press that opened the map, made before there was an engine', async () => {
      expect(toldAfter(true)).toStrictEqual(['finger'])
      // The mouse last: the specs after this one work with it.
      expect(toldAfter(false)).toStrictEqual(['mouse'])
    })
  })
}
