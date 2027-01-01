/** The widget half of `removal-focus.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { BUILT_IN_COMPONENT_SPECS, type ComponentData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { atRest } from '../../utils/at-rest.probe.ts'
import { EntityComponentsEditor } from './entity-components-editor.ts'

function all<T extends Gtk.Widget>(widget: Gtk.Widget, is: (one: Gtk.Widget) => one is T): T[] {
  const found: T[] = is(widget) ? [widget] : []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...all(child, is))
  return found
}

const isMenu = (one: Gtk.Widget): one is Gtk.MenuButton => one instanceof Gtk.MenuButton && one.get_mapped()
const isTrash = (one: Gtk.Widget): one is Gtk.Button =>
  one instanceof Gtk.Button && one.get_icon_name() === 'user-trash-symbolic' && one.get_mapped()

const isCard = (one: Gtk.Widget): one is Adw.ExpanderRow => one instanceof Adw.ExpanderRow
/** What a row is called: the goods of a game without items have no name, so by their price. */
const isCalled = (row: Adw.PreferencesRow, name: string) =>
  row.title === name || ((row instanceof Adw.ExpanderRow || row instanceof Adw.ActionRow) && row.subtitle === name)

/** Somebody made of `components` is open; whether what one presses next is typed into a field, after `press`. */
export async function openForRemoval(components: ComponentData[]) {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setEntity({ id: 'mia', name: 'Mia', components } as never)
  let now = components
  editor.connect('entity-changed', (_editor, json) => {
    now = JSON.parse(json).components
  })
  const scroller = new Gtk.ScrolledWindow({ child: editor })
  const window = new Gtk.Window({ child: scroller, defaultWidth: 360, defaultHeight: 1400 })
  window.present()
  await until(() => editor.get_width() > 0)
  const menuOf = (button: Gtk.MenuButton) => button.get_popover()?.get_mapped() === true
  /** Once every menu is shut, for then GTK gives the keyboard away, and what puts it right has had its turn. */
  const where = async () => {
    await until(() => !all(editor, isMenu).some(menuOf))
    await atRest(window)
    const focus = window.get_focus()
    if (focus instanceof Gtk.Text) return `types over “${focus.get_text()}”`
    return focus instanceof Gtk.MenuButton || focus?.get_ancestor(Gtk.MenuButton.$gtype) ? 'menu' : 'no field'
  }
  return {
    components: () => now,
    async openCards() {
      for (let i = 0; i < 3; i++) {
        for (const card of all(editor, isCard)) card.set_expanded(true)
        // A card may have cards in it, which are only made when it opens.
        await atRest(window)
      }
    },
    async openCard(name: string) {
      for (const card of all(editor, isCard)) if (isCalled(card, name)) card.set_expanded(true)
      await atRest(window)
    },
    /** The cards that are open, by what stands below their title. */
    openOnes: () => all(editor, isCard).flatMap((card) => (card.expanded ? [card.subtitle] : [])),
    /** What stands below the title of the card with the keyboard. */
    keyboardAt: () => (window.get_focus()?.get_ancestor(Adw.ExpanderRow.$gtype) as Adw.ExpanderRow | null)?.subtitle,
    /** Choose `action` in the menu of the row that has `title`, as one does with a finger. */
    async choose(title: string, action: string) {
      const button = all(editor, isMenu).find((one) => {
        const row = one.get_ancestor(Adw.PreferencesRow.$gtype) as Adw.PreferencesRow | null
        return row !== null && isCalled(row, title)
      })
      if (!button) {
        const rows = all(editor, (one): one is Adw.PreferencesRow => one instanceof Adw.PreferencesRow)
        throw new Error(`no menu on “${title}”, only on ${rows.map((row) => row.title).join(', ')}`)
      }
      button.grab_focus()
      button.popup()
      await until(() => menuOf(button))
      await atRest(window)
      const popover = button.get_popover()
      if (!popover) throw new Error(`the menu of “${title}” did not open`)
      popover.child_focus(Gtk.DirectionType.TAB_FORWARD)
      popover.activate_action(action, null)
      popover.popdown()
      return where()
    },
    /** Press the bin number `index`. */
    async bin(index: number) {
      const button = all(editor, isTrash)[index]
      if (!button) throw new Error(`there is no bin number ${index}`)
      button.grab_focus()
      button.emit('clicked')
      return where()
    },
    close: () => window.destroy(),
  }
}
