import { type Colour, lightnessOf, rgbaOf } from './colour.ts'

/** Hue in degrees, saturation and lightness 0 to 1. */
function hslOf(colour: Colour): { hue: number; saturation: number; lightness: number } {
  const [red, green, blue] = rgbaOf(colour).map((value) => value / 255)
  const [most, least] = [Math.max(red, green, blue), Math.min(red, green, blue)]
  const [range, lightness] = [most - least, (most + least) / 2]
  if (range === 0) return { hue: 0, saturation: 0, lightness }
  const sixth =
    most === red ? (green - blue) / range : most === green ? 2 + (blue - red) / range : 4 + (red - green) / range
  return { hue: (sixth * 60 + 360) % 360, saturation: range / (1 - Math.abs(2 * lightness - 1)), lightness }
}

/** Light around a lamp or a firefly: something shines through it. */
export const isSeeThrough = (colour: Colour): boolean => rgbaOf(colour)[3] < 255

export function isGreen(colour: Colour): boolean {
  const { hue, saturation } = hslOf(colour)
  return !isSeeThrough(colour) && hue >= 65 && hue <= 175 && saturation > 0.15
}

export function isWater(colour: Colour): boolean {
  const { hue, saturation } = hslOf(colour)
  return !isSeeThrough(colour) && hue >= 173 && hue <= 237 && saturation > 0.35
}

/** As a flame is: red to yellow, strong and light. What is nearly white is the wax of a candle or the glass of a lamp. */
export function isHot(colour: Colour): boolean {
  const { hue, saturation, lightness } = hslOf(colour)
  return !isSeeThrough(colour) && (hue < 62 || hue > 349) && saturation > 0.6 && lightness > 0.42 && lightness < 0.88
}

/** So dark that it is there to draw the edge of something. */
export const isOutline = (colour: Colour): boolean => !isSeeThrough(colour) && lightnessOf(colour) < 75
