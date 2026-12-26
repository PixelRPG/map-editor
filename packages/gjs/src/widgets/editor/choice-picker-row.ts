import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import { quietTip } from '../../utils/quiet-tip.ts'
import { sayGone } from './keep-focus.ts'
import { addSearch, type SearchableGroup, type SearchableRow, TARGET_PX } from './searchable-choices.ts'

export { TARGET_PX }

/**
 * The shell of "pick one of the project's named things": a row showing the
 * chosen name with a "⋯" menu that clears it, and a dialog listing the
 * choices. The sound, the routine and the mood picker are built on it.
 */

const DIALOG_WIDTH = 420
const DIALOG_HEIGHT = 520

/** One entry of the list. */
export interface PickerChoice {
  readonly value: string
  readonly label: string
  /** A second line that tells the entry apart. */
  readonly detail?: string
  /** Why it cannot be picked here; the row is dimmed and says so. */
  readonly blocked?: string
  /** The heading it is under; entries of one heading follow each other. Absent = the first ones, without one. */
  readonly heading?: string
}

/** A way to something that is not in the list yet: make it and hand its id to `picked`. */
export interface ChoiceMaker {
  readonly title: string
  /** Absent = a plus. */
  readonly icon?: string
  run(anchor: Gtk.Widget, picked: (value: string) => void): void
}

/** The dialog that lists the choices, whatever opens it. */
export interface ChoiceListOptions {
  readonly title: string
  /** What the dialog is called where its title alone does not say what for. Read every time it opens. */
  heading?(): string
  /** Read every time the dialog opens. */
  choices(): readonly PickerChoice[]
  /** What the dialog says while there is nothing to list. */
  readonly emptyText: string
  /** The last rows of the dialog. */
  readonly add?: ChoiceMaker | readonly ChoiceMaker[]
  /** They are the first rows: for a list so long that nobody gets to its end. */
  readonly addFirst?: boolean
  /** A picture in front of one entry of the list. */
  choicePicture?(value: string): Gtk.Widget
  /** A button for one entry of the list. */
  choiceSuffix?(value: string): Gtk.Widget | null
  /** "Clear" was chosen or the dialog closed: stop whatever a preview started. */
  onStop?(): void
  /**
   * Which value this is, for a row that is drawn again when somebody else
   * changes it: the open list then goes on with the new row. Where no new row
   * comes the value is gone, and the list closes with a word about it.
   */
  readonly place?: string
}

export interface PickerRowOptions extends ChoiceListOptions {
  readonly current: string
  /** The row's line for `value`: a name, or words for none and missing. */
  describe(value: string): string
  /** Buttons of the row, left of the "⋯". */
  readonly suffixes?: readonly Gtk.Widget[]
  /** `false` = no "⋯" menu, for a list that holds "none" as an entry of its own. */
  readonly clearable?: boolean
  /** The value changed or was drawn again. */
  onRefresh?(value: string): void
  onPick(value: string): void
}

/** The one open list: its tick, and what a tap on it is told to. */
export interface OpenChoices {
  readonly place: string | undefined
  mark(value: string): void
  pick: (value: string) => void
  /** What it was opened for is gone. */
  gone(): void
}

let openChoices: OpenChoices | null = null

/** The row plus the call that moves it to another value without telling `onPick`. */
export interface PickerRow {
  readonly row: Adw.ActionRow
  select(value: string): void
}

export function choicePickerRow(options: PickerRowOptions): PickerRow {
  const row = new Adw.ActionRow({
    title: options.title,
    activatable: true,
    titleLines: 0,
    subtitleLines: 0,
    useMarkup: false,
  })
  let value = options.current
  let choices: OpenChoices | null = null

  const menu = new Gtk.MenuButton({
    iconName: 'view-more-symbolic',
    valign: Gtk.Align.CENTER,
    cssClasses: ['flat', 'circular'],
    widthRequest: TARGET_PX,
    heightRequest: TARGET_PX,
    tooltipText: _('More'),
  })
  quietTip(menu)
  const popover = new Gtk.Popover()
  const clear = new Gtk.Button({ label: _('Remove'), cssClasses: ['flat'], heightRequest: TARGET_PX })
  popover.set_child(clear)
  menu.set_popover(popover)

  // A menu with nothing to take away would look like the way to choose something.
  const arrow = new Gtk.Image({ iconName: 'go-next-symbolic' })
  const refresh = () => {
    row.set_subtitle(options.describe(value))
    const canClear = options.clearable !== false && value !== ''
    menu.set_visible(canClear)
    arrow.set_visible(!canClear)
    options.onRefresh?.(value)
  }
  const pick = (next: string) => {
    value = next
    refresh()
    options.onPick(next)
  }
  signalsOf(row).connect(clear, 'clicked', () => {
    popover.popdown()
    options.onStop?.()
    pick('')
  })
  signalsOf(row).connect(row, 'activated', () => {
    choices = presentChoices(row, options, value, pick)
  })
  if (options.place && openChoices?.place === options.place) {
    choices = openChoices
    choices.pick = pick
    choices.mark(value)
  }
  if (options.place) {
    signalsOf(row).onEnd(() => {
      const open = choices
      if (!open || open !== openChoices) return
      // The new row is made right after the old one went.
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        if (open === openChoices && open.pick === pick) open.gone()
        return GLib.SOURCE_REMOVE
      })
    })
  }

  for (const suffix of options.suffixes ?? []) row.add_suffix(suffix)
  row.add_suffix(menu)
  row.add_suffix(arrow)
  refresh()

  return {
    row,
    select(next) {
      value = next
      refresh()
      choices?.mark(next)
    },
  }
}

export function presentChoices(
  parent: Gtk.Widget,
  options: ChoiceListOptions,
  selected: string,
  onChoose: (value: string) => void,
): OpenChoices {
  const dialog = new Adw.Dialog({
    title: options.heading?.() ?? options.title,
    contentWidth: DIALOG_WIDTH,
    contentHeight: DIALOG_HEIGHT,
  })
  const page = new Adw.PreferencesPage()
  const choices = options.choices()
  const groups: (SearchableGroup & { rows: SearchableRow[] })[] = []
  const startGroup = (heading: string) => {
    const widget = new Adw.PreferencesGroup({ title: heading })
    page.add(widget)
    groups.push({ widget, rows: [], stays: groups.length === 0 && options.add !== undefined })
  }
  const makers = [options.add ?? []].flat()
  const isAddFirst = options.addFirst === true && makers.length > 0
  if (isAddFirst) startGroup('')
  startGroup(choices[0]?.heading ?? '')
  if (choices.length === 0) groups[groups.length - 1].widget.set_description(options.emptyText)

  const around = parent.get_ancestor(Adw.PreferencesGroup.$gtype)
  let isChosen = false
  const choose = (value: string) => {
    isChosen = true
    dialog.close()
    open.pick(value)
  }
  const ticks = new Map<string, Gtk.Widget>()
  for (const choice of choices) {
    if ((choice.heading ?? '') !== groups[groups.length - 1].widget.get_title()) startGroup(choice.heading ?? '')
    const group = groups[groups.length - 1]
    const row = new Adw.ActionRow({
      title: choice.label,
      subtitle: choice.blocked ?? choice.detail ?? '',
      activatable: !choice.blocked,
      sensitive: !choice.blocked,
      useMarkup: false,
      titleLines: 0,
      subtitleLines: 0,
    })
    if (options.choicePicture) row.add_prefix(options.choicePicture(choice.value))
    const suffix = options.choiceSuffix?.(choice.value)
    if (suffix) row.add_suffix(suffix)
    const tick = new Gtk.Image({ iconName: 'object-select-symbolic', valign: Gtk.Align.CENTER })
    row.add_suffix(tick)
    ticks.set(choice.value, tick)
    signalsOf(row).connect(row, 'activated', () => choose(choice.value))
    group.widget.add(row)
    group.rows.push({ row, text: `${choice.label}\n${choice.detail ?? ''}` })
  }

  for (const add of makers) {
    const row = new Adw.ActionRow({ title: add.title, activatable: true })
    row.add_prefix(new Gtk.Image({ iconName: add.icon ?? 'list-add-symbolic' }))
    signalsOf(row).connect(row, 'activated', () => add.run(row, choose))
    groups[0].widget.add(row)
  }

  const view = new Adw.ToolbarView()
  view.add_top_bar(new Adw.HeaderBar())
  addSearch(dialog, view, page, groups, parent)
  view.set_content(page)
  dialog.set_child(view)
  const open: OpenChoices = {
    place: options.place,
    mark: (value) => {
      for (const [entry, tick] of ticks) tick.set_visible(entry === value)
    },
    pick: onChoose,
    gone() {
      if (isChosen) return
      // “New…” may still be open above the list, and answer later.
      open.pick = () => {}
      // Gone with everything around it: that has a word of its own.
      if (around?.get_mapped()) sayGone(dialog, '')
      dialog.force_close()
    },
  }
  open.mark(selected)
  openChoices = open
  dialog.connect('closed', () => {
    if (openChoices === open) openChoices = null
    options.onStop?.()
  })
  discardWhenClosed(dialog).present(parent)
  return open
}
