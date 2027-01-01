/**
 * The widget half of `follow-banner.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { LONG_TASK } from './first-steps-card.probe.ts'
import { loadPackageStyles } from './phone-chrome.probe.ts'
import { pumpUntil } from './pixel-probe.ts'
import type { SheetDetentController } from './sheet-detent-controller.ts'
import { SceneEditor, type SceneEditorLayout } from './scene-editor.ts'

export { hasDisplay } from './pixel-probe.ts'

/** Whether Stop is on the sheet, or under it, for each height of the sheet of a phone and then on a wide window. */
export function stopOnSheet(): boolean[] {
  const editor = new SceneEditor()
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640, content: editor })
  editor.setEngine(new Gtk.Box({ hexpand: true, vexpand: true }))
  editor.setLayout('phone')
  editor.setFollowing('Rabbit')
  window.present()
  const parts = editor as unknown as Record<string, Gtk.Widget> & { _detents: SheetDetentController }
  const isOnSheet = () => parts._follow_stop.is_ancestor(parts._sheet_view) && parts._follow_banner.get_visible()
  const seen = (['half', 'full', 'half', 'full'] as const).map((detent) => {
    parts._detents.setDetent(detent)
    return isOnSheet()
  })
  editor.setLayout('wide')
  seen.push(isOnSheet())
  window.destroy()
  return seen
}

/** What the banner says of a friend on a map, in their run, through a door and on a page without a map, then in a run of one's own. */
export function followWords(): Array<string | null> {
  const editor = new SceneEditor()
  const parts = editor as unknown as { _follow_banner: Gtk.Box; _follow_label: Gtk.Label }
  const words = () => (parts._follow_banner.get_visible() ? parts._follow_label.get_label() : null)
  const seen = ([null, 'playing', 'elsewhere', { page: 'Library' }, null] as const).map((away) => {
    editor.setFollowing('Rabbit', away)
    return words()
  })
  editor.setPlaying(true)
  seen.push(words())
  editor.setPlaying(false)
  seen.push(words())
  return seen
}

/** The room between the banner on a full sheet and the switcher under it, in pixels. */
export function gapOnSheet(): number {
  loadPackageStyles()
  const editor = new SceneEditor()
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640, content: editor })
  editor.setEngine(new Gtk.Box({ hexpand: true, vexpand: true }))
  editor.setLayout('phone')
  editor.setFollowing('Rabbit')
  const parts = editor as unknown as Record<string, Gtk.Widget> & { _detents: SheetDetentController }
  parts._detents.setDetent('full')
  window.present()
  pumpUntil(() => parts._follow_banner.get_height() > 0, 'the follow banner is laid out')
  const [, banner] = parts._follow_banner.compute_bounds(editor)
  const [, switcher] = parts._sheet_switcher.compute_bounds(editor)
  window.destroy()
  return Math.round(switcher.get_y() - banner.get_y() - banner.get_height())
}

/** The floating pieces the follow banner lies on, by the name of their field. */
export function followBannerCovers(layout: SceneEditorLayout, width: number, height: number): string[] {
  loadPackageStyles()
  const editor = new SceneEditor()
  const window = new Adw.Window({ defaultWidth: width, defaultHeight: height, content: editor })
  editor.setEngine(new Gtk.Box({ hexpand: true, vexpand: true }))
  editor.setLayout(layout)
  editor.mapName = 'Meadow'
  editor.setFirstStepsTask(LONG_TASK)
  editor.setFollowing('Rabbit')
  window.present()

  const parts = editor as unknown as Record<string, Gtk.Widget>
  pumpUntil(() => parts._follow_banner.get_height() > 0, 'the follow banner is laid out')
  const box = (widget: Gtk.Widget) => {
    const [, rect] = widget.compute_bounds(editor)
    return {
      x: rect.get_x(),
      y: rect.get_y(),
      right: rect.get_x() + rect.get_width(),
      bottom: rect.get_y() + rect.get_height(),
    }
  }
  const banner = box(parts._follow_banner)
  const others = [
    '_editing_handle',
    '_context_handle',
    '_first_steps',
    '_tools_bar_slot_phone',
    '_history_bar_slot_phone',
    '_floating_play',
  ]
  const covered = others.filter((name) => {
    if (!parts[name].get_mapped()) return false
    const other = box(parts[name])
    return banner.x < other.right && other.x < banner.right && banner.y < other.bottom && other.y < banner.bottom
  })
  window.destroy()
  return covered
}
