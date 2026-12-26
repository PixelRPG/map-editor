import { TileMap } from 'excalibur'
// The CONCRETE module, not the `commands/` barrel: `paint-tile.command.ts`
// imports this file, and the barrel re-exports `registry.ts`, whose body
// reads `PaintTileCommand.KIND` while evaluating. Going through the barrel
// closes that into a cycle where the registry can run before the class
// exists — a load-time `can't access property "KIND"` that appears and
// disappears with the bundler's module order, not with any code change here.
import {
  EraseTileCommand,
  PaintCellsCommand,
  PaintTileCommand,
  type PaintTilePayload,
} from '../commands/paint-tile.command.ts'
import { MapEditorComponent, TileMapPlaneComponent } from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import { copyTileSprite, getSpritesAt } from './map-editor-shadow.service.ts'
import { layerById } from './map-lookup.ts'
import { findSpriteInfoForTileId } from './sprite-info.resolver.ts'
import { floorOnLayer, holesOnLayer, layTile, onFloor } from './tile-holes.ts'

/**
 * Shared tile-paint primitives — the single place that snapshots the
 * previous sprites and chooses Paint vs Erase, so the pointer path
 * (`TileEditorSystem`) and the programmatic path (`Engine.paintTileAt`,
 * driven over D-Bus/MCP) build identical commands that flow through the
 * same op-log / undo / collab-sync pipeline.
 */

/** Snapshot the sprites currently on `(tileX, tileY)` of `layerId` (for command revert). */
export function snapshotPreviousSprites(
  editor: MapEditorComponent,
  layerId: string,
  tileX: number,
  tileY: number,
): PaintTilePayload['previousSprites'] {
  return getSpritesAt(editor, tileX, tileY, layerId).map(copyTileSprite)
}

/** Build a Paint (spriteId > 0) or Erase (spriteId null/0) command from precomputed previous sprites. */
export function makeTilePaintCommand(
  layerId: string,
  tileX: number,
  tileY: number,
  spriteId: number | null,
  previousSprites: PaintTilePayload['previousSprites'],
): PaintTileCommand | EraseTileCommand {
  if (spriteId && spriteId > 0) {
    return new PaintTileCommand({ layerId, tileX, tileY, spriteId, previousSprites })
  }
  return new EraseTileCommand({ layerId, tileX, tileY, previousSprites })
}

/**
 * Snapshot + build in one step — the single-tile stroke. `tile.paint` and
 * `tile.erase` leave one sprite or none in the cell, so a tile that keeps
 * the ground under it comes back as `tile.cells`.
 */
export function buildTilePaintCommand(
  editor: MapEditorComponent,
  layerId: string,
  tileX: number,
  tileY: number,
  spriteId: number | null,
  mapResource?: MapResource | null,
): PaintTileCommand | EraseTileCommand | PaintCellsCommand {
  const previousSprites = snapshotPreviousSprites(editor, layerId, tileX, tileY)
  const sprite = mapResource && spriteId ? findSpriteInfoForTileId(mapResource, spriteId) : null
  if (sprite) {
    const laid = layTile(previousSprites, sprite, holesOnLayer(mapResource, layerId))
    const sprites = onFloor(laid, floorOnLayer(mapResource, layerId))
    if (sprites.length > 1) {
      return new PaintCellsCommand({ layerId, cells: [{ tileX, tileY, sprites, previousSprites }] })
    }
  }
  return makeTilePaintCommand(layerId, tileX, tileY, spriteId, previousSprites)
}

/**
 * Resolve the per-plane `TileMap` + its `MapEditorComponent` for a layer
 * (fresh entity scan — fine for occasional programmatic paint; the
 * pointer path caches its own lookup). `null` if not found.
 */
export function findTileMapForLayer(
  scene: MapScene,
  layerId: string,
): { tileMap: TileMap; editor: MapEditorComponent } | null {
  const layer = layerById(scene.mapResource?.mapData, layerId)
  if (!layer) return null // reject unknown layer ids (don't silently fall back to the default plane)
  const plane = layer.plane ?? DEFAULT_LAYER_PLANE
  for (const entity of scene.world.entityManager.entities) {
    if (!(entity instanceof TileMap)) continue
    if (entity.get(TileMapPlaneComponent)?.plane !== plane) continue
    const editor = entity.get(MapEditorComponent)
    if (editor) return { tileMap: entity, editor }
  }
  return null
}
