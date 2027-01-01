import { isSeeThrough } from './colour-kinds.ts'
import { type ColourRamp, rampNameOf, type RampName } from './colour-ramps.ts'
import { type Colour, lightnessOf, rgbaOf } from './colour.ts'
import type { Size } from './drawing.ts'
import type { Picture } from './picture.ts'
import { type ColourChanges, eachColour, shadesLike } from './recolour.ts'
import type { TileOfPicture } from './what-fits.ts'

/** What of a drawn house can have another colour. */
export type HousePart = 'roof' | 'wall' | 'door'
export const HOUSE_PARTS: readonly HousePart[] = ['roof', 'wall', 'door']

/** The colours each part is drawn in, the one there is most of first. A part that was not found is not in it. */
export type HouseParts = Partial<Record<HousePart, readonly Colour[]>>

/** A house in other colours: a kind of colour for a part, or one somebody chose. */
export type HouseLook = Partial<Record<HousePart, RampName | Colour>>

/** How much of a strong colour makes up for how light it is. */
const STRENGTH_COUNTS = 0.3
/** From the top, as a share of the height: a roof is above it and a wall below. */
const EAVES = 0.44
/** Less of the picture than this is a chimney and no roof. */
const LEAST_SHARE = 0.05

/** Lines are as dark as this. The shade of a dark roof is lighter, though elsewhere it might be a line. */
const LINE = 56

interface Seen {
  readonly colour: Colour
  count: number
  /** All its rows together. */
  rows: number
  inDoor: number
}

/**
 * Roof, wall and door of a house with its door at `door`, told apart by where each colour is. A colour belongs to a
 * part as a whole: where roof and wall are drawn in the same one, only one of them is found.
 */
export function housePartsOf(picture: Picture, tile: Size, door: TileOfPicture): HouseParts {
  const seen = new Map<Colour, Seen>()
  let dots = 0
  eachColour(picture, (colour, x, y) => {
    dots++
    const one = seen.get(colour) ?? { colour, count: 0, rows: 0, inDoor: 0 }
    one.count++
    one.rows += y
    if (Math.floor(x / tile.width) === door.x && Math.floor(y / tile.height) === door.y) one.inDoor++
    seen.set(colour, one)
  })
  const all = [...seen.values()].filter(({ colour }) => !isSeeThrough(colour) && lightnessOf(colour) > LINE)
  const isInDoor = ({ inDoor, count }: Seen) => inDoor > count / 2
  const isAbove = ({ rows, count }: Seen) => rows / count < picture.height * EAVES
  const beside = all.filter((one) => !isInDoor(one))
  return {
    ...partOf('roof', beside.filter(isAbove), dots * LEAST_SHARE),
    ...partOf(
      'wall',
      beside.filter((one) => !isAbove(one)),
      dots * LEAST_SHARE,
    ),
    ...partOf('door', all.filter(isInDoor), 0),
  }
}

/** The colour there is most of, and its shades. */
function partOf(part: HousePart, seen: readonly Seen[], least: number): HouseParts {
  const kinds = [...Map.groupBy(seen, ({ colour }) => rampNameOf(colour)).values()].map((own) => ({
    own: own.toSorted((a, b) => b.count - a.count),
    count: own.reduce((sum, { count }) => sum + count, 0),
  }))
  const [most] = kinds.toSorted((a, b) => b.count - a.count)
  return most && most.count >= least ? { [part]: most.own.map(({ colour }) => colour) } : {}
}

const isOwnColour = (one: RampName | Colour): one is Colour => one.startsWith('#')

/** What kind of colour a part has in a look. */
export const kindOf = (one: RampName | Colour): RampName => (isOwnColour(one) ? rampNameOf(one) : (one as RampName))

/** What `look` changes on a house with these parts; of a kind it takes the shade that is as light as the part is now. */
export function changesOfLook(parts: HouseParts, look: HouseLook, ramps: readonly ColourRamp[]): ColourChanges {
  return new Map(
    HOUSE_PARTS.flatMap((part) => {
      const [from, wanted] = [parts[part] ?? [], look[part]]
      if (from.length === 0 || !wanted) return []
      const to = isOwnColour(wanted) ? wanted : shadeAsLight(ramps, wanted, from[0])
      return to ? [...shadesLike(from, to)] : []
    }),
  )
}

/** As light as `like`, but rather a little off than so pale that one has to guess which colour it is. */
function shadeAsLight(ramps: readonly ColourRamp[], name: RampName, like: Colour): Colour | undefined {
  const off = (colour: Colour) =>
    Math.abs(lightnessOf(colour) - lightnessOf(like)) - (name === 'grey' ? 0 : strengthOf(colour) * STRENGTH_COUNTS)
  return ramps.find((ramp) => ramp.name === name)?.colours.toSorted((a, b) => off(a) - off(b))[0]
}

/** How far a colour is from grey, 0 to 255. */
function strengthOf(colour: Colour): number {
  const channels = rgbaOf(colour).slice(0, 3)
  return Math.max(...channels) - Math.min(...channels)
}

/** In the order they are offered in. */
const LOOKS: readonly HouseLook[] = [
  { roof: 'blue' },
  { roof: 'green' },
  { roof: 'violet', door: 'yellow' },
  { wall: 'blue' },
  { roof: 'orange', wall: 'green' },
  { roof: 'grey', door: 'red' },
  { roof: 'red' },
  { wall: 'yellow' },
  { roof: 'violet' },
  { roof: 'grey' },
  { door: 'red' },
  { door: 'blue' },
  { door: 'green' },
]

/** So many at most of {@link looksForHouse} are on offer. */
export const LOOKS_ON_OFFER = 6

/** Looks that fit a house with these parts: each changes something one sees, and its roof never looks like its wall. */
export function looksForHouse(parts: HouseParts): readonly HouseLook[] {
  const now = (part: HousePart) => parts[part] && rampNameOf(parts[part][0])
  const fitting = LOOKS.filter((look) => {
    const named = HOUSE_PARTS.filter((part) => look[part])
    const then = (part: HousePart) => (look[part] ? kindOf(look[part]) : now(part))
    return named.every((part) => parts[part] && look[part] !== now(part)) && then('roof') !== then('wall')
  })
  const isLike = (one: HouseLook, other: HouseLook) => one.roof === other.roof && one.wall === other.wall
  return fitting.filter(
    (look, at) => (!look.roof && !look.wall) || !fitting.slice(0, at).some((other) => isLike(look, other)),
  )
}

const PALE = 0.25

/** The picture with all pale but one part, for whoever chooses a colour for it. */
export function onlyPart(picture: Picture, colours: readonly Colour[]): Picture {
  const { width, height } = picture
  const data = new Uint8Array(width * height * 4)
  const own = new Set(colours)
  eachColour(picture, (colour, x, y) => {
    const [red, green, blue, alpha] = rgbaOf(colour)
    data.set([red, green, blue, own.has(colour) ? alpha : Math.round(alpha * PALE)], (y * width + x) * 4)
  })
  return { data, width, height }
}
