import {
  Actor,
  Color,
  type Graphic,
  GraphicsGroup,
  type Scene,
  type Sprite,
  type TileMap,
  Vector,
  vec,
} from 'excalibur'
import {
  ActiveLayerComponent,
  ActiveTerrainComponent,
  ActiveTileComponent,
  ActiveToolComponent,
  zFor,
} from '../components/index.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { buildPlacementGraphic } from '../entity/placement-graphic.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { TerrainAddress } from '../resource/terrain.ts'
import { terrainFootprintCells } from '../resource/terrain.ts'
import { type PieceStamp, stampCellsAt } from '../resource/tile-stamp.ts'
import { DEFAULT_LAYER_PLANE, type LayerPlane } from '../types/data/LayerData.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { PLANE_TINT } from '../utils/plane-colour.ts'
import { SessionState } from '../utils/session-state.ts'
import type { TileSprite } from './map-editor-shadow.service.ts'
import { layerById } from './map-lookup.ts'
import { fitPiece, stackAt } from './map-piece.ts'
import { findSpriteInfoForTileId } from './sprite-info.resolver.ts'
import { pieceInHand } from './tall-piece.ts'
import { planTerrainEdit, terrainCatalogForMap } from './terrain-paint.service.ts'
import { findTileMapForLayer, snapshotPreviousSprites } from './tile-paint.service.ts'
import { isInBounds, type MapBounds } from './map-bounds.ts'

/**
 * Pencil-tool hover preview — a half-transparent ghost of the armed
 * brush that follows the pointer on the active tilemap. The brush is a
 * {@link TileStamp}, so the ghost covers the whole block, not just the
 * hovered cell: with a multi-tile stamp the hovered tile alone would
 * not say where the other tiles land. It is whole over the edge of the
 * map too, although only what is on the map is painted: a house that is
 * cut off in the hand does not look like the house any more. Renders as a regular scene
 * `Actor` rather than a tile graphic, so paint / erase rebuilds don't
 * disturb it and the editor's `MapEditorComponent` shadow state stays
 * free of UI-only ephemera.
 *
 * With a TERRAIN armed the ghost covers the brush's footprint — one
 * cell, or 2×2 for a patch terrain — showing the sprites the planner
 * resolves for exactly this spot, so a pond ghosted over grass already
 * has its shore the right way round (TERRAIN.md §6.2). The ring the
 * stroke re-resolves is deliberately NOT ghosted: the footprint is
 * what the click puts down, and washing the neighbours too would make
 * the brush look bigger than it is.
 *
 * Owner contract: caller holds the actor + the current hover state,
 * passes both to {@link refreshPencilPreview}. The helper resolves
 * preconditions (tool, armed brush, layer lock, sprite resolution)
 * against the scene's session state and either shows or hides the
 * actor accordingly. Callers don't reproduce that branching.
 */

/** Hover context the caller hands to {@link refreshPencilPreview}. */
export interface PencilPreviewHover {
  tileMap: TileMap
  coords: { x: number; y: number }
  /** Where the pointer is, in px of the world; the keys are on a tile only. */
  point?: { x: number; y: number }
  /** What is shown in the place of the brush in the hand, whatever tool is taken: a building that is being pulled. */
  piece?: PieceStamp
  /** How much of `piece` one sees, where it is not the usual. */
  opacity?: number
}

/**
 * Construct the preview actor. Top-left anchored so `pos` maps
 * directly to a tile's world-space origin. Z-pinned above the
 * highest tilemap plane so the ghost sits on top of every painted
 * tile.
 */
export function createPencilPreviewActor(): Actor {
  const actor = new Actor({
    name: 'tile-paint-preview',
    anchor: vec(0, 0),
  })
  actor.z = zFor('overlay') + 50
  actor.graphics.anchor = vec(0, 0)
  actor.graphics.isVisible = false
  return actor
}

/**
 * Reconcile the preview actor with the scene's current editor state.
 * Pass `hover = null` to hide (pointer off the map). All other hide
 * conditions are resolved internally:
 *
 * - Active tool isn't `'pencil'` (eraser / select / etc. suppress)
 * - Nothing armed — neither a tile nor a terrain
 * - Active layer is locked (paint would no-op)
 * - Sprite cannot be resolved on the active map
 *
 * Idempotent — safe to call on every pointer move and on every
 * `ActiveTool` / `ActiveTile` / `ActiveTerrain` / `ActiveLayer`
 * mutation.
 */
export function refreshPencilPreview(actor: Actor, scene: Scene, hover: PencilPreviewHover | null): void {
  const piece = hover && pieceToShow(scene as MapScene, hover.piece)
  const preview = piece ? pieceBlock(actor, piece, hover) : resolvePreviewBlock(scene, hover)
  if (!preview || !hover) {
    actor.graphics.isVisible = false
    return
  }
  // `useAnchor: false` puts the group's top-left at the actor position,
  // which is the hovered tile's world origin — so each member's
  // `offset` is simply its cell's distance from the stamp's anchor.
  actor.graphics.use(preview.group ?? new GraphicsGroup({ useAnchor: false, members: preview.members }))
  actor.pos = new Vector(
    hover.tileMap.pos.x + hover.coords.x * hover.tileMap.tileWidth,
    hover.tileMap.pos.y + hover.coords.y * hover.tileMap.tileHeight,
  )
  actor.graphics.isVisible = true
}

/** What the ghost needs to draw: one offset sprite per cell the stroke would write. */
interface PreviewBlock {
  members: Array<{ offset: Vector; graphic: Graphic }>
  /** The members drawn already, where they stay the same while the pointer moves. */
  group?: GraphicsGroup
}

/** A piece looks the same wherever it hovers, and a big one has a thousand tiles: built once. */
const drawnPieces = new WeakMap<Actor, { stamp: PieceStamp; layers: string; block: PreviewBlock }>()

interface PieceInHand {
  readonly stamp: PieceStamp
  readonly map: MapResource
  readonly library: readonly EntityDefinition[]
}

/** The piece the pencil lays, with the map it would land on. One taken from a map needs no layer that is chosen or open. */
function pieceToShow(scene: MapScene, pulled?: PieceStamp): PieceInHand | null {
  const map = scene.mapResource
  const stamp = map?.mapData && (pulled ?? pieceInHand(scene))
  if (!stamp) return null
  return pulled || SessionState.get(scene, ActiveToolComponent)?.tool === 'pencil'
    ? { stamp, map, library: scene.entityLibrary ?? [] }
    : null
}

/** The piece as it would lie on this map, seen from above. */
function pieceBlock(
  actor: Actor,
  { stamp, map, library }: PieceInHand,
  { tileMap, opacity: wanted }: PencilPreviewHover,
): PreviewBlock | null {
  const { layers: here } = map.mapData
  const layers = JSON.stringify([
    here.map(({ id, plane, visible, locked }) => [id, plane, visible, locked]),
    map.getAllSpriteSetResources().size,
  ])
  const drawn = drawnPieces.get(actor)
  if (drawn?.stamp === stamp && drawn.layers === layers) return drawn.block
  const { targets, things } = fitPiece(map.mapData, stamp.piece)
  const usual = stamp.building ? EDITOR_CONSTANTS.BUILDING_PREVIEW_OPACITY : EDITOR_CONSTANTS.PAINT_PREVIEW_OPACITY
  const opacity = wanted ?? usual
  const tiles = Array.from({ length: stamp.columns * stamp.rows }, (_, index) => {
    const offset = new Vector(
      (index % stamp.columns) * tileMap.tileWidth,
      Math.floor(index / stamp.columns) * tileMap.tileHeight,
    )
    return seenFromAbove(
      map,
      targets.flatMap((target) => stackAt(target, index)),
    ).map((sprite) => ({ offset, graphic: ghostOf(sprite, { opacity }) }))
  }).flat()
  const standing = things.flatMap(({ thing: { x, y, placement } }) => {
    const def = resolvePlacementDefinition(placement, library)
    if (!def) return []
    const graphic = buildPlacementGraphic(def, map, tileMap.tileWidth, tileMap.tileHeight)
    graphic.opacity = opacity
    return [{ offset: new Vector(x * tileMap.tileWidth, y * tileMap.tileHeight), graphic }]
  })
  const members = [...tiles, ...standing]
  if (members.length === 0) return null
  const block = { members, group: new GraphicsGroup({ useAnchor: false, members }) }
  drawnPieces.set(actor, { stamp, layers, block })
  return block
}

/** The pictures of a cell that are to be seen: from the highest that hides what is below it, up. */
function seenFromAbove(map: MapResource, stack: readonly TileSprite[]): Sprite[] {
  const lowest = stack.findLastIndex(
    ({ spriteSetId, spriteId }) => map.getSpriteSetResource(spriteSetId)?.hasHoles(spriteId) === false,
  )
  return stack.slice(Math.max(0, lowest)).flatMap(({ spriteSetId, spriteId }) => {
    const sprite = map.getSpriteSetResource(spriteSetId)?.sprites[spriteId]
    return sprite ? [sprite] : []
  })
}

function ghostOf(
  sprite: Sprite,
  { tint, opacity = EDITOR_CONSTANTS.PAINT_PREVIEW_OPACITY }: { tint?: Color; opacity?: number } = {},
): Sprite {
  // Clone — sharing one Sprite across draw targets causes per-frame
  // transform corruption (same invariant `tile-graphics.manager`
  // relies on). Cheap at human mouse-move rate.
  const cloned = sprite.clone()
  cloned.opacity = opacity
  if (tint) cloned.tint = tint
  return cloned
}

/** One cell the ghost covers: where it lands, and the sprite that would show there. */
interface PreviewCell {
  tileX: number
  tileY: number
  sprite: Sprite
}

/**
 * The resolved brush: which cells get written, in which plane. The
 * sprite is resolved per branch — a stamp carries global tile ids, a
 * terrain comes back from the planner as per-set refs — so everything
 * below this point draws one kind of thing.
 */
interface PreviewTarget {
  cells: PreviewCell[]
  plane: LayerPlane
}

/**
 * Return the offset sprites to ghost at the hover position, or `null`
 * when any precondition is missing or nothing resolves. Split out so
 * {@link refreshPencilPreview} has a single "draw vs. hide" branch
 * instead of seven nested guards.
 */
function resolvePreviewBlock(scene: Scene, hover: PencilPreviewHover | null): PreviewBlock | null {
  const target = hover && resolvePreviewTarget(scene, hover)
  if (!target || !hover) return null

  // Tint by the target layer's plane (REDESIGN.md § 6.3): the ghost is
  // the only thing on screen that says WHERE the next stroke lands, and
  // on a map with layers in three planes the tile alone doesn't say it.
  // Multiplied, so it reads as a wash over the real tile.
  const tint = Color.fromHex(PLANE_TINT[target.plane])
  const members: PreviewBlock['members'] = []
  for (const cell of target.cells) {
    members.push({
      offset: new Vector(
        (cell.tileX - hover.coords.x) * hover.tileMap.tileWidth,
        (cell.tileY - hover.coords.y) * hover.tileMap.tileHeight,
      ),
      graphic: ghostOf(cell.sprite, { tint }),
    })
  }
  return members.length > 0 ? { members } : null
}

/** The scene preconditions, and the cells the armed brush would write from here. */
function resolvePreviewTarget(scene: Scene, hover: PencilPreviewHover): PreviewTarget | null {
  const tool = SessionState.get(scene, ActiveToolComponent)?.tool
  if (tool !== 'pencil') return null

  const mapScene = scene as MapScene
  const mapResource = mapScene.mapResource
  if (!mapResource) return null

  const layerId = SessionState.get(scene, ActiveLayerComponent)?.layerId ?? mapResource.getFirstLayerId?.()
  if (!layerId) return null

  const layer = layerById(mapResource.mapData, layerId)
  if (layer?.locked) return null
  const plane = layer?.plane ?? DEFAULT_LAYER_PLANE

  const mapData = mapResource.mapData
  const bounds = mapData ?? undefined

  // The armed terrain wins, exactly as the click does
  // (`TileTools.tap`): the two are mutually
  // exclusive, so this is a preference only in the ordering sense.
  const terrain = SessionState.get(scene, ActiveTerrainComponent)?.address
  if (terrain) {
    const cells = resolveTerrainCells(mapScene, hover, mapResource, layerId, terrain, bounds)
    return cells ? { cells, plane } : null
  }

  const stamp = SessionState.get(scene, ActiveTileComponent)?.stamp
  if (!stamp) return null

  const cells: PreviewCell[] = []
  for (const cell of stampCellsAt(stamp, hover.coords)) {
    const sprite = resolveCellSprite(mapResource, cell.spriteId)
    if (sprite) cells.push({ tileX: cell.tileX, tileY: cell.tileY, sprite })
  }
  return cells.length > 0 ? { cells, plane } : null
}

/**
 * The armed terrain's footprint at the hover, each cell carrying the
 * sprite the PLANNER resolves for it — not a fixed icon. That is what
 * makes the ghost honest: a pond hovered against grass already shows
 * its shore the right way round, and the same brush one cell further
 * shows a different piece (TERRAIN.md §6.2).
 *
 * Only the footprint is ghosted. The planner also re-resolves the ring
 * around it, but washing the neighbours would make the brush look
 * bigger than the cells the click actually claims.
 *
 * A footprint cell the plan leaves alone already shows exactly this
 * brush; it is ghosted with what is there, so hovering over terrain the
 * click would not change still outlines the whole footprint instead of
 * going partly invisible.
 */
function resolveTerrainCells(
  scene: MapScene,
  hover: PencilPreviewHover,
  mapResource: MapResource,
  layerId: string,
  terrain: TerrainAddress,
  bounds: MapBounds | undefined,
): PreviewCell[] | null {
  const catalog = terrainCatalogForMap(mapResource)
  const data = catalog.terrainAt(terrain)
  if (!data) return null

  const found = findTileMapForLayer(scene, layerId)
  if (!found) return null

  const footprint = terrainFootprintCells(data, hover.coords.x, hover.coords.y).filter(
    (cell) => !bounds || isInBounds(bounds, cell.x, cell.y),
  )
  if (footprint.length === 0) return null

  const plan = planTerrainEdit({
    editor: found.editor,
    layerId,
    catalog,
    bounds,
    intents: [{ kind: 'terrain', x: hover.coords.x, y: hover.coords.y, terrain }],
  })
  const planned = new Map(plan.cells.map((cell) => [`${cell.tileX},${cell.tileY}`, cell.sprites]))

  const cells: PreviewCell[] = []
  for (const cell of footprint) {
    const sprites = planned.get(`${cell.x},${cell.y}`) ?? snapshotPreviousSprites(found.editor, layerId, cell.x, cell.y)
    // The terrain lands on top of whatever floor the cell keeps (§3.4),
    // so the last sprite is the one the brush put there.
    const top = sprites[sprites.length - 1]
    if (!top) continue
    const sprite = mapResource.getSpriteSetResource(top.spriteSetId)?.sprites[top.spriteId]
    if (sprite) cells.push({ tileX: cell.x, tileY: cell.y, sprite })
  }
  return cells.length > 0 ? cells : null
}

/** The sprite a global tile id draws as on this map, or `null`. */
function resolveCellSprite(mapResource: MapResource, spriteId: number): Sprite | null {
  const info = findSpriteInfoForTileId(mapResource, spriteId)
  if (!info) return null
  return mapResource.getSpriteSetResource(info.spriteSetId)?.sprites[info.spriteId] ?? null
}
