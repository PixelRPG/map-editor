import type Gtk from '@girs/gtk-4.0'
import { discard } from '@pixelrpg/gjs'

/** One row of a {@link KeptRows}: made once, then only told what it shows. */
export interface KeptRow<T> {
  readonly widget: Gtk.ListBoxRow
  show(value: T): void
}

/**
 * The rows of a list, kept by id. A list that is made anew on every change
 * swallows a press that began on the old row, and a friend's change can come at
 * any moment. Here the row under the finger stays, and so do the focus, an open
 * row and the place the page is scrolled to.
 *
 * The rows come first in the list; what stands below them, like "Add someone", stays.
 */
export class KeptRows<T> {
  private readonly _rows = new Map<string, KeptRow<T>>()

  constructor(
    private readonly _listOf: () => Gtk.ListBox,
    private readonly _idOf: (value: T) => string,
    private readonly _make: (value: T) => KeptRow<T>,
  ) {}

  private get _list(): Gtk.ListBox {
    return this._listOf()
  }

  /** The row of `id`, to put the focus on. */
  widget(id: string): Gtk.ListBoxRow | null {
    return this._rows.get(id)?.widget ?? null
  }

  show(values: readonly T[]): void {
    const focus = this._list.get_root()?.get_focus() ?? null
    const place = this._placeOf(focus)
    this._drop(new Set(values.map(this._idOf)))
    for (const [i, value] of values.entries()) this._put(value, i, values)
    if (focus && place >= 0) this._giveBack(focus, place, values.length)
  }

  private _drop(wanted: ReadonlySet<string>): void {
    for (const [id, { widget }] of this._rows) {
      if (wanted.has(id)) continue
      discard(this._list, widget)
      this._rows.delete(id)
    }
  }

  private _put(value: T, i: number, values: readonly T[]): void {
    const id = this._idOf(value)
    let row = this._rows.get(id)
    if (row) row.show(value)
    else {
      row = this._make(value)
      this._rows.set(id, row)
    }
    const there = this._list.get_row_at_index(i)
    if (there === row.widget) return
    // One row that moved down: take that one out, and all the others stay where they are.
    if (there && this._list.get_row_at_index(i + 1) === row.widget && this._comesLater(there, i, values)) {
      this._list.remove(there)
      return
    }
    if (row.widget.get_parent()) this._list.remove(row.widget)
    this._list.insert(row.widget, i)
  }

  private _comesLater(widget: Gtk.ListBoxRow, i: number, values: readonly T[]): boolean {
    return values.slice(i + 1).some((value) => this.widget(this._idOf(value)) === widget)
  }

  private _placeOf(focus: Gtk.Widget | null): number {
    if (!focus) return -1
    for (const { widget } of this._rows.values()) {
      if (focus === widget || focus.is_ancestor(widget)) return widget.get_index()
    }
    return -1
  }

  /**
   * A row that was taken out has lost the focus, or loses it with the next frame:
   * until then GTK still names it. So never trust the name, ask for the focus again.
   */
  private _giveBack(focus: Gtk.Widget, place: number, count: number): void {
    if (focus.get_root()) focus.grab_focus()
    else if (count > 0) this._list.get_row_at_index(Math.min(place, count - 1))?.grab_focus()
  }
}
