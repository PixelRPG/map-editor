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

/** Glass has a light green of its own, nearly blue. */
export function isGreen(colour: Colour): boolean {
  const { hue, saturation, lightness } = hslOf(colour)
  const isGlass = hue > 150 && lightness > 0.7
  return !isSeeThrough(colour) && hue >= 65 && hue <= 175 && saturation > 0.15 && !isGlass
}

/** What most of some water is made of. Blue cloth and slates have a little more red, a window is lighter, a shadow darker. */
export function isDeepWater(colour: Colour): boolean {
  return isWaterInLight(colour) && hslOf(colour).lightness < 0.72
}

/** Blue and nearly so: water with its light and its shadows, and many other things. */
export function isWater(colour: Colour): boolean {
  const { hue, saturation } = hslOf(colour)
  return !isSeeThrough(colour) && hue >= 173 && hue <= 237 && saturation > 0.35
}

/** Water as one looks down on it, with its foam, and not the dark wall above it in a well. */
export function isWaterInLight(colour: Colour): boolean {
  const { hue, lightness } = hslOf(colour)
  return isWater(colour) && hue >= 177.5 && hue <= 214 && lightness > 0.32
}

/** As a flame is: red to yellow, strong and light. What is nearly white is the wax of a candle or the glass of a lamp. */
export function isHot(colour: Colour): boolean {
  const { hue, saturation, lightness } = hslOf(colour)
  return !isSeeThrough(colour) && (hue < 62 || hue > 349) && saturation > 0.6 && lightness > 0.42 && lightness < 0.88
}

/** Every red, orange and gold somebody may pick for lava. Wider than {@link isHot}: it is asked only of a ground they drew. */
export function isLava(colour: Colour): boolean {
  const { hue, saturation, lightness } = hslOf(colour)
  return !isSeeThrough(colour) && (hue < 62 || hue > 345) && saturation > 0.5 && lightness > 0.3 && lightness < 0.88
}

/** What a flame is at its edge: red and orange, and no gold, which is yellower. */
export function isEmber(colour: Colour): boolean {
  const { hue } = hslOf(colour)
  return isHot(colour) && (hue < 38 || hue > 349)
}

/** The light in the middle of a flame. */
export function isFlameLight(colour: Colour): boolean {
  const { hue, saturation, lightness } = hslOf(colour)
  return isHot(colour) && hue > 42 && saturation > 0.8 && lightness > 0.58
}

/** Light in the air around something: it has a colour, and is no shadow. */
export function isGlow(colour: Colour): boolean {
  const { saturation, lightness } = hslOf(colour)
  return isSeeThrough(colour) && saturation > 0.3 && lightness > 0.55
}

/** As strong as what such a light comes from, and of about the same colour. */
export function isSourceOf(colour: Colour, glow: Colour): boolean {
  const [source, light] = [hslOf(colour), hslOf(glow)]
  const apart = Math.abs(source.hue - light.hue)
  return !isSeeThrough(colour) && source.saturation > 0.5 && source.lightness > 0.5 && Math.min(apart, 360 - apart) < 30
}

/** So dark that it is there to draw the edge of something. */
export const isOutline = (colour: Colour): boolean => !isSeeThrough(colour) && lightnessOf(colour) < 75
