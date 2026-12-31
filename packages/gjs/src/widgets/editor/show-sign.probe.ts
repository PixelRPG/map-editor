/** The widget half of `show-sign.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { ActionData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { EventActionListEditor } from './event-action-list-editor.ts'
import { lookIntoCards } from './open-cards.probe.ts'

function* within(widget: Gtk.Widget): Generator<Gtk.Widget> {
  yield widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield* within(child)
}

/** One "Show something over a head", or another step `fields` say, in a window, as a phone shows it. */
export function openSign(fields: object) {
  Adw.init()
  const editor = new EventActionListEditor()
  const options = {
    placements: [{ value: 'owl', label: 'Owl', mapId: 'wood', mapName: 'Wood' }],
    drawPicture: () => Promise.resolve(null),
  } as never
  editor.setRefOptions(options)
  let stored = { id: 'a', type: 'show-sign', ...fields } as unknown as ActionData
  editor.setData({ type: 'actions', actions: [stored] })
  editor.connect('data-changed', (_e, json) => {
    const data = JSON.parse(json)
    stored = data.actions[0]
    editor.setData(data)
  })
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640, content: editor })
  window.present()
  const rows = () =>
    [...within(lookIntoCards(editor))].filter((one): one is Adw.PreferencesRow => one instanceof Adw.PreferencesRow)
  const row = (title: string) => rows().find((one) => one.title === title)
  return {
    stored: () => stored,
    has: (title: string) => row(title) !== undefined,
    /** Whether that row begins with a picture. */
    showsPicture: (title: string) =>
      [...within(row(title) ?? new Gtk.Box())].some((one) => one instanceof Gtk.Image && one.paintable !== null),
    async choose(title: string, label: string) {
      const combo = row(title) as Adw.ComboRow
      const labels = combo.model as Gtk.StringList
      const at = Array.from({ length: labels.get_n_items() }, (_, i) => labels.get_string(i)).indexOf(label)
      const before = stored
      combo.set_selected(at)
      await until(() => stored !== before)
    },
    async count(title: string, value: number) {
      const before = stored
      ;(row(title) as Adw.SpinRow).value = value
      await until(() => stored !== before)
    },
    /** Tap the row; whether the pictures of the game open. */
    async opensPictures(title: string) {
      ;(row(title) as Adw.ActionRow | undefined)?.emit('activated')
      await until(() => window.get_visible_dialog() !== null)
      return window.get_visible_dialog()?.title ?? null
    },
    close: () => window.destroy(),
  }
}
