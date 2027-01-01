import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { isLocalizedText, type LocalizedText } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { discard, signalsOf } from '../../utils/discard.ts'
import { wholeTitle } from '../../utils/whole-title.ts'
import { ACTION_ICONS } from './event-action-model.ts'
import { putKeyboard, rememberFocus } from './keep-focus.ts'
import { localizedEntryRow, ROWS_OF_A_LINE } from './language-text-row.ts'
import { attachReorder, type DragState, rowMenu } from './list-row-edits.ts'
import type { TextLanguageState } from './text-language.model.ts'
import { addLine, moveLine, removeLine, replaceLine } from './text-list.model.ts'

/** The first line a thing says, or the button for one, by which a link finds it. */
export const FIRST_LINE_NAME = 'first-line'

export interface TextListHost {
  /** In which language the lines are written. */
  readonly language: TextLanguageState
  /** Whether a question, and other words at another time, are offered below the lines. */
  offersQuestion(): boolean
  askQuestion(): void
  sayOtherWords(): void
  /** The person changed a line, or which there are. */
  edited(): void
}

/**
 * An ordered list of authored texts: one entry row per line, "Add a
 * line" at the end. A line is reordered by dragging its handle or from
 * its "⋯" menu (Move up / Move down), so the keyboard and a phone reach
 * it without a drag. Structural edits rebuild the rows; typing does not.
 */
export class TextList {
  readonly heading: Gtk.Label
  readonly list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list'] })
  private _lines: LocalizedText[] = []
  private _rows: Adw.EntryRow[] = []
  private _menus: Gtk.MenuButton[] = []
  private _disposers: Array<() => void> = []
  private readonly _drag: DragState = { drag: null }
  private readonly _addRow = new Adw.ButtonRow({ title: _('Add a line'), startIconName: 'list-add-symbolic' })
  private readonly _askRow = new Adw.ButtonRow({
    title: _('Ask a question'),
    startIconName: 'dialog-question-symbolic',
  })
  private readonly _otherRow: Adw.ButtonRow

  constructor(
    label: string,
    private readonly _host: TextListHost,
  ) {
    this.heading = new Gtk.Label({ label, xalign: 0, cssClasses: ['heading'], marginTop: 18, marginBottom: 6 })
    // Translators: a button below what a person says; it asks when, and for the other words.
    this._otherRow = new Adw.ButtonRow({ title: _('Say something else when…'), startIconName: ACTION_ICONS.if })
    wholeTitle(this._otherRow)
    const signals = signalsOf(this.list)
    signals.connect(this._askRow, 'activated', () => _host.askQuestion())
    signals.connect(this._otherRow, 'activated', () => _host.sayOtherWords())
    signals.connect(this._addRow, 'activated', () => this._add())
    this._render()
  }

  get lines(): LocalizedText[] {
    return this._lines.slice()
  }

  /** The stored lines are these now, edited here or elsewhere. */
  show(stored: unknown): void {
    const next = Array.isArray(stored) ? stored.filter(isLocalizedText) : []
    if (JSON.stringify(next) === JSON.stringify(this._lines)) return
    // By its words, so a line keeps the cursor when one above it comes or goes.
    const isByPlace = next.length === this._lines.length
    const keyOf = (row: Gtk.Widget) => {
      const at = this._rows.indexOf(row as Adw.EntryRow)
      if (at < 0) return undefined
      return isByPlace ? String(at) : JSON.stringify(this._lines[at])
    }
    const restoreFocus = rememberFocus(this.list, () => this._rows, keyOf)
    this._lines = next
    this._render()
    restoreFocus()
  }

  private _add(): void {
    this._lines = addLine(this._lines)
    this._render()
    this._rows.at(-1)?.grab_focus()
    this._host.edited()
  }

  /** The lines are other ones; the keyboard is on the menu at `at` then, and not in the words of a line. */
  private _change(next: LocalizedText[], at: number): void {
    this._lines = next
    this._render()
    this._host.edited()
    putKeyboard(this.list, () => this._menus[Math.min(at, this._menus.length - 1)] ?? this._addRow)
  }

  private _render(): void {
    const { list } = this
    for (const dispose of this._disposers) dispose()
    this._disposers = []
    for (const row of this._rows) discard(list, row)
    // The buttons below the lines stay the same ones.
    list.remove_all()
    this._menus = []
    this._rows = this._lines.map((_line, index) => this._buildLine(index))
    this._addRow.name = this._rows.length === 0 ? FIRST_LINE_NAME : ''
    if (this._rows.length > 0) this._rows[0].name = FIRST_LINE_NAME
    for (const row of this._rows) list.append(row)
    list.append(this._addRow)
    if (!this._host.offersQuestion()) return
    list.append(this._askRow)
    if (this._lines.length > 0) list.append(this._otherRow)
  }

  private _buildLine(index: number): Adw.EntryRow {
    const { row, dispose } = localizedEntryRow({
      title: _('Line %d').replace('%d', String(index + 1)),
      state: this._host.language,
      mostRows: ROWS_OF_A_LINE,
      get: () => this._lines[index],
      set: (next) => {
        this._lines = replaceLine(this._lines, index, next)
        this._host.edited()
      },
    })
    this._disposers.push(dispose)
    attachReorder(row, this._drag, this, index, (from, to) => this._move(from, to))
    const menu = rowMenu({
      index,
      length: this._lines.length,
      removeLabel: _('Remove'),
      move: (to) => this._move(index, to),
      remove: () => this._change(removeLine(this._lines, index), index),
    })
    this._menus[index] = menu
    row.add_suffix(menu)
    return row
  }

  private _move(from: number, to: number): void {
    this._change(moveLine(this._lines, from, to), to)
  }
}
