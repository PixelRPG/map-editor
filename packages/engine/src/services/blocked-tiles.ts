import { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isAboveHero } from '../resource/sheet-piece.ts'
import { spriteCollisionRef, type TileCollisionRef, tileCollisionOf } from '../resource/tile-collision.ts'
import type { TileCoord } from './actor-tile.ts'
import { layersFromBelow } from './layer-order.ts'

/** How much of a tile its pictures keep the hero off: all of it, or a part (a tree trunk, half a fence). */
export type TileBlock = 'whole' | 'part'

/** The key {@link blockedTiles} answers with. */
export function tileKey(x: number, y: number): string {
  return `${x},${y}`
}

/**
 * Which of `tiles` have something painted on them that is in the hero's way.
 *
 * Works for a map no scene shows, whose walls nobody has built: it reads the
 * pictures once, however many tiles are asked for. An open map answers from
 * what is painted right now. Things that stand on a tile are not looked at.
 */
export function blockedTiles(mapResource: MapResource, tiles: readonly TileCoord[]): Map<string, TileBlock> {
  const found = new Map<string, TileCollisionRef[]>()
  for (const { tileX, tileY } of tiles) found.set(tileKey(tileX, tileY), [])
  if (found.size === 0) return new Map()

  const shadows = [...mapResource.tileMaps()].flatMap((tileMap) => tileMap.get(MapEditorComponent) ?? [])
  if (shadows.length > 0) {
    for (const { tileX, tileY } of tiles) {
      for (const shadow of shadows) {
        found.get(tileKey(tileX, tileY))?.push(mapResource.collisionAt(shadow, tileX, tileY))
      }
    }
  } else {
    for (const layer of layersFromBelow(mapResource.mapData?.layers ?? [])) {
      for (const { x, y, spriteSetId, spriteId, solid } of layer.sprites ?? []) {
        const refs: TileCollisionRef[] | undefined = found.get(tileKey(x, y))
        if (!refs || spriteSetId === undefined || spriteId === undefined) continue
        const sheet = mapResource.getSpriteSetResource(spriteSetId)?.data
        const ref = spriteCollisionRef(
          sheet?.sprites.find(({ id }) => id === spriteId),
          solid,
        )
        const isCrown = solid === undefined && isAboveHero(sheet, spriteId)
        refs.push(layer.plane === 'overlay' ? { ...ref, carries: false, solid: ref.solid && !isCrown } : ref)
      }
    }
  }

  const blocked = new Map<string, TileBlock>()
  for (const [key, refs] of found) {
    const { solid, colliders } = tileCollisionOf(refs)
    if (solid) blocked.set(key, colliders?.length ? 'part' : 'whole')
  }
  return blocked
}
