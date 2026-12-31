/**
 * The widget half of `toast-clearance.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { LONG_TASK } from './first-steps-card.probe.ts'
import { loadPackageStyles } from './phone-chrome.probe.ts'
import { pumpUntil } from './pixel-probe.ts'
import { SceneEditor, type SceneEditorLayout } from './scene-editor.ts'

export { hasDisplay } from './pixel-probe.ts'

/** Whether an editor made for a phone, on a page that is not shown, lifts the messages of the page that is. */
export function liftsWhileHidden(): boolean {
  const editor = new SceneEditor()
  const pages = new Gtk.Stack()
  pages.add_named(new Gtk.Box(), 'first')
  pages.add_named(editor, 'editor')
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640, content: pages })
  editor.setLayout('phone')
  const lifts = window.has_css_class('sheet-peeking')
  window.destroy()
  return lifts
}

/**
 * What a toast with a button lies on, and whether it reaches the words after an undo.
 * `lifted`: how far the window's own style lifts a message (`application-window.css` of the maker).
 */
export function toastCovers(
  layout: SceneEditorLayout,
  width: number,
  height: number,
  options: { sheet?: boolean; playing?: boolean; nothingUndone?: boolean; lifted?: number } = {},
): { covered: string[]; gapBelow: number } {
  loadPackageStyles()
  const settings = Gtk.Settings.get_default()
  const animated = settings?.gtk_enable_animations ?? true
  // A toast slides in on the frame clock; it is measured where it comes to rest.
  if (settings) settings.gtk_enable_animations = false

  const display = Gdk.Display.get_default()
  const windowStyle = new Gtk.CssProvider()
  if (options.lifted) windowStyle.load_from_string(`toastoverlay > toast { margin-bottom: ${options.lifted}px; }`)
  if (display) Gtk.StyleContext.add_provider_for_display(display, windowStyle, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)

  const editor = new SceneEditor()
  const overlay = new Adw.ToastOverlay({ child: editor })
  const window = new Adw.Window({ defaultWidth: width, defaultHeight: height, content: overlay })
  editor.setEngine(new Gtk.Box({ hexpand: true, vexpand: true }))
  editor.setLayout(layout)
  editor.setFirstStepsTask(LONG_TASK)
  window.present()
  if (options.sheet) editor.openSheet()
  if (options.playing) editor.setPlaying(true)
  overlay.add_toast(new Adw.Toast({ title: '„Welcome sign“ gelöscht', buttonLabel: 'Rückgängig', timeout: 0 }))
  editor.showHistoryStep('undo', {
    command: { kind: 'tile.paint', payload: {} },
    changed: options.nothingUndone !== true,
  })

  const parts = editor as unknown as Record<string, Gtk.Widget>
  const find = (root: Gtk.Widget): Gtk.Widget | null => {
    if (root.get_css_name() === 'toast') return root
    for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
      const found = find(child)
      if (found) return found
    }
    return null
  }
  const isReady = () => options.playing || parts._undo_osd.get_height() > 0
  pumpUntil(() => (find(overlay)?.get_height() ?? 0) > 0 && isReady(), 'the toast is laid out')

  const box = (widget: Gtk.Widget) => {
    const [, rect] = widget.compute_bounds(overlay)
    return {
      x: rect.get_x(),
      y: rect.get_y(),
      right: rect.get_x() + rect.get_width(),
      bottom: rect.get_y() + rect.get_height(),
    }
  }
  const toast = box(find(overlay) as Gtk.Widget)
  const covered = [
    '_history_bar_slot_phone',
    '_tools_bar_slot_phone',
    '_floating_play',
    '_undo_osd',
    '_first_steps',
  ].filter((name) => {
    if (!parts[name].get_mapped()) return false
    const other = box(parts[name])
    return toast.x < other.right && other.x < toast.right && toast.y < other.bottom && other.y < toast.bottom
  })

  const gapBelow = overlay.get_height() - toast.bottom
  window.destroy()
  if (display) Gtk.StyleContext.remove_provider_for_display(display, windowStyle)
  if (settings) settings.gtk_enable_animations = animated
  return { covered, gapBelow }
}
