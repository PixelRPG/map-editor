import { isSamePicture, joinedPicture, type Picture, tilesOfPicture } from '@pixelrpg/drawing'
import type { SpriteDataSet } from '@pixelrpg/engine'

import { looksBeside } from './looks-beside.ts'
import type { PieceOnSheet } from './piece-on-sheet.ts'
import { tileInLook, tilesToShow } from './pulled-looks.ts'
import {
  buildingOfPull,
  idsOfPull,
  isPlainPull,
  piecesOf,
  type PulledPicture,
  pullOf,
  trimmed,
} from './pulled-picture.ts'

/** What a picture that is pulled larger is on its sheet, beside itself: the picture never changes here. */
export type PullOnSheet = Pick<PieceOnSheet, 'building' | 'more'>

/** A building is known by its picture, so two people who say it of the same one have made one and not two. */
export const idOfPull = ({ building, sprites }: PieceOnSheet) => building?.id ?? `picture-${sprites[0].id}`

const tilesOf = ({ piece, picture }: PieceOnSheet) =>
  tilesOfPicture(picture, { width: picture.width / piece.columns, height: picture.height / piece.rows })

/** The pictures beside it, by their numbers on the sheet. */
export function picturesBeside(on: PieceOnSheet): ReadonlyMap<number, Picture> {
  const pictures = on.more ? tilesOfPicture(on.more.picture, tilesOf(on)[0]) : []
  return new Map(pictures.map((picture, at) => [on.more?.sprites[at].id ?? 0, picture]))
}

/** How it is pulled larger already; `null` where it is not, or in a way the page cannot show. */
export function pullNow(on: PieceOnSheet): PulledPicture | null {
  const { building, sprites } = on
  if (!building || !isPlainPull(building)) return null
  const tiles = tilesOf(on)
  const own = sprites.map(({ id }) => id)
  return pullOf(building, own, new Map([...own.map((id, at) => [id, tiles[at]] as const), ...picturesBeside(on)]))
}

/** The numbers of the tiles of each look besides the drawn one, by its name: which one stands for which tile of the picture. */
export function lookIds({ building }: PieceOnSheet): ReadonlyMap<string, ReadonlyMap<number, number>> {
  const [part] = building?.colours ?? []
  const [drawn, ...looks] = part?.tiles ?? []
  return new Map(looks.map((look, i) => [part.names[i + 1], new Map(look.map((id, at) => [drawn[at], id]))]))
}

/** What the tiles beside the picture of `on` have to look like for `pulled`, by their numbers on the sheet. */
export function picturesOfPull(on: PieceOnSheet, pulled: PulledPicture): ReadonlyMap<number, Picture> {
  if (!on.building) return new Map()
  const ids = idsOfPull(
    on.building,
    on.sprites.map(({ id }) => id),
  )
  const names = lookIds(on)
  const ofLooks = (pulled.looks?.all ?? []).flatMap((look) =>
    [...(names.get(look.name) ?? [])].map(([drawn, id]) => [id, tileInLook(pulled, look, ids.indexOf(drawn))] as const),
  )
  return new Map([
    ...pulled.tiles.slice(on.sprites.length).map((tile, at) => [ids[on.sprites.length + at], tile] as const),
    ...ofLooks,
  ])
}

/** One tile beside the picture, and the number it has there already. */
interface Wanted {
  readonly picture: Picture
  readonly isSolid: boolean
  readonly was?: number
}

/**
 * `pulled` as its sheet has it. A piece that is there already and looks the same keeps its number, and a tile of a look
 * does in any case: a house on a map is known by it. The others get one of `freeIds`.
 */
export function pullOnSheet(
  on: PieceOnSheet,
  pulled: PulledPicture,
  name: string,
  freeIds: (count: number) => readonly number[],
): PullOnSheet {
  const kept = trimmed(pulled)
  const pieces = wantedPieces(on, kept)
  const { looks } = kept
  const names = looks ? [looks.drawn, ...looks.all.map((one) => one.name)] : []
  const beside = looks?.all.length ? looksBeside({ ...looks, names }, tilesToShow(kept), kept.tiles.length) : null
  const before = lookIds(on)
  const own = on.sprites.map(({ id, solid }) => ({ was: id, isSolid: !!solid }))
  const drawn = [...own, ...pieces]
  const ofLooks = (beside?.more ?? []).flatMap(({ look, like }): Wanted[] => {
    const one = looks?.all[look]
    const { was, isSolid } = drawn[like]
    return one
      ? [{ picture: tileInLook(kept, one, like), isSolid, was: before.get(one.name)?.get(was ?? Number.NaN) }]
      : []
  })
  const wanted = [...pieces, ...ofLooks]
  const fresh = [...freeIds(wanted.filter(({ was }) => was === undefined).length)]
  const there = new Map(on.more?.sprites.map((sprite) => [sprite.id, sprite]))
  const sprites = wanted.map(({ was, isSolid }): SpriteDataSet => {
    const sprite = there.get(was ?? Number.NaN)
    if (sprite) return sprite
    const id = fresh.shift() ?? 0
    return { ...(isSolid && { solid: true }), id, col: id % on.across, row: Math.floor(id / on.across) }
  })
  const ids = [...on.sprites, ...sprites].map(({ id }) => id)
  const pictures = wanted.map(({ picture }) => picture)
  return {
    building: buildingOfPull(kept, name, idOfPull(on), ids, beside?.colours),
    ...(sprites.length > 0 && { more: { sprites, picture: joinedPicture(pictures, 1) } }),
  }
}

function wantedPieces(on: PieceOnSheet, kept: PulledPicture): Wanted[] {
  const own = on.sprites.length
  const ofLooks = new Set([...lookIds(on).values()].flatMap((look) => [...look.values()]))
  const free = new Map([...picturesBeside(on)].filter(([id]) => !ofLooks.has(id)))
  const columns = piecesOf(kept).all
  const shown = kept.plan.tiles[0]
  return kept.tiles.slice(own).map((picture, at) => {
    const [was] = [...free].find(([, there]) => isSamePicture(there, picture)) ?? []
    if (was !== undefined) free.delete(was)
    const row = shown.findIndex((tiles) => tiles.includes(own + at))
    const column = columns.find((x) => shown[row][x] === own + at) ?? 0
    // Nobody walks through it where nobody walks through the picture beside it.
    const beside = shown[row].slice(0, column).findLast((one) => one < own) ?? shown[row][column + 1]
    return { picture, isSolid: !!on.sprites[beside]?.solid, was }
  })
}
