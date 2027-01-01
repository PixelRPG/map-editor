import { CLEAR, clearDrawing, type Drawing, type Place, type Size, sizeOf } from './drawing.ts'
import { DrawingError, DrawingProblem } from './drawing.error.ts'
import { cutOut, withPicture } from './edits.ts'

/** The neighbours of a tile, as the numbers whose sum names a piece. The same as in the grounds of the engine. */
const [N, NE, E, SE, S, SW, W, NW] = Array.from({ length: 8 }, (_, i) => 1 << i)

/** Every piece a ground can need, by the neighbours that are the same ground: a corner counts only between two sides. */
export const GROUND_PIECES: readonly number[] = Array.from({ length: 256 }, (_, mask) => mask).filter((mask) =>
  [
    [NE, N | E],
    [SE, S | E],
    [SW, S | W],
    [NW, N | W],
  ].every(([corner, sides]) => (mask & corner) === 0 || (mask & sides) === sides),
)

/** So many pieces stand in one row of the sheet; the last place of it stays free. */
const PER_ROW = 8

/** Where the piece at this place of {@link GROUND_PIECES} is on the sheet, with tiles of `size`. */
export const placeOfPiece = (at: number, { width, height }: Size): Place => ({
  row: Math.floor(at / PER_ROW) * height,
  column: (at % PER_ROW) * width,
})

/**
 * All 47 pieces of a ground on one sheet, in the order the maker knows by
 * itself. `patch` is a piece of it two tiles wide and high with its edge all
 * around, as a small pond; `inside` a tile from its middle, which has to fit to
 * itself on all sides. Every piece is put together from quarters of these.
 */
export function groundSheet(patch: Drawing, inside: Drawing): Drawing {
  const { width, height } = sizeOf(inside)
  const large = sizeOf(patch)
  if (width % 2 || height % 2 || large.width !== 2 * width || large.height !== 2 * height) {
    const sizes = `The patch is ${large.width}x${large.height}, the inside ${width}x${height}.`
    const rule = 'The patch has to be twice as wide and high, and the inside even.'
    throw new DrawingError(DrawingProblem.Size, `${sizes} ${rule}`)
  }
  const sheetSize = { width: PER_ROW * width, height: Math.ceil(GROUND_PIECES.length / PER_ROW) * height }
  return GROUND_PIECES.reduce(
    (sheet, mask, i) => withPicture(sheet, placeOfPiece(i, { width, height }), groundPiece(patch, inside, mask)),
    clearDrawing(sheetSize, inside.colours),
  )
}

function groundPiece(patch: Drawing, inside: Drawing, mask: number): Drawing {
  const { width, height } = sizeOf(inside)
  const corners = [
    { side: W, upright: N, corner: NW, right: 0, down: 0 },
    { side: E, upright: N, corner: NE, right: 1, down: 0 },
    { side: W, upright: S, corner: SW, right: 0, down: 1 },
    { side: E, upright: S, corner: SE, right: 1, down: 1 },
  ]
  return corners.reduce(
    (piece, { side, upright, corner, right, down }) => {
      const [goesSideways, goesUpright] = [(mask & side) > 0, (mask & upright) > 0]
      const part = { row: (down * height) / 2, column: (right * width) / 2, width: width / 2, height: height / 2 }
      /** This quarter of the patch's tile that lies at its edge there, or away from it. */
      const ofPatch = (isInnerColumn: boolean, isInnerRow: boolean) =>
        cutOut(patch, {
          ...part,
          row: part.row + (isInnerRow === (down === 0) ? height : 0),
          column: part.column + (isInnerColumn === (right === 0) ? width : 0),
        })
      const quarter =
        goesSideways && goesUpright
          ? (mask & corner) > 0
            ? cutOut(inside, part)
            : innerCorner(ofPatch(true, false), ofPatch(false, true), { isRight: right === 1, isLow: down === 1 })
          : ofPatch(goesSideways, goesUpright)
      return withPicture(piece, part, quarter)
    },
    clearDrawing({ width, height }, patch.colours),
  )
}

/** Where only the corner is missing: of both edges that meet there always the one that is farther away. */
function innerCorner(
  flat: Drawing,
  upright: Drawing,
  { isRight, isLow }: { isRight: boolean; isLow: boolean },
): Drawing {
  const { width, height } = sizeOf(flat)
  const rows = flat.rows.map((row, y) =>
    [...row]
      .map((letter, x) => {
        const [fromSide, fromEnd] = [isRight ? width - 1 - x : x, isLow ? height - 1 - y : y]
        return fromSide > fromEnd ? (upright.rows[y][x] ?? CLEAR) : letter
      })
      .join(''),
  )
  return { ...flat, rows }
}
