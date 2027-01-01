import { type Colour, colourOfRgba, type Rgba, rgbaOf } from './colour.ts'
import { CLEAR, checkedColours, type Colours, type Drawing, sizeOf } from './drawing.ts'
import { DrawingError, DrawingProblem } from './drawing.error.ts'
import { letterFor } from './letters.ts'

/** A picture as RGBA bytes, not premultiplied, row by row from the top. */
export interface Picture {
  readonly data: Uint8Array | Uint8ClampedArray
  readonly width: number
  readonly height: number
  /** Bytes from one row to the next. Default `width * 4`; GDK may pad its rows. */
  readonly stride?: number
}

export function pictureOf(drawing: Drawing): Picture {
  const { width, height } = sizeOf(drawing)
  const data = new Uint8Array(width * height * 4)
  const known = new Map(Object.entries(drawing.colours).map(([letter, colour]) => [letter, rgbaOf(colour)]))
  drawing.rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) {
      const rgba = known.get(row[x])
      if (rgba) data.set(rgba, (y * width + x) * 4)
    }
  })
  return { data, width, height }
}

/**
 * The letters of a picture. A colour in `colours` keeps its letter there, every
 * other one gets one that says a little about it. Throws when there are more
 * colours than letters: such a picture has to get fewer first.
 */
export function drawingOf(picture: Picture, colours: Colours = {}): Drawing {
  const legend: Record<string, Colour> = { ...checkedColours(colours) }
  const letters = new Map(
    Object.entries(legend)
      .map(([letter, colour]) => [colour, letter] as const)
      .reverse(),
  )
  const { rows: seen, counts } = coloursIn(picture)
  // The ones there are most of choose first, so the letters say something about them.
  for (const colour of [...counts.keys()].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))) {
    if (letters.has(colour)) continue
    const letter = letterFor(colour, legend)
    if (!letter) {
      const all = `The picture has ${counts.size} colours`
      throw new DrawingError(DrawingProblem.TooManyColours, `${all}, more than there are letters. Give it fewer first.`)
    }
    letters.set(colour, letter)
    legend[letter] = colour
  }
  const rows = seen.map((row) => row.map((colour) => (colour ? (letters.get(colour) ?? CLEAR) : CLEAR)).join(''))
  return { rows, colours: legend }
}

/** Whether nothing is drawn at all. */
export const isClear = (picture: Picture): boolean => everyPixel(picture, (alpha) => alpha === 0)

/** Whether nothing shines through anywhere, as with a tile of ground. */
export const isFull = (picture: Picture): boolean => everyPixel(picture, (alpha) => alpha === 255)

function everyPixel({ data, width, height, stride = width * 4 }: Picture, fits: (alpha: number) => boolean): boolean {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (!fits(data[y * stride + x * 4 + 3])) return false
  }
  return true
}

/** The colour of a pixel, `null` where nothing is drawn, whatever colour hides there. */
export function colourAt({ data, width, stride = width * 4 }: Picture, x: number, y: number): Colour | null {
  const at = y * stride + x * 4
  if (data[at + 3] === 0) return null
  return colourOfRgba([data[at], data[at + 1], data[at + 2], data[at + 3]] as Rgba)
}

/** The colours row by row, and how often each is there. A colour is put into words once: that is what takes time. */
function coloursIn({ data, width, height, stride = width * 4 }: Picture): {
  readonly rows: readonly (readonly (Colour | null)[])[]
  readonly counts: ReadonlyMap<Colour, number>
} {
  const words = new Map<number, Colour>()
  const counts = new Map<Colour, number>()
  const colourOf = (at: number): Colour | null => {
    const rgba: Rgba = [data[at], data[at + 1], data[at + 2], data[at + 3]]
    if (rgba[3] === 0) return null
    const key = ((rgba[0] * 256 + rgba[1]) * 256 + rgba[2]) * 256 + rgba[3]
    const colour = words.get(key) ?? colourOfRgba(rgba)
    words.set(key, colour)
    counts.set(colour, (counts.get(colour) ?? 0) + 1)
    return colour
  }
  const rows = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => colourOf(y * stride + x * 4)),
  )
  return { rows, counts }
}
