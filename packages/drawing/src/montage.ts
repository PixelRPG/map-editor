import type { Place, Size } from './drawing.ts'
import type { Picture } from './picture.ts'

/** What is between and around pictures that lie side by side. */
const PAPER = [250, 250, 250, 255] as const

/** A picture with nothing on it. */
export function emptyPicture({ width, height }: Size): Picture {
  return { data: new Uint8Array(width * height * 4), width, height }
}

/** Every pixel as a square of `scale` pixels. */
export function scaledUp(picture: Picture, scale: number): Picture {
  const large = emptyPicture({ width: picture.width * scale, height: picture.height * scale })
  const { data, width, height } = large
  const stride = picture.stride ?? picture.width * 4
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = Math.floor(y / scale) * stride + Math.floor(x / scale) * 4
      data.set(picture.data.subarray(from, from + 4), (y * width + x) * 4)
    }
  }
  return large
}

/** `tile` side by side until `size` is full, as the ground of a map. */
export function tiled(tile: Picture, { width, height }: Size): Picture {
  const sheet = emptyPicture({ width, height })
  for (let row = 0; row < height; row += tile.height) {
    for (let column = 0; column < width; column += tile.width) layOnto(sheet, { row, column }, tile)
  }
  return sheet
}

/** `picture` with others laid on it, mixed where they let something through. What goes over the edge is left out. */
export function withLaidOn(
  picture: Picture,
  laid: ReadonlyArray<{ readonly place: Place; readonly picture: Picture }>,
): Picture {
  const { width, height } = picture
  const whole = tiled(picture, { width, height })
  for (const { place, picture: over } of laid) layOnto(whole, place, over)
  return whole
}

/** Pictures side by side on white paper, in rows that are no wider than `widest`. */
export function sideBySide(pictures: readonly Picture[], widest: number, gap = 8): Picture {
  const rows = pictures.reduce<Picture[][]>((all, picture) => {
    const last = all.at(-1)
    const taken = last?.reduce((sum, { width }) => sum + width + gap, 0) ?? 0
    if (last && taken + picture.width <= widest) last.push(picture)
    else all.push([picture])
    return all
  }, [])
  const widthOf = (row: readonly Picture[]) => row.reduce((sum, { width }) => sum + width, 0) + gap * (row.length - 1)
  const heightOf = (row: readonly Picture[]) => Math.max(...row.map(({ height }) => height))
  const size = {
    width: Math.max(1, ...rows.map(widthOf)),
    height: Math.max(
      1,
      rows.reduce((sum, row) => sum + heightOf(row) + gap, -gap),
    ),
  }
  const laid = rows.flatMap((row, i) =>
    row.map((picture, at) => ({
      picture,
      place: {
        row: rows.slice(0, i).reduce((sum, above) => sum + heightOf(above) + gap, 0),
        column: row.slice(0, at).reduce((sum, { width }) => sum + width + gap, 0),
      },
    })),
  )
  return withLaidOn(tiled({ data: Uint8Array.from(PAPER), width: 1, height: 1 }, size), laid)
}

/** Part of a picture as one of its own, over the same bytes. */
export function partOf(picture: Picture, { row, column }: Place, { width, height }: Size): Picture {
  const stride = picture.stride ?? picture.width * 4
  return { data: picture.data.subarray(row * stride + column * 4), width, height, stride }
}

function layOnto(onto: Picture, place: Place, over: Picture): void {
  const stride = over.stride ?? over.width * 4
  for (let y = Math.max(0, -place.row); y < over.height && place.row + y < onto.height; y++) {
    for (let x = Math.max(0, -place.column); x < over.width && place.column + x < onto.width; x++) {
      const [from, to] = [y * stride + x * 4, ((place.row + y) * onto.width + place.column + x) * 4]
      const [share, below] = [over.data[from + 3] / 255, onto.data[to + 3] / 255]
      const whole = share + below * (1 - share)
      if (share === 0) continue
      for (let i = 0; i < 3; i++) {
        onto.data[to + i] = Math.round((over.data[from + i] * share + onto.data[to + i] * below * (1 - share)) / whole)
      }
      onto.data[to + 3] = Math.round(whole * 255)
    }
  }
}
