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

import { atRest } from '../../utils/at-rest.probe.ts'
import { keepOutOfFields } from '../../utils/calm-focus.ts'
import type { ComponentRefOptions, EditToUndo } from './component-inspector.ts'
import { EntityComponentsEditor } from './entity-components-editor.ts'
import { EventActionListEditor } from './event-action-list-editor.ts'
import { asPlainWords } from './other-words.model.ts'
import { TalkGroup } from './talk-group.ts'
import { talkOf, withoutCase } from './talk.model.ts'
import { lookIntoCards, lookIntoMenus, openCardOf } from './open-cards.probe.ts'

function find<T extends Gtk.Widget>(widget: Gtk.Widget, match: (w: Gtk.Widget) => boolean): T | null {
  if (match(widget)) return widget as T
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = find<T>(child, match)
    if (hit) return hit
  }
  return null
}

/** A while in which something could still take the keyboard that must not. */
const aWhile = () =>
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

const talksIn = (group: Gtk.Widget): Gtk.ListBox[] => {
  const lists: Gtk.ListBox[] = []
  const look = (widget: Gtk.Widget) => {
    if (widget instanceof Gtk.ListBox && widget.get_visible()) {
      if (rowsIn(widget).some((row) => row instanceof Adw.EntryRow)) lists.push(widget)
      return
    }
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) look(child)
  }
  look(group)
  return lists
}

const rowsIn = (list: Gtk.ListBox): Adw.PreferencesRow[] => {
  const rows: Adw.PreferencesRow[] = []
  for (let at = 0, row = list.get_row_at_index(0); row; row = list.get_row_at_index(++at))
    rows.push(row as Adw.PreferencesRow)
  return rows
}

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
  /** What makes it a door: its states, and the gate that answers "Needs a key or a switch". */
  door?: {
    readonly states?: EntityState[]
    readonly gate: ActionData[]
    readonly flags?: readonly { value: string; label: string; kind: 'yes-no' }[]
  },
  who: Partial<EntityDefinition> = {},
) {
  Adw.init()
  const talks: EditToUndo[] = []
  const flags: { value: string; label: string; kind: 'yes-no' }[] = [...(door?.flags ?? [])]
  let thing: EntityDefinition = { id: 'sign', name: 'Sign', components, states: door?.states, ...who }
  const editor = new EntityComponentsEditor()
  const options = (): ComponentRefOptions => ({
    flags: [...flags],
    items: [{ value: 'bell', label: 'Bell' }],
    languages,
    onEditToUndo: (talk) => talks.push(talk),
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
  // As the window of the app does.
  keepOutOfFields(window)
  window.present()

  const row = <T extends Gtk.Widget = Adw.PreferencesRow>(title: string) =>
    find<T>(lookIntoCards(editor), titled(title))
  const card = (title: string) => find<Adw.ExpanderRow>(window.get_visible_dialog() ?? editor, titled(title))
  const asksRow = (at: number) => {
    const group = find(editor, (w) => w instanceof TalkGroup)
    const rows = group ? rowsIn(talksIn(group)[at]) : []
    return rows.find(({ title }) => title.startsWith('Then it asks')) as Adw.ActionRow | undefined
  }
  // The "⋯" and the choices of the cards have the same arrow.
  const isInTop = (widget: Gtk.Widget) => widget.get_ancestor(Adw.PreferencesPage.$gtype) === null
  const topPage = () =>
    find<Adw.NavigationView>(window.get_visible_dialog() ?? editor, (w) => w instanceof Adw.NavigationView)?.visiblePage
  const focused = (): string | null => {
    let at = window.get_focus()
    if (!at?.is_ancestor(editor)) return null
    while (at && !(at instanceof Adw.PreferencesRow)) at = at.get_parent()
    return (at as Adw.PreferencesRow | null)?.title ?? null
  }
  // What a press leads to is done by then: rows drawn anew, a page that opens, the keyboard put back.
  const settled = () => atRest(window)
  return {
    types: () => thing.components.map(({ type }) => type),
    actions: () => (thing.components.find(({ type }) => type === 'actions')?.actions ?? []) as ActionData[],
    has: (title: string) => row(title) !== null,
    lastRowOfActions: () => {
      const list = find<Gtk.Widget>(editor, (w) => w instanceof EventActionListEditor)
      const rows = list && find<Gtk.ListBox>(list, (w) => w instanceof Gtk.ListBox)
      return rows ? rowsIn(rows).at(-1)?.title : null
    },
    /** Whether a card of the thing says `words` below its name. */
    says: (words: string) => find(editor, (w) => w instanceof Adw.PreferencesGroup && w.description === words) !== null,
    /** What stands at the top under "What it says": for each talk its "When …" (`null` for the first words) and its lines. */
    talk(): [string | null, ...string[]][] {
      const group = find(editor, (w) => w instanceof TalkGroup)
      if (!group?.visible) return []
      return talksIn(group).map((list) => {
        const rows = rowsIn(list)
        const lines = rows.filter((held) => held instanceof Adw.EntryRow).map((held) => (held as Adw.EntryRow).text)
        const when = rows[0] instanceof Adw.EntryRow ? null : (rows[0] as Adw.ActionRow).title
        return [when, ...lines]
      })
    },
    /** Do something in talk `at`: write line `line` (without leaving it), or press the row `title`. */
    async inTalk(at: number, what: { line: number; words: string } | { press: string }) {
      const group = find(editor, (w) => w instanceof TalkGroup)
      const rows = group ? rowsIn(talksIn(group)[at]) : []
      if ('press' in what)
        (rows.find((held) => held.title === what.press) as Adw.ActionRow | undefined)?.emit('activated')
      else {
        const entry = rows.filter((held) => held instanceof Adw.EntryRow)[what.line] as Adw.EntryRow
        entry.grab_focus()
        entry.set_text(what.words)
      }
      await settled()
    },
    /** Press the bin of talk `at`; what a question then says goes away with it, and its answer. */
    async takeOut(at: number, answer?: 'confirm' | 'cancel') {
      const group = find(editor, (w) => w instanceof TalkGroup)
      const when = group && rowsIn(talksIn(group)[at])[0]
      if (when) find<Gtk.Button>(when, (w) => w instanceof Gtk.Button)?.emit('clicked')
      return this.answerWarning(answer)
    },
    /** The same, done by somebody else: the thing arrives without that talk. */
    async friendTakesOut(at: number) {
      const list = thing.components.find(({ type }) => type === 'actions')
      const id = talkOf((list?.actions ?? []) as ActionData[])?.cases[at - 1]?.id ?? ''
      const left = withoutCase((list?.actions ?? []) as ActionData[], id)?.actions ?? []
      const plain = talkOf(left) ? null : asPlainWords(left)
      const words = plain ? [{ type: 'dialogue', ...plain.words }] : [{ type: 'actions', actions: left }]
      thing = { ...thing, components: words as ComponentData[] }
      editor.setEntity(thing)
      await settled()
    },
    /** What the open warning says, and answer it. */
    async answerWarning(answer?: 'confirm' | 'cancel') {
      await settled()
      const dialog = window.get_visible_dialog()
      if (!(dialog instanceof Adw.AlertDialog)) return null
      const { body } = dialog
      // `response` alone would leave the dialog open.
      dialog.emit('response', answer ?? 'cancel')
      dialog.force_close()
      await settled()
      return body
    },
    /** Choose "Remove" in the menu of the card `title`. */
    async remove(title: string) {
      const menus = card(title)
      const button = menus && find<Gtk.MenuButton>(lookIntoMenus(menus), (w) => w instanceof Gtk.MenuButton)
      button?.activate_action('row.remove', null)
      await settled()
    },
    /** The talks that were taken out so far: their words, and whether each can come back. */
    undos: () => talks.map(({ words, canUndo }) => [words, canUndo(thing)]),
    async undo() {
      thing = talks.at(-1)?.undo(thing) ?? thing
      editor.setEntity(thing)
      await settled()
    },
    show: (other: EntityDefinition) => editor.setEntity(other),
    /** Choose the item (`''`: none) in the open question and close it. */
    async answerWhen(item: string) {
      await until(() => window.get_visible_dialog() !== null)
      const dialog = window.get_visible_dialog()
      const pick = (title: string) => {
        const open = window.get_visible_dialog()
        if (open) find<Adw.ActionRow>(open, titled(title))?.emit('activated')
      }
      if (item) {
        pick('Item')
        await until(() => window.get_visible_dialog() !== dialog)
        pick(item)
        await until(() => window.get_visible_dialog() === dialog)
      }
      dialog?.force_close()
      await settled()
    },
    /** Whether the words of the ability "Dialogue" are on the page. */
    hasDialogue: () => {
      const line = row('Who speaks')
      return line?.get_mapped() === true
    },
    offers: (title: string) => row(title)?.get_mapped() === true,
    states: () => thing.states,
    /** Whether the words `text` stand anywhere on the page. */
    hints: (text: string) => find(editor, (w) => w instanceof Gtk.Label && w.label === text && w.get_mapped()) !== null,
    /** Go to the step `action`, until the focus is there. The words of the line it leaves are stored right after that. */
    goTo: (action: string) => new Promise<void>((arrived) => editor.revealAction({ path: [], action }, arrived)),
    /** What stands in the row of a talk that has the focus; `null` when none has. */
    focusedWords() {
      const group = find(editor, (w) => w instanceof TalkGroup)
      const at = window.get_focus()
      const held = group && at ? at.get_ancestor(Adw.EntryRow.$gtype) : null
      return group && held?.is_ancestor(group) ? (held as Adw.EntryRow).text : null
    },
    /** Press the button `label` at the end of the row `title`. */
    async pressIn(title: string, label: string) {
      const held = row(title)
      if (held) find<Gtk.Button>(held, (w) => w instanceof Gtk.Button && w.label === label)?.emit('clicked')
      await settled()
    },
    /** Press the small switch at the end of the text row `title`. */
    async switchLanguage(title: string) {
      const entry = row(title)
      if (entry)
        find<Gtk.Button>(entry, (w) => w instanceof Gtk.Button && /^[A-Z]{2}$/.test(w.label ?? ''))?.emit('clicked')
      await settled()
    },
    /** The title of the row the keyboard is on or in, or `null` when it is in none of this thing. It has time to come to `title`. */
    async focused(title: string | null): Promise<string | null> {
      await until(() => focused() === title)
      return focused()
    },
    /** Put the keyboard on the button "Say something else when…" of the talks, or on the bin of talk `at`. */
    async rest(at: number | null) {
      const group = find(editor, (w) => w instanceof TalkGroup)
      const when = group && at !== null ? rowsIn(talksIn(group)[at])[0] : null
      if (when) find<Gtk.Button>(when, (w) => w instanceof Gtk.Button)?.grab_focus()
      else row('Say something else when…')?.grab_focus()
      await settled()
    },
    /** What the next letter would go into, or `null` for none: the title of its row. */
    async typesInto(): Promise<string | null> {
      for (let i = 0; i < 4; i++) await aWhile()
      return window.get_focus() instanceof Gtk.Text ? (focused() ?? 'another one') : null
    },
    async press(title: string) {
      row<Adw.ActionRow>(title)?.emit('activated')
      await settled()
    },
    /** Type into the row called `title`, without leaving it. */
    async type(title: string, words: string) {
      const entry = row<Adw.EntryRow>(title)
      entry?.grab_focus()
      entry?.set_text(words)
      await settled()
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
      await settled()
    },
    /** Open the list behind the row `title` of the open card, and type `words` there with Enter: its words before, and the row after. */
    async page(title: string, words?: string) {
      row<Adw.ActionRow>(title)?.emit('activated')
      await until(() => window.get_visible_dialog() !== null)
      await settled()
      const dialog = window.get_visible_dialog()
      const text = dialog && find<Adw.EntryRow>(dialog, titled('Text'))
      const before = text?.get_text()
      if (words !== undefined) {
        text?.set_text(words)
        // Enter, not leaving it: without a drawn frame the page is never shown, and never left.
        ;(text?.get_delegate() as Gtk.Text | null)?.emit('activate')
      }
      dialog?.force_close()
      await settled()
      return { words: before, row: row<Adw.ActionRow>(title)?.subtitle }
    },
    /** What the "⋯" menu of the card `title` offers besides moving and removing, in the page on top where one is open. */
    places: (title: string) => placesOf(card(title)).map(({ label }) => label),
    /** Choose one of them. */
    async put(title: string, label: string) {
      placesOf(card(title))
        .find((place) => place.label === label)
        ?.run()
      await settled()
    },
    /** Turn the switch called `title`; what the rows of the branches say then. */
    async turn(title: string, on: boolean) {
      row<Adw.SwitchRow>(title)?.set_active(on)
      await settled()
      return ['Then', 'Otherwise'].map((branch) => row<Adw.ActionRow>(branch)?.subtitle)
    },
    /** Open the page behind the row `title`, and leave it open. */
    async open(title: string) {
      row<Adw.ActionRow>(title)?.emit('activated')
      await settled()
    },
    /** What talk `at` says it asks after its words, or `null`. */
    asks(at: number): string[] | null {
      const line = asksRow(at)
      return line?.get_visible() ? [line.title, line.subtitle ?? ''] : null
    },
    async followAsks(at: number) {
      const line = asksRow(at)
      line?.emit('activated')
      await settled()
    },
    subtitleOf: (title: string) => find<Adw.ExpanderRow>(editor, titled(title))?.subtitle ?? null,
    /** On the page on top, open the list behind row number `at` called `title`. */
    async openOnPage(title: string, at: number) {
      const page = topPage()
      const rows: Adw.ActionRow[] = []
      if (page)
        find(lookIntoCards(page), (w) => {
          if (titled(title)(w)) rows.push(w as Adw.ActionRow)
          return false
        })
      rows[at]?.emit('activated')
      await settled()
    },
    /** The title of the page on top; `null` when none is open. */
    pageTitle: () => topPage()?.title ?? null,
    /** What the page on top says above its cards. */
    note: () => {
      const page = topPage()
      return page
        ? (find<Adw.PreferencesGroup>(page, (w) => w instanceof Adw.PreferencesGroup)?.description ?? '')
        : null
    },
    /** Press the trail of the page on top: the levels it lists. `null` when it is no button. */
    async wayBack(): Promise<string[] | null> {
      const page = topPage()
      const arrow =
        page && find(page, (w) => w instanceof Gtk.Image && w.iconName === 'pan-down-symbolic' && isInTop(w))
      const trail = arrow?.get_ancestor(Gtk.Button.$gtype) as Gtk.Button | null | undefined
      if (!trail) return null
      trail.emit('clicked')
      await settled()
      const levels: string[] = []
      find(window.get_visible_dialog() as Gtk.Widget, (w) => {
        if (w instanceof Adw.ActionRow) levels.push(w.title)
        return false
      })
      return levels
    },
    /** Whether the keyboard is on the page on top. */
    isOnPage: () => {
      const page = topPage()
      const focus = window.get_focus()
      return Boolean(page && focus && (focus === page || focus.is_ancestor(page)))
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
      await settled()
    },
    async makeFlag(name: string) {
      const flag = openCardOf(row<Adw.ActionRow>('What'))
      flag?.grab_focus()
      flag?.emit('activated')
      const makeNew = () => find<Adw.ActionRow>(window.get_visible_dialog() ?? editor, titled('New…'))
      await until(() => makeNew() !== null)
      makeNew()?.emit('activated')
      await until(() => window.get_visible_dialog() instanceof Adw.AlertDialog)
      const dialog = window.get_visible_dialog() as Adw.AlertDialog
      const entry = find<Gtk.Entry>(dialog.extraChild as Gtk.Widget, (w) => w instanceof Gtk.Entry)
      entry?.set_text(name)
      dialog.emit('response', 'create')
      dialog.force_close()
      await settled()
    },
    close: () => window.destroy(),
  }
}
