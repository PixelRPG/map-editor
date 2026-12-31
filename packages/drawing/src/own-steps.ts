/** What the edits of one picture say about whether a step can still go. */
interface KnownEdits {
  has(edit: string): boolean
}

/**
 * The edits one person made in a picture, for Undo and Redo: a friend's edit is
 * never among them. One that is too old by now, see `PixelHistory`, is no step
 * any more.
 */
export class OwnSteps {
  private readonly done: string[] = []
  private undone: string[] = []

  constructor(private readonly known: KnownEdits) {}

  get canUndo(): boolean {
    return this.known.has(this.done.at(-1) ?? '')
  }

  get canRedo(): boolean {
    return this.known.has(this.undone.at(-1) ?? '')
  }

  /** A new edit. What was undone before cannot be done again. */
  add(edit: string): void {
    this.done.push(edit)
    this.undone = []
  }

  /** The edit to undo now, `null` when there is none. */
  undo(): string | null {
    return this.canUndo ? move(this.done, this.undone) : null
  }

  /** The edit to do again now, `null` when there is none. */
  redo(): string | null {
    return this.canRedo ? move(this.undone, this.done) : null
  }
}

function move(from: string[], to: string[]): string | null {
  const edit = from.pop() ?? null
  if (edit !== null) to.push(edit)
  return edit
}
