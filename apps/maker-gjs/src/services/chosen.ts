/** Which rows of a list are chosen while somebody chooses several. No widgets. */
export class Chosen {
  private readonly _ids = new Set<string>()
  /** Where a stretch begins: the row that was tapped last. */
  private _from: string | null = null

  get ids(): readonly string[] {
    return [...this._ids]
  }

  has(id: string): boolean {
    return this._ids.has(id)
  }

  toggle(id: string): void {
    if (!this._ids.delete(id)) this._ids.add(id)
    this._from = id
  }

  /** `id` and every row between it and the last one; `open` stands for that at the very beginning. */
  reach(id: string, listed: readonly string[], open: string | null = null): void {
    const [from, to] = [this._from ?? open, id].map((end) => listed.indexOf(end ?? ''))
    if (to < 0) return
    const [first, last] = from < 0 ? [to, to] : [Math.min(from, to), Math.max(from, to)]
    this.add(listed.slice(first, last + 1))
    // The next stretch begins at the same row, as in every file list.
    this._from = from < 0 ? id : listed[from]
  }

  add(ids: readonly string[]): void {
    for (const id of ids) this._ids.add(id)
  }

  /** What is not in the list any more is not chosen either. */
  keepOnly(known: (id: string) => boolean): void {
    for (const id of this._ids) if (!known(id)) this._ids.delete(id)
    if (this._from !== null && !known(this._from)) this._from = null
  }

  clear(): void {
    this._ids.clear()
    this._from = null
  }
}
