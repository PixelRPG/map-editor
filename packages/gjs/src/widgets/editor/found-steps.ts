import Gtk from '@girs/gtk-4.0'
import { gettext as _, ngettext } from 'gettext'

/** How many pictures a word finds, said beside the field, and the way from one to the next. */
export class FoundSteps<Hit = number> {
  readonly label = new Gtk.Label({ cssClasses: ['dim-label', 'numeric'], visible: false })
  private _cells: readonly Hit[] = []
  private _at = -1

  constructor(private readonly _isSame: (a: Hit, b: Hit) => boolean = (a, b) => a === b) {}

  /** Other hits, in the order they come in. The way begins before the first of them. `null` while nothing is searched for. */
  set(cells: readonly Hit[] | null): void {
    const next = cells ?? []
    const isSame = next.length === this._cells.length && next.every((cell, i) => this._isSame(cell, this._cells[i]))
    if (!isSame) this._at = -1
    this._cells = next
    this._say()
  }

  get first(): Hit | null {
    return this._cells[0] ?? null
  }

  get isAlone(): boolean {
    return this._cells.length === 1
  }

  /** The next hit, after the last one the first again; `null` without any. */
  next(): Hit | null {
    if (this._cells.length === 0) return null
    this._at = (this._at + 1) % this._cells.length
    this._say()
    return this._cells[this._at]
  }

  private _say(): void {
    const count = this._cells.length
    this.label.set_visible(count > 0)
    this.label.set_label(
      this._at < 0
        ? ngettext('%d picture', '%d pictures', count).replace('%d', String(count))
        : _('%d of %d')
            .replace('%d', String(this._at + 1))
            .replace('%d', String(count)),
    )
  }
}
