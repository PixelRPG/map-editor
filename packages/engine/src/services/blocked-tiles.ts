import { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isAboveHero } from '../resource/sheet-piece.ts'
import type { SpriteDataSet } from '../types/data/index.ts'
import {
  type PaintedCollision,
  spriteCollisionRef,
  type TileCollisionRef,
  tileCollisionOf,
} from '../resource/tile-collision.ts'
import type { TileCoord } from './actor-tile.ts'
import { layersFromBelow } from './layer-order.ts'

/** How much of a tile its pictures keep the hero off: all of it, or a part (a tree trunk, half a fence). */
export type TileBlock = 'whole' | 'part'

/** The key {@link blockedTiles} answers with. */
export function tileKey(x: number, y: number): string {
  return `${x},${y}`
}

export const keyOfTile = ({ tileX, tileY }: TileCoord): string => tileKey(tileX, tileY)

/** Which of `tiles` have something painted on them that is in the hero's way; see {@link collisionsAt}. */
export function blockedTiles(mapResource: MapResource, tiles: readonly TileCoord[]): Map<string, TileBlock> {
  const blocked = new Map<string, TileBlock>()
  for (const [key, { solid, colliders }] of collisionsAt(mapResource, tiles)) {
    if (solid) blocked.set(key, colliders?.length ? 'part' : 'whole')
  }
  return blocked
}

/**
 * What is painted on `tiles` and can be touched, by their {@link tileKey}.
 *
 * Works for a map no scene shows, whose walls nobody has built: it reads the
 * pictures once, however many tiles are asked for. An open map answers from
 * what is painted right now. Things that stand on a tile are not looked at.
 */
export function collisionsAt(mapResource: MapResource, tiles: readonly TileCoord[]): Map<string, PaintedCollision> {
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
    const definitionOf = definitionsOf(mapResource)
    for (const layer of layersFromBelow(mapResource.mapData?.layers ?? [])) {
      for (const { x, y, spriteSetId, spriteId, solid } of layer.sprites ?? []) {
        const refs: TileCollisionRef[] | undefined = found.get(tileKey(x, y))
        if (!refs || spriteSetId === undefined || spriteId === undefined) continue
        const sheet = mapResource.getSpriteSetResource(spriteSetId)?.data
        const ref = spriteCollisionRef(definitionOf(spriteSetId, spriteId), solid)
        const isCrown = solid === undefined && isAboveHero(sheet, spriteId)
        refs.push(layer.plane === 'overlay' ? { ...ref, carries: false, solid: ref.solid && !isCrown } : ref)
      }
    }
  }

  return new Map([...found].map(([key, refs]) => [key, tileCollisionOf(refs)]))
}

/** The definition of a picture; a whole map asks for the same few again and again, so each is looked up once. */
function definitionsOf(mapResource: MapResource): (spriteSetId: string, spriteId: number) => SpriteDataSet | undefined {
  const known = new Map<string, SpriteDataSet | undefined>()
  return (spriteSetId, spriteId) => {
    const key = `${spriteSetId}:${spriteId}`
    if (!known.has(key)) {
      const sheet = mapResource.getSpriteSetResource(spriteSetId)?.data
      known.set(
        key,
        sheet?.sprites.find(({ id }) => id === spriteId),
      )
    }
    return known.get(key)
  }
}
