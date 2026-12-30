import type { EventEmitter } from 'excalibur'
import { PlaceObjectCommand } from '../commands/object-placement.command.ts'
import type { Command } from '../commands/types.ts'
import {
  ActiveObjectComponent,
  ActiveTerrainComponent,
  ActiveTileComponent,
  type EditorTool,
} from '../components/index.ts'
import type { TerrainAddress } from '../resource/terrain.ts'
import { isPattern, type PieceStamp, type TileStamp } from '../resource/tile-stamp.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { BrushTool } from '../services/drag-router.ts'
import { layerById } from '../services/map-lookup.ts'
import { fillWithPattern, layPiece, type TilePoint } from '../services/map-piece.ts'
import { makePlacementId } from '../services/placement-id.ts'
import { findTileIdForSpriteInfo } from '../services/sprite-info.resolver.ts'
import { asPlaced } from '../services/start-flag.ts'
import { buildTallEraseCommand } from '../services/tall-piece.ts'
import { buildEraseCommand, buildTerrainPaintCommand, terrainCatalogForMap } from '../services/terrain-paint.service.ts'
import { resolveMapBounds } from '../services/tile-edit-target.ts'
import { buildTerrainFillCommand, buildTileFillCommand } from '../services/tile-fill.service.ts'
import type { TileHit } from '../services/tile-hit.ts'
import { snapshotPreviousSprites } from '../services/tile-paint.service.ts'
import { buildTileStampCommand } from '../services/tile-stamp.service.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'

/** Where a tool works: one tile of one layer. */
export interface ToolSpot {
  readonly scene: MapScene
  readonly hit: TileHit
  readonly layerId: string
}

/** What a brush does at one spot. `tileId` is what hosts are told: 0 where no single tile names it. */
export interface BrushStep {
  readonly command: Command
  readonly tileId: number
}

export interface TileToolHands {
  /** Do the edit. `partOf`: it belongs to that step and gets none of its own. */
  execute(scene: MapScene, command: Command, partOf?: Command): void
  /** The thing the eraser meets on a tile and leaves alone. */
  thingAt(coords: TilePoint): ObjectPlacement | null
  /** Select a thing without bringing its page forward. */
  select(coords: TilePoint, placementId: string): void
}

/**
 * What each tile tool does at one place, with what is in the hand: pencil,
 * eraser, bucket, eyedropper and a thing. Which tool a tap or a drag means is
 * for `TileEditorSystem` to say; layer locks are its business too.
 */
export class TileTools {
  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly hands: TileToolHands,
  ) {}

  /** One tap with `tool`. Without a brush in the hand, pencil and bucket do nothing. */
  tap(tool: EditorTool, spot: ToolSpot): void {
    if (tool === 'pencil' || tool === 'eraser') this.brushOnce(tool, spot)
    else if (tool === 'fill') this.fill(spot)
    else if (tool === 'eyedropper') this.pick(spot)
    else if (tool === 'object') this.placeThing(spot)
  }

  /**
   * What the pencil or the eraser does at `spot`, not done yet: a tap makes it a
   * step, a stroke takes it into its preview. `null` when there is nothing to do.
   *
   * What is in the hand is read anew each time: a long press changes the tile
   * in the middle of a gesture.
   */
  brush(tool: BrushTool, spot: ToolSpot): BrushStep | null {
    return tool === 'eraser' ? eraseAt(spot) : paintAt(spot)
  }

  /**
   * Eyedropper: the topmost tile of the layer. One that belongs to a terrain
   * brings that along; the host decides which of the two it takes, since a long
   * press wants the exact tile.
   */
  pick({ scene, hit, layerId }: ToolSpot): void {
    const { mapResource } = scene
    const top = snapshotPreviousSprites(hit.editor, layerId, hit.coords.x, hit.coords.y).at(-1)
    if (!top || !mapResource) return
    const globalTileId = findTileIdForSpriteInfo(mapResource, top.spriteSetId, top.spriteId)
    if (globalTileId === null) return
    const terrain = terrainCatalogForMap(mapResource).terrainOfSprite(top.spriteSetId, top.spriteId)
    this.events.emit(EngineEvent.TILE_PICKED, {
      coords: hit.coords,
      layerId,
      spriteSetId: top.spriteSetId,
      localSpriteId: top.spriteId,
      globalTileId,
      ...(terrain ? { terrainId: terrain.id } : {}),
    })
  }

  /** Lay a piece with its top left cell on `hit`. It has layers of its own, whichever is chosen. */
  layPiece(scene: MapScene, { coords, tileMap }: TileHit, stamp: PieceStamp): void {
    const bounds = resolveMapBounds(scene.mapResource?.mapData, tileMap)
    const command = layPiece({ scene, stamp, origin: coords, bounds, events: this.events }, (part, partOf) =>
      this.hands.execute(scene, part, partOf),
    )
    const layerId = command?.footprint?.()?.layerId
    if (layerId) this.tellPlaced(coords, layerId, stamp.spriteIds[0])
  }

  private brushOnce(tool: BrushTool, spot: ToolSpot): void {
    const { coords } = spot.hit
    const step = this.brush(tool, spot)
    const thingId = tool === 'eraser' ? this.hands.thingAt(coords)?.id : undefined
    if (step) this.hands.execute(spot.scene, step.command)
    if (thingId) this.events.emit(EngineEvent.THING_NOT_ERASED, { placementId: thingId })
    if (step) this.tellPlaced(coords, spot.layerId, step.tileId)
  }

  /** The bucket: with a terrain, with a block or a piece as a pattern, or with one tile. */
  private fill(spot: ToolSpot): void {
    const terrain = terrainInHand(spot.scene)
    const tile = SessionState.get(spot.scene, ActiveTileComponent)
    if (terrain) this.fillWithTerrain(spot, terrain)
    else if (tile?.stamp && isPattern(tile.stamp)) this.fillWithStamp(spot, tile.stamp)
    else if (tile && tile.spriteId !== null) this.fillWithTile(spot, tile.spriteId)
  }

  private fillWithTile({ scene, hit, layerId }: ToolSpot, tileId: number): void {
    const { mapResource } = scene
    if (!mapResource) return
    const bounds = resolveMapBounds(mapResource.mapData, hit.tileMap)
    const { x, y } = hit.coords
    const command = buildTileFillCommand(hit.editor, mapResource, bounds, layerId, x, y, tileId)
    if (command) this.hands.execute(scene, command)
    // Also when the region shows the tile already: hosts are told of the click.
    this.tellPlaced(hit.coords, layerId, tileId)
  }

  private fillWithStamp({ scene, hit, layerId }: ToolSpot, stamp: TileStamp): void {
    const bounds = resolveMapBounds(scene.mapResource?.mapData, hit.tileMap)
    const command = fillWithPattern(
      { scene, editor: hit.editor, layerId, origin: hit.coords, bounds, stamp, events: this.events },
      (part, partOf) => this.hands.execute(scene, part, partOf),
    )
    if (command) this.tellPlaced(hit.coords, layerId, stamp.spriteIds[0])
  }

  private fillWithTerrain({ scene, hit, layerId }: ToolSpot, terrain: TerrainAddress): void {
    const { mapResource } = scene
    if (!mapResource) return
    const command = buildTerrainFillCommand({
      editor: hit.editor,
      mapResource,
      bounds: resolveMapBounds(mapResource.mapData, hit.tileMap),
      layerId,
      originX: hit.coords.x,
      originY: hit.coords.y,
      terrain,
    })
    if (command) this.hands.execute(scene, command)
    this.tellPlaced(hit.coords, layerId)
  }

  /** Place the thing in the hand and select it. The brush stays in the hand, so ten in a row stay ten taps. */
  private placeThing({ scene, hit, layerId }: ToolSpot): void {
    const defId = SessionState.get(scene, ActiveObjectComponent)?.defId
    if (!defId) return
    const { x: tileX, y: tileY } = hit.coords
    const placement = { id: makePlacementId(tileX, tileY), layerId, tileX, tileY, defId }
    const mapData = scene.mapResource?.mapData
    const isLocked = (id: string) => layerById(mapData, id)?.locked ?? false
    const payload = asPlaced(placement, mapData, scene.entityLibrary, isLocked)
    if (!payload) return
    this.hands.execute(scene, new PlaceObjectCommand(payload))
    this.hands.select(hit.coords, payload.placement.id)
    this.tellPlaced(hit.coords, layerId)
  }

  private tellPlaced(coords: TilePoint, layerId: string, tileId = 0): void {
    this.events.emit(EngineEvent.TILE_PLACED, { coords, tileId, layerId })
  }
}

function terrainInHand(scene: MapScene): TerrainAddress | null {
  return SessionState.get(scene, ActiveTerrainComponent)?.address ?? null
}

/** The top thing of a cell goes. Was it a piece of a path, the ring around it gets new edges. */
function eraseAt({ scene, hit, layerId }: ToolSpot): BrushStep | null {
  const { x: tileX, y: tileY } = hit.coords
  const command =
    buildTallEraseCommand({ scene, layerId, tileX, tileY }) ??
    buildEraseCommand({
      editor: hit.editor,
      mapResource: scene.mapResource,
      layerId,
      tileX,
      tileY,
      bounds: resolveMapBounds(scene.mapResource?.mapData, hit.tileMap),
    })
  return command && { command, tileId: 0 }
}

/** Lay the terrain in the hand, else the block of tiles; `EditorSession` never has both. */
function paintAt({ scene, hit, layerId }: ToolSpot): BrushStep | null {
  const { editor, coords } = hit
  const { mapResource } = scene
  const bounds = resolveMapBounds(mapResource?.mapData, hit.tileMap)
  const terrain = terrainInHand(scene)
  if (terrain) {
    const { x: tileX, y: tileY } = coords
    const command = buildTerrainPaintCommand({ editor, mapResource, layerId, tileX, tileY, bounds, terrain })
    return command && { command, tileId: 0 }
  }
  const stamp = SessionState.get(scene, ActiveTileComponent)?.stamp
  if (!stamp) return null
  const { x: originX, y: originY } = coords
  // The map tells which tiles belong to a terrain: a flower stamped into a path closes the path around it.
  const command = buildTileStampCommand({ editor, layerId, originX, originY, stamp, bounds, mapResource })
  return command && { command, tileId: stamp.spriteIds[0] ?? 0 }
}
