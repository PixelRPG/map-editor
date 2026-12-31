import { type Colour, colourOfRgba, rgbaOf } from './colour.ts'
import { type ColourName, nameOf } from './letters.ts'
import type { Picture } from './picture.ts'

/** So many places has a ramp. */
export const RAMP_LENGTH = 5

/** What a ramp is called: the plain colours, with black and white at the ends of grey. */
export type RampName = Exclude<ColourName, 'black' | 'white'>

/** Five colours that belong together, from dark to light. */
export interface ColourRamp {
  readonly name: RampName
  readonly colours: readonly Colour[]
}

/** For a game that has few colours of this kind, or none yet. In the order they are shown in. */
const USUAL: Readonly<Record<RampName, readonly Colour[]>> = {
  red: ['#5a1730', '#a8324a', '#d2504f', '#f08a62', '#ffb3a0'],
  orange: ['#7a3318', '#d0601f', '#f08a2c', '#ffb055', '#ffd59a'],
  yellow: ['#8a6414', '#d09a20', '#f4c430', '#ffe066', '#fff3b0'],
  green: ['#1d4a35', '#2f7d3f', '#4da843', '#8fd05a', '#c8ee9a'],
  turquoise: ['#154a52', '#1f7f86', '#35b0ac', '#7fdcd0', '#c8f6ec'],
  blue: ['#24406e', '#3a6fb0', '#4a90e0', '#8fc4f4', '#d0e8fc'],
  violet: ['#3a2352', '#6a4390', '#9468b8', '#c09ae0', '#e4d0f5'],
  pink: ['#7a2458', '#b83a80', '#e86aa8', '#f8a0c8', '#ffd4e6'],
  brown: ['#4a2a26', '#7a4a34', '#a86e48', '#cfa070', '#e6c8a0'],
  grey: ['#1c1c28', '#55586e', '#8c90a4', '#c8ccd8', '#ffffff'],
}

/** Every so many pixels at most: the ground of a large sheet says the same a thousand times. */
const LOOKS = 60_000

/** Two colours nearer to each other than this, in steps of 255, look like one. */
const ALIKE = 30
/** More of one kind than these are never looked at: a photo has thousands. */
const MOST = 60

/** How often each colour is in `pictures`, of a large one from a part of its pixels. Colours one sees through are left out. */
export function coloursIn(pictures: Iterable<Picture>): Map<Colour, number> {
  const counts = new Map<number, number>()
  for (const { data, width, height, stride = width * 4 } of pictures) {
    // An odd step walks through all columns, whatever the width.
    const step = Math.max(1, Math.floor((width * height) / LOOKS)) | 1
    for (let at = 0; at < width * height; at += step) {
      const byte = Math.floor(at / width) * stride + (at % width) * 4
      if (data[byte + 3] !== 255) continue
      const colour = (data[byte] << 16) | (data[byte + 1] << 8) | data[byte + 2]
      counts.set(colour, (counts.get(colour) ?? 0) + 1)
    }
  }
  return new Map([...counts].map(([colour, count]) => [`#${colour.toString(16).padStart(6, '0')}`, count]))
}

/** The ramps of a game whose pictures have these colours. The same ones in the same order for every game, so one finds them again. */
export function rampsOf(counts: ReadonlyMap<Colour, number>): ColourRamp[] {
  return (Object.keys(USUAL) as RampName[]).map((name) => {
    const own = toldApart([...counts].filter(([colour]) => rampNameOf(colour) === name))
    return { name, colours: filledUp(mostUsedOfEachShade(own), USUAL[name]) }
  })
}

export function rampNameOf(colour: Colour): RampName {
  const name = nameOf(colour)
  return name === 'black' || name === 'white' ? 'grey' : name
}

/** A colour somebody chose, with two darker and two lighter ones made for it. */
export function rampAround(colour: Colour): ColourRamp {
  const mixed = (into: number, share: number): Colour => {
    const [red, green, blue] = rgbaOf(colour).map((value) => Math.round(value + (into - value) * share))
    return colourOfRgba([red, green, blue, 255])
  }
  const colours = [mixed(0, 0.55), mixed(0, 0.28), mixed(0, 0), mixed(255, 0.35), mixed(255, 0.65)]
  return { name: rampNameOf(colour), colours }
}

/** Of colours that look alike only the one there is most of. */
function toldApart(own: ReadonlyArray<readonly [Colour, number]>): ReadonlyArray<readonly [Colour, number]> {
  const kept: Array<readonly [Colour, number]> = []
  for (const next of [...own].sort((one, other) => other[1] - one[1])) {
    if (kept.every(([colour]) => distance(colour, next[0]) >= ALIKE)) kept.push(next)
    if (kept.length === MOST) break
  }
  return kept
}

/** From the darkest to the lightest in equal parts, and of each part the colour there is most of. */
function mostUsedOfEachShade(own: ReadonlyArray<readonly [Colour, number]>): Colour[] {
  if (own.length <= RAMP_LENGTH) return own.map(([colour]) => colour)
  const shades = own.map(([colour]) => lightness(colour))
  const [darkest, lightest] = [Math.min(...shades), Math.max(...shades)]
  const partOf = (colour: Colour) =>
    Math.min(RAMP_LENGTH - 1, Math.floor(((lightness(colour) - darkest) / (lightest - darkest || 1)) * RAMP_LENGTH))
  return Array.from({ length: RAMP_LENGTH }, (_, part) =>
    own
      .filter(([colour]) => partOf(colour) === part)
      .reduce<readonly [Colour, number] | null>((best, next) => (best && best[1] >= next[1] ? best : next), null),
  ).flatMap((most) => (most ? [most[0]] : []))
}

/** `own` with those of `usual` that are least like one of them, until there are enough. */
function filledUp(own: readonly Colour[], usual: readonly Colour[]): Colour[] {
  const ramp = [...own]
  while (ramp.length < RAMP_LENGTH) {
    const away = (colour: Colour) => Math.min(...ramp.map((one) => Math.abs(lightness(one) - lightness(colour))))
    ramp.push(
      usual.filter((one) => !ramp.includes(one)).reduce((best, next) => (away(next) > away(best) ? next : best)),
    )
  }
  return ramp.sort((one, other) => lightness(one) - lightness(other))
}

function distance(one: Colour, other: Colour): number {
  const [from, to] = [rgbaOf(one), rgbaOf(other)]
  return Math.hypot(from[0] - to[0], from[1] - to[1], from[2] - to[2])
}

function lightness(colour: Colour): number {
  const [red, green, blue] = rgbaOf(colour)
  return 0.299 * red + 0.587 * green + 0.114 * blue
}
