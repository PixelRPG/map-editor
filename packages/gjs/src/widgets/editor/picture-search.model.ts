import { cellsFound, isCalledJust, meantOf, type SearchedSheet, type Typed } from './picture-picker.model.ts'

/** The search over every set of the picture dialog. Knows no widgets, so it can be specced. */
export class PictureSearch {
  /** Every tag there is. Without any there is nothing to search by. */
  readonly tags: ReadonlySet<string>
  /** The last words, and what was meant by them: each set is asked about the same ones. */
  private last: { typed: string; meant: Typed } = { typed: '', meant: '' }

  /** `sheets` in the order they are offered, `null` for one that did not load. */
  constructor(
    private readonly sheets: ReadonlyArray<SearchedSheet | null>,
    private readonly wordsOf: (tag: string) => string,
  ) {
    this.tags = new Set(sheets.flatMap((one) => one?.data.sprites.flatMap((sprite) => sprite.tags ?? []) ?? []))
  }

  /** The cells of set `at` that `typed` finds. */
  foundIn(at: number, typed: string): Set<number> {
    const sheet = this.sheets[at]
    const meant = this.meant(typed)
    return sheet && meant ? cellsFound(sheet, meant, this.wordsOf) : new Set()
  }

  /**
   * The set to show for `typed`: one with a picture called just so, else one with
   * anything found, and those of `home` before the others. The first of `home` as well where none has it.
   */
  setFor(typed: string, home: readonly number[]): number {
    const hits = [...home, ...this.sheets.keys()].filter((at) => this.foundIn(at, typed).size > 0)
    const isJust = (at: number) => {
      const sheet = this.sheets[at]
      return !!sheet && isCalledJust(sheet.data, this.meant(typed), this.wordsOf)
    }
    return hits.find(isJust) ?? hits[0] ?? home[0] ?? 0
  }

  /** The words themselves, or what was meant by them where no set has that. */
  private meant(typed: string): Typed {
    if (typed === this.last.typed) return this.last.meant
    const all = this.sheets.filter((one) => one !== null)
    const isThere = !typed || all.some((one) => cellsFound(one, typed, this.wordsOf).size > 0)
    const meant = isThere ? typed : (meantOf(typed, all, [], this.wordsOf) ?? typed)
    this.last = { typed, meant }
    return meant
  }
}
