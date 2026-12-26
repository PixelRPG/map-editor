import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { hasWord, SEARCHABLE_FROM, searchField, signalsOf } from '@pixelrpg/gjs'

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
  readonly entry: Gtk.SearchEntry = searchField(() => this._hits()[0]?.row.grab_focus())
  private _groups: readonly ThingLines[] = []

  /** `open` a thing; `showNothing` says whether the word finds none. */
  constructor(
    open: (id: string) => void,
    private readonly _showNothing: (isNothing: boolean) => void,
  ) {
    const signals = signalsOf(this.entry)
    signals.connect(this.entry, 'search-changed', () => this._filter())
    signals.connect(this.entry, 'activate', () => {
      const [first] = this._hits()
      if (first && this._typed) open(first.id)
    })
  }

  /** The gallery was built anew. A word somebody typed goes on finding. */
  setGroups(groups: readonly ThingLines[]): void {
    this._groups = groups
    const isLong = this._lines.length >= SEARCHABLE_FROM
    if (!isLong) this.entry.set_text('')
    this.entry.set_visible(isLong)
    this._filter()
  }

  /** `id` is to be seen, whatever was looked for. */
  reveal(id: string): void {
    if (this._hits().some((line) => line.id === id)) return
    this.entry.set_text('')
    this._filter()
  }

  private get _typed(): string {
    return this.entry.get_text().trim()
  }

  private get _lines(): ThingLine[] {
    return this._groups.flatMap(({ lines }) => lines)
  }

  private _hits(): ThingLine[] {
    return this._lines.filter(({ row }) => row.get_visible())
  }

  private _filter(): void {
    const typed = this._typed
    for (const { name, row } of this._lines) row.set_visible(!typed || hasWord(name, typed))
    for (const { widget, lines } of this._groups) widget.set_visible(lines.some(({ row }) => row.get_visible()))
    this._showNothing(this._lines.length > 0 && this._hits().length === 0)
  }
}
