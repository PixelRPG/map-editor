/** One edit of one person, and the pictures it goes over: a stroke can cross from one tile into the next. */
export interface OwnStep {
  readonly edit: string
  readonly pictures: readonly number[]
}

/**
 * The edits one person made in the pictures of a sheet, for Undo and Redo: a
 * friend's edit is never among them. Whoever has some of the pictures before
 * them takes back the last edit that is in one of these, and all of it.
 */
export class OwnSteps {
  private done: OwnStep[] = []
  private undone: OwnStep[] = []

  /** `isKnown`: whether an edit can still be switched in all of its pictures. One that is too old, see `PixelHistory`, is no step any more. */
  constructor(private readonly isKnown: (step: OwnStep) => boolean) {}

  canUndo(pictures: readonly number[]): boolean {
    return this.lastIn(this.done, pictures) >= 0
  }

  canRedo(pictures: readonly number[]): boolean {
    return this.lastIn(this.undone, pictures) >= 0
  }

  /** A new edit. What was undone in its pictures before cannot be done again. */
  add(step: OwnStep): void {
    this.done.push(step)
    this.undone = this.undone.filter((other) => !isIn(other, step.pictures))
  }

  /** The edit to undo now, `null` when there is none. */
  undo(pictures: readonly number[]): OwnStep | null {
    return this.move(this.done, this.undone, pictures)
  }

  /** The edit to do again now, `null` when there is none. */
  redo(pictures: readonly number[]): OwnStep | null {
    return this.move(this.undone, this.done, pictures)
  }

  /** These pictures are others now. An edit that is in one of them would go back only in part. */
  forget(pictures: readonly number[]): void {
    this.done = this.done.filter((step) => !isIn(step, pictures))
    this.undone = this.undone.filter((step) => !isIn(step, pictures))
  }

  private move(from: OwnStep[], to: OwnStep[], pictures: readonly number[]): OwnStep | null {
    const at = this.lastIn(from, pictures)
    if (at < 0) return null
    const [step] = from.splice(at, 1)
    to.push(step)
    return step
  }

  private lastIn(steps: readonly OwnStep[], pictures: readonly number[]): number {
    return steps.findLastIndex((step) => isIn(step, pictures) && this.isKnown(step))
  }
}

const isIn = (step: OwnStep, pictures: readonly number[]): boolean => step.pictures.some((id) => pictures.includes(id))
