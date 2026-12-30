import type { Scene, TileMap } from 'excalibur'
import { MapScene } from '../scenes/map.scene.ts'
import type { LayerData, ObjectPlacement, SpriteDataMap } from '../types/data/index.ts'
import {
  copyTileSprite,
  getSpritesAt,
  iterateOccupiedCoords,
  parseShadowCoordKey,
  setSpritesAt,
} from './map-editor-shadow.service.ts'
import { attachPlacement, detachPlacement } from './placement-store.service.ts'
import { rebuildAllTileGraphics } from './tile-graphics.manager.ts'
import { findTileMapForLayer } from './tile-paint.service.ts'

/** A layer with its tiles in `sprites`, its place in the list and the things on it. */
export interface LayerContent {
  layer: LayerData
  /** Position in `MapData.layers` (clamped when it is put there). */
  index: number
  placements: ObjectPlacement[]
}

/**
 * Collect everything that belongs to one layer into a single
 * transport-friendly payload — the input both layer-content commands
 * need.
 *
 * It exists because a layer's content is split across three places at
 * runtime: the layer itself sits in `MapData.layers`, its tiles sit in
 * the shadow of its PLANE's tilemap (synced back into
 * `LayerData.sprites` only on save), and its placements sit on
 * `MapData.objectPlacements`. A command that has to reconstruct the
 * layer on undo, or on a peer, cannot go looking for content that by
 * then is gone — so the caller snapshots all three at dispatch time.
 */
export function snapshotLayerContent(scene: MapScene, layerId: string): LayerContent | null {
  const layers = scene.mapResource?.mapData?.layers
  const index = layers?.findIndex((layer) => layer.id === layerId) ?? -1
  if (!layers || index < 0) return null

  return {
    layer: { ...layers[index], sprites: snapshotSprites(scene, layerId) },
    index,
    placements: (scene.mapResource?.mapData?.objectPlacements ?? [])
      .filter((placement) => placement.layerId === layerId)
      .map((placement) => ({ ...placement })),
  }
}

/**
 * Re-id a snapshot for a duplicate: the copy is a NEW layer, so it
 * needs its own layer id and a fresh id per placement (stable ids are
 * the only keys the transport has — reusing one would make the copy and
 * the original the same object to every peer). `mintPlacementId` is
 * injected so the engine stays free of the maker's id conventions.
 */
export function reidLayerContent(
  content: LayerContent,
  layer: Pick<LayerData, 'id' | 'name'>,
  mintPlacementId: (placement: ObjectPlacement) => string,
): LayerContent {
  return {
    layer: { ...content.layer, id: layer.id, name: layer.name },
    index: content.index + 1,
    placements: content.placements.map((placement) => ({
      ...placement,
      id: mintPlacementId(placement),
      layerId: layer.id,
    })),
  }
}

/** The layer's live tiles, read out of its plane's shadow into map-file shape. */
function snapshotSprites(scene: MapScene, layerId: string): SpriteDataMap[] {
  const target = findTileMapForLayer(scene, layerId)
  if (!target) return []
  const sprites: SpriteDataMap[] = []
  for (const { tileX, tileY } of iterateOccupiedCoords(target.editor)) {
    for (const ref of getSpritesAt(target.editor, tileX, tileY, layerId)) {
      sprites.push({ x: tileX, y: tileY, ...copyTileSprite(ref) })
    }
  }
  return sprites
}

/**
 * Put a layer with all that is on it into the map: splice it into `MapData.layers`,
 * write its tiles into its plane's shadow and spawn its placements.
 * Idempotent — an already-present id is skipped whole and answered with
 * `false`, so a replayed op cannot double-spawn.
 */
export function attachLayer(scene: Scene, payload: LayerContent): boolean {
  if (!(scene instanceof MapScene)) return false
  const layers = scene.mapResource?.mapData?.layers
  if (!layers) return false
  if (layers.some((l) => l.id === payload.layer.id)) return false
  // A copy: the map's own layer is renamed and saved into later, and this
  // payload is the undo step that has to stay what it was.
  layers.splice(Math.max(0, Math.min(payload.index, layers.length)), 0, { ...payload.layer })

  // After the splice, so the plane lookup resolves through the layer.
  const target = findTileMapForLayer(scene, payload.layer.id)
  if (target) {
    for (const sprite of payload.layer.sprites ?? []) {
      // The map may have been cut since.
      if (!target.tileMap.getTile(sprite.x, sprite.y)) continue
      const kept = getSpritesAt(target.editor, sprite.x, sprite.y, payload.layer.id)
      setSpritesAt(target.editor, sprite.x, sprite.y, payload.layer.id, [...kept, copyTileSprite(sprite)])
      refreshCell(scene, target.tileMap, sprite.x, sprite.y)
    }
  }
  for (const placement of payload.placements) attachPlacement(scene, placement)
  return true
}

/**
 * Take a layer with all that is on it out of the map: despawn its placements,
 * clear every cell it holds in its plane's shadow and splice it out of
 * `MapData.layers`. Clears from the LIVE shadow rather than the
 * payload's cell list, so a peer whose shadow drifted still ends up
 * with no orphan sprites. Idempotent — an unknown id is skipped.
 */
export function detachLayer(scene: Scene, payload: Pick<LayerContent, 'layer'>): void {
  if (!(scene instanceof MapScene)) return
  const layers = scene.mapResource?.mapData?.layers
  if (!layers) return
  const at = layers.findIndex((l) => l.id === payload.layer.id)
  if (at < 0) return

  // What is on it now, like the tiles below: a friend may have put a thing there meanwhile.
  const things = scene.mapResource.mapData.objectPlacements ?? []
  for (const { id, layerId } of things) if (layerId === payload.layer.id) detachPlacement(scene, id)

  // Before the splice, while the plane lookup still resolves.
  const target = findTileMapForLayer(scene, payload.layer.id)
  if (target) {
    // Snapshot the keys: `setSpritesAt` deletes an emptied cell from
    // the record we would otherwise be iterating.
    for (const key of Object.keys(target.editor.sprites)) {
      const { tileX, tileY } = parseShadowCoordKey(key)
      if (getSpritesAt(target.editor, tileX, tileY, payload.layer.id).length === 0) continue
      setSpritesAt(target.editor, tileX, tileY, payload.layer.id, [])
      refreshCell(scene, target.tileMap, tileX, tileY)
    }
  }
  layers.splice(at, 1)
}

/** Redraw one cell's whole stack and re-derive its collision from the shadow. */
function refreshCell(scene: MapScene, tileMap: TileMap, tileX: number, tileY: number): void {
  const tile = tileMap.getTile(tileX, tileY)
  if (!tile) return
  rebuildAllTileGraphics(tileMap, scene.mapResource, tile)
  scene.mapResource.refreshTileSolidFromEditor(tileMap, tile)
}
