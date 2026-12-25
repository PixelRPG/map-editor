import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

import { TilePalette } from './tile-palette.ts'

/** A grid of three tiles in a window, and what it says when the second one gets keys. GTK-only; the spec loads it lazily. */
export function keysOnSecondTile(paintMode: boolean, keys: readonly ('Return' | 'space' | 'up')[]): string[] {
  const palette = new TilePalette()
  palette.setTiles([5, 6, 7].map((id) => ({ id, color: '#888888' })))
  palette.paintMode = paintMode
  const window = new Gtk.Window({ child: palette })
  const said: string[] = []
  palette.connect('tile-selected', (_palette, id) => void said.push(`picked ${id}`))
  palette.connect('tiles-painted', (_palette, ids) => void said.push(`painted ${ids.join()}`))
  try {
    window.present()
    palette._flow.get_child_at_index(1)?.grab_focus()
    const controllers = palette._flow.observe_controllers()
    for (let i = 0; i < controllers.get_n_items(); i++) {
      const controller = controllers.get_item(i)
      if (!(controller instanceof Gtk.EventControllerKey)) continue
      for (const key of keys) {
        if (key === 'up') controller.emit('key-released', Gdk.KEY_Return, 0, 0)
        else controller.emit('key-pressed', Gdk[`KEY_${key}`], 0, 0)
      }
    }
    return said
  } finally {
    window.set_focus(null)
    window.destroy()
  }
}
