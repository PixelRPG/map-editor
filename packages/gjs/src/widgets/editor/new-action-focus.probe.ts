/** The widget half of `new-action-focus.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import {
  type ActionData,
  BUILT_IN_COMPONENT_SPECS,
  type ComponentData,
  type EntityDefinition,
  type EntityState,
  type TextLanguages,
} from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import type { ComponentRefOptions } from './component-inspector.ts'
import { EntityComponentsEditor } from './entity-components-editor.ts'
import { lookIntoCards, lookIntoMenus, openCardOf } from './open-cards.probe.ts'

function find<T extends Gtk.Widget>(widget: Gtk.Widget, match: (w: Gtk.Widget) => boolean): T | null {
  if (match(widget)) return widget as T
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = find<T>(child, match)
    if (hit) return hit
  }
  return null
}

const settle = () =>
  new Promise<void>((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 50, () => {
      resolve()
      return GLib.SOURCE_REMOVE
    })
  })

const titled =
  (title: string) =>
  (widget: Gtk.Widget): boolean =>
    widget instanceof Adw.PreferencesRow && widget.title === title

/** The choices of a card's menu that lead into another list. */
function placesOf(card: Gtk.Widget | null) {
  const button = card && find<Gtk.MenuButton>(lookIntoMenus(card), (w) => w instanceof Gtk.MenuButton)
  const menu = button?.menuModel
  if (!button || !menu) return []
  return Array.from({ length: menu.get_n_items() }, (_unused, i) => menu.get_item_link(i, 'section'))
    .flatMap((section) =>
      Array.from({ length: section?.get_n_items() ?? 0 }, (_unused, i) => ({
        label: section?.get_item_attribute_value(i, 'label', null)?.unpack() as string,
        action: section?.get_item_attribute_value(i, 'action', null)?.unpack() as string,
      })),
    )
    .filter(({ action }) => action.startsWith('row.place-'))
    .map(({ label, action }) => ({ label, run: () => button.activate_action(action, null) }))
}

/**
 * A thing in a window with a header, whose host sends everything again after
 * an edit, as the Selected page does. The Library keeps quiet: `isQuiet`.
 */
export function openThing(
  components: ComponentData[],
  isQuiet = false,
  fixed: string[] = [],
  languages?: TextLanguages,
  /** What makes it a door: its states, and the gate that answers "Needs a key or a ticket". */
  door?: { readonly states?: EntityState[]; readonly gate: ActionData[] },
  who: Partial<EntityDefinition> = {},
) {
  Adw.init()
  const flags: { value: string; label: string; kind: 'yes-no' }[] = []
  let thing: EntityDefinition = { id: 'sign', name: 'Sign', components, states: door?.states, ...who }
  const editor = new EntityComponentsEditor()
  const options = (): ComponentRefOptions => ({
    flags: [...flags],
    items: [{ value: 'bell', label: 'Bell' }],
    languages,
    ...(door ? { askForLock: (onChosen) => onChosen(door.gate) } : {}),
    createFlag: (name) => {
      flags.push({ value: name.toLowerCase(), label: name, kind: 'yes-no' })
      editor.setRefOptions(options())
      return name.toLowerCase()
    },
  })
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setRefOptions(options())
  editor.setNonRemovableTypes(fixed)
  editor.setEntity(thing)
  editor.connect('entity-changed', (_e, json) => {
    thing = JSON.parse(json)
    if (!isQuiet) editor.setEntity(thing)
  })
  const view = new Adw.ToolbarView({ content: new Gtk.ScrolledWindow({ child: editor }) })
  const header = new Adw.HeaderBar()
  header.pack_start(new Gtk.Button({ label: 'In the header' }))
  view.add_top_bar(header)
  const window = new Adw.Window({ content: view, defaultWidth: 360, defaultHeight: 640 })
  window.present()

  const row = <T extends Gtk.Widget = Adw.PreferencesRow>(title: string) =>
    find<T>(lookIntoCards(editor), titled(title))
  const card = (title: string) => find<Adw.ExpanderRow>(window.get_visible_dialog() ?? editor, titled(title))
  const focused = (): string | null => {
    let at = window.get_focus()
    if (!at?.is_ancestor(editor)) return null
    while (at && !(at instanceof Adw.PreferencesRow)) at = at.get_parent()
    return (at as Adw.PreferencesRow | null)?.title ?? null
  }
  return {
    types: () => thing.components.map(({ type }) => type),
    actions: () => (thing.components.find(({ type }) => type === 'actions')?.actions ?? []) as ActionData[],
    has: (title: string) => row(title) !== null,
    /** Whether a card of the thing says `words` below its name. */
    says: (words: string) => find(editor, (w) => w instanceof Adw.PreferencesGroup && w.description === words) !== null,
    offers: (title: string) => row(title)?.get_mapped() === true,
    /** Press the small switch at the end of the text row `title`. */
    async switchLanguage(title: string) {
      const entry = row(title)
      if (entry)
        find<Gtk.Button>(entry, (w) => w instanceof Gtk.Button && /^[A-Z]{2}$/.test(w.label ?? ''))?.emit('clicked')
      await settle()
    },
    /** The title of the row the keyboard is on or in, or `null` when it is in none of this thing. It has time to come to `title`. */
    async focused(title: string | null): Promise<string | null> {
      await until(() => focused() === title)
      return focused()
    },
    async press(title: string) {
      row<Adw.ActionRow>(title)?.emit('activated')
      await settle()
    },
    /** Type into the row called `title`, without leaving it. */
    async type(title: string, words: string) {
      const entry = row<Adw.EntryRow>(title)
      entry?.grab_focus()
      entry?.set_text(words)
      await settle()
    },
    /** What the row called `title` shows. */
    shown: (title: string) => row<Adw.EntryRow>(title)?.get_text() ?? null,
    speaker: () => thing.components.find(({ type }) => type === 'dialogue')?.speaker,
    lines: () => thing.components.find(({ type }) => type === 'dialogue')?.lines,
    /** A click as a list box answers it: the focus and the press come in one go. */
    async click(title: string) {
      const button = row<Adw.ActionRow>(title)
      button?.grab_focus()
      button?.emit('activated')
      await settle()
    },
    /** Open the list behind the row `title` of the open card, and type `words` there with Enter: its words before, and the row after. */
    async page(title: string, words?: string) {
      row<Adw.ActionRow>(title)?.emit('activated')
      await settle()
      await settle()
      const dialog = window.get_visible_dialog()
      const text = dialog && find<Adw.EntryRow>(dialog, titled('Text'))
      const before = text?.get_text()
      if (words !== undefined) {
        text?.set_text(words)
        // Enter, not leaving it: without a drawn frame the page is never shown, and never left.
        ;(text?.get_delegate() as Gtk.Text | null)?.emit('activate')
      }
      dialog?.force_close()
      await settle()
      return { words: before, row: row<Adw.ActionRow>(title)?.subtitle }
    },
    /** What the "⋯" menu of the card `title` offers besides moving and removing, in the page on top where one is open. */
    places: (title: string) => placesOf(card(title)).map(({ label }) => label),
    /** Choose one of them. */
    async put(title: string, label: string) {
      placesOf(card(title))
        .find((place) => place.label === label)
        ?.run()
      await settle()
      await settle()
    },
    /** Turn the switch called `title`; what the rows of the branches say then. */
    async turn(title: string, on: boolean) {
      row<Adw.SwitchRow>(title)?.set_active(on)
      await settle()
      return ['Then', 'Otherwise'].map((branch) => row<Adw.ActionRow>(branch)?.subtitle)
    },
    /** Open the page behind the row `title`, and leave it open. */
    async open(title: string) {
      row<Adw.ActionRow>(title)?.emit('activated')
      await settle()
      await settle()
    },
    isPageOpen: () => window.get_visible_dialog() !== null,
    /** Whether the open chooser has `title`. */
    isOffered(title: string) {
      const dialog = window.get_visible_dialog()
      return dialog !== null && find(dialog, titled(title)) !== null
    },
    /** Take `title` in the "Add action" chooser that is open. */
    async choose(title: string) {
      const dialog = window.get_visible_dialog()
      if (dialog) find<Adw.ActionRow>(dialog, titled(title))?.emit('activated')
      await settle()
      await settle()
    },
    async makeFlag(name: string) {
      const flag = openCardOf(row<Adw.ComboRow>('Flag'))
      const model = flag?.model as Gtk.StringList
      const words = Array.from({ length: model.get_n_items() }, (_unused, i) => model.get_string(i))
      flag?.grab_focus()
      flag?.set_selected(words.indexOf('New…'))
      await settle()
      const dialog = window.get_visible_dialog() as Adw.AlertDialog
      const entry = find<Gtk.Entry>(dialog.extraChild as Gtk.Widget, (w) => w instanceof Gtk.Entry)
      entry?.set_text(name)
      dialog.emit('response', 'create')
      dialog.force_close()
      await settle()
      await settle()
    },
    close: () => window.destroy(),
  }
}
