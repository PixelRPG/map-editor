import { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { spriteCollisionRef, type TileCollisionRef, tileCollisionOf } from '../resource/tile-collision.ts'
import type { TileCoord } from './actor-tile.ts'
import { getSpritesAt } from './map-editor-shadow.service.ts'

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
  const add = (key: string, sprite: { spriteSetId?: string; spriteId?: number; solid?: boolean }): void => {
    const refs = found.get(key)
    if (!refs || sprite.spriteSetId === undefined || sprite.spriteId === undefined) return
    const sprites = mapResource.getSpriteSetResource(sprite.spriteSetId)?.data?.sprites
    refs.push(
      spriteCollisionRef(
        sprites?.find(({ id }) => id === sprite.spriteId),
        sprite.solid,
      ),
    )
  }

  const shadows = [...mapResource.tileMaps()].flatMap((tileMap) => tileMap.get(MapEditorComponent) ?? [])
  if (shadows.length > 0) {
    for (const { tileX, tileY } of tiles) {
      for (const shadow of shadows) {
        for (const ref of getSpritesAt(shadow, tileX, tileY)) add(tileKey(tileX, tileY), ref)
      }
    }
  } else {
    for (const layer of mapResource.mapData?.layers ?? []) {
      for (const sprite of layer.sprites ?? []) add(tileKey(sprite.x, sprite.y), sprite)
    }
  }

  const blocked = new Map<string, TileBlock>()
  for (const [key, refs] of found) {
    const { solid, colliders } = tileCollisionOf(refs)
    if (solid) blocked.set(key, colliders?.length ? 'part' : 'whole')
  }
  return blocked
}
