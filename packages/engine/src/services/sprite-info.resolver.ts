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

/** Room for one sheet: 65536 tiles, and as many such places below 2^31. */
const SHEET_PLACE = 0x10000
const SHEET_PLACES = 0x7fff

/** From here on a number says where its sheet begins and which tile of it is meant, each for itself. */
const APART = 2 ** 32

/** The numbers one sheet has on a map. */
export interface TileNumbers {
  /** The number the map has for a tile of the sheet. */
  toMap(spriteId: number): number
  /** The other way round; `null` for a number of another sheet. */
  toSheet(tileId: number): number | null
}

/**
 * The numbers of a sheet on a map with the sheets `references`; from 1 when it is none of them. The sheets of a map can lie
 * side by side, and one of them can grow later: a new picture on it would get
 * the number that the first tile of the next sheet has. So a tile that no longer
 * fits before the next one gets a number apart from all others. No number that
 * a tile has already ever changes, for a brush or a friend's stroke may hold it.
 */
export function tileNumbers(spriteSetId: string, references: readonly Partial<SpriteSetReference>[] = []): TileNumbers {
  const first = references.find(({ id }) => id === spriteSetId)?.firstGid ?? 1
  const next = references.reduce(
    (least, { firstGid = 0 }) => (firstGid > first && firstGid < least ? firstGid : least),
    Number.POSITIVE_INFINITY,
  )
  const apart = APART + first * SHEET_PLACE
  return {
    toMap: (spriteId) => (first + spriteId < next ? first + spriteId : apart + spriteId),
    toSheet(tileId) {
      const spriteId = tileId - (tileId < APART ? first : apart)
      const end = tileId < APART ? next - first : SHEET_PLACE
      return spriteId >= 0 && spriteId < end ? spriteId : null
    },
  }
}

/**
 * The `firstGid` of a sheet that is put on a map which exists. Two people may
 * each put one on the same map before they hear of each other, and a stroke
 * travels as these numbers. So the place follows from the sheet's id alone, not
 * from what is there already; only a place that is taken gives the next one.
 */
export function firstGidOfAdded(
  id: string,
  references: readonly SpriteSetReference[],
  spanOf: (id: string) => number,
): number {
  const room = Math.max(SHEET_PLACE, spanOf(id))
  const isTaken = (first: number) =>
    references.some((ref) => {
      const from = hasFirstGid(ref) ? ref.firstGid : 1
      // One that is not loaded may be of any size.
      return first < from + (spanOf(ref.id) || SHEET_PLACE) && from < first + room
    })
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  for (let place = 0; place < SHEET_PLACES; place++) {
    const first = (1 + ((hash + place) % (SHEET_PLACES - 1))) * SHEET_PLACE
    if (!isTaken(first)) return first
  }
  return nextFirstGid(references, spanOf)
}

/**
 * Two sheets that two people put on a map in the same moment can have got the
 * same place, about once in 32,766 times. The one whose id comes later in the
 * alphabet moves on, so everybody who has the same sheets gets the same
 * numbers. Painted tiles name their sheet and need no change.
 */
export function withOwnPlaces(references: readonly SpriteSetReference[]): SpriteSetReference[] {
  const isPlace = (first: number) =>
    Number.isInteger(first / SHEET_PLACE) && first >= SHEET_PLACE && first < SHEET_PLACES * SHEET_PLACE
  const taken = new Set(references.map(({ firstGid }) => firstGid))
  const seen = new Set<number>()
  const moved = new Map<string, number>()
  // The list can come from a friend's app, so all sheets together look at each place once and no more.
  let looked = 0
  const freeAfter = (first: number): number => {
    while (looked < SHEET_PLACES) {
      looked++
      const place = (1 + ((first / SHEET_PLACE - 1 + looked) % (SHEET_PLACES - 1))) * SHEET_PLACE
      if (!taken.has(place)) return place
    }
    return first
  }
  for (const { id, firstGid } of [...references].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (!isPlace(firstGid) || !seen.has(firstGid)) {
      seen.add(firstGid)
      continue
    }
    const place = freeAfter(firstGid)
    taken.add(place)
    moved.set(id, place)
  }
  return references.map((ref) => ({ ...ref, firstGid: moved.get(ref.id) ?? ref.firstGid }))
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

    const spriteId = tileNumbers(spriteSetId, mapData.spriteSets).toSheet(tileId)
    if (spriteId !== null && spriteExists(spriteSetResource, spriteId)) return { spriteSetId, spriteId }
  }

  // A sheet that is still on its way: the stroke is kept, and drawn when the sheet is here.
  for (const { id, firstGid } of mapData.spriteSets) {
    if (spriteSetResources.has(id) || !hasFirstGid({ firstGid })) continue
    const spriteId = tileNumbers(id, mapData.spriteSets).toSheet(tileId)
    if (spriteId !== null) return { spriteSetId: id, spriteId }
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
  return tileNumbers(spriteSetId, mapResource.mapData?.spriteSets).toMap(localSpriteId)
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
