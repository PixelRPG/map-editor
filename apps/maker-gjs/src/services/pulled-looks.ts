import {
  changeBetween,
  changesBetween,
  type ColourChanges,
  isSamePicture,
  type Picture,
  recoloured,
} from '@pixelrpg/drawing'
import type { SheetBuilding } from '@pixelrpg/engine'

import type { PulledPicture } from './pulled-picture.ts'

/** A picture in other colours. What it changes holds for every tile of it, so also for one that comes later. */
export interface Look {
  readonly name: string
  readonly changes: ColourChanges
  /** Tiles somebody drew on in this look alone, by their place in the picture. */
  readonly own?: ReadonlyMap<number, Picture>
}

/** All looks of one picture besides the one it is drawn in, and what the sheet calls them. */
export interface PulledLooks {
  readonly id: string
  readonly name: string
  /** What the look it is drawn in is called. */
  readonly drawn: string
  readonly all: readonly Look[]
}

/** One tile of it in a look. */
export const tileInLook = ({ tiles }: Pick<PulledPicture, 'tiles'>, { changes, own }: Look, at: number): Picture =>
  own?.get(at) ?? recoloured(tiles[at], changes)

/** All tiles of it in one look. */
export const inLook = (pulled: PulledPicture, look: Look): PulledPicture => ({
  plan: pulled.plan,
  tiles: pulled.tiles.map((_tile, at) => tileInLook(pulled, look, at)),
})

/** The looks `building` has, read from its tiles; `ids` are those of `pulled`, and `pictures` all there are. */
export function looksOf(
  { colours }: SheetBuilding,
  { tiles }: PulledPicture,
  ids: readonly number[],
  pictures: ReadonlyMap<number, Picture>,
): PulledLooks | undefined {
  if (!colours?.length) return undefined
  const [{ id, name, names, tiles: looks }] = colours
  const places = looks[0].map((one) => ids.indexOf(one))
  const all = looks.slice(1).flatMap((look, i): Look[] => {
    const pairs = places.flatMap((at, k) => {
      const picture = pictures.get(look[k])
      return at < 0 || !picture ? [] : [[at, picture] as const]
    })
    // One that lost a tile is none in the app either.
    if (pairs.length < look.length) return []
    const changes = changesBetween(pairs.map(([at, picture]) => [tiles[at], picture]))
    const own = pairs.filter(([at, picture]) => !isSamePicture(recoloured(tiles[at], changes), picture))
    return [{ name: names[i + 1], changes, ...(own.length > 0 && { own: new Map(own) }) }]
  })
  return { id, name, drawn: names[0], all }
}

/** Its tiles, the one that tells the looks apart best first: it stands for a look where there is room for one tile. */
export function tilesToShow(pulled: PulledPicture): number[] {
  const all = pulled.looks?.all.map((look) => inLook(pulled, look).tiles) ?? []
  const told = pulled.tiles.map((tile, at) => Math.min(...all.map((tiles) => changedDots(tile, tiles[at]))))
  const best = told.indexOf(Math.max(...told))
  return [best, ...told.keys().filter((at) => at !== best)]
}

const changedDots = (one: Picture, other: Picture): number => changeBetween(one, other).cells?.length ?? 0
