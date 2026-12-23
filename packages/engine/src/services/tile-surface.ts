import type { Scene } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import type { TileProperties } from '../types/data/index.ts'
import { orderLayersForWalkOn } from './layer-order.ts'
import { isLayerDataVisible } from './layer-visibility.ts'
import { getSpritesAt } from './map-editor-shadow.service.ts'
import { findTileMapForLayer } from './tile-paint.service.ts'

/**
 * The properties of the tile at `(tileX, tileY)`: what is underfoot there.
 *
 * Iterates layers top first — plane order, then array order inside a
 * plane, the same rule the renderer draws by — so a bridge over a river
 * answers for the river below it. Of each layer only the topmost sprite
 * in the cell counts, and the first one with `tileProperties` on its
 * sprite-set entry wins; a tile that says nothing about itself lets the
 * layer below answer. No match returns the engine default (walkable, no
 * surface). Raw array order used to decide this on its own, so an
 * `overlay` layer placed first in the file rendered above the player and
 * still lost the lookup.
 *
 * Source of truth: the LIVE tilemap shadow (`MapEditorComponent` via
 * {@link getSpritesAt}) — the same state tile paints mutate and collision
 * reads — so a tile painted mid-play behaves immediately.
 * `mapData.layers[].sprites` only updates on the persistence fold, so
 * reading it here raced live edits. Layers without a live tilemap
 * (headless contexts) fall back to the mapData snapshot.
 *
 * Meant for a tile step or an arrival, not for every frame: it sorts the
 * layer list on each call.
 */
export function tilePropertiesAt(mapResource: MapResource, scene: Scene, tileX: number, tileY: number): TileProperties {
  const mapData = mapResource.mapData
  if (!mapData) return { walkable: true }

  for (const layer of orderLayersForWalkOn(mapData.layers)) {
    if (!isLayerDataVisible(layer)) continue

    const found = scene instanceof MapScene ? findTileMapForLayer(scene, layer.id) : null
    let ref: { spriteSetId: string; spriteId: number } | undefined
    if (found) {
      const refs = getSpritesAt(found.editor, tileX, tileY, layer.id)
      ref = refs[refs.length - 1]
    } else {
      ref = layer.sprites?.find((s) => s.x === tileX && s.y === tileY)
    }
    if (!ref) continue

    const spriteSet = mapResource.getSpriteSetResource(ref.spriteSetId)
    if (!spriteSet) continue
    const def = spriteSet.data?.sprites.find((s) => s.id === ref.spriteId)
    if (def?.tileProperties) return def.tileProperties
  }
  return { walkable: true }
}
