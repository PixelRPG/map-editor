import { type Colour, colourOfRgba, distanceBetween, lightnessOf, rgbaOf } from './colour.ts'
import { rampNameOf } from './colour-ramps.ts'
import type { Picture } from './picture.ts'

/** What each colour of a picture becomes in another look of it; one that is not in it stays. */
export type ColourChanges = ReadonlyMap<Colour, Colour>

/** Calls `see` for each dot one sees at all, its colour as one number. */
function eachDot(
  { data, width, height, stride = width * 4 }: Picture,
  see: (colour: number, x: number, y: number) => void,
) {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * stride + x * 4
      if (data[at + 3] === 0) continue
      see(((data[at] << 24) | (data[at + 1] << 16) | (data[at + 2] << 8) | data[at + 3]) >>> 0, x, y)
    }
  }
}

const bytesOf = (number: number) => [number >>> 24, (number >>> 16) & 255, (number >>> 8) & 255, number & 255] as const

/** Where the dots of each colour are, told dot by dot. */
export function eachColour(picture: Picture, see: (colour: Colour, x: number, y: number) => void): void {
  const names = new Map<number, Colour>()
  eachDot(picture, (number, x, y) => {
    const name = names.get(number) ?? colourOfRgba(bytesOf(number))
    names.set(number, name)
    see(name, x, y)
  })
}

/** `picture` in other colours; the picture itself stays as it is. */
export function recoloured(picture: Picture, changes: ColourChanges): Picture {
  const { width, height } = picture
  const data = new Uint8Array(width * height * 4)
  const bytes = new Map<Colour, readonly number[]>()
  eachColour(picture, (colour, x, y) => {
    const now = bytes.get(colour) ?? rgbaOf(changes.get(colour) ?? colour)
    bytes.set(colour, now)
    data.set(now, (y * width + x) * 4)
  })
  return { data, width, height }
}

/** The colours `from`, the one there is most of first, as shades of `to`: what was darker than it stays darker. */
export function shadesLike(from: readonly Colour[], to: Colour): ColourChanges {
  const [first] = from
  return new Map(from.map((colour) => [colour, shadeOf(to, lightnessOf(colour) - lightnessOf(first))]))
}

function shadeOf(colour: Colour, by: number): Colour {
  const [red, green, blue, alpha] = rgbaOf(colour).map((value, i) =>
    i === 3 ? value : Math.max(0, Math.min(255, Math.round(value + by))),
  )
  return colourOfRgba([red, green, blue, alpha])
}

/** What turns the first picture of each pair into the second. Where somebody drew on one of them, what most dots say counts. */
export function changesBetween(pairs: Iterable<readonly [Picture, Picture]>): ColourChanges {
  const counts = new Map<Colour, Map<Colour, number>>()
  for (const [one, other] of pairs) {
    const then = new Map<number, Colour>()
    eachColour(other, (colour, x, y) => then.set(y * one.width + x, colour))
    eachColour(one, (colour, x, y) => {
      const now = then.get(y * one.width + x)
      if (now === undefined) return
      const own = counts.get(colour) ?? new Map<Colour, number>()
      counts.set(colour, own.set(now, (own.get(now) ?? 0) + 1))
    })
  }
  return new Map(
    [...counts].flatMap(([colour, own]) => {
      const [[most]] = [...own].toSorted(([, a], [, b]) => b - a)
      return most === colour ? [] : [[colour, most] as const]
    }),
  )
}

/**
 * `changes` for a picture somebody went on drawing: a colour that is new in it goes with the one most like it, if both
 * are of one kind. So the shadow somebody adds to a red roof is blue on the blue one.
 */
export function changesCarried(changes: ColourChanges, before: Picture, now: Picture): ColourChanges {
  const known = new Set<Colour>()
  eachColour(before, (colour) => known.add(colour))
  const fresh = new Set<Colour>()
  eachColour(now, (colour) => void (known.has(colour) || fresh.add(colour)))
  const added = [...fresh].flatMap((colour) => {
    const alike = [...changes.keys()].filter((one) => rampNameOf(one) === rampNameOf(colour))
    const [like] = alike.toSorted((a, b) => distanceBetween(a, colour) - distanceBetween(b, colour))
    const to = like && changes.get(like)
    return to ? [[colour, shadeOf(to, lightnessOf(colour) - lightnessOf(like))] as const] : []
  })
  return added.length > 0 ? new Map([...changes, ...added]) : changes
}
