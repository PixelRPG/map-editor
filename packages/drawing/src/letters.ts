import { type Colour, rgbaOf } from './colour.ts'
import type { Colours } from './drawing.ts'

/** What a colour is called, and the letters that say it: a small one first, then what is left near it. */
const FAMILIES = {
  black: 'kKx',
  white: 'wWv',
  grey: 'sSaAz',
  red: 'rRcC',
  orange: 'oOjJ',
  brown: 'nNdDuU',
  yellow: 'yYeE',
  green: 'gGlLfF',
  turquoise: 'tTqQ',
  blue: 'bBiI',
  violet: 'pPmM',
  pink: 'hHZ',
} as const

export type ColourName = keyof typeof FAMILIES

/** All that can stand for a colour, the plain ones first. */
const ALL = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+*#@%&=$!?<>^~:;-_/'

/** A free letter for `colour`, one that says what it is where there is one; `null` when all are taken. */
export function letterFor(colour: Colour, taken: Colours): string | null {
  return [...FAMILIES[nameOf(colour)], ...ALL].find((letter) => !Object.hasOwn(taken, letter)) ?? null
}

/** The plain name of a colour. */
export function nameOf(colour: Colour): ColourName {
  const [red, green, blue] = rgbaOf(colour)
  const [most, least] = [Math.max(red, green, blue), Math.min(red, green, blue)]
  const span = most - least
  if (most < 64) return 'black'
  const hue = hueOf([red, green, blue], most, span)
  // Stone has a breath of blue in it, and nobody calls it blue.
  if (span < most * (hue > 180 && hue < 260 ? 0.2 : 0.14)) return most > 240 ? 'white' : 'grey'
  if (isBrown(hue, most, span / most)) return 'brown'
  const name = HUES.find(([below]) => hue < below)?.[1] ?? 'red'
  // There is no dark pink: it is wine red, or nearer to violet.
  return name === 'pink' && most < 150 ? (hue > 330 ? 'red' : 'violet') : name
}

/** A dark or a dull orange; a dark red only where it is dull. */
function isBrown(hue: number, most: number, strength: number): boolean {
  if (hue >= 45) return false
  return most < 150 ? hue >= 12 || strength < 0.6 : hue >= 12 && most < 225 && strength < 0.7
}

/** Up to which hue, in degrees, a colour has this name. */
const HUES: ReadonlyArray<readonly [below: number, name: ColourName]> = [
  [14, 'red'],
  [40, 'orange'],
  [66, 'yellow'],
  [160, 'green'],
  [195, 'turquoise'],
  [252, 'blue'],
  [295, 'violet'],
  [345, 'pink'],
]

function hueOf([red, green, blue]: readonly number[], most: number, span: number): number {
  if (span === 0) return 0
  const sixth =
    most === red ? (green - blue) / span : most === green ? 2 + (blue - red) / span : 4 + (red - green) / span
  return (sixth * 60 + 360) % 360
}
