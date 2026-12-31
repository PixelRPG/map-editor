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
  readonly before: Picture
  readonly after: Picture
  readonly was: ProposalState
  readonly is: ProposalState
}

const isSame = (one: Picture, other: Picture) =>
  one.width === other.width && one.height === other.height && changeBetween(one, other).cells.length === 0

/**
 * Pixels somebody else proposes for a picture one draws on. Only those they changed
 * are meant, so what one draws elsewhere stays, whatever is taken. Undo knows
 * nothing of proposals: a picture that is as it was before a take was not taken.
 */
export class ProposalInHand {
  private readonly takes: Take[] = []
  /** So many of them are in the picture now. */
  private count = 0

  constructor(
    readonly change: PixelChange,
    private now = ProposalState.Open,
  ) {}

  get state(): ProposalState {
    return this.now
  }

  /** Whether there is something to say yes or no to. */
  isOpen(picture: Picture): boolean {
    const isAsked = this.now === ProposalState.Open || this.now === ProposalState.Part
    return isAsked && leftToTake(this.change, picture).cells.length > 0
  }

  /** The picture was `before`, and with what was taken of the proposal it is `after`. */
  took(before: Picture, after: Picture): void {
    const isAll = leftToTake(this.change, after).cells.length === 0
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

  /** The picture is another one now, by a stroke or by an undo. Answers whether the state is another one, too. */
  stepped(picture: Picture): boolean {
    const [last, next] = [this.takes[this.count - 1], this.takes[this.count]]
    const before = this.now
    if (last && isSame(picture, last.before)) {
      this.count--
      this.now = last.was
    } else if (next && isSame(picture, next.after)) {
      this.count++
      this.now = next.is
    }
    return this.now !== before
  }
}
