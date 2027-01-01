import type Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import { signalsOf } from '../../utils/discard.ts'
import { quietTip } from '../../utils/quiet-tip.ts'
import { TARGET_PX } from './choice-picker-row.ts'

/**
 * How a row of an ordered list is moved, copied and removed: the "⋯" menu,
 * which works by tap and keyboard, and dragging its handle as the pointer
 * shortcut for the same move.
 */

export interface RowMenuOptions {
  readonly index: number
  /** How many rows the list has. */
  readonly length: number
  readonly removeLabel: string
  readonly canRemove?: boolean
  move(to: number): void
  remove(): void
  /** Offers "Duplicate" where set. */
  duplicate?(): void
  /** Where else the row can go: into another list beside it, or out of its own. Asked when the menu opens. */
  places?(): readonly RowPlaces[]
}

/** Other lists a row can be put into, under one heading. */
export interface RowPlaces {
  readonly title?: string
  readonly choices: readonly { readonly label: string; readonly enabled?: boolean; choose(): void }[]
}

/** An underscore in somebody's own words is no key of the menu. */
const escapeMnemonic = (label: string): string => label.replaceAll('_', '__')

export function rowMenu(options: RowMenuOptions): Gtk.MenuButton {
  const button = new Gtk.MenuButton({
    iconName: 'view-more-symbolic',
    tooltipText: _('More actions'),
    cssClasses: ['flat'],
    valign: Gtk.Align.CENTER,
    widthRequest: TARGET_PX,
    heightRequest: TARGET_PX,
  })
  quietTip(button)
  // A menu costs as much as the rest of the head of a card, and most are never opened.
  let isFilled = false
  button.set_create_popup_func(() => {
    if (!isFilled) fillMenu(button, options)
    isFilled = true
  })
  // GTK holds the function, and it reaches the list the row is in.
  signalsOf(button).onEnd(() => button.set_create_popup_func(null))
  return button
}

function fillMenu(button: Gtk.MenuButton, options: RowMenuOptions): void {
  const { index, length } = options
  const group = new Gio.SimpleActionGroup()
  const add = (name: string, enabled: boolean, run: () => void) => {
    const action = new Gio.SimpleAction({ name, enabled })
    signalsOf(button).connect(action, 'activate', run)
    group.add_action(action)
  }
  add('move-up', index > 0, () => options.move(index - 1))
  add('move-down', index < length - 1, () => options.move(index + 1))
  add('duplicate', options.duplicate !== undefined, () => options.duplicate?.())
  add('remove', options.canRemove ?? true, () => options.remove())

  const menu = Gio.Menu.new()
  const move = Gio.Menu.new()
  move.append(_('Move up'), 'row.move-up')
  move.append(_('Move down'), 'row.move-down')
  menu.append_section(null, move)
  options.places?.().forEach(({ title, choices }, i) => {
    const section = Gio.Menu.new()
    choices.forEach(({ label, enabled = true, choose }, j) => {
      add(`place-${i}-${j}`, enabled, choose)
      section.append(escapeMnemonic(label), `row.place-${i}-${j}`)
    })
    menu.append_section(title ?? null, section)
  })
  const change = Gio.Menu.new()
  if (options.duplicate) change.append(_('Copy'), 'row.duplicate')
  change.append(options.removeLabel, 'row.remove')
  menu.append_section(null, change)

  button.insert_action_group('row', group)
  button.set_menu_model(menu)
}

/** The row being dragged; one per widget that owns rows. */
export interface DragState {
  drag: { list: unknown; from: number } | null
}

/** The edge of a row at which the dragged one will land: below this one on its way down, above it on its way up. */
const LANDS_ABOVE = 'row-lands-above'
const LANDS_BELOW = 'row-lands-below'

/** A drag handle prefix plus a drop target on `row`: a drop moves the dragged row here, within its own list. */
export function attachReorder(
  row: Adw.ExpanderRow | Adw.EntryRow,
  state: DragState,
  list: unknown,
  index: number,
  move: (from: number, to: number) => void,
): void {
  const signals = signalsOf(row)
  const handle = new Gtk.Image({ iconName: 'list-drag-handle-symbolic', cssClasses: ['dim-label'] })
  const source = new Gtk.DragSource({ actions: Gdk.DragAction.MOVE })
  signals.connect(source, 'prepare', () => {
    state.drag = { list, from: index }
    const value = new GObject.Value()
    value.init(GObject.TYPE_INT)
    value.set_int(index)
    return Gdk.ContentProvider.new_for_value(value)
  })
  signals.connect(source, 'drag-end', () => {
    state.drag = null
  })
  handle.add_controller(source)
  row.add_prefix(handle)

  /** From where the row comes that may be let go here: another one of this list. */
  const comesFrom = (): number | null => {
    const { drag } = state
    return drag && drag.list === list && drag.from !== index ? drag.from : null
  }
  const unmark = () => {
    row.remove_css_class(LANDS_ABOVE)
    row.remove_css_class(LANDS_BELOW)
  }
  const drop = new Gtk.DropTarget({ actions: Gdk.DragAction.MOVE })
  drop.set_gtypes([GObject.TYPE_INT])
  signals.connect(drop, 'enter', () => {
    const from = comesFrom()
    if (from === null) return 0
    row.add_css_class(from < index ? LANDS_BELOW : LANDS_ABOVE)
    return Gdk.DragAction.MOVE
  })
  signals.connect(drop, 'leave', unmark)
  signals.connect(drop, 'drop', () => {
    unmark()
    const from = comesFrom()
    if (from === null) return false
    state.drag = null
    move(from, index)
    return true
  })
  row.add_controller(drop)
}
