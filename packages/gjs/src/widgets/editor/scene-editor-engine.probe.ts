import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { UiRect } from '@pixelrpg/engine'

import { pumpUntil } from './pixel-probe.ts'
import { SceneEditor } from './scene-editor.ts'

/** How often the slotted widget was unrealized by each step. GTK-only; the spec loads this lazily. */
export interface EngineSlotReport {
  afterSameWidget: number
  afterClear: number
  cleared: boolean
}

/** What the editor says it covers, in turn: editing, a run on wide, a run on phone, a narrower window, unmapped. */
export type CoveredAreasReport = Record<'editing' | 'wide' | 'phone' | 'resized' | 'hidden', readonly UiRect[]>

export function probeCoveredAreas(): CoveredAreasReport {
  Adw.init()
  const editor = new SceneEditor()
  const holder = new Gtk.Stack({ hhomogeneous: false, vhomogeneous: false })
  holder.add_named(editor, 'editor')
  holder.add_named(new Gtk.Box(), 'other')
  const window = new Gtk.Window({ default_width: 1000, default_height: 700, decorated: false, child: holder })
  let pushed: readonly UiRect[] = []
  editor.connect('covered-areas-changed', () => {
    pushed = editor.coveredAreas
  })
  /** The list as the host hears it, once a step has changed it. */
  const after = (what: string, step: () => void): readonly UiRect[] => {
    const before = pushed
    step()
    pumpUntil(() => pushed !== before, what)
    return pushed
  }
  const report = {
    editing: after('the first layout', () => window.present()),
    wide: after('the run', () => editor.setPlaying(true)),
    phone: after('the phone layout', () => editor.setLayout('phone')),
    resized: after('the resize', () => window.set_default_size(700, 700)),
    hidden: after('the other page', () => holder.set_visible_child_name('other')),
  }
  window.destroy()
  return report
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
