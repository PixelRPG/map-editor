import { type Colour, rgbaOf } from './colour.ts'
import { checkSameSize } from './drawing.ts'
import { DrawingError, DrawingProblem } from './drawing.error.ts'
import { colourAt, type Picture } from './picture.ts'

/** One pixel and the colour it has now, `null` for clear. `x` and `y` count from 0, from the top left. */
export type ChangedPixel = readonly [x: number, y: number, colour: Colour | null]

/**
 * What a stroke, a block of letters and a shape all are in the end: these pixels
 * have these colours now. In colours and not in letters, since a picture can have
 * more colours than there are letters, and two people other letters for the same one.
 */
export interface PixelChange {
  readonly cells: readonly ChangedPixel[]
}

/** What makes `before` look like `after`; the other way round it is the way back. Both are equally large. */
export function changeBetween(before: Picture, after: Picture): PixelChange {
  checkSameSize(before, after)
  const cells: ChangedPixel[] = []
  for (let y = 0; y < after.height; y++) {
    for (let x = 0; x < after.width; x++) {
      const colour = colourAt(after, x, y)
      if (colour !== colourAt(before, x, y)) cells.push([x, y, colour])
    }
  }
  return { cells }
}

/** Whether both look the same, whatever colour hides where nothing is drawn. */
export const isSamePicture = (one: Picture, other: Picture): boolean =>
  one.width === other.width && one.height === other.height && changeBetween(one, other).cells.length === 0

/** The picture with the change in it, as a new one. Throws for a pixel that is not inside. */
export function withChange(picture: Picture, { cells }: PixelChange): Picture {
  const { width, height } = picture
  const data = withoutPadding(picture)
  for (const [x, y, colour] of cells) {
    const isInside = Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < width && y < height
    if (!isInside) {
      const where = `row ${y}, column ${x}`
      throw new DrawingError(
        DrawingProblem.Outside,
        `The pixel at ${where} is not inside the picture of ${width}x${height}.`,
      )
    }
    data.set(colour === null ? NOTHING : rgbaOf(colour), (y * width + x) * 4)
  }
  return { data, width, height }
}

/** Two changes to one picture as one: where both draw, the later one counts. */
export function inOneChange(first: PixelChange, then: PixelChange): PixelChange {
  const cells = new Map([...first.cells, ...then.cells].map((cell) => [`${cell[0]} ${cell[1]}`, cell]))
  return { cells: [...cells.values()] }
}

const NOTHING = [0, 0, 0, 0]

/** A copy of the bytes, one row right behind the other. */
function withoutPadding({ data, width, height, stride = width * 4 }: Picture): Uint8Array {
  const copy = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) copy.set(data.subarray(y * stride, y * stride + width * 4), y * width * 4)
  return copy
}
