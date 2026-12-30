/**
 * The widget half of `event-action-focus.probe.spec.ts`, loaded lazily so
 * the node test bundle never sees `gi://`.
 */

import Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { type ActionData, BUILT_IN_COMPONENT_SPECS, type ComponentData } from '@pixelrpg/engine'
import { ActionListSession, STEPS_BODY } from './action-list-path.model.ts'
import { ComponentInspector } from './component-inspector.ts'
import { EntityComponentsEditor } from './entity-components-editor.ts'
import { EventActionListEditor } from './event-action-list-editor.ts'
import { MoveStepList } from './move-step-list.ts'
import { lookIntoCards } from './open-cards.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function find(widget: Gtk.Widget, match: (w: Gtk.Widget) => boolean): Gtk.Widget | null {
  if (match(widget)) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = find(child, match)
    if (hit) return hit
  }
  return null
}

export function focusAcrossRename(): { redrawn: boolean; focusedText: string | null; cursor: number | null } {
  Adw.init()
  const editor = new EventActionListEditor()
  editor.setData({
    type: 'actions',
    actions: [
      { id: 'text', type: 'show-text', text: 'Hello there' },
      { id: 'call', type: 'call-routine', routineId: 'r' },
    ],
  } as never)
  editor.setRefOptions({ routines: [{ value: 'r', label: 'Before' }] })
  const page = new Adw.PreferencesPage()
  page.add(editor)
  const window = new Gtk.Window({ child: page, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()

  const rows = () => find(editor, (w) => w instanceof Adw.ExpanderRow) as Adw.ExpanderRow | null
  const first = rows()
  first?.set_expanded(true)
  settle()
  const typedIn = () => find(editor, (w) => w instanceof Gtk.Text && w.get_text() === 'Hello there') as Gtk.Text | null
  const text = typedIn()
  text?.grab_focus()
  text?.set_position(3)
  settle()

  editor.setRefOptions({ routines: [{ value: 'r', label: 'After' }] })
  settle()

  const focus = window.get_focus()
  const result = {
    redrawn: rows() !== first,
    focusedText: focus instanceof Gtk.Text ? focus.get_text() : null,
    cursor: focus instanceof Gtk.Text ? focus.get_position() : null,
  }
  window.destroy()
  return result
}

/** A list whose first action a newer version wrote is opened, and the action after it is edited. */
export function openNewerAction(): { title: string; skipped: boolean; info: string | null; stored: unknown } {
  Adw.init()
  const editor = new EventActionListEditor()
  let stored: unknown = null
  editor.connect('data-changed', (_editor, json) => {
    stored = JSON.parse(json).actions
  })
  editor.setData({
    type: 'actions',
    actions: [
      { id: 'f', type: 'fly', height: 3 },
      { id: 'w', type: 'wait', ms: 500 },
    ],
  } as never)
  const page = new Adw.PreferencesPage()
  page.add(editor)
  const window = new Gtk.Window({ child: page, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()
  const row = find(editor, (w) => w instanceof Adw.ExpanderRow) as Adw.ExpanderRow
  row.set_expanded(true)
  settle()
  const warning = find(row, (w) => w instanceof Gtk.Image && w.iconName === 'dialog-warning-symbolic')
  const info = find(row, (w) => w instanceof Adw.ActionRow && w.subtitle !== '') as Adw.ActionRow | null
  const wait = find(lookIntoCards(editor), (w) => w instanceof Adw.SpinRow) as Adw.SpinRow | null
  wait?.set_value(0.7)
  settle()
  const result = { title: row.title, skipped: warning !== null, info: info?.title ?? null, stored }
  window.destroy()
  return result
}

/** The cards of steps in a game with `options`: their title, whether a run passes them over, and the rows in them. */
export function cardsOf(
  actions: ActionData[],
  options: { soundOff?: boolean; moodsOff?: boolean; players?: number } = {},
): { title: string; skipped: boolean; rows: string[] }[] {
  Adw.init()
  const editor = new EventActionListEditor()
  editor.setRefOptions({ sounds: [{ value: 'sad', label: 'Sad song', kind: 'music' }], ...options })
  editor.setData({ type: 'actions', actions } as never)
  const page = new Adw.PreferencesPage()
  page.add(editor)
  const window = new Gtk.Window({ child: page, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()
  const cards: Adw.ExpanderRow[] = []
  find(editor, (w) => {
    if (w instanceof Adw.ExpanderRow) cards.push(w)
    return false
  })
  const seen = cards.map((card) => {
    // Before it is open: the row about a system that is off has the same picture.
    const skipped = find(card, (w) => w instanceof Gtk.Image && w.iconName === 'dialog-warning-symbolic') !== null
    card.set_expanded(true)
    settle()
    const rows: string[] = []
    find(card, (w) => {
      if (w !== card && w instanceof Adw.PreferencesRow && w.title && w.title !== card.title) rows.push(w.title)
      return false
    })
    return { title: card.title, skipped, rows }
  })
  window.destroy()
  return seen
}

/** A thing is renamed (by a peer, say) while the person types: the look's row follows, the cursor stays. */
export function focusAcrossThingRename(): { title: string | null; focusedText: string | null; cursor: number | null } {
  Adw.init()
  const editor = new EventActionListEditor()
  editor.setData({
    type: 'actions',
    actions: [
      { id: 'text', type: 'show-text', text: 'Hello there' },
      { id: 'look', type: 'camera-look-at', target: 'placement', targetPlacementId: 'p' },
    ],
  } as never)
  const placements = (label: string) => [{ value: 'p', label, mapId: 'm', mapName: 'Map', tileX: 0, tileY: 0 }]
  editor.setRefOptions({ placements: placements('Box') })
  const page = new Adw.PreferencesPage()
  page.add(editor)
  const window = new Gtk.Window({ child: page, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()

  const first = find(editor, (w) => w instanceof Adw.ExpanderRow) as Adw.ExpanderRow | null
  first?.set_expanded(true)
  settle()
  const text = find(editor, (w) => w instanceof Gtk.Text && w.get_text() === 'Hello there') as Gtk.Text | null
  text?.grab_focus()
  text?.set_position(3)
  settle()

  editor.setRefOptions({ placements: placements('Chest') })
  settle()

  const look = find(editor, (w) => w instanceof Adw.ExpanderRow && w.title.includes('Chest')) as Adw.ExpanderRow | null
  const focus = window.get_focus()
  const result = {
    title: look?.title ?? null,
    focusedText: focus instanceof Gtk.Text ? focus.get_text() : null,
    cursor: focus instanceof Gtk.Text ? focus.get_position() : null,
  }
  window.destroy()
  return result
}

/** A peer inserts a step while the person is in an open one: no other row may open in its place. */
export function focusAcrossStepInsert(): { wasOpen: number; open: number; focusInList: boolean } {
  Adw.init()
  const session = new ActionListSession(true, () => {})
  const route = (steps: unknown[]) => [{ id: 'm', type: 'move-route', target: 'player', steps }] as never
  const up = { kind: 'walk', dir: 'up', tiles: 1 }
  const left = { kind: 'walk', dir: 'left', tiles: 1 }
  session.replace(route([up, left]))
  const list = new MoveStepList(session, [{ action: 'm', body: STEPS_BODY }])
  const page = new Adw.PreferencesPage()
  page.add(list)
  const window = new Gtk.Window({ child: page, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()

  const expanded = () => {
    let count = 0
    find(list, (w) => {
      if (w instanceof Adw.ExpanderRow && w.expanded) count++
      return false
    })
    return count
  }
  const second = find(list, (w) => w instanceof Adw.ExpanderRow && w.title.includes('left')) as Adw.ExpanderRow | null
  second?.set_expanded(true)
  settle()
  find(second as Gtk.Widget, (w) => w instanceof Gtk.SpinButton)?.grab_focus()
  settle()
  const wasOpen = expanded()

  session.replace(route([left, up, left]))
  settle()

  const result = { wasOpen, open: expanded(), focusInList: window.get_focus()?.is_ancestor(list) ?? false }
  window.destroy()
  return result
}

/** The project changes (a new flag, say) while somebody works in a thing's action card. */
export function cardAcrossProjectChange(change: 'flag' | 'other-off' | 'own-off'): { kept: boolean; open: boolean } {
  Adw.init()
  const thing = {
    id: 'sign',
    name: 'Sign',
    components: [{ type: 'actions', actions: [{ id: 'text', type: 'show-text', text: 'Hello there' }] }],
  }
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.setEntity(thing)
  const window = new Gtk.Window({ child: editor, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()
  const list = () => find(editor, (w) => w instanceof EventActionListEditor)
  const first = list()
  const card = first && (find(first, (w) => w instanceof Adw.ExpanderRow) as Adw.ExpanderRow | null)
  card?.set_expanded(true)

  const { collision: _collision, ...otherOff } = BUILT_IN_COMPONENT_SPECS
  const { actions: _actions, ...ownOff } = BUILT_IN_COMPONENT_SPECS
  editor.setRegistry({ flag: { ...BUILT_IN_COMPONENT_SPECS }, 'other-off': otherOff, 'own-off': ownOff }[change])
  editor.setEntity(thing)
  settle()
  const result = { kept: first !== null && list() === first, open: card?.get_expanded() ?? false }
  window.destroy()
  return result
}

/** Somebody is put on a map while a list is on screen: whether its card is the same one, and who its picker reads. */
export function cardAcrossNewThing(): { kept: boolean; offered: number } {
  Adw.init()
  const editor = new EventActionListEditor()
  editor.setData({
    type: 'actions',
    actions: [{ id: 'walk', type: 'move-route', target: 'placement', targetPlacementId: 'a', steps: [] }],
  } as never)
  const thing = (value: string) => ({ value, label: value, mapId: 'm', mapName: 'Map', tileX: 0, tileY: 0 })
  editor.setRefOptions({ placements: [thing('a')] })
  const window = new Adw.Window({ content: editor, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()
  const card = () => find(editor, (w) => w instanceof Adw.ExpanderRow)
  const before = card()
  editor.setRefOptions({ placements: [thing('a'), thing('b')] })
  settle()
  const kept = before !== null && card() === before
  const picker = find(
    lookIntoCards(editor),
    (w) => w instanceof Adw.ActionRow && w.title === 'Thing',
  ) as Adw.ActionRow | null
  picker?.activate()
  settle()
  let offered = 0
  const count = (widget: Gtk.Widget) => {
    if (widget instanceof Adw.ActionRow) offered++
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) count(child)
  }
  const dialog = window.get_visible_dialog()
  if (dialog) count(dialog)
  window.destroy()
  return { kept, offered }
}

/** Type into one row of a component whose other fields were never set; what the inspector reports. */
export function dataAfterEditingOneField(): unknown {
  Adw.init()
  const inspector = new ComponentInspector()
  inspector.setSpec({
    type: 'demo',
    editor: { label: 'Demo' },
    system: 'demo',
    fields: [
      { key: 'speed', label: 'Speed', input: 'int', default: 4 },
      { key: 'loud', label: 'Loud', input: 'bool', default: false },
    ],
  } as never)
  inspector.setData({ type: 'demo' })
  let reported: unknown = null
  inspector.connect('data-changed', (_w: ComponentInspector, json: string) => {
    reported = JSON.parse(json)
  })
  const row = find(inspector, (w) => w instanceof Adw.SpinRow) as Adw.SpinRow | null
  row?.set_value(7)
  return reported
}

/** Edit the first card of a sign whose words are stored last. */
export function editFirstCardOfSign(): { first: string; stored: unknown } {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setEntity({
    id: 'sign',
    name: 'Sign',
    components: [{ type: 'collision' }, { type: 'trigger', on: 'action-button' }, { type: 'dialogue', lines: ['Old'] }],
  })
  let stored: unknown = null
  editor.connect('entity-changed', (_e, json) => {
    stored = JSON.parse(json).components
  })
  const card = find(editor, (w) => w instanceof ComponentInspector) as ComponentInspector
  const group = find(card, (w) => w instanceof Adw.PreferencesGroup) as Adw.PreferencesGroup
  card.emit('data-changed', JSON.stringify({ type: 'dialogue', lines: ['New'] }))
  return { first: group.get_title(), stored }
}

/** Press "Ask a question" beside the words of a thing with `more` components: every change the host hears of. */
export function askBesideWords(...more: ComponentData[]): { offered: boolean; stored: ComponentData[][] } {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setEntity({ id: 'ada', name: 'Ada', components: [{ type: 'dialogue', lines: ['Hello'] }, ...more] })
  const stored: ComponentData[][] = []
  editor.connect('entity-changed', (_e, json) => {
    stored.push(JSON.parse(json).components)
  })
  const words = find(editor, (w) => w instanceof ComponentInspector) as ComponentInspector
  const row = find(words, (w) => w instanceof Adw.ButtonRow && w.title === 'Ask a question') as Adw.ButtonRow | null
  row?.emit('activated')
  settle()
  return { offered: row !== null, stored }
}

/** What the card of a step that ends the list says (without `end`: "The game ends"), what the step behind it says, and where the link leads. */
export function endingCard(options: { stepBehind: boolean; mayLeave?: boolean; end?: ActionData }): {
  rows: string[]
  skippedSteps: number
  behind: string
  went: string[]
} {
  Adw.init()
  const editor = new EventActionListEditor({ mayLeave: options.mayLeave })
  editor.setData({
    type: 'actions',
    actions: [
      options.end ?? { id: 'end', type: 'end-game', text: 'Goodbye' },
      ...(options.stepBehind ? [{ id: 'late', type: 'wait', ms: 500 }] : []),
    ],
  } as never)
  // The kind the app has: it is an action group itself, so its own `activate_action` is another one.
  const window = new Gtk.ApplicationWindow({ child: editor, defaultWidth: 360, defaultHeight: 640 })
  const went: string[] = []
  const group = new Gio.SimpleActionGroup()
  for (const name of ['mode', 'game-section']) {
    const action = new Gio.SimpleAction({ name, parameterType: new GLib.VariantType('s') })
    action.connect('activate', (_a, target) => went.push(`${name} ${target?.get_string()[0]}`))
    group.add_action(action)
  }
  window.insert_action_group('win', group)
  window.present()
  settle()

  const rows: Adw.PreferencesRow[] = []
  let skippedSteps = 0
  let behind = ''
  find(lookIntoCards(editor), (w) => {
    if (w instanceof Adw.ActionRow || w instanceof Adw.EntryRow) rows.push(w)
    if (w instanceof Adw.ExpanderRow && w.title.startsWith('Wait')) {
      behind = w.subtitle
      find(w, (inner) => {
        if (inner instanceof Gtk.Image && inner.iconName === 'dialog-warning-symbolic') skippedSteps++
        return false
      })
    }
    return false
  })
  const titles = rows.map((row) => row.title)
  const link = rows.find((row) => row.title === 'Edit credits')
  if (link instanceof Adw.ActionRow) link.activate()
  settle()
  window.destroy()
  return { rows: titles, skippedSteps, behind, went }
}

/** Add an action to a list; report whether the keyboard, and with it the page, went to the new card. */
export function focusAfterAdding(): string | null {
  Adw.init()
  const editor = new EventActionListEditor()
  editor.setData({ type: 'actions', actions: [{ id: 'w', type: 'wait', ms: 500 }] } as never)
  const page = new Adw.PreferencesPage()
  page.add(editor)
  const window = new Gtk.Window({ child: page, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()
  const parts = editor as unknown as {
    _actions: ActionData[]
    _add(list: ActionData[], type: string): void
    _rowActions: Map<Gtk.Widget, string>
  }
  parts._add(parts._actions, 'give-item')
  settle()
  const focus = window.get_focus()
  const card = [...parts._rowActions].find(([row]) => focus && (focus === row || focus.is_ancestor(row)))
  const added = card ? (parts._actions.find(({ id }) => id === card[1])?.type ?? null) : null
  window.destroy()
  return added
}

/** Where the keyboard is after "Add an answer", by the title of its row. */
export function focusAfterAddingAnswer(): string | null {
  Adw.init()
  const editor = new EventActionListEditor()
  const options = ['yes', 'no'].map((id) => ({ id, label: { en: id }, actions: [] }))
  editor.setData({ type: 'actions', actions: [{ id: 'q', type: 'ask', prompt: { en: 'Well?' }, options }] } as never)
  const page = new Adw.PreferencesPage()
  page.add(editor)
  const window = new Gtk.Window({ child: page, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()
  ;(find(editor, (w) => w instanceof Adw.ExpanderRow) as Adw.ExpanderRow).set_expanded(true)
  settle()
  const add = find(editor, (w) => w instanceof Adw.ButtonRow && w.title === 'Add an answer') as Adw.ButtonRow
  add.emit('activated')
  settle()
  const row = window.get_focus()?.get_ancestor(Adw.PreferencesRow.$gtype) as Adw.PreferencesRow | null
  const title = row?.title ?? null
  window.destroy()
  return title
}

/** The switch on the card of a gift: what the title says and what is stored, as it comes, off, and on again. */
export function giftOnlyTheFirstTime(): { title: string; once: unknown }[] {
  Adw.init()
  const editor = new EventActionListEditor()
  let stored: { once?: unknown }[] = []
  editor.connect('data-changed', (_editor, json) => {
    stored = JSON.parse(json).actions
  })
  editor.setRefOptions({ items: [{ value: 'sword', label: 'Sword' }] })
  editor.setData({ type: 'actions', actions: [{ id: 'g', type: 'give-item', itemId: 'sword', once: true }] } as never)
  const row = find(lookIntoCards(editor), (w) => w instanceof Adw.ExpanderRow) as Adw.ExpanderRow
  const toggle = find(row, (w) => w instanceof Adw.SwitchRow) as Adw.SwitchRow
  const seen = [{ title: row.title, once: toggle.active as unknown }]
  for (const on of [false, true]) {
    toggle.set_active(on)
    seen.push({ title: row.title, once: stored[0]?.once })
  }
  return seen
}

/** What the cards of a list hold while they are closed, once they are open, and what of that the host hears. */
export function cardsBeforeAndAfterOpening() {
  Adw.init()
  const editor = new EventActionListEditor()
  let stored = 0
  editor.connect('data-changed', () => void stored++)
  editor.setData({
    type: 'actions',
    actions: [
      { id: 'text', type: 'show-text', text: 'Hello' },
      { id: 'gift', type: 'give-item', itemId: 'gone', once: true },
      { id: 'look', type: 'camera-look-at', target: 'player' },
    ],
  } as never)
  const window = new Adw.Window({ content: editor, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()
  const { _rows: rows } = editor as unknown as { _rows: Adw.PreferencesRow[] }
  const cards = rows.filter((row) => row instanceof Adw.ExpanderRow)
  const fields = () =>
    cards.map((card) => {
      const titles: string[] = []
      find(card, (w) => {
        if (w instanceof Adw.PreferencesRow && w !== card && w.title && w.title !== card.title) titles.push(w.title)
        return false
      })
      return titles
    })
  const menus = () => cards.map((card) => (find(card, (w) => w instanceof Gtk.MenuButton) as Gtk.MenuButton).menuModel)
  const closed = { fields: fields(), menus: menus().map((menu) => menu !== null) }
  for (const card of cards) card.set_expanded(true)
  settle()
  // What a press does, without the time a button takes to look pressed.
  ;(
    find(cards[0], (w) => w instanceof Gtk.ToggleButton && w.get_parent() instanceof Gtk.MenuButton) as Gtk.ToggleButton
  ).set_active(true)
  settle()
  const opened = { fields: fields(), menus: menus().map((menu) => menu !== null) }
  const result = { closed, opened, stored }
  window.destroy()
  return result
}

const FULL_VIEW_ONLY = Object.values(BUILT_IN_COMPONENT_SPECS).find(({ editor }) => !editor.basic)?.type ?? ''

/** Full view is switched on while the page of a thing is hidden: the abilities drawn then, and once it is shown. */
export function fullViewOnHiddenPage(): { hidden: number; shown: number } {
  Adw.init()
  const editor = new EntityComponentsEditor()
  editor.setRegistry({ ...BUILT_IN_COMPONENT_SPECS })
  editor.fullView = false
  editor.setEntity({
    id: 'sign',
    name: 'Sign',
    components: [{ type: 'dialogue', lines: ['Hello'] }, { type: FULL_VIEW_ONLY }],
  })
  const pages = new Gtk.Stack()
  pages.add_named(new Gtk.Label(), 'other')
  pages.add_named(editor, 'thing')
  const window = new Adw.Window({ content: pages, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()
  const drawn = () => (editor as unknown as { _editors: Map<number, unknown> })._editors.size
  editor.fullView = true
  settle()
  const hidden = drawn()
  pages.set_visible_child_name('thing')
  settle()
  const result = { hidden, shown: drawn() }
  window.destroy()
  return result
}

const gift = (id: string, qty = 1) => ({ id, type: 'give-item', itemId: '', qty })

/**
 * The list of items is open for the first of two gifts when a friend changes
 * the actions to `after`; then the apple is tapped, if the list is still there.
 */
export function pickWhileFriendEdits(after: object[]): { isOpen: boolean; said: string[]; stored: unknown } {
  Adw.init()
  const editor = new EventActionListEditor()
  editor.setData({ type: 'actions', actions: [gift('one'), gift('two')] } as never)
  editor.setRefOptions({ items: [{ value: 'apple', label: 'Apple' }] } as never)
  let stored: unknown = null
  editor.connect('data-changed', (_e: EventActionListEditor, json: string) => {
    stored = JSON.parse(json).actions.map((action: { id: string; itemId: string }) => [action.id, action.itemId])
  })
  const said: string[] = []
  const window = new Adw.Window({ content: editor, defaultWidth: 360, defaultHeight: 640 })
  const group = new Gio.SimpleActionGroup()
  const gone = Gio.SimpleAction.new('say-gone', new GLib.VariantType('(ssb)'))
  gone.connect('activate', (_a, words) => said.push(JSON.stringify(words?.deepUnpack())))
  group.add_action(gone)
  window.insert_action_group('win', group)
  window.present()
  settle()
  ;(find(editor, (w) => w instanceof Adw.ExpanderRow) as Adw.ExpanderRow).set_expanded(true)
  settle()
  const row = (within: Gtk.Widget, title: string) =>
    find(within, (w) => w instanceof Adw.ActionRow && w.title === title) as Adw.ActionRow | null
  row(editor, 'Item')?.activate()
  settle()
  const apple = row(window.get_visible_dialog() as Gtk.Widget, 'Apple')

  editor.setData({ type: 'actions', actions: after } as never)
  settle()
  const isOpen = window.get_visible_dialog() !== null
  // Also where it is closed: a tap may be on its way.
  apple?.activate()
  settle()
  window.destroy()
  return { isOpen, said, stored }
}

/** The list a friend leaves when the first gift is taken out, or only made bigger. */
export const FRIENDS_EDITS = { removed: [gift('two')], bigger: [gift('one', 5), gift('two')] }
