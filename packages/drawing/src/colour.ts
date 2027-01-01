import { DrawingError, DrawingProblem } from './drawing.error.ts'

/** `#rrggbb`, or `#rrggbbaa` for one that lets something through. */
export type Colour = string

/** Red, green, blue and opacity, each 0 to 255. */
export type Rgba = readonly [red: number, green: number, blue: number, alpha: number]

const COLOUR = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i

/** The one way to write a colour: small letters, and no opacity where it is full. */
export function colourOf(text: string): Colour {
  if (!COLOUR.test(text)) {
    throw new DrawingError(
      DrawingProblem.Colour,
      `"${text}" is no colour. Write #rrggbb, or #rrggbbaa to see through it.`,
    )
  }
  const colour = text.toLowerCase()
  return colour.length === 9 && colour.endsWith('ff') ? colour.slice(0, 7) : colour
}

export function rgbaOf(colour: Colour): Rgba {
  const rgb = Number.parseInt(colour.slice(1, 7), 16)
  return [rgb >> 16, (rgb >> 8) & 255, rgb & 255, colour.length === 9 ? Number.parseInt(colour.slice(7), 16) : 255]
}

export function colourOfRgba([red, green, blue, alpha]: Rgba): Colour {
  const hex = [red, green, blue, alpha].map((value) => value.toString(16).padStart(2, '0')).join('')
  return colourOf(`#${hex}`)
}

/** `over` laid on `under`, in whole numbers and with the rounding of Pillow, which drew the pictures of our games. */
export function blended(over: Colour, under: Colour): Colour {
  const [top, below] = [rgbaOf(over), rgbaOf(under)]
  if (top[3] === 0) return under
  const opacity = top[3] * 255 + below[3] * (255 - top[3])
  const share = Math.floor((top[3] * 255 * 255 * 128) / opacity)
  const mix = (channel: 0 | 1 | 2) =>
    by255(top[channel] * share + below[channel] * (255 * 128 - share) + 128 * 128) >> 7
  return colourOfRgba([mix(0), mix(1), mix(2), by255(opacity + 128)])
}

const by255 = (value: number) => ((value >> 8) + value) >> 8

/** How far apart two colours are, in steps of 255. */
export function distanceBetween(one: Colour, other: Colour): number {
  const [from, to] = [rgbaOf(one), rgbaOf(other)]
  return Math.hypot(...from.map((value, i) => value - to[i]))
}

/** How light a colour looks, 0 to 255. */
export function lightnessOf(colour: Colour): number {
  const [red, green, blue] = rgbaOf(colour)
  return 0.299 * red + 0.587 * green + 0.114 * blue
}
