import {
  namedBuildingsOf,
  type NamedBuilding,
  buildingStamp,
  firstGidOfAdded,
  getSpriteGidSpan,
  type MapData,
  pictureOfBuilding,
  picturesOfBuildings,
  tilesBesidePictures,
  pieceOfSprite,
  spriteOfPiece,
  type SpriteSetData,
  type SpriteSetResource,
  terrainIndexOf,
} from '@pixelrpg/engine'

import { READY_MADE_SHEET } from '../../services/starter-cells.ts'
import { ownCopyOf } from '../../services/starter-names.ts'
import { attachSpriteSetReference, mapReferenceForSpriteSet } from '../../services/starter-packs.ts'
import { type ColouredBuilding, inColours } from './building-colours.ts'
import { refuse } from './faults.ts'
import type { Paint, Sheets } from './map-canvas.ts'
import { namesLike } from './near-words.ts'

/** The word that takes away what stands there. */
export const NOTHING = 'nothing'

const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

const firstOf = (names: readonly string[], most: number): string =>
  names.length > most ? `${names.slice(0, most).join(', ')} and ${names.length - most} more` : names.join(', ')

/** What one can paint on a map with, by the names its sheets have for it. */
export class Palette {
  private readonly own: readonly SpriteSetData[]
  /** The other sheets of the game whose tiles fit. One of them comes on the map with the first tile of it. */
  private readonly others: readonly SpriteSetData[]

  constructor(
    private readonly map: MapData,
    private readonly sheets: Sheets,
  ) {
    const onMap = new Set(map.spriteSets?.map(({ id }) => id))
    const all = [...sheets.values()].flatMap(({ data }) => (data && data.kind !== 'character' ? [data] : []))
    this.own = all.filter(({ id }) => onMap.has(id))
    this.others = all.filter(
      ({ id, spriteWidth, spriteHeight }) =>
        !onMap.has(id) && spriteWidth === map.tileWidth && spriteHeight === map.tileHeight,
    )
  }

  /** `"Path"`, `"garden:Path"` or `"garden#188"`; one of the map comes before one of another sheet. */
  find(name: string, at: string): Paint {
    const text = name.trim()
    if (isSame(text, NOTHING)) return { kind: 'nothing', name: NOTHING }
    const [, sheetId, sign, rest = ''] = /^([^#:]+)([#:])(.+)$/.exec(text) ?? []
    const paint = sign ? this.inSheet(sheetId, sign, rest.trim(), name, at) : this.anywhere(text, at)
    this.bring(paint)
    return paint
  }

  /** All names there are for this map, for whoever asks: grounds, then pictures of several tiles, then tiles. */
  told(): string {
    const more = this.others.map(({ id }) => id).join(', ')
    const own = this.ofItsOwn()
    return [...(own ? [own] : []), ...(more ? [`Not on this map yet, "sheet:Name" brings them: ${more}.`] : [])].join(
      '\n',
    )
  }

  /** Those of the sheets it draws from already, `most` of each kind. */
  ofItsOwn(most = Number.POSITIVE_INFINITY): string {
    const lines = this.own.map((sheet) => {
      const all = this.paintsOf(sheet)
      const named = (kind: Paint['kind']) => [
        ...new Set(all.flatMap((one) => (one.kind === kind && one.name ? [one.name] : []))),
      ]
      const parts = [
        ['buildings as big as their box', named('building')],
        ['grounds whose edges join', named('terrain')],
        ['pictures of several tiles', named('piece')],
        ['tiles', named('tile')],
      ] as const
      const words = parts.flatMap(([title, names]) => (names.length > 0 ? [`${title}: ${firstOf(names, most)}`] : []))
      return `${sheet.id} has ${words.join('; ')}.`
    })
    return lines.join('\n')
  }

  private inSheet(sheetId: string, sign: string, rest: string, name: string, at: string): Paint {
    const all = [...this.own, ...this.others]
    const sheet = all.find(({ id }) => isSame(id, sheetId))
    if (!sheet) {
      return refuse(
        at,
        `there is no sheet "${sheetId}" for this map. Sheets: ${namesLike(
          sheetId,
          all.map(({ id }) => id),
        )}`,
      )
    }
    if (sign === ':') return this.oneOf(sheet, rest, at) ?? this.unknown(name, [sheet], at)
    const spriteId = Number(rest)
    const sprite = sheet.sprites.find(({ id }) => id === spriteId)
    if (!sprite) return refuse(at, `the sheet "${sheet.id}" has no picture ${rest}`)
    const piece = pieceOfSprite(sheet, spriteId)?.piece
    const called = sprite.name ?? `${sheet.id}#${spriteId}`
    // The picture of a building is the building in its smallest size, whichever way somebody names it.
    const set = piece && picturesOfBuildings(sheet).has(piece) && this.sheets.get(sheet.id)
    const building = set && buildingsOf(set).find((one) => pictureOfBuilding(sheet, one.stamp.building.plan) === piece)
    if (building) return building
    if (piece) return { kind: 'piece', name: called, spriteSetId: sheet.id, piece }
    return { kind: 'tile', name: called, sprite: { spriteSetId: sheet.id, spriteId }, isAnyOfTheName: false }
  }

  private anywhere(name: string, at: string): Paint {
    for (const sheets of [this.own, this.others]) {
      const found = sheets.flatMap((sheet) => {
        const paint = this.oneOf(sheet, name, at)
        return paint ? [{ sheet, paint, there: this.countOf(sheet.id, paint.name) }] : []
      })
      const [most, next] = found.sort((a, b) => b.there - a.there)
      if (!most) continue
      if (!next || most.there > next.there) return most.paint
      const which = found.map(({ sheet, paint }) => `"${sheet.id}:${paint.name}"`).join(', ')
      return refuse(at, `several sheets have "${name}". Say which: ${which}`)
    }
    return this.unknown(name, this.own.length > 0 ? this.own : this.others, at)
  }

  private unknown(name: string, sheets: readonly SpriteSetData[], at: string): never {
    const names = sheets.flatMap((sheet) => this.paintsOf(sheet).flatMap((one) => one.name || []))
    const word = name.split(':').at(-1) ?? name
    return refuse(at, `nothing to paint with is called "${name}". There are: ${namesLike(word, names)}`)
  }

  /** All of `sheet`, and the buildings that are made of it. */
  private paintsOf(sheet: SpriteSetData): readonly Paint[] {
    const set = this.sheets.get(sheet.id)
    return [...(set ? buildingsOf(set) : []), ...paintsOf(sheet)]
  }

  /** A building before a ground, a ground before a picture, a picture before a tile; of several tiles the one the map has most of. */
  private oneOf(sheet: SpriteSetData, name: string, at: string): Paint | undefined {
    const called = this.paintsOf(sheet).filter((one) => isSame(one.name, name))
    const [first] = called
    if (!first) {
      const set = this.sheets.get(sheet.id)
      return set && inColours(buildingsOf(set), name, at)
    }
    if (first.kind !== 'tile') return first
    const counts = Map.groupBy(
      this.map.layers.flatMap(({ sprites = [] }) => sprites).filter(({ spriteSetId }) => spriteSetId === sheet.id),
      ({ spriteId }) => spriteId,
    )
    const often = (one: Paint) => (one.kind === 'tile' ? (counts.get(one.sprite.spriteId)?.length ?? 0) : 0)
    return called.toSorted((a, b) => often(b) - often(a))[0]
  }

  private countOf(sheetId: string, name: string): number {
    const sprites = this.sheets.get(sheetId)?.data?.sprites ?? []
    const ids = new Set(sprites.filter((one) => one.name === name).map(({ id }) => id))
    return this.map.layers
      .flatMap(({ sprites: there = [] }) => there)
      .filter(({ spriteSetId, spriteId }) => spriteSetId === sheetId && ids.has(spriteId)).length
  }

  private bring(paint: Paint): void {
    const id = sheetOf(paint)
    if (id !== null) bringSheet(this.map, id, this.sheets)
  }
}

/** Lets `map` draw from a sheet of the game, if it does not yet. */
export function bringSheet(map: MapData, id: string, sheets: Sheets): void {
  const { spriteSets = [] } = map
  if (spriteSets.some((one) => one.id === id)) return
  const span = (one: string) => {
    const sheet = sheets.get(one)
    return sheet?.data ? getSpriteGidSpan(sheet) : 0
  }
  const reference = mapReferenceForSpriteSet(id, firstGidOfAdded(id, spriteSets, span))
  map.spriteSets = [...attachSpriteSetReference(spriteSets, reference)]
}

/** The sheet it is drawn from, `null` for what takes away. */
function sheetOf(paint: Paint): string | null {
  switch (paint.kind) {
    case 'terrain':
      return paint.terrain.spriteSetId
    case 'tile':
      return paint.sprite.spriteSetId
    case 'piece':
      return paint.spriteSetId
    case 'building':
      return paint.stamp.building.spriteSetId
    case 'nothing':
      return null
  }
}

export type BuildingPaint = Extract<Paint, { readonly kind: 'building' }> & ColouredBuilding

const planned = new WeakMap<SpriteSetData, readonly NamedBuilding[]>()

/** What one pulls to any size in the maker: the buildings of `set`, also those an older game's copy of the starter's sheet borrows. */
export function plansOf(set: SpriteSetResource): readonly NamedBuilding[] {
  let all = planned.get(set.data)
  if (!all) {
    all = namedBuildingsOf(ownCopyOf(READY_MADE_SHEET, set) ?? set.data)
    planned.set(set.data, all)
  }
  return all
}

/** The same as something to paint with. */
export const buildingsOf = (set: SpriteSetResource): readonly BuildingPaint[] =>
  plansOf(set).map(({ name, plan, parts }) => {
    const stamp = buildingStamp({ plan, spriteSetId: set.data.id })
    return { kind: 'building', name, stamp, parts }
  })

/** Whether one can paint with something of `set` that is called `name`. */
export const hasPaint = (set: SpriteSetResource, name: string): boolean =>
  [...buildingsOf(set), ...paintsOf(set.data)].some((one) => isSame(one.name, name))

const known = new WeakMap<SpriteSetData, readonly Paint[]>()

/** Everything of a sheet one can paint with. */
function paintsOf(sheet: SpriteSetData): readonly Paint[] {
  const before = known.get(sheet)
  if (before) return before
  const { id: spriteSetId, terrains = [], sprites } = sheet
  // A building is one thing, also where its smallest size is a picture of the sheet.
  const pieces = (sheet.pieces ?? []).filter((piece) => !picturesOfBuildings(sheet).has(piece))
  const inTerrain = terrainIndexOf(sheet)
  const ofBuilding = tilesBesidePictures(sheet)
  const nameOf = (spriteId: number) => sprites.find(({ id }) => id === spriteId)?.name ?? ''
  const all: Paint[] = [
    ...terrains.map(({ id, name }) => ({
      kind: 'terrain' as const,
      name: name ?? id,
      terrain: { spriteSetId, terrainId: id },
    })),
    ...pieces.map((piece) => {
      const name = nameOf(spriteOfPiece(sheet, piece, 0, 0))
      return { kind: 'piece' as const, name, spriteSetId, piece }
    }),
    ...sprites
      .filter(({ id }) => !inTerrain.has(id) && !ofBuilding.has(id) && !pieceOfSprite(sheet, id))
      .map(({ id, name = '' }) => ({
        kind: 'tile' as const,
        name,
        sprite: { spriteSetId, spriteId: id },
        isAnyOfTheName: true,
      })),
  ]
  known.set(sheet, all)
  return all
}
