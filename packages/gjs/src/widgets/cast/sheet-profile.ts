// What a sprite sheet's pixels say about its columns and rows, gathered in
// one pass. The guesses in `sheet-guess.ts` and `figure-guess.ts` read only
// this summary. GTK-free: the caller brings the bytes.

/** A picture as RGBA bytes, not premultiplied, row by row from the top. */
export interface SheetPicture {
  readonly data: Uint8Array | Uint8ClampedArray
  readonly width: number
  readonly height: number
  /** Bytes from one row to the next. Default `width * 4`; GDK may pad its rows. */
  readonly stride?: number
}

/** One direction of the picture: its columns (`across`) or its rows (`down`). */
export interface AxisProfile {
  /** Length of the whole picture along this axis. */
  readonly length: number
  /** How many lines were read, at most {@link SCAN_LIMIT}. */
  readonly scanned: number
  /** `jump[i]`: mean colour difference between line `i - 1` and line `i`, 0 to 1020. */
  readonly jump: Float64Array
  /** `joined[i]`: share of the line where drawing runs on from line `i - 1` to line `i`. */
  readonly joined: Float64Array
  /** The packed colour a line is filled with, or `null` when it has several. */
  readonly fill: ReadonlyArray<number | null>
}

export interface SheetProfile {
  readonly across: AxisProfile
  readonly down: AxisProfile
  /** Share of neighbouring drawn pixels with exactly the same colour: high in pixel art, near 0 in a photo. */
  readonly evenness: number
}

/** Lines past this say nothing new about the grid and would only cost time. */
export const SCAN_LIMIT = 2048

/** Colour difference of two packed pixels. Weighted by alpha, so a hidden colour under a hole does not count. */
function colourJump(p: number, q: number): number {
  const pa = p >>> 24
  const qa = q >>> 24
  if (pa === 255 && qa === 255) {
    return (
      Math.abs((p & 255) - (q & 255)) +
      Math.abs(((p >> 8) & 255) - ((q >> 8) & 255)) +
      Math.abs(((p >> 16) & 255) - ((q >> 16) & 255))
    )
  }
  const red = Math.abs((p & 255) * pa - (q & 255) * qa)
  const green = Math.abs(((p >> 8) & 255) * pa - ((q >> 8) & 255) * qa)
  const blue = Math.abs(((p >> 16) & 255) * pa - ((q >> 16) & 255) * qa)
  return (red + green + blue) / 255 + Math.abs(pa - qa)
}

/** Read one pixel as a packed int. All fully transparent pixels are 0, whatever colour hides below. */
export function pixelAt(picture: SheetPicture, x: number, y: number): number {
  const at = y * (picture.stride ?? picture.width * 4) + x * 4
  const { data } = picture
  return data[at + 3] === 0 ? 0 : data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (data[at + 3] << 24)
}

/** The colour behind the drawing: that of the first pixel, which is 0 on a transparent sheet. */
export function backgroundOf(picture: SheetPicture): number {
  return picture.width > 0 && picture.height > 0 ? pixelAt(picture, 0, 0) : 0
}

/**
 * Read a picture once. Keeps one row of pixels at a time, never a copy of
 * the picture. The loop is written out flat, and reads the bytes itself
 * instead of through {@link pixelAt}, because it runs four million times on
 * a large sheet.
 */
export function readSheetProfile(picture: SheetPicture): SheetProfile {
  const width = Math.min(picture.width, SCAN_LIMIT)
  const height = Math.min(picture.height, SCAN_LIMIT)
  const background = backgroundOf(picture)
  const { data } = picture
  const stride = picture.stride ?? picture.width * 4
  const jumpX = new Float64Array(width)
  const jumpY = new Float64Array(height)
  const joinedX = new Float64Array(width)
  const joinedY = new Float64Array(height)
  const above = new Int32Array(width)
  const top = new Int32Array(width)
  const mixedColumn = new Uint8Array(width)
  const fillY: Array<number | null> = []
  let neighbours = 0
  let equal = 0

  for (let y = 0; y < height; y++) {
    let left = 0
    let rowJump = 0
    let rowJoined = 0
    let first = 0
    let rowMixed = false
    let at = y * stride
    for (let x = 0; x < width; x++, at += 4) {
      const alpha = data[at + 3]
      const pixel = alpha === 0 ? 0 : data[at] | (data[at + 1] << 8) | (data[at + 2] << 16) | (alpha << 24)
      const drawn = pixel !== 0 && pixel !== background
      if (x === 0) first = pixel
      else {
        if (pixel !== left) {
          jumpX[x] += colourJump(pixel, left)
          rowMixed = true
        }
        if (pixel !== 0 && left !== 0) {
          neighbours++
          if (pixel === left) equal++
        }
        if (drawn && left !== 0 && left !== background) joinedX[x]++
      }
      if (y === 0) top[x] = pixel
      else {
        const over = above[x]
        if (pixel !== over) rowJump += colourJump(pixel, over)
        if (pixel !== top[x]) mixedColumn[x] = 1
        if (drawn && over !== 0 && over !== background) rowJoined++
      }
      above[x] = pixel
      left = pixel
    }
    jumpY[y] = rowJump / width
    joinedY[y] = rowJoined / width
    fillY.push(rowMixed ? null : first)
  }

  const perRow = (sum: number) => sum / height
  return {
    across: {
      length: picture.width,
      scanned: width,
      jump: jumpX.map(perRow),
      joined: joinedX.map(perRow),
      fill: Array.from(top, (colour, x) => (mixedColumn[x] ? null : colour)),
    },
    down: { length: picture.height, scanned: height, jump: jumpY, joined: joinedY, fill: fillY },
    evenness: neighbours > 0 ? equal / neighbours : 0,
  }
}
