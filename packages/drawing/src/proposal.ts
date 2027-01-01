import { changeBetween, type PixelChange } from './change.ts'
import type { Area } from './drawing.ts'
import { isWithin } from './part-in-hand.ts'
import { colourAt, type Picture } from './picture.ts'

/** What somebody said to a proposal so far. */
export enum ProposalState {
  /** Nothing yet, or they took it back. */
  Open = 'open',
  Part = 'part',
  Taken = 'taken',
  TurnedDown = 'turned-down',
}

/** What of `change` is not in the picture yet, in the marked part or, without one, anywhere. */
export function leftToTake({ cells }: PixelChange, now: Picture, part: Area | null = null): PixelChange {
  return {
    cells: cells.filter(
      ([x, y, colour]) =>
        x < now.width &&
        y < now.height &&
        (!part || isWithin(part, { row: y, column: x })) &&
        colourAt(now, x, y) !== colour,
    ),
  }
}

interface Take {
  readonly before: readonly Picture[]
  readonly after: readonly Picture[]
  readonly was: ProposalState
  readonly is: ProposalState
}

const isSame = (one: Picture, other: Picture) =>
  one.width === other.width && one.height === other.height && changeBetween(one, other).cells.length === 0

/**
 * Pixels somebody else proposes for a picture one draws on, or for several that
 * belong together, as the sides of a figure. Only the pixels they changed are
 * meant, so what one draws elsewhere stays, whatever is taken. Undo knows
 * nothing of proposals: a picture that is as it was before a take was not taken.
 */
export class ProposalInHand {
  private readonly takes: Take[] = []
  /** So many of them are in the pictures now. */
  private count = 0

  /** `changes`: one for each of the pictures, in their order. */
  constructor(
    readonly changes: readonly PixelChange[],
    private now = ProposalState.Open,
  ) {}

  get state(): ProposalState {
    return this.now
  }

  /** What of it is not in the picture at this place yet. */
  left(at: number, picture: Picture, part: Area | null = null): PixelChange {
    return leftToTake(this.changes[at] ?? { cells: [] }, picture, part)
  }

  /** Whether there is something to say yes or no to beside the picture at this place. */
  isOpen(at: number, picture: Picture): boolean {
    const isAsked = this.now === ProposalState.Open || this.now === ProposalState.Part
    return isAsked && this.left(at, picture).cells.length > 0
  }

  /** The pictures were `before`, and with what was taken of the proposal they are `after`. */
  took(before: readonly Picture[], after: readonly Picture[]): void {
    const isAll = after.every((picture, at) => this.left(at, picture).cells.length === 0)
    const is = isAll ? ProposalState.Taken : ProposalState.Part
    this.takes.splice(this.count, this.takes.length, { before, after, was: this.now, is })
    this.count = this.takes.length
    this.now = is
  }

  turnDown(): void {
    this.now = ProposalState.TurnedDown
  }

  /** As if nobody had answered; what was taken before stays taken. */
  askAgain(): void {
    this.now = this.count > 0 ? ProposalState.Part : ProposalState.Open
  }

  /**
   * The picture at this place is another one now, by a stroke or by an undo.
   * Answers whether the state is another one, too. One picture is enough to tell:
   * a take goes back in all of them at once, and the others may have strokes
   * that stay.
   */
  stepped(at: number, picture: Picture): boolean {
    const [last, next] = [this.takes[this.count - 1], this.takes[this.count]]
    const before = this.now
    if (last && isChanged(last, at) && isSame(picture, last.before[at])) {
      this.count--
      this.now = last.was
    } else if (next && isChanged(next, at) && isSame(picture, next.after[at])) {
      this.count++
      this.now = next.is
    }
    return this.now !== before
  }
}

/** Whether the take can be seen there at all. */
const isChanged = ({ before, after }: Take, at: number) => !isSame(before[at], after[at])
