import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetReference } from '../types/reference/SpriteSetReference.ts'
import type { SpriteIndex } from '../types/SpriteIndex.ts'
import { isValidTileId } from './sprite.validator.ts'

/**
 * The gid extent a sprite set occupies: `maxLocalId + 1`, NOT a count —
 * sprite ids are sparse, so the span can exceed the number of sprites.
 * Used to compute `lastGid = firstGid + span - 1`. Uses `reduce` rather
 * than `Math.max(...ids)`, which would spread every id as a call arg and
 * RangeError on a very large sprite set.
 */
export function getSpriteGidSpan(spriteSetResource: Pick<SpriteIndex, 'data'>): number {
  return spriteSetResource.data.sprites.reduce((span, { id }) => (id >= span ? id + 1 : span), 0)
}

/**
 * Asks the definitions, never the loaded graphics: a set whose picture did
 * not load has none, and a tile painted from it would be dropped in silence.
 */
function spriteExists(spriteSetResource: Pick<SpriteIndex, 'data'>, spriteId: number): boolean {
  return spriteSetResource.data.sprites.some(({ id }) => id === spriteId)
}

/** Tile ids count from 1: 0 paints nothing. */
function hasFirstGid({ firstGid }: Partial<SpriteSetReference>): boolean {
  return Number.isInteger(firstGid) && (firstGid as number) > 0
}

/**
 * The next free `firstGid` behind `references`: one past the highest global
 * tile id any of them takes. `spanOf` answers how many ids a set takes, 0 when
 * it is not loaded.
 */
export function nextFirstGid(references: readonly SpriteSetReference[], spanOf: (id: string) => number): number {
  let next = 1
  for (const ref of references) {
    const start = hasFirstGid(ref) ? ref.firstGid : next
    next = Math.max(next, start + spanOf(ref.id))
  }
  return next
}

/**
 * Give every reference without a `firstGid` a free one, in place. Without it no
 * tile of the set can be painted on the map: maps made with "New map" were once
 * saved that way. The ids that are there stay, and the answer depends on the
 * map alone, so everybody in a shared session comes to the same ids.
 */
export function fillMissingFirstGids(references: SpriteSetReference[], spanOf: (id: string) => number): void {
  for (const ref of references) {
    if (!hasFirstGid(ref)) ref.firstGid = nextFirstGid(references.filter(hasFirstGid), spanOf)
  }
}

interface SpriteSetReferenceLike {
  id?: string
  firstGid?: number
}

/**
 * Find sprite set ID and sprite ID for a given global tile ID.
 *
 * @param mapResource The MapResource to search
 * @param tileId The global tile ID to find
 * @returns Object with spriteSetId and spriteId, or null if not found
 */
export function findSpriteInfoForTileId(
  mapResource: MapResource,
  tileId: number,
): { spriteSetId: string; spriteId: number } | null {
  if (!isValidTileId(tileId)) return null

  const spriteSetResources = mapResource.getAllSpriteSetResources()
  const mapData = mapResource.mapData

  if (!mapData?.spriteSets) {
    console.warn('[SpriteInfoResolver] Invalid map resource data')
    return null
  }

  for (const [spriteSetId, spriteSetResource] of spriteSetResources) {
    const spriteSetRef = findSpriteSetRef(mapData, spriteSetId)
    if (!spriteSetRef?.firstGid || typeof spriteSetRef.firstGid !== 'number') {
      continue
    }

    const firstGid = spriteSetRef.firstGid
    const lastGid = firstGid + getSpriteGidSpan(spriteSetResource) - 1

    if (tileId >= firstGid && tileId <= lastGid) {
      const localSpriteId = tileId - firstGid

      if (spriteExists(spriteSetResource, localSpriteId)) {
        return {
          spriteSetId: spriteSetId,
          spriteId: localSpriteId,
        }
      }
    }
  }

  console.warn(`[SpriteInfoResolver] Could not find sprite info for tileId ${tileId} in any sprite set`)
  return null
}

/**
 * Inverse of {@link findSpriteInfoForTileId}: turn a `(spriteSetId,
 * localSpriteId)` pair back into the global tile id used by
 * `ActiveTileComponent` / paint commands.
 *
 * Used by the eyedropper path: when the user clicks a tile we have
 * the sprite ref from `MapEditorComponent` (which stores local ids
 * + sprite-set id), and need to push it back into
 * `ActiveTileComponent` whose `spriteId` is the *global* form.
 *
 * Returns `null` when the map data doesn't reference the requested
 * sprite set, or when the sprite set's `firstGid` is missing /
 * non-numeric (malformed project file).
 */
export function findTileIdForSpriteInfo(
  mapResource: MapResource,
  spriteSetId: string,
  localSpriteId: number,
): number | null {
  const ref = findSpriteSetRef(mapResource.mapData, spriteSetId)
  if (typeof ref?.firstGid !== 'number') return null
  return ref.firstGid + localSpriteId
}

/**
 * Find a map's reference entry for the given sprite-set id. Shared by the
 * tile-id ↔ sprite-info conversions above.
 */
function findSpriteSetRef(mapData: MapResource['mapData'], spriteSetId: string): SpriteSetReferenceLike | undefined {
  return mapData?.spriteSets?.find((ref: SpriteSetReferenceLike) => ref?.id === spriteSetId) as
    | SpriteSetReferenceLike
    | undefined
}
