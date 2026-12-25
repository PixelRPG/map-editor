/** So many edits are remembered: a friend who writes over a text does it soon after. */
const MAX_RECENT = 100

/** What was written here lately. Only of these words it is news that a friend wrote over them. */
export class RecentWords {
  private readonly written: string[] = []

  /** `edit`: what was stored, with the words somewhere in it. */
  add(edit: unknown): void {
    this.written.push(JSON.stringify(edit))
    if (this.written.length > MAX_RECENT) this.written.shift()
  }

  has(words: string): boolean {
    const text = JSON.stringify(words)
    return this.written.some((edit) => edit.includes(text))
  }
}
