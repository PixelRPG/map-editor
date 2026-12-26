import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { SEARCHABLE_FROM, searchField, searchRows, signalsOf } from '@pixelrpg/gjs'

/** One thing of the gallery, by its row. */
export interface ThingLine {
  readonly id: string
  readonly name: string
  readonly row: Adw.ActionRow
}

/** Things under one heading, which goes when none of them is left. */
export interface ThingLines {
  readonly widget: Gtk.Widget
  readonly lines: readonly ThingLine[]
}

/** The search above the Library's things: there from as many of them on as in every other list. */
export class ThingsSearch {
  readonly entry: Gtk.SearchEntry = searchField(() => this._hits[0]?.grab_focus())
  private _groups: readonly ThingLines[] = []
  private _find: (typed: string) => Adw.ActionRow[] = () => []
  /** The rows that fit, the best first. */
  private _hits: readonly Adw.ActionRow[] = []

  /** `open` a thing; `showNothing` says whether the word finds none. */
  constructor(
    open: (id: string) => void,
    private readonly _showNothing: (isNothing: boolean) => void,
  ) {
    const signals = signalsOf(this.entry)
    signals.connect(this.entry, 'search-changed', () => this._filter())
    signals.connect(this.entry, 'activate', () => {
      const first = this._lines.find(({ row }) => row === this._hits[0])
      if (first && this._typed) open(first.id)
    })
  }

  /** The gallery was built anew. A word somebody typed goes on finding. */
  setGroups(groups: readonly ThingLines[]): void {
    this._groups = groups
    this._find = searchRows(this._lines.map(({ row, name }) => ({ row, text: name })))
    const isLong = this._lines.length >= SEARCHABLE_FROM
    if (!isLong) this.entry.set_text('')
    this.entry.set_visible(isLong)
    this._filter()
  }

  /** `id` is to be seen, whatever was looked for. */
  reveal(id: string): void {
    if (this._lines.some((line) => line.id === id && this._hits.includes(line.row))) return
    this.entry.set_text('')
    this._filter()
  }

  private get _typed(): string {
    return this.entry.get_text().trim()
  }

  private get _lines(): ThingLine[] {
    return this._groups.flatMap(({ lines }) => lines)
  }

  private _filter(): void {
    const typed = this._typed
    this._hits = this._find(typed)
    const rankOf = ({ lines }: ThingLines) => {
      const own = new Set(lines.map(({ row }) => row))
      return this._hits.findIndex((hit) => own.has(hit))
    }
    for (const group of this._groups) group.widget.set_visible(rankOf(group) >= 0)
    // A heading goes with its best one, as in every other search.
    const order = typed ? this._groups.toSorted((a, b) => rankOf(a) - rankOf(b)) : this._groups
    let above: Gtk.Widget | null = null
    for (const { widget } of order) {
      const box = widget.get_parent()
      if (box instanceof Gtk.Box) box.reorder_child_after(widget, above)
      above = widget
    }
    this._showNothing(this._lines.length > 0 && this._hits.length === 0)
  }
}
