import { type HandMove, type Meant, type Place, Shape } from '@pixelrpg/drawing'

const FULL: Readonly<Partial<Record<Shape, Shape>>> = {
  [Shape.Box]: Shape.FullBox,
  [Shape.Circle]: Shape.FullCircle,
}

/** The clean shape a rough stroke became, while the hand that drew it is still down and can pull at it. */
export class CleanShape {
  readonly shape: Shape
  /** What was even stays even, however the hand pulls. */
  readonly isEven: boolean
  private ends: HandMove
  /** From where the hand pulls: where it was seen first after it rested. */
  private origin: Place | null = null
  private readonly end: Place

  /** `chosen` is the shape somebody took last: who likes them full gets them full. `hand` is where it rests. */
  constructor({ shape, from, to }: Meant, chosen: Shape, hand: Place) {
    const isFull = chosen === Shape.FullBox || chosen === Shape.FullCircle
    this.shape = (isFull && FULL[shape]) || shape
    const isLine = shape === Shape.Line
    this.isEven = !isLine && to.row - from.row === to.column - from.column
    this.ends = isLine ? { from, to } : fromFarCorner({ from, to }, hand)
    this.end = this.ends.to
  }

  get move(): HandMove {
    return this.ends
  }

  /** The line turns about its beginning; of the others the corner next to the hand goes along, the one across stays. */
  pull(hand: Place): void {
    this.origin ??= hand
    const { row, column } = this.end
    const to = { row: row + hand.row - this.origin.row, column: column + hand.column - this.origin.column }
    this.ends = { from: this.ends.from, to }
  }
}

function fromFarCorner({ from, to }: HandMove, hand: Place): HandMove {
  const isLow = 2 * hand.row >= from.row + to.row
  const isRight = 2 * hand.column >= from.column + to.column
  const corner = (isBottom: boolean, isAtRight: boolean) => ({
    row: isBottom ? to.row : from.row,
    column: isAtRight ? to.column : from.column,
  })
  return { from: corner(!isLow, !isRight), to: corner(isLow, isRight) }
}
