/** The widget half of `game-view.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { CheckupLink, CheckupRow } from '../services/game-checkup.model.ts'
import { FIGHTING } from '../services/hero-kit.ts'
import { type LeftToDo, meantSoKey } from '../services/left-to-do.ts'
import { buildGameRulesModel } from '../services/game-rules-model.ts'
import { meantSoButton } from './game/checkup-list.ts'
import { GameView } from './game-view.ts'

export { hasDisplay } from './display.probe.ts'

/** Whether opening a section on a phone puts the cursor into a text. */
export function textFocusAfterOpening(section: 'start' | 'about'): boolean {
  Adw.init()
  const view = new GameView()
  const window = new Adw.Window({ content: view, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  try {
    view.inspectorCollapsed = true
    view.openSection(section)
    while (GLib.MainContext.default().iteration(false)) {
      // Let the page take the keyboard, if it wants to.
    }
    return window.get_focus() instanceof Gtk.Text
  } finally {
    window.destroy()
  }
}

/** Whether Tab passes the list of sections. Else it chooses each one on its way, and ends on the last. */
export function tabPassesSections(): boolean {
  Adw.init()
  return new GameView()._section_list.tab_behavior === Gtk.ListTabBehavior.ITEM
}

/** Tap the name on About; report the section that is open then. */
export function sectionAfterNameTap(): string {
  Adw.init()
  const view = new GameView()
  view.openSection('about')
  view._about_name_row.emit('activated')
  return view.section
}

/** Give the game another name on Start; report what About says then, and after the name was cleared. */
export function nameOnAboutAfterRename(name: string): (string | null)[] {
  Adw.init()
  const view = new GameView()
  view.bindCallbacks({
    setProjectField: () => {},
    tasks: {},
    sounds: { refOptions: () => ({}) },
  } as unknown as Parameters<GameView['bindCallbacks']>[0])
  return [name, ''].map((typed) => {
    view._name_row.set_text(typed)
    const text = view._name_row.get_delegate() as Gtk.Text
    text.emit('activate')
    return view._about_name_row.get_subtitle()
  })
}

function rulesUnder(widget: Gtk.Widget, found: Gtk.Widget[] = []): Gtk.Widget[] {
  if (widget instanceof Adw.ExpanderRow || widget instanceof Adw.ComboRow) found.push(widget)
  else for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) rulesUnder(child, found)
  return found
}

/** A friend turns on `friend` while this person is about to flip `mine`: the switches before and after, and what was reported. */
export function flipWhileAFriendFlips(mine: string, friend: string) {
  Adw.init()
  const view = new GameView()
  const flips: Array<[string, boolean]> = []
  view.bindCallbacks({
    setGameSystemEnabled: (id: string, enabled: boolean) => flips.push([id, enabled]),
    tasks: {},
    sounds: { refOptions: () => ({}) },
  } as unknown as Parameters<GameView['bindCallbacks']>[0])
  const model = (on: readonly string[]) =>
    buildGameRulesModel({
      project: { gameSystems: Object.fromEntries(on.map((id) => [id, { enabled: true }])) } as never,
    })
  const before = model([])
  const place = (id: string) => before.switchable.findIndex((rule) => rule.id === id)
  view._setGameRules(before)
  const switches = () => rulesUnder(view._game_rules).filter((row) => row instanceof Adw.ExpanderRow)
  const pressed = switches()[place(mine)] as Adw.ExpanderRow
  view._setGameRules(model([friend]))
  const friendRow = switches()[place(friend)] as Adw.ExpanderRow
  const afterFriend = {
    stays: switches()[place(mine)] === pressed,
    on: friendRow.get_enable_expansion(),
    said: flips.length,
  }
  pressed.set_enable_expansion(true)
  return { ...afterFriend, flips, open: pressed.get_expanded() }
}

/** The row about empty hearts with fighting off, on, and off again: whether it stands there, and whether it can be changed. */
export function heartsRow(): { there: boolean; usable: boolean }[] {
  Adw.init()
  const view = new GameView()
  return [false, true, false].map((enabled) => {
    view._setGameRules(buildGameRulesModel({ project: { gameSystems: { [FIGHTING]: { enabled } } } as never }))
    const row = rulesUnder(view._game_rules).find(
      (row) => row instanceof Adw.ComboRow && row.get_title() === 'When the hearts are empty',
    )
    return { there: row?.get_visible() ?? false, usable: row?.get_sensitive() ?? false }
  })
}

/**
 * The Checkup with a map and an entry that did not open around a switched-off
 * part: its rows before that part is turned on there, after, and once the map opens again.
 */
export function checkupAroundWhatDidNotOpen(): string[][] {
  Adw.init()
  const view = new GameView()
  const window = new Adw.Window({ content: view, defaultWidth: 1280, defaultHeight: 720 })
  window.present()
  view.openSection('checkup')
  const inner = view as unknown as { _callbacks: object; _setCheckup(rows: readonly CheckupRow[]): void }
  const problem = (id: string, fact: CheckupRow['fact']): CheckupRow => ({ id, fact, severity: 'problem', link: null })
  const map = problem('map-missing:cave', { kind: 'map-missing', name: 'Cave', file: 'cave.json' })
  const off = problem('off', { kind: 'system-off', systemId: 'x', label: 'swimming', firstUser: 'Sea', others: 0 })
  const entries = problem('entries-unread', { kind: 'entries-unread', names: ['Pip'], count: 1 })
  const parts = problem('parts', { kind: 'map-parts-unread', mapName: 'Wood', names: ['Pond', 'Bird'], count: 3 })
  const places = [{ column: 5, row: 3 }, { number: 4 }]
  const pieces = problem('pieces', { kind: 'pieces-unread', name: 'Trees', places })
  inner._callbacks = { setGameSystemEnabled: () => inner._setCheckup([map, pieces, parts, entries]) }
  inner._setCheckup([map, off, pieces, parts, entries])
  const rows = () => {
    const found: Adw.PreferencesRow[] = []
    for (let row = view._checkup_list.get_first_child(); row; row = row.get_next_sibling()) {
      if (row instanceof Adw.PreferencesRow) found.push(row)
    }
    return found
  }
  const read = () => rows().map((row) => `${row.title}${row instanceof Adw.ActionRow && row.activatable ? ' >' : ''}`)
  const seen = [read()]
  rows()
    .find((row) => row instanceof Adw.ButtonRow)
    ?.emit('activated')
  seen.push(read())
  inner._setCheckup([entries])
  seen.push(read())
  window.destroy()
  return seen
}

/**
 * A finding about two, opened: each row in it, where a tap on the second one
 * leads, and whether it is still open when the list was built again.
 */
export function checkupNamesAll() {
  Adw.init()
  const view = new GameView()
  const window = new Adw.Window({ content: view, defaultWidth: 1280, defaultHeight: 720 })
  window.present()
  view.openSection('checkup')
  const led: unknown[] = []
  const inner = view as unknown as {
    _setCheckup(rows: readonly CheckupRow[]): void
    _activateLink(link: CheckupLink): void
  }
  inner._activateLink = (link) => led.push(link.target)
  const places = ['Inn', 'Shop'].map(
    (ownerName) =>
      ({
        ownerKind: 'thing',
        ownerName,
        mapName: 'Town',
        link: { action: 'win.open-object', target: ownerName },
      }) as const,
  )
  const fact = { kind: 'unfinished', name: 'Inn', others: 1 } as const
  const found: CheckupRow[] = [{ id: 'unfinished', fact, severity: 'hint', link: places[0].link, places }]
  inner._setCheckup(found)
  const group = () => view._checkup_list.get_first_child() as Adw.ExpanderRow
  group().expanded = true
  const rows: Adw.ActionRow[] = []
  const walk = (widget: Gtk.Widget) => {
    if (widget instanceof Adw.ActionRow && widget.get_title() !== group().title) rows.push(widget)
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
  }
  walk(group())
  rows[1]?.emit('activated')
  inner._setCheckup(found)
  const seen = { rows: rows.map((row) => `${row.title} | ${row.subtitle}`), led, staysOpen: group().expanded }
  window.destroy()
  return seen
}

/** Turn on swimming from the Checkup: the titles there before, after, and on the next visit. */
export function checkupAcrossAFix(): string[][] {
  Adw.init()
  const view = new GameView()
  const window = new Adw.Window({ content: view, defaultWidth: 1280, defaultHeight: 720 })
  window.present()
  view.openSection('checkup')
  const inner = view as unknown as { _callbacks: object; _setCheckup(rows: readonly CheckupRow[]): void }
  const off = (systemId: string): CheckupRow => ({
    id: systemId,
    fact: { kind: 'system-off', systemId, label: systemId, firstUser: 'Sea', others: 0 },
    severity: 'hint',
    link: null,
  })
  inner._callbacks = { setGameSystemEnabled: () => inner._setCheckup([off('sound')]) }
  inner._setCheckup([off('swimming'), off('sound')])
  const buttons = () => {
    const found: Adw.ButtonRow[] = []
    for (let row = view._checkup_list.get_first_child(); row; row = row.get_next_sibling()) {
      if (row instanceof Adw.ButtonRow) found.push(row)
    }
    return found
  }
  const read = () => buttons().map((row) => `${row.title}${row.get_sensitive() ? '' : ' (done)'}`)
  const seen = [read()]
  buttons()[0].emit('activated')
  seen.push(read())
  view.openSection('rules')
  view.openSection('checkup')
  seen.push(read())
  window.destroy()
  return seen
}

/**
 * Visit routine `a` from an action, `b` from there, then `a` again; close that one too.
 * What is open after each step, and how often the way back was taken from which.
 */
export function visitRoutines() {
  Adw.init()
  const view = new GameView()
  const window = new Adw.Window({ content: view, defaultWidth: 1280, defaultHeight: 720 })
  window.present()
  const routine = (id: string) => ({ id, name: id, note: '', actions: [], usages: [] })
  const inner = view as unknown as {
    _shownModel: object
    _callbacks: object
    _routinePages: { routineId: string; close(): void }[]
  }
  const settle = () => {
    for (let i = 0; i < 200 && GLib.MainContext.default().iteration(false); i++);
  }
  inner._shownModel = { routines: ['a', 'b'].map(routine) }
  inner._callbacks = { refOptions: () => ({ routines: [] }) }
  const section = view.section
  const back: string[] = []
  const open: string[] = []
  const visit = (id: string) => {
    view.visitRoutine(id, window, { mayLeave: true, back: () => back.push(id) })
    settle()
    open.push(inner._routinePages.map((page) => page.routineId).join(''))
  }
  for (const id of ['a', 'b', 'a']) visit(id)
  inner._routinePages[0].close()
  settle()
  open.push(inner._routinePages.map((page) => page.routineId).join(''))
  const stays = view.section === section
  window.destroy()
  return { open, back, stays }
}

/** An unused item gets its picture after the page is there, while the keyboard is on its row. */
export function pictureOfUnusedItem() {
  Adw.init()
  const view = new GameView()
  const window = new Adw.Window({ content: view, defaultWidth: 1280, defaultHeight: 720 })
  window.present()
  view.openSection('checkup')
  const inner = view as unknown as { _setCheckup(rows: readonly CheckupRow[]): void }
  const named = (id: string, name: string): LeftToDo => ({
    kind: 'item',
    id,
    name,
    link: { action: 'win.edit-item', target: id },
  })
  const left = [named('key', 'Key'), named('lamp', 'Lamp')]
  const fact = { kind: 'left-to-do', what: 'item', count: 2 } as const
  inner._setCheckup([{ id: 'left:item', severity: 'note', link: null, left, fact }])
  const group = view._left_list.get_first_child() as Adw.ExpanderRow
  group.set_expanded(true)
  const button = meantSoButton(view._left_list, left[0])
  button?.grab_focus()
  const pictures = () =>
    left.map((one) => {
      const row = meantSoButton(view._left_list, one)?.get_ancestor(Adw.ActionRow.$gtype)
      const picture = row && imageIn(row as Gtk.Widget)
      return picture?.iconName ?? (picture?.paintable ? 'its own' : 'none')
    })
  const seen = [pictures()]
  view.setItemIcons(new Map([['key', Gdk.Paintable.new_empty(16, 16)]]))
  seen.push(pictures())
  const staysThere = window.get_focus() === button
  window.destroy()
  return { seen, staysThere }
}

/** The first picture in `widget`. */
function imageIn(widget: Gtk.Widget): Gtk.Image | null {
  if (widget instanceof Gtk.Image) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const found = imageIn(child)
    if (found) return found
  }
  return null
}

/** Put the first of two unused items away and bring it back: what "Not finished yet" shows, and who has the keyboard. */
export function putAwayAndBack() {
  Adw.init()
  const view = new GameView()
  const window = new Adw.Window({ content: view, defaultWidth: 1280, defaultHeight: 720 })
  window.present()
  view.openSection('checkup')
  const inner = view as unknown as { _callbacks: object; _setCheckup(rows: readonly CheckupRow[]): void }
  const item = (id: string, name: string): LeftToDo => ({
    kind: 'item',
    id,
    name,
    link: { action: 'win.edit-item', target: id },
  })
  const [key, lamp] = [item('key', 'Key'), item('lamp', 'Lamp')]
  const away = new Set<string>()
  const rowOf = (what: 'item' | 'meant-so', left: LeftToDo[]): CheckupRow[] =>
    left.length === 0
      ? []
      : [
          {
            id: `left:${what}`,
            severity: 'note',
            link: null,
            left,
            fact: { kind: 'left-to-do', what, count: left.length },
          },
        ]
  const show = () => {
    const isAway = (left: LeftToDo) => away.has(meantSoKey(left))
    const all = [key, lamp]
    inner._setCheckup([
      ...rowOf(
        'item',
        all.filter((left) => !isAway(left)),
      ),
      ...rowOf('meant-so', all.filter(isAway)),
    ])
  }
  inner._callbacks = {
    setMeantSo: (left: LeftToDo, isMeant: boolean) => {
      if (isMeant) away.add(meantSoKey(left))
      else away.delete(meantSoKey(left))
      show()
    },
  }
  const groups = () => {
    const found: string[] = []
    for (let row = view._left_list.get_first_child(); row; row = row.get_next_sibling()) {
      if (row instanceof Adw.ExpanderRow) found.push(`${row.title}${row.expanded ? ' (open)' : ''}`)
    }
    return found
  }
  const press = (left: LeftToDo) => {
    // What is in a row is there once somebody opens it.
    for (let row = view._left_list.get_first_child(); row; row = row.get_next_sibling()) {
      if (row instanceof Adw.ExpanderRow) row.set_expanded(true)
    }
    ;(meantSoButton(view._left_list, left) as Gtk.Button | null)?.emit('clicked')
  }
  inner._setCheckup([{ id: 'no-end', severity: 'note', link: null, fact: { kind: 'no-end-yet' } }])
  const titles = [view._left_group.title]
  show()
  titles.push(view._left_group.title)
  const seen = [groups()]
  press(key)
  const focus = window.get_focus()?.get_name()
  seen.push(groups())
  press(key)
  seen.push(groups())
  const faults = view._checkup_list.get_first_child() !== null
  inner._setCheckup([])
  const isGone = !view._left_group.visible
  window.destroy()
  return { seen, titles, focus, faults, isGone }
}
