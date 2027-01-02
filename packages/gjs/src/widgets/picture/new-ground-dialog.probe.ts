/** The widget half of `new-ground-dialog.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

import { atRest } from '../../utils/at-rest.probe.ts'
import { loadPackageStyles } from '../editor/phone-chrome.probe.ts'
import { presentNewGround } from './new-ground-dialog.ts'
import { plain } from './picture-page.probe.ts'

function allIn<T extends Gtk.Widget>(root: Gtk.Widget, kind: new (...args: never[]) => T): T[] {
  const found = root instanceof kind ? [root] : []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) found.push(...allIn(child, kind))
  return found
}

/** How much of the question is below its lower edge, in px, in a window of this size. */
export async function hiddenBelow(
  { width, height }: { readonly width: number; readonly height: number },
  letters: number,
): Promise<number> {
  Adw.init()
  loadPackageStyles()
  const settings = Gtk.Settings.get_default()
  if (!settings) throw new Error('no display')
  const usual = settings.gtkXftDpi
  settings.gtkXftDpi = Math.round((usual > 0 ? usual : 96 * 1024) * letters)
  const window = new Adw.Window({ content: new Gtk.Box(), defaultWidth: width, defaultHeight: height })
  window.present()
  try {
    await until(() => window.get_width() > 0)
    void presentNewGround(window, { name: 'My ground', ground: null, pictureOf: () => plain(32, 200) })
    const dialog = window.get_visible_dialog()
    if (!dialog) throw new Error('no question')
    await atRest(window)
    const { upper, pageSize } = allIn(dialog, Gtk.ScrolledWindow)[0].get_vadjustment()
    return upper - pageSize
  } finally {
    window.destroy()
    settings.gtkXftDpi = usual
  }
}
