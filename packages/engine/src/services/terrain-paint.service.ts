import type { CellSprites, PaintCellsPayload } from '../commands/paint-tile.command.ts'
import { EraseTileCommand, PaintCellsCommand, sameCellSprites } from '../commands/paint-tile.command.ts'
import type { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { TERRAIN_MASK_FULL, resolveTerrainTile, terrainFootprintCells, terrainMaskAt } from '../resource/terrain.ts'
import type { TerrainAddress, TerrainBounds } from '../resource/terrain.ts'
import type { TerrainData } from '../types/data/index.ts'
import { type TerrainCatalog, terrainCatalogForMap } from './terrain-catalog.ts'
import { TerrainScratch } from './terrain-scratch.ts'
import { floorOnLayer, type HoleTest, isBareFloor, layStack, type LayerFloor, onFloor } from './tile-holes.ts'
import { copyTileSprite, getSpritesAt, type TileSprite } from './map-editor-shadow.service.ts'
import { isInBounds, type MapCell } from './map-bounds.ts'

/**
 * The terrain planner — the ONE place that decides which sprite every
 * cell holds after a terrain-aware edit.
 *
 * It takes the shadow state, a layer and a list of intents ("put
 * terrain T here", "take the top thing off there", "put this exact tile
 * there"), applies them to a scratch copy, re-resolves every terrain
 * member in the touched cells AND the ring around them, and returns
 * only the cells whose sprite list actually changed — each with its
 * `previousSprites`, ready to become one {@link PaintCellsCommand}.
 *
 * Three consequences worth naming, all of them design (`TERRAIN.md`
 * §6.2, §7.1, §7.3):
 *
 * - **One planner, not per-tool logic.** Pencil, eraser, fill and the
 *   plain tile pencil differ only in the intents they hand in. "Any
 *   edit that adds or removes a terrain member re-resolves the ring
 *   around it" is implemented once, here.
 * - **Same layer only.** Neighbours are read from `layerId` and nowhere
 *   else, so the same terrain on two layers is two independent shapes
 *   and no other layer's lock is ever involved.
 * - **Resolved tiles travel, not intents.** The plan is data; a peer
 *   applies it without running the resolver, so a tileset edit one peer
 *   has not received yet cannot make the two disagree.
 */

/** One edit handed to the planner. Coordinates are tile coordinates on the planned layer. */
export type TerrainPaintIntent =
  /** Put `terrainId` of `spriteSetId` here — the whole footprint (2×2 for a patch terrain). */
  | { readonly kind: 'terrain'; readonly x: number; readonly y: number; readonly terrain: TerrainAddress }
  /** Take the top thing off this cell — the eraser's whole rule (§6.2). */
  | { readonly kind: 'clear'; readonly x: number; readonly y: number }
  /** Put exactly this sprite here ({@link layStack}) — the plain pencil, the stamp. Never swapped for another piece. */
  | { readonly kind: 'tile'; readonly x: number; readonly y: number; readonly sprite: TileSpriteSlot }
  /** Put this cell of a copied piece here, the lowest tile first. Like `tile`, but what it touches joins on to it. */
  | { readonly kind: 'stack'; readonly x: number; readonly y: number; readonly sprites: readonly TileSpriteSlot[] }

export type { TerrainAddress }
export { type TerrainCatalog, terrainCatalogForMap, terrainCatalogOf } from './terrain-catalog.ts'

/** A sprite as it sits in a cell — the shadow ref without its layer. */
export type TileSpriteSlot = TileSprite

/** Everything one planning pass needs. One object because the pieces travel together. */
export interface TerrainPlanRequest {
  readonly editor: MapEditorComponent
  readonly layerId: string
  readonly catalog: TerrainCatalog
  /** Map extent — cells beyond it count as the same terrain, so water runs off the edge (§3.1). */
  readonly bounds?: TerrainBounds
  /** Which tiles keep the ground under them ({@link holesOnLayer}). Without it every tile replaces its cell. */
  readonly hasHoles?: HoleTest
  /** The floor of the layer ({@link floorOnLayer}): no edited cell is left without ground. */
  readonly floor?: LayerFloor | null
  readonly intents: readonly TerrainPaintIntent[]
}

/** What the planner found. */
export interface TerrainPlan {
  /** Only the cells whose sprite list actually changed. Empty means "this edit is a no-op". */
  readonly cells: PaintCellsPayload['cells']
  /**
   * Whether a terrain member was added or removed. The signal
   * `TileEditorSystem` uses to pick `tile.cells` over the old
   * single-cell commands: an edit that touches no terrain keeps the
   * command, the undo label and the wire op it has always had.
   */
  readonly touchesTerrain: boolean
}

function cellKey(x: number, y: number): string {
  return `${x},${y}`
}

function spriteKey({ spriteSetId, spriteId }: TileSpriteSlot): string {
  return `${spriteSetId}#${spriteId}`
}

/**
 * Plan a terrain-aware edit.
 *
 * Two passes, and the order is the point. Pass one applies the intents
 * to a scratch layer, writing a PROVISIONAL member sprite wherever a
 * terrain lands: which of its 29 pieces belongs there cannot be decided
 * while the neighbours are still being placed, and any member answers
 * "yes, this cell is Path" for the mask. Pass two then re-resolves
 * every terrain sprite in the touched cells and their ring against the
 * finished scratch state.
 *
 * **A tile chosen by hand stays the tile that was chosen** (§6.4). Without
 * a terrain intent, pass two leaves the placed cells alone, and in the ring
 * it only touches what a terrain brush drew: a neighbour that already shows
 * another piece than the brush would have put there was laid by hand. A
 * terrain intent also takes over hand-laid tiles, but only of its OWN
 * terrain: a path beside a flower is no reason to make a flower bed of it.
 */
export function planTerrainEdit(request: TerrainPlanRequest): TerrainPlan {
  const scratch = new TerrainScratch(request)
  const touchesTerrain = layIntents(scratch, request)
  joinTerrains(scratch, request)
  return { cells: changedCells(scratch, request.floor), touchesTerrain }
}

/** Pass one: lay what the intents say. Returns whether a terrain member came or went. */
function layIntents(scratch: TerrainScratch, request: TerrainPlanRequest): boolean {
  const { bounds, hasHoles = () => false } = request
  let touchesTerrain = false
  for (const intent of request.intents) {
    if (intent.kind === 'terrain') {
      if (layTerrain(scratch, intent, request)) touchesTerrain = true
      continue
    }
    const { x, y } = intent
    if (outside(x, y, bounds)) continue
    const before = scratch.read(x, y)
    if (intent.kind === 'clear') {
      const removed = before[before.length - 1]
      if (removed && scratch.terrainOf(removed)) touchesTerrain = true
      scratch.write(x, y, before.slice(0, -1))
      continue
    }
    // A plain tile replaces the cell, but for the ground under one with
    // holes. It counts as a terrain edit when it removes a
    // member — that is what closes a path around a flower stamped into
    // it (§6.2) — or when the placed tile is itself a member.
    const stack = intent.kind === 'stack' ? intent.sprites : [intent.sprite]
    if ([...before, ...stack].some((sprite) => scratch.terrainOf(sprite))) touchesTerrain = true
    scratch.write(x, y, layStack(before, stack, hasHoles))
  }
  return touchesTerrain
}

/** Lay a provisional piece in the whole footprint. `false` for a terrain that has none. */
function layTerrain(
  scratch: TerrainScratch,
  { x, y, terrain: address }: Extract<TerrainPaintIntent, { kind: 'terrain' }>,
  { catalog, bounds }: TerrainPlanRequest,
): boolean {
  const terrain = catalog.terrainAt(address)
  if (!terrain) return false
  // A terrain with no usable table would paint `null`; skip rather
  // than write a hole.
  const provisional = resolveTerrainTile(terrain, TERRAIN_MASK_FULL)
  if (provisional === null) return false
  for (const cell of terrainFootprintCells(terrain, x, y)) {
    if (outside(cell.x, cell.y, bounds)) continue
    const piece = { spriteSetId: address.spriteSetId, spriteId: provisional }
    scratch.write(cell.x, cell.y, placeTerrain(scratch, scratch.read(cell.x, cell.y), terrain, piece))
  }
  return true
}

/** Pass two: give every terrain piece in the written cells and around them the picture its neighbours ask for. */
function joinTerrains(scratch: TerrainScratch, { catalog, bounds, intents }: TerrainPlanRequest): void {
  const painted = new Set<TerrainData | undefined>()
  for (const intent of intents) if (intent.kind === 'terrain') painted.add(catalog.terrainAt(intent.terrain))
  const byHand = laidByHand(painted.size > 0 ? [] : intents)

  /** What the brush would have shown here before this edit is what is here. */
  const isBrushed = (x: number, y: number, sprite: TileSpriteSlot, terrain: TerrainData): boolean => {
    // One more of the same tile: the line being laid by hand right now.
    if (byHand.tiles.has(spriteKey(sprite))) return false
    const mask = terrainMaskAt(x, y, (nx, ny) => scratch.wasTerrain(nx, ny, terrain), bounds)
    return resolveTerrainTile(terrain, mask) === sprite.spriteId
  }
  const joined = (x: number, y: number, sprite: TileSpriteSlot): TileSpriteSlot => {
    const terrain = scratch.terrainOf(sprite)
    if (!terrain || !(painted.has(terrain) || isBrushed(x, y, sprite, terrain))) return sprite
    const mask = terrainMaskAt(x, y, (nx, ny) => scratch.isTerrain(nx, ny, terrain), bounds)
    // Under the terrain brush also plain water (a `member`) becomes a
    // piece of the shore, as §6.4 asks for.
    const spriteId = resolveTerrainTile(terrain, mask)
    return spriteId === null || spriteId === sprite.spriteId ? sprite : { ...sprite, spriteId }
  }

  for (const { x, y } of withRing(scratch.written(), bounds)) {
    if (byHand.cells.has(cellKey(x, y))) continue
    const before = scratch.read(x, y)
    const next = before.map((sprite) => joined(x, y, sprite))
    if (next.some((sprite, index) => sprite !== before[index])) scratch.write(x, y, next)
  }
}

/** The cells somebody chose a tile for, and the tiles they lay one by one. */
function laidByHand(intents: readonly TerrainPaintIntent[]): {
  readonly cells: ReadonlySet<string>
  readonly tiles: ReadonlySet<string>
} {
  const cells = new Set<string>()
  const tiles = new Set<string>()
  for (const intent of intents) {
    if (intent.kind !== 'tile' && intent.kind !== 'stack') continue
    cells.add(cellKey(intent.x, intent.y))
    // A copied piece is no line being laid tile by tile, so a path beside it closes up.
    if (intent.kind === 'tile') tiles.add(spriteKey(intent.sprite))
  }
  return { cells, tiles }
}

/** The cells and their eight neighbours, each once and inside the map. */
function withRing(cells: readonly MapCell[], bounds?: TerrainBounds): Iterable<MapCell> {
  const ring = new Map<string, MapCell>()
  for (const cell of cells) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const [x, y] = [cell.x + dx, cell.y + dy]
        const key = cellKey(x, y)
        if (!ring.has(key) && !outside(x, y, bounds)) ring.set(key, { x, y })
      }
    }
  }
  return ring.values()
}

/** The diff: only cells whose list actually changed. */
function changedCells(scratch: TerrainScratch, floor?: LayerFloor | null): PaintCellsPayload['cells'] {
  const cells: PaintCellsPayload['cells'] = []
  for (const { x, y, sprites: laid } of scratch.written()) {
    const previousSprites = scratch.readMap(x, y)
    // Last, because only now it is settled which piece of a terrain lies here.
    const sprites = onFloor(laid, floor)
    if (sameCellSprites(previousSprites, sprites)) continue
    cells.push({ tileX: x, tileY: y, sprites, previousSprites })
  }
  // Sorted so two peers planning the same edit produce byte-identical
  // payloads; the scratch keeps the order the intents arrived in.
  return cells.sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX)
}

/** Whether `(x, y)` lies outside the map. Without bounds nothing is outside. */
function outside(x: number, y: number, bounds?: TerrainBounds): boolean {
  return bounds !== undefined && !isInBounds(bounds, x, y)
}

/**
 * The cell's new sprite list once `terrain` lands in it.
 *
 * An `overlay` terrain keeps the floor — `[floor, terrainTile]`, where
 * the floor is the first sprite already in the cell that belongs to no
 * overlay terrain (§3.4). Anything opaque replaces the cell. A cell
 * that already holds this very terrain keeps its position in the list,
 * so repainting a path never reorders the stack under it.
 */
function placeTerrain(
  scratch: TerrainScratch,
  before: CellSprites,
  terrain: TerrainData,
  piece: TileSpriteSlot,
): CellSprites {
  const existing = before.findIndex((sprite) => scratch.terrainOf(sprite) === terrain)
  if (existing >= 0) return before.map((sprite, index) => (index === existing ? piece : sprite))
  if (!terrain.overlay) return [piece]
  const floor = before.find((sprite) => !scratch.terrainOf(sprite)?.overlay)
  return floor ? [floor, piece] : [piece]
}

/**
 * Plan + wrap in one step: the command a terrain-aware edit executes,
 * or `null` when it would change nothing.
 */
export function buildPaintCellsCommand(
  request: TerrainPlanRequest,
  label?: PaintCellsPayload['label'],
): PaintCellsCommand | null {
  const plan = planTerrainEdit(request)
  if (plan.cells.length === 0) return null
  return new PaintCellsCommand({ layerId: request.layerId, label, cells: plan.cells })
}

/** What the per-tool entry points below share. */
export interface TerrainToolRequest {
  readonly editor: MapEditorComponent
  readonly mapResource: MapResource | null | undefined
  readonly layerId: string
  readonly tileX: number
  readonly tileY: number
  readonly bounds?: TerrainBounds
}

/**
 * The pencil with a terrain armed: the brush's footprint at
 * `(tileX, tileY)` plus the re-resolved ring, as ONE command.
 *
 * `null` when the brush does not resolve (no such terrain in the map's
 * sprite sets) or when the cells already show exactly this.
 */
export function buildTerrainPaintCommand(
  request: TerrainToolRequest & { readonly terrain: TerrainAddress },
): PaintCellsCommand | null {
  const { editor, layerId, bounds, tileX, tileY, terrain } = request
  const catalog = terrainCatalogForMap(request.mapResource)
  if (!catalog.terrainAt(terrain)) return null
  return buildPaintCellsCommand(
    {
      editor,
      layerId,
      catalog,
      bounds,
      floor: floorOnLayer(request.mapResource, layerId),
      intents: [{ kind: 'terrain', x: tileX, y: tileY, terrain }],
    },
    { verb: 'paint', terrain },
  )
}

/**
 * The eraser on one cell: take the top thing off and re-resolve the ring
 * (§6.2). On a map that names its floor ({@link floorOnLayer}) the floor comes
 * back where a hole would be, and `null` means the cell shows nothing else, so
 * the eraser has nothing to do. Without a floor there is always a command.
 */
export function buildEraseCommand(request: TerrainToolRequest): PaintCellsCommand | EraseTileCommand | null {
  const { editor, layerId, tileX, tileY } = request
  const previousSprites = getSpritesAt(editor, tileX, tileY, layerId).map(copyTileSprite)
  const floor = floorOnLayer(request.mapResource, layerId)
  if (isBareFloor(previousSprites, floor)) return null
  return buildPeelCommand(request) ?? new EraseTileCommand({ layerId, tileX, tileY, previousSprites })
}

/**
 * The eraser over a cell that holds more than one sprite, a piece of a
 * terrain, or a tile laid over the floor.
 *
 * `null` means the cell holds one plain tile or nothing, and the plain
 * `tile.erase` clears it.
 */
export function buildPeelCommand(request: TerrainToolRequest): PaintCellsCommand | null {
  const { editor, layerId, bounds, tileX, tileY } = request
  const catalog = terrainCatalogForMap(request.mapResource)
  const floor = floorOnLayer(request.mapResource, layerId)
  const stacked = getSpritesAt(editor, tileX, tileY, layerId).length > 1
  if (!catalog.hasTerrains && !stacked && !floor) return null
  const plan = planTerrainEdit({
    editor,
    layerId,
    catalog,
    bounds,
    floor,
    intents: [{ kind: 'clear', x: tileX, y: tileY }],
  })
  if ((!plan.touchesTerrain && !stacked && !floor) || plan.cells.length === 0) return null
  return new PaintCellsCommand({ layerId, label: { verb: 'erase' }, cells: plan.cells })
}
