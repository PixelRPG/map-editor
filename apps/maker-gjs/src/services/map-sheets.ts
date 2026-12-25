import type { GameProjectResource, MapData } from '@pixelrpg/engine'

import { characterSpriteSetIds, isCharacterSpriteSet } from './sprite-set-classification.ts'

/** How big a tile of the sheet is beside a square of the map. */
export type SheetFit = 'same' | 'bigger' | 'smaller'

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
    if (!sheet || onMap.has(id) || packIds.has(id) || isCharacterSpriteSet(sheet.kind, usedByCharacter.has(id)))
      return []
    const size = Math.max(sheet.spriteWidth - map.tileWidth, sheet.spriteHeight - map.tileHeight)
    return [{ id, name: sheet.name || id, fit: size > 0 ? 'bigger' : size < 0 ? 'smaller' : 'same' }]
  })
}
