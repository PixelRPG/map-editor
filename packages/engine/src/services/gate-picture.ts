import { MapEditorComponent, type TileSpriteRef } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isAboveHero, pieceOfSprite, spriteOfPiece } from '../resource/sheet-piece.ts'
import type { TileCoord } from './actor-tile.ts'
import { getSpritesAt } from './map-editor-shadow.service.ts'

/**
 * What is drawn where a gate stands during a run.
 *
 * Somebody puts a gate into a row of trees and leaves the tree there. Open or
 * shut, the gate would have a tree in it. So what is in the way on its cell and
 * lets the ground show through is left out, open or shut, so that nothing but
 * the gate changes when it opens. A tile without a hole, like the wall of a
 * house around its door, stays: without it nobody knows what would be there.
 *
 * Of a tree higher than a tile, the crown right above goes with its trunk. The
 * tip of the tree below the gate goes too where it reaches over it: it would
 * hide the gate and whoever stands in it.
 */
export function withoutTreesInGates(
  refs: TileSpriteRef[],
  map: MapResource,
  { x, y }: { readonly x: number; readonly y: number },
): TileSpriteRef[] {
  if (!map.hasGates) return refs
  return refs.filter((ref) => {
    if (map.hasGate(x, y) && growsHere(map, ref)) return false
    const trunk = trunkOf(map, ref)
    if (!trunk || !map.hasGate(x, y + trunk.below)) return true
    return !refsAt(map, x, y + trunk.below).some(
      (other) => other.spriteId === trunk.spriteId && other.spriteSetId === ref.spriteSetId && growsHere(map, other),
    )
  })
}

/**
 * The cells a gate at `(tileX, tileY)` changes the picture of: its own and
 * those with the crown of a tree in it. None where no tree is, which is nearly
 * every gate, so that nothing is drawn anew for those.
 */
export function cellsWithTreeInGate(map: MapResource, tileX: number, tileY: number): TileCoord[] {
  const trees = refsAt(map, tileX, tileY).filter((ref) => growsHere(map, ref))
  if (trees.length === 0) return []
  const rows = trees.map(({ spriteSetId, spriteId }) => {
    const found = pieceOfSprite(map.getSpriteSetResource(spriteSetId)?.data, spriteId)
    return found && found.y === (found.piece.above ?? 0) ? found.y : 0
  })
  return Array.from({ length: Math.max(0, ...rows) + 1 }, (_, i) => ({ tileX, tileY: tileY - i }))
}

/** Whether a sprite is in the way, or a crown, and one sees the ground around it. */
function growsHere(map: MapResource, { spriteSetId, spriteId, solid }: TileSpriteRef): boolean {
  const sheet = map.getSpriteSetResource(spriteSetId)
  const isInTheWay = map.blocksAsPainted(spriteSetId, spriteId, solid) || isAboveHero(sheet?.data, spriteId)
  return isInTheWay && !!sheet?.hasHoles(spriteId)
}

/** For a part of a picture above the hero: the tile that stands on the ground below it, and how far down. */
function trunkOf(map: MapResource, { spriteSetId, spriteId }: TileSpriteRef) {
  const sheet = map.getSpriteSetResource(spriteSetId)?.data
  const found = pieceOfSprite(sheet, spriteId)
  const above = found?.piece.above ?? 0
  if (!sheet || !found || found.y >= above) return null
  return { below: above - found.y, spriteId: spriteOfPiece(sheet, found.piece, found.x, above) }
}

function refsAt(map: MapResource, x: number, y: number): TileSpriteRef[] {
  return [...map.tileMaps()].flatMap((tileMap) => {
    const editor = tileMap.get(MapEditorComponent)
    return editor ? getSpritesAt(editor, x, y) : []
  })
}
