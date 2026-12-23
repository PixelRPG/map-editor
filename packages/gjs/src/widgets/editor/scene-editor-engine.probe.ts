import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { pumpUntil } from './pixel-probe.ts'
import { SceneEditor } from './scene-editor.ts'

/** How often the slotted widget was unrealized by each step. GTK-only; the spec loads this lazily. */
export interface EngineSlotReport {
  afterSameWidget: number
  afterClear: number
  cleared: boolean
}

export function probeEngineSlot(): EngineSlotReport {
  Adw.init()
  const editor = new SceneEditor()
  const window = new Gtk.Window({ default_width: 1000, default_height: 700, child: editor })
  // Any widget will do: unrealize is what costs a real canvas its GL context.
  const canvas = new Gtk.Box()
  let unrealized = 0
  canvas.connect('unrealize', () => {
    unrealized += 1
  })
  editor.setEngine(canvas)
  window.present()
  pumpUntil(() => canvas.get_realized(), 'the slotted widget to realize')

  editor.setEngine(canvas)
  const afterSameWidget = unrealized
  editor.setEngine(null)
  const report = { afterSameWidget, afterClear: unrealized, cleared: canvas.get_parent() === null }
  window.destroy()
  return report
}
