import { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import type { LayerPlane, TileProperties } from '../types/data/index.ts'
import { tileKey } from './blocked-tiles.ts'
import { orderLayersForWalkOn } from './layer-order.ts'
import { isLayerDataVisible } from './layer-visibility.ts'
import { getSpritesAt, type TileSprite } from './map-editor-shadow.service.ts'
import { isOnMap } from './tile-entry.ts'

/**
 * The properties of the tile at `(tileX, tileY)`: what is underfoot there.
 *
 * Iterates layers top first — plane order, then array order inside a
 * plane, the same rule the renderer draws by — so a bridge over a river
 * answers for the river below it. Inside a layer the topmost sprite
 * in the cell answers first, and the first one with `tileProperties` on
 * its sprite-set entry wins; a tile that says nothing about itself lets
 * what is under it answer, be it the ground a flower stands on or the
 * layer below. No match returns the engine default (walkable, no
 * surface).
 *
 * Source of truth: the LIVE tilemap shadow (`MapEditorComponent` via
 * {@link getSpritesAt}) — the same state tile paints mutate and collision
 * reads — so a tile painted mid-play behaves immediately.
 * `mapData.layers[].sprites` only updates on the persistence fold. Layers without a live tilemap
 * (headless contexts) fall back to the mapData snapshot.
 *
 * Meant for a tile step or an arrival, not for every frame: it sorts the
 * layer list on each call.
 */
export function tilePropertiesAt(mapResource: MapResource, tileX: number, tileY: number): TileProperties {
  for (const { spriteSetId, spriteId } of picturesAt(mapResource, tileX, tileY)) {
    const def = mapResource.getSpriteSetResource(spriteSetId)?.data?.sprites.find((s) => s.id === spriteId)
    if (def?.tileProperties) return def.tileProperties
  }
  return { walkable: true }
}

/** A picture painted at a cell, with its layer and the plane of that. */
export type PictureAt = Pick<TileSprite, 'spriteSetId' | 'spriteId' | 'solid'> & {
  readonly layerId: string
  readonly plane: LayerPlane
}

/**
 * What is painted at a cell on the layers one can see, the topmost first, as the
 * map has it this moment. One by one: most who ask need the first only.
 */
export function* picturesAt(mapResource: MapResource, tileX: number, tileY: number): Generator<PictureAt> {
  for (const layer of orderLayersForWalkOn(mapResource.mapData?.layers ?? [])) {
    if (!isLayerDataVisible(layer)) continue
    const editor = mapResource.getTileMapForLayer(layer.id)?.get(MapEditorComponent)
    const refs: readonly Omit<PictureAt, 'layerId' | 'plane'>[] = editor
      ? getSpritesAt(editor, tileX, tileY, layer.id)
      : (layer.sprites?.filter(({ x, y }) => x === tileX && y === tileY) ?? [])
    const plane = layer.plane ?? DEFAULT_LAYER_PLANE
    for (const { spriteSetId, spriteId, solid } of refs.toReversed()) {
      yield { layerId: layer.id, spriteSetId, spriteId, solid, plane }
    }
  }
}

/**
 * {@link tilePropertiesAt} for every painted tile of a map no scene shows, by
 * `tileKey`: there each question would read all pictures of the map again. A tile that says nothing about
 * itself is in it as `null`.
 */
export function paintedTiles(mapResource: MapResource): Map<string, TileProperties | null> {
  const found = new Map<string, TileProperties | null>()
  const known = new Map<string, TileProperties | undefined>()
  const propertiesOf = (spriteSetId: string, spriteId: number): TileProperties | undefined => {
    const key = `${spriteSetId}:${spriteId}`
    if (!known.has(key)) {
      const sprites = mapResource.getSpriteSetResource(spriteSetId)?.data?.sprites
      known.set(key, sprites?.find(({ id }) => id === spriteId)?.tileProperties)
    }
    return known.get(key)
  }
  // From below, so that what lies on top has the last word.
  for (const layer of orderLayersForWalkOn(mapResource.mapData?.layers ?? []).toReversed()) {
    const isSeen = isLayerDataVisible(layer)
    for (const { x, y, spriteSetId, spriteId } of layer.sprites ?? []) {
      const key = tileKey(x, y)
      const properties = isSeen ? propertiesOf(spriteSetId, spriteId) : undefined
      found.set(key, properties ?? found.get(key) ?? null)
    }
  }
  return found
}

/**
 * Whether the tile at `(tileX, tileY)` and all eight around it have
 * `surface`, so nothing else can show in its picture.
 *
 * A shore tile counts as water although half of it is grass, and nothing in
 * the data says which half. But wherever land shows in a tile, land is next
 * to it. Beyond the edge of the map the surface goes on.
 */
export function isSurroundedBySurface(
  mapResource: MapResource,
  tileX: number,
  tileY: number,
  surface: string,
): boolean {
  for (let y = tileY - 1; y <= tileY + 1; y++) {
    for (let x = tileX - 1; x <= tileX + 1; x++) {
      if (isOnMap(mapResource, x, y) && tilePropertiesAt(mapResource, x, y).surface !== surface) return false
    }
  }
  return true
}
