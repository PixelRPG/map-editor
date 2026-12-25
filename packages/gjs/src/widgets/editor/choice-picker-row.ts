import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

/**
 * The shell of "pick one of the project's named things": a row showing the
 * chosen name with a "⋯" menu that clears it, and a dialog listing the
 * choices. The sound, the routine and the mood picker are built on it.
 */

const DIALOG_WIDTH = 420
const DIALOG_HEIGHT = 520
/** A longer list gets a search field: scrolling past this many is slower than typing. */
const SEARCHABLE_FROM = 12
/** A touch target: every button of the row and the dialog is at least this big. */
export const TARGET_PX = 48

/** One entry of the list. */
export interface PickerChoice {
  readonly value: string
  readonly label: string
  /** A second line that tells the entry apart. */
  readonly detail?: string
  /** Why it cannot be picked here; the row is dimmed and says so. */
  readonly blocked?: string
}

/** The dialog that lists the choices, whatever opens it. */
export interface ChoiceListOptions {
  readonly title: string
  /** Read every time the dialog opens. */
  choices(): readonly PickerChoice[]
  /** What the dialog says while there is nothing to list. */
  readonly emptyText: string
  /** The last row of the dialog: make a new one and hand its id to `picked`. */
  readonly add?: { readonly title: string; run(anchor: Gtk.Widget, picked: (value: string) => void): void }
  /** A picture in front of one entry of the list. */
  choicePicture?(value: string): Gtk.Widget
  /** A button for one entry of the list. */
  choiceSuffix?(value: string): Gtk.Widget | null
  /** "Clear" was chosen or the dialog closed: stop whatever a preview started. */
  onStop?(): void
  /**
   * Which value this is, for a row that is drawn again when somebody else
   * changes it: the open list then goes on with the new row.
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
  const popover = new Gtk.Popover()
  const clear = new Gtk.Button({ label: _('Clear'), cssClasses: ['flat'], heightRequest: TARGET_PX })
  popover.set_child(clear)
  menu.set_popover(popover)

  const refresh = () => {
    row.set_subtitle(options.describe(value))
    clear.set_sensitive(value !== '')
    options.onRefresh?.(value)
  }
  const pick = (next: string) => {
    value = next
    refresh()
    options.onPick(next)
  }
  clear.connect('clicked', () => {
    popover.popdown()
    options.onStop?.()
    pick('')
  })
  row.connect('activated', () => {
    choices = presentChoices(row, options, value, pick)
  })
  if (options.place && openChoices?.place === options.place) {
    choices = openChoices
    choices.pick = pick
    choices.mark(value)
  }

  for (const suffix of options.suffixes ?? []) row.add_suffix(suffix)
  row.add_suffix(options.clearable === false ? new Gtk.Image({ iconName: 'go-next-symbolic' }) : menu)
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
  const dialog = new Adw.Dialog({ title: options.title, contentWidth: DIALOG_WIDTH, contentHeight: DIALOG_HEIGHT })
  const group = new Adw.PreferencesGroup()
  const choices = options.choices()
  if (choices.length === 0) group.set_description(options.emptyText)

  const choose = (value: string) => {
    dialog.close()
    open.pick(value)
  }
  const ticks = new Map<string, Gtk.Widget>()
  const rows: { row: Gtk.Widget; text: string }[] = []
  for (const choice of choices) {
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
    row.connect('activated', () => choose(choice.value))
    group.add(row)
    rows.push({ row, text: `${choice.label}\n${choice.detail ?? ''}`.toLocaleLowerCase() })
  }

  const add = options.add
  if (add) {
    const row = new Adw.ActionRow({ title: add.title, activatable: true })
    row.add_prefix(new Gtk.Image({ iconName: 'list-add-symbolic' }))
    row.connect('activated', () => add.run(row, choose))
    group.add(row)
  }

  const page = new Adw.PreferencesPage()
  page.add(group)
  const view = new Adw.ToolbarView()
  view.add_top_bar(new Adw.HeaderBar())
  if (rows.length >= SEARCHABLE_FROM) {
    view.add_top_bar(searchBar(group, rows))
    // Start on the list: the dialog would focus the field, which raises a phone's keyboard.
    dialog.set_focus(rows[0].row)
  }
  view.set_content(page)
  dialog.set_child(view)
  const open: OpenChoices = {
    place: options.place,
    mark: (value) => {
      for (const [entry, tick] of ticks) tick.set_visible(entry === value)
    },
    pick: onChoose,
  }
  open.mark(selected)
  openChoices = open
  dialog.connect('closed', () => {
    if (openChoices === open) openChoices = null
    options.onStop?.()
  })
  dialog.present(parent)
  return open
}

/** Shows the rows whose text holds what is typed. Not focused by itself: that would raise a phone's keyboard. */
function searchBar(group: Adw.PreferencesGroup, rows: readonly { row: Gtk.Widget; text: string }[]): Gtk.Widget {
  const entry = new Gtk.SearchEntry({ placeholderText: _('Search'), heightRequest: TARGET_PX, hexpand: true })
  entry.connect('search-changed', () => {
    const typed = entry.get_text().trim().toLocaleLowerCase()
    for (const { row, text } of rows) row.set_visible(text.includes(typed))
    group.set_description(rows.some(({ row }) => row.get_visible()) ? '' : _('Nothing found'))
  })
  return new Adw.Clamp({ child: entry, marginStart: 12, marginEnd: 12, marginBottom: 6 })
}
