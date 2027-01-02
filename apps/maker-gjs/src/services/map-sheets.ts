import type { GameProjectResource, MapData } from '@pixelrpg/engine'

import { drawnAsOne } from './drawn-sheets.ts'
import { characterSpriteSetIds, isWorldTileset } from './sprite-set-classification.ts'
import { spriteSetLabel } from './figures.ts'

/** How big a tile of the sheet is beside a square of the map. */
export type SheetFit = 'same' | 'bigger' | 'smaller'

/** A sheet the map has, and what of it is there. */
export interface MapSheet {
  readonly id: string
  readonly name: string
  readonly tiles: number
  /** The eraser puts a tile of it down. */
  readonly isFloor: boolean
}

export interface OtherSheet {
  readonly id: string
  readonly name: string
  readonly fit: SheetFit
}

/**
 * The game's sheets one could paint with and that the map does not have, in the
 * project's order. Without the starter packs, which have a shelf of their own.
 */
export function sheetsNotOnMap(
  { data, spriteSets }: Pick<GameProjectResource, 'data' | 'spriteSets'>,
  map: MapData,
  packIds: ReadonlySet<string>,
): OtherSheet[] {
  const usedByCharacter = characterSpriteSetIds(data?.entityLibrary)
  // A map without a list of its own paints with the sheets of the project.
  const onMap = new Set((map.spriteSets ?? data?.spriteSets ?? []).map(({ id }) => id))
  return (data?.spriteSets ?? []).flatMap(({ id }) => {
    const sheet = spriteSets.get(id)?.data
    if (!sheet || onMap.has(id) || packIds.has(id) || !isWorldTileset(sheet.kind, usedByCharacter.has(id))) return []
    const size = Math.max(sheet.spriteWidth - map.tileWidth, sheet.spriteHeight - map.tileHeight)
    return [{ id, name: spriteSetLabel(id, sheet), fit: size > 0 ? 'bigger' : size < 0 ? 'smaller' : 'same' }]
  })
}

/** The same as somebody is offered them: all that they drew is one. */
export const offeredSheets = (sheets: readonly OtherSheet[]): OtherSheet[] =>
  // Where they differ there is nothing to say of all of them.
  drawnAsOne(sheets, ([first, ...more]) => ({ fit: more.every(({ fit }) => fit === first.fit) ? first.fit : 'same' }))

/** The sheets of a map as they are listed: all that somebody drew is one, and in use as soon as one of them is. */
export const listedSheets = (sheets: readonly MapSheet[]): MapSheet[] =>
  drawnAsOne(sheets, (drawn) => ({
    tiles: drawn.reduce((sum, { tiles }) => sum + tiles, 0),
    isFloor: drawn.some(({ isFloor }) => isFloor),
  }))

/** The sheets of the map, in its order, with how many tiles of each lie there. */
export function sheetsOfMap(
  { spriteSets }: Pick<GameProjectResource, 'spriteSets'>,
  map: Pick<MapData, 'spriteSets' | 'floor'>,
  countTiles: (spriteSetId: string) => number,
): MapSheet[] {
  return (map.spriteSets ?? []).map(({ id }) => ({
    id,
    name: spriteSetLabel(id, spriteSets.get(id)?.data),
    tiles: countTiles(id),
    isFloor: map.floor?.spriteSetId === id,
  }))
}
