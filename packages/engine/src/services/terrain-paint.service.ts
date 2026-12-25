import type { CellSprites, PaintCellsPayload } from '../commands/paint-tile.command.ts'
import { EraseTileCommand, PaintCellsCommand, sameCellSprites } from '../commands/paint-tile.command.ts'
import type { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import {
  TERRAIN_MASK_FULL,
  resolveTerrainTile,
  terrainFootprintCells,
  terrainIndexOf,
  terrainMaskAt,
} from '../resource/terrain.ts'
import type { TerrainAddress, TerrainBounds } from '../resource/terrain.ts'
import type { SpriteSetData, TerrainData } from '../types/data/index.ts'
import { floorOnLayer, type HoleTest, isBareFloor, layStack, type LayerFloor, onFloor } from './tile-holes.ts'
import { copyTileSprite, getSpritesAt, type TileSprite } from './map-editor-shadow.service.ts'
import { isInBounds } from './map-bounds.ts'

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

/** A sprite as it sits in a cell — the shadow ref without its layer. */
export type TileSpriteSlot = TileSprite

/**
 * Terrain lookup for the sprite sets a map uses.
 *
 * Built once per edit rather than per neighbour: the alternative is a
 * linear scan of every terrain's table for every one of the (at most
 * 16) touched cells times eight neighbours.
 */
export interface TerrainCatalog {
  /** The terrain a sprite in a cell belongs to, or `undefined`. */
  terrainOfSprite(spriteSetId: string, spriteId: number): TerrainData | undefined
  /** The terrain a brush addresses, or `undefined`. */
  terrainAt(address: TerrainAddress): TerrainData | undefined
  /** Whether any sprite set in the catalogue defines a terrain at all. */
  readonly hasTerrains: boolean
}

/** Build a catalogue from `(spriteSetId → data)` pairs. Pure — the unit tests use it directly. */
export function terrainCatalogOf(sets: Iterable<readonly [string, Pick<SpriteSetData, 'terrains'>]>): TerrainCatalog {
  const bySet = new Map<string, Map<number, TerrainData>>()
  const byId = new Map<string, Map<string, TerrainData>>()
  let hasTerrains = false
  for (const [spriteSetId, data] of sets) {
    bySet.set(spriteSetId, terrainIndexOf(data))
    const ids = new Map<string, TerrainData>()
    for (const terrain of data.terrains ?? []) {
      if (!ids.has(terrain.id)) ids.set(terrain.id, terrain)
      hasTerrains = true
    }
    byId.set(spriteSetId, ids)
  }
  return {
    hasTerrains,
    terrainOfSprite: (spriteSetId, spriteId) => bySet.get(spriteSetId)?.get(spriteId),
    terrainAt: ({ spriteSetId, terrainId }) => byId.get(spriteSetId)?.get(terrainId),
  }
}

/** The catalogue for every sprite set a loaded map holds. */
export function terrainCatalogForMap(mapResource: MapResource | null | undefined): TerrainCatalog {
  if (!mapResource) return terrainCatalogOf([])
  const entries: Array<readonly [string, Pick<SpriteSetData, 'terrains'>]> = []
  for (const [spriteSetId, resource] of mapResource.getAllSpriteSetResources()) {
    if (resource.data) entries.push([spriteSetId, resource.data])
  }
  return terrainCatalogOf(entries)
}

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
  const { editor, layerId, catalog, bounds, floor, intents, hasHoles = () => false } = request
  const scratch = new Map<string, CellSprites>()
  const touched = new Set<string>()
  let touchesTerrain = false

  const read = (x: number, y: number): CellSprites => {
    const existing = scratch.get(cellKey(x, y))
    if (existing) return existing
    return getSpritesAt(editor, x, y, layerId).map(copyTileSprite)
  }
  const write = (x: number, y: number, sprites: CellSprites): void => {
    scratch.set(cellKey(x, y), sprites)
    touched.add(cellKey(x, y))
  }
  const terrainOf = (sprite: TileSpriteSlot): TerrainData | undefined =>
    catalog.terrainOfSprite(sprite.spriteSetId, sprite.spriteId)

  // --- Pass one: the intents.
  for (const intent of intents) {
    if (intent.kind === 'terrain') {
      const terrain = catalog.terrainAt(intent.terrain)
      if (!terrain) continue
      // A terrain with no usable table would paint `null`; skip rather
      // than write a hole.
      const provisional = resolveTerrainTile(terrain, TERRAIN_MASK_FULL)
      if (provisional === null) continue
      touchesTerrain = true
      for (const cell of terrainFootprintCells(terrain, intent.x, intent.y)) {
        if (outside(cell.x, cell.y, bounds)) continue
        const before = read(cell.x, cell.y)
        write(cell.x, cell.y, placeTerrain(before, terrain, intent.terrain.spriteSetId, provisional, terrainOf))
      }
      continue
    }

    if (intent.kind === 'clear') {
      if (outside(intent.x, intent.y, bounds)) continue
      const before = read(intent.x, intent.y)
      const removed = before[before.length - 1]
      if (removed && terrainOf(removed)) touchesTerrain = true
      write(intent.x, intent.y, before.slice(0, -1))
      continue
    }

    if (outside(intent.x, intent.y, bounds)) continue
    const before = read(intent.x, intent.y)
    // A plain tile replaces the cell, but for the ground under one with
    // holes. It counts as a terrain edit when it removes a
    // member — that is what closes a path around a flower stamped into
    // it (§6.2) — or when the placed tile is itself a member.
    const stack = intent.kind === 'stack' ? intent.sprites : [intent.sprite]
    if ([...before, ...stack].some((sprite) => terrainOf(sprite))) touchesTerrain = true
    write(intent.x, intent.y, layStack(before, stack, hasHoles))
  }

  // --- Pass two: re-resolve the touched cells and the ring around them.
  const ring = new Set<string>()
  const ringCells: Array<{ x: number; y: number }> = []
  for (const key of touched) {
    const [x, y] = key.split(',').map(Number)
    if (x === undefined || y === undefined) continue
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (outside(nx, ny, bounds)) continue
        const nkey = cellKey(nx, ny)
        if (ring.has(nkey)) continue
        ring.add(nkey)
        ringCells.push({ x: nx, y: ny })
      }
    }
  }

  const painted = new Set<TerrainData | undefined>()
  for (const intent of intents) if (intent.kind === 'terrain') painted.add(catalog.terrainAt(intent.terrain))
  const placed = new Set<string>()
  const byHand = new Set<string>()
  for (const intent of painted.size > 0 ? [] : intents) {
    if (intent.kind !== 'tile' && intent.kind !== 'stack') continue
    // A copied piece is no line being laid tile by tile, so a path beside it closes up.
    if (intent.kind === 'tile') placed.add(spriteKey(intent.sprite))
    byHand.add(cellKey(intent.x, intent.y))
  }
  /** What the brush would have shown here before this edit is what is here. */
  const isBrushed = (x: number, y: number, sprite: TileSpriteSlot, terrain: TerrainData): boolean => {
    // One more of the same tile: the line being laid by hand right now.
    if (placed.has(spriteKey(sprite))) return false
    const wasTerrain = (nx: number, ny: number) =>
      getSpritesAt(editor, nx, ny, layerId).some((other) => terrainOf(other) === terrain)
    return resolveTerrainTile(terrain, terrainMaskAt(x, y, wasTerrain, bounds)) === sprite.spriteId
  }

  for (const cell of ringCells) {
    if (byHand.has(cellKey(cell.x, cell.y))) continue
    const before = read(cell.x, cell.y)
    let next: CellSprites | null = null
    for (let index = 0; index < before.length; index++) {
      const sprite = before[index]
      if (!sprite) continue
      const terrain = terrainOf(sprite)
      if (!terrain) continue
      if (!painted.has(terrain) && !isBrushed(cell.x, cell.y, sprite, terrain)) continue
      const mask = terrainMaskAt(
        cell.x,
        cell.y,
        (nx, ny) => read(nx, ny).some((other) => terrainOf(other) === terrain),
        bounds,
      )
      const resolved = resolveTerrainTile(terrain, mask)
      // Under the terrain brush also plain water (a `member`) becomes a
      // piece of the shore, as §6.4 asks for.
      if (resolved === null || resolved === sprite.spriteId) continue
      next ??= [...before]
      next[index] = { ...sprite, spriteId: resolved }
    }
    if (next) write(cell.x, cell.y, next)
  }

  // --- The diff: only cells whose list actually changed.
  const cells: PaintCellsPayload['cells'] = []
  for (const key of scratch.keys()) {
    const [x, y] = key.split(',').map(Number)
    if (x === undefined || y === undefined) continue
    const previousSprites = getSpritesAt(editor, x, y, layerId).map(copyTileSprite)
    // Last, because only now it is settled which piece of a terrain lies here.
    const sprites = onFloor(scratch.get(key) ?? [], floor)
    if (sameCellSprites(previousSprites, sprites)) continue
    cells.push({ tileX: x, tileY: y, sprites, previousSprites })
  }
  // Sorted so two peers planning the same edit produce byte-identical
  // payloads; `Map` iteration order is insertion order, which depends on
  // the order the intents arrived in.
  cells.sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX)

  return { cells, touchesTerrain }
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
  before: CellSprites,
  terrain: TerrainData,
  spriteSetId: string,
  provisionalSpriteId: number,
  terrainOf: (sprite: TileSpriteSlot) => TerrainData | undefined,
): CellSprites {
  const placed: TileSpriteSlot = { spriteSetId, spriteId: provisionalSpriteId }
  const existing = before.findIndex((sprite) => terrainOf(sprite) === terrain)
  if (existing >= 0) {
    const next = [...before]
    next[existing] = placed
    return next
  }
  if (!terrain.overlay) return [placed]
  const floor = before.find((sprite) => !terrainOf(sprite)?.overlay)
  return floor ? [floor, placed] : [placed]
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
