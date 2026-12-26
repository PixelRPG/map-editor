import type { Scene, Tile, TileMap } from 'excalibur'
import type { MapEditorComponent } from '../components/map-editor.component.ts'
import { MapScene } from '../scenes/map.scene.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { bringLayerBack, isLayerTaken } from '../services/friends-work.ts'
import { removeSpritesFromTileForLayer } from '../services/layer.manager.ts'
import { copyTileSprite, getSpritesAt, setSpritesAt, type TileSprite } from '../services/map-editor-shadow.service.ts'
import { findSpriteInfoForTileId } from '../services/sprite-info.resolver.ts'
import { rebuildAllTileGraphics } from '../services/tile-graphics.manager.ts'
import {
  type CellAddress,
  editNameOf,
  nameEdit,
  type NewGround,
  type TileHistory,
  tileHistoryOf,
} from '../services/tile-history.ts'
import { findTileMapForLayer } from '../services/tile-paint.service.ts'
import { sameJsonValue } from '../utils/json-edit.ts'
import type { Command, CommandDirection, CommandFootprint } from './types.ts'

/**
 * Payload of {@link PaintTileCommand}. All identifiers are stable
 * across save/load + cross-peer.
 */
export interface PaintTilePayload {
  layerId: string
  tileX: number
  tileY: number
  /** Global tile id (sprite-set local index + `firstGid`). */
  spriteId: number
  /**
   * Previous sprite refs on the targeted tile + layer, captured before
   * the paint: the ground of a cell nobody painted yet. `[]` means the
   * tile was empty.
   */
  previousSprites: TileSprite[]
}

/** One cell of a tile edit: what it held before, and what the edit puts there. */
interface CellEdit {
  /** Absent = the layer of the edit. */
  layerId?: string
  tileX: number
  tileY: number
  before: CellSprites
  after: CellSprites
}

type TileContext = { tileMap: TileMap; mapResource: MapResource; editor: MapEditorComponent }

/**
 * A change of cells. Drawing it ({@link apply}) writes every cell and leaves
 * nothing behind, as a brush does before the finger is lifted. As an edit
 * ({@link make}) it goes into the {@link TileHistory} of the map, and the cells
 * show what that says: undo and redo switch this one edit off and on, and
 * what somebody painted over it stays.
 */
export abstract class TileCommand<P extends { layerId: string }> implements Command<P> {
  abstract readonly kind: string
  abstract readonly label: string

  constructor(readonly payload: P) {}

  protected abstract edits(map: MapResource): CellEdit[]

  apply(scene: Scene): void {
    this.write(scene, ({ after }) => after)
  }

  /**
   * Make it an edit of the map, below the edits named in `below`.
   * `isOwn`: made on this screen, where the cells may already show it.
   */
  make(scene: Scene, { below, isOwn = false }: MakeOptions = {}): void {
    const map = mapOf(scene)
    if (!map) return
    bringLayersBack(scene, this)
    const contextOf = layerContexts(scene)
    const cells = this.edits(map).map(({ layerId = this.payload.layerId, tileX, tileY, before, after }) => {
      const context = isOwn ? null : contextOf(layerId)
      // Nothing is known of the ground of a cell that was cut off meanwhile, see `setMissingGround`.
      const editor = context?.tileMap.getTile(tileX, tileY) ? context.editor : null
      const now = editor ? getSpritesAt(editor, tileX, tileY, layerId).map(copyTileSprite) : undefined
      return { layerId, tileX, tileY, sprites: after, ground: isOwn ? before : now }
    })
    tileHistoryOf(map.mapData).record(editNameOf(this), cells, below)
    showTiles(scene, cells)
  }

  revert(scene: Scene): void {
    this.switch(scene, false)
  }

  reapply(scene: Scene): void {
    this.switch(scene, true)
  }

  private switch(scene: Scene, isOn: boolean): void {
    const map = mapOf(scene)
    if (!map) return
    const history = tileHistoryOf(map.mapData)
    // It was only drawn, so nobody can have painted over it.
    if (!history.knows(editNameOf(this))) {
      this.write(scene, ({ before, after }) => (isOn ? after : before))
      return
    }
    if (isOn) bringLayersBack(scene, this)
    const cells = cellsOf(this)
    history.switch(editNameOf(this), cells, isOn)
    showTiles(scene, cells)
  }

  /** After {@link setAside}: let it count again and show it. It may be settled, and then there is nothing to switch. */
  putOnTop(scene: Scene, direction: CommandDirection): void {
    const map = mapOf(scene)
    if (!map) return
    if (direction !== 'revert') bringLayersBack(scene, this)
    const cells = cellsOf(this)
    tileHistoryOf(map.mapData).switch(editNameOf(this), cells, direction !== 'revert')
    showTiles(scene, cells)
  }

  /** Only in the history: as if the edit, its undo or its redo had not come yet. */
  setAside(scene: Scene, direction: CommandDirection): void {
    const map = mapOf(scene)
    if (map) tileHistoryOf(map.mapData).switch(editNameOf(this), cellsOf(this), direction === 'revert')
  }

  abstract footprint(): CommandFootprint

  /**
   * This edit without the cells on which `direction` would bring back a tile
   * of a sheet that is gone; `null` when none is left.
   */
  withSheets(
    hasSheet: (id: string) => boolean,
    direction: 'redo' | 'revert',
    history: TileHistory | null,
  ): TileCommand<P> | null {
    const payload = this.payload as unknown as PaintTilePayload | FillTilePayload | PaintCellsPayload
    const isKnown = (sprites: readonly TileSprite[]) => sprites.every(({ spriteSetId }) => hasSheet(spriteSetId))
    const uncovered = ({ previousSprites, ...cell }: Omit<PaintedCell, 'sprites'>) =>
      history?.shown({ ...cell, layerId: cell.layerId ?? payload.layerId }, editNameOf(this)) ?? previousSprites
    if (!('cells' in payload)) return direction === 'redo' || isKnown(uncovered(payload)) ? this : null
    const cells = payload.cells.filter((cell) =>
      isKnown(direction === 'revert' ? uncovered(cell) : 'sprites' in cell ? (cell as PaintedCell).sprites : []),
    )
    if (cells.length === payload.cells.length) return this
    if (cells.length === 0) return null
    const Same = this.constructor as new (payload: unknown) => TileCommand<P>
    const rest = new Same({ ...payload, cells })
    nameEdit(rest, editNameOf(this))
    return rest
  }

  /** `choose` answers what a cell gets. */
  private write(scene: Scene, choose: (cell: CellEdit) => CellSprites): void {
    const map = mapOf(scene)
    if (!map) return
    writeCells(
      scene,
      this.edits(map).map((cell) => ({
        layerId: cell.layerId ?? this.payload.layerId,
        tileX: cell.tileX,
        tileY: cell.tileY,
        sprites: choose(cell),
      })),
    )
  }
}

interface MakeOptions {
  below?: ReadonlySet<string>
  isOwn?: boolean
}

function mapOf(scene: Scene): MapResource | null {
  return scene instanceof MapScene ? (scene.mapResource ?? null) : null
}

function writeCells(scene: Scene, cells: readonly (CellAddress & { sprites: readonly TileSprite[] })[]): void {
  const contextOf = layerContexts(scene)
  for (const { layerId, tileX, tileY, sprites } of cells) {
    const ctx = contextOf(layerId)
    const tile = ctx?.tileMap.getTile(tileX, tileY)
    if (ctx && tile) writeCellSprites(ctx, tile, layerId, sprites)
  }
}

/** Make these cells show what the history of the map says. */
function showTiles(scene: Scene, cells: readonly CellAddress[]): void {
  const map = mapOf(scene)
  if (!map) return
  const history = tileHistoryOf(map.mapData)
  const contextOf = layerContexts(scene)
  const changed = cells.flatMap(({ layerId, tileX, tileY }) => {
    const sprites = history.shown({ layerId, tileX, tileY })
    const editor = contextOf(layerId)?.editor
    if (!sprites || !editor || sameCellSprites(getSpritesAt(editor, tileX, tileY, layerId), sprites)) return []
    return [{ layerId, tileX, tileY, sprites }]
  })
  writeCells(scene, changed)
}

/** The cells of a tile edit, each with its layer. */
function cellsOf({ payload }: TileCommand<{ layerId: string }>): CellAddress[] {
  const known = payload as PaintTilePayload | FillTilePayload | PaintCellsPayload
  const cells: readonly { layerId?: string; tileX: number; tileY: number }[] = 'cells' in known ? known.cells : [known]
  return cells.map(({ layerId = known.layerId, tileX, tileY }) => ({ layerId, tileX, tileY }))
}

/** The layers a tile edit is on. */
export function layersOfEdit(command: TileCommand<{ layerId: string }>): string[] {
  return [...new Set(cellsOf(command).map(({ layerId }) => layerId))]
}

/** Whether the edit is on a layer that an undo took away, and so brings it back. */
export function paintsOnTaken(scene: Scene, command: TileCommand<{ layerId: string }>): boolean {
  const map = mapOf(scene)
  return map !== null && layersOfEdit(command).some((layerId) => isLayerTaken(map.mapData, layerId))
}

function bringLayersBack(scene: Scene, command: TileCommand<{ layerId: string }>): void {
  if (!paintsOnTaken(scene, command)) return
  for (const layerId of layersOfEdit(command)) {
    if (bringLayerBack(scene, layerId, 'layer-drawn')) showPaintOf(scene, layerId)
  }
}

/** What the cells of a tile edit show at this moment, to compare; `null` for any other command. */
export function cellsNow(scene: Scene, command: Command): CellSprites[] | null {
  if (!(command instanceof TileCommand)) return null
  const contextOf = layerContexts(scene)
  return cellsOf(command).map(({ layerId, tileX, tileY }) => {
    const editor = contextOf(layerId)?.editor
    return editor ? getSpritesAt(editor, tileX, tileY, layerId).map(copyTileSprite) : []
  })
}

/**
 * An undo or redo for somebody who got a copy of the map after the edit was
 * made. The copy knows no edit to switch, so this says what lies there now,
 * below everything painted since. `null` when there is nothing to say.
 */
export function groundAfter(
  map: MapResource,
  command: TileCommand<{ layerId: string }>,
  copy: string,
): PaintCellsCommand | null {
  const history = tileHistoryOf(map.mapData)
  const cells = cellsOf(command).flatMap((address) => {
    const sprites = history.shownInCopy(address, copy)
    if (!sprites) return []
    const over = history.groundSince(address, copy)
    return [{ ...address, sprites: [...sprites], previousSprites: [], ...(over.length > 0 ? { over } : {}) }]
  })
  return cells.length > 0 ? new PaintCellsCommand({ layerId: command.payload.layerId, isGround: true, cells }) : null
}

/** A layer that was painted on is on the map again: show on it what was painted, also meanwhile. */
export function showPaintOf(scene: Scene, layerId: string): void {
  const map = mapOf(scene)
  if (!map) return
  const history = tileHistoryOf(map.mapData)
  const cells = history.cellsOf(layerId)
  const editor = cells.length > 0 && resolveContext(scene, layerId)?.editor
  if (!editor) return
  for (const cell of cells) {
    history.setMissingGround(cell, getSpritesAt(editor, cell.tileX, cell.tileY, layerId).map(copyTileSprite))
  }
  showTiles(scene, cells)
}

/** A global tile id as a cell holds it, or `null` when no sheet of the map has it. */
function cellOfTileId(map: MapResource, tileId: number): CellSprites | null {
  const sprite = findSpriteInfoForTileId(map, tileId)
  return sprite && [{ spriteSetId: sprite.spriteSetId, spriteId: sprite.spriteId }]
}

/**
 * Painting a tile = setting the sprite at (tileX, tileY) on `layerId`
 * to `spriteId`, replacing any prior sprites on the same (tile, layer)
 * slot.
 *
 * Construction note: the caller is responsible for populating
 * `previousSprites` from `MapEditorComponent.getSpritesForTileAndLayer`
 * **before** mutating. The command does NOT capture the previous state
 * itself — that would require running side effects in the constructor,
 * which breaks the "command is pure data" contract.
 */
export class PaintTileCommand extends TileCommand<PaintTilePayload> {
  static readonly KIND = 'tile.paint'
  readonly kind = PaintTileCommand.KIND

  get label(): string {
    return `Paint tile (${this.payload.tileX}, ${this.payload.tileY})`
  }

  protected edits(map: MapResource): CellEdit[] {
    const { tileX, tileY, spriteId, previousSprites } = this.payload
    const after = cellOfTileId(map, spriteId)
    return after ? [{ tileX, tileY, before: previousSprites, after }] : []
  }

  footprint(): CommandFootprint {
    return { layerId: this.payload.layerId, tiles: [{ tileX: this.payload.tileX, tileY: this.payload.tileY }] }
  }
}

/**
 * Erasing a tile = clearing the sprites at (tileX, tileY) on `layerId`.
 * Same construction contract as `PaintTileCommand` for the previous-state
 * capture.
 */
export class EraseTileCommand extends TileCommand<Omit<PaintTilePayload, 'spriteId'>> {
  static readonly KIND = 'tile.erase'
  readonly kind = EraseTileCommand.KIND

  get label(): string {
    return `Erase tile (${this.payload.tileX}, ${this.payload.tileY})`
  }

  protected edits(): CellEdit[] {
    const { tileX, tileY, previousSprites } = this.payload
    return [{ tileX, tileY, before: previousSprites, after: [] }]
  }

  footprint(): CommandFootprint {
    return { layerId: this.payload.layerId, tiles: [{ tileX: this.payload.tileX, tileY: this.payload.tileY }] }
  }
}

/**
 * Payload of {@link FillTileCommand}. A single flood-fill spans many
 * cells but is one undo step / one collab op — each cell carries its
 * own `previousSprites` snapshot so revert restores the exact prior
 * state per tile.
 */
export interface FillTilePayload {
  layerId: string
  /** Global tile id to flood with (always `> 0` — fill is a paint tool, not an eraser). */
  spriteId: number
  cells: Array<{ tileX: number; tileY: number; previousSprites: PaintTilePayload['previousSprites'] }>
}

/**
 * Bucket-fill: paint `spriteId` onto every cell in `cells` (the
 * contiguous region resolved by {@link computeFloodFillRegion}) on
 * `layerId`, as one atomic command: a single entry on the undo stack and
 * a single op on the collab log.
 */
export class FillTileCommand extends TileCommand<FillTilePayload> {
  static readonly KIND = 'tile.fill'
  readonly kind = FillTileCommand.KIND

  get label(): string {
    return `Fill ${this.payload.cells.length} tiles`
  }

  protected edits(map: MapResource): CellEdit[] {
    const after = cellOfTileId(map, this.payload.spriteId)
    if (!after) return []
    return this.payload.cells.map(({ tileX, tileY, previousSprites }) => ({
      tileX,
      tileY,
      before: previousSprites,
      after,
    }))
  }

  footprint(): CommandFootprint {
    return {
      layerId: this.payload.layerId,
      tiles: this.payload.cells.map((cell) => ({ tileX: cell.tileX, tileY: cell.tileY })),
    }
  }
}

/** What a cell's sprite list holds — the shadow state's ref, minus the layer it is on. */
export type CellSprites = PaintTilePayload['previousSprites']

/**
 * Whether two cell sprite lists describe the same cell — same sprites,
 * same order, same animations.
 *
 * The "did this actually change anything?" test, shared by everything
 * that builds a `tile.cells` payload: the terrain planner drops cells
 * whose re-resolution landed back where it started, and a stroke drops
 * cells it crossed twice back to their own starting state. Two copies
 * of this comparison would be two definitions of a no-op edit, and the
 * cells one of them kept would be undo steps that undo nothing.
 */
export function sameCellSprites(a: readonly TileSprite[], b: readonly TileSprite[]): boolean {
  if (a.length !== b.length) return false
  return a.every((sprite, index) => {
    const other = b[index]
    return (
      other !== undefined &&
      sprite.spriteSetId === other.spriteSetId &&
      sprite.spriteId === other.spriteId &&
      sprite.animationId === other.animationId &&
      sprite.solid === other.solid &&
      // By value: one of the two may have come from a file or from a peer.
      sameJsonValue(sprite.properties, other.properties) &&
      sameJsonValue(sprite.colliders, other.colliders)
    )
  })
}

/**
 * Payload of {@link PaintCellsCommand}: the general per-cell edit.
 *
 * Where {@link FillTilePayload} writes ONE sprite id to many cells,
 * this writes a whole sprite LIST to each cell independently — which is
 * what a stamp (a different tile per cell) and a terrain brush (a
 * resolved edge piece per cell, over the floor it keeps, §3.4) both
 * need and what a fill cannot express.
 *
 * Sprites are **refs**, not global tile ids: the terrain planner
 * resolves within one sprite set, and `previousSprites` has always been
 * refs, so one form on both sides of the cell removes the only
 * conversion that could disagree with itself.
 */
export interface PaintCellsPayload {
  /** The layer of every cell that does not name its own. */
  layerId: string
  /** The sprites do not go on top: they are what lies below everything painted. See {@link groundAfter}. */
  isGround?: true
  /**
   * Undo-label hint only — never read by `apply`/`revert`. The terrain
   * is named so the stack reads "Paint Path" instead of "Paint 9 tiles".
   */
  label?: { verb: 'paint' | 'erase' | 'fill' | 'stamp'; terrain?: { spriteSetId: string; terrainId: string } }
  cells: PaintedCell[]
}

/** One cell of a {@link PaintCellsPayload}. */
export interface PaintedCell {
  /** The layer this cell is on, where one edit reaches several: a copied piece of the map. */
  layerId?: string
  tileX: number
  tileY: number
  /** The cell's sprite list AFTER the edit. `[]` erases the cell on this layer. */
  sprites: CellSprites
  previousSprites: CellSprites
  /** With `isGround`: new ground that has come over it since. Whoever got the cell in a copy may not know of it. */
  over?: NewGround[]
}

/**
 * Paint an arbitrary set of cells, each with its own sprite list, as
 * ONE command — the vocabulary behind the stamp brush (REDESIGN §5.3),
 * the terrain brush and its re-resolved ring (TERRAIN §7.1), and the
 * one-finger stroke (T7).
 *
 * One command for the whole set: a single undo step, and a single op on
 * the collab log (REDESIGN §8, "one tile-paint command per stroke").
 * Per-cell `previousSprites` so the history knows the ground of a cell
 * nobody painted before.
 *
 * **The payload carries resolved tiles.** A peer applies data; it never
 * re-runs the terrain resolver, so two peers cannot disagree because
 * one of them holds a tileset edit the other has not received yet
 * (TERRAIN §7.1).
 */
export class PaintCellsCommand extends TileCommand<PaintCellsPayload> {
  static readonly KIND = 'tile.cells'
  readonly kind = PaintCellsCommand.KIND

  get label(): string {
    const verb = this.payload.label?.verb ?? 'paint'
    const what = this.payload.label?.terrain?.terrainId
    const head = verb.charAt(0).toUpperCase() + verb.slice(1)
    return what ? `${head} ${what}` : `${head} ${this.payload.cells.length} tiles`
  }

  override make(scene: Scene, how: MakeOptions = {}): void {
    const map = mapOf(scene)
    if (!this.payload.isGround || !map) {
      super.make(scene, how)
      return
    }
    const history = tileHistoryOf(map.mapData)
    const cells = this.payload.cells.map((cell) => ({ ...cell, layerId: cell.layerId ?? this.payload.layerId }))
    for (const cell of cells) {
      if (cell.over) history.addGround(cell, cell.over)
      history.setGround(cell, cell.sprites)
    }
    writeCells(
      scene,
      cells.map((cell) => ({ ...cell, sprites: history.shown(cell) ?? cell.sprites })),
    )
  }

  protected edits(): CellEdit[] {
    return this.payload.cells.map(({ layerId, tileX, tileY, sprites, previousSprites }) => ({
      layerId,
      tileX,
      tileY,
      before: previousSprites,
      after: sprites,
    }))
  }

  /** Every tile once, also where the edit reached it on several layers. */
  footprint(): CommandFootprint {
    const tiles = new Map(this.payload.cells.map(({ tileX, tileY }) => [`${tileX},${tileY}`, { tileX, tileY }]))
    return { layerId: this.payload.layerId, tiles: [...tiles.values()] }
  }
}

/**
 * Put EXACTLY this sprite list on `(tile, layerId)` — the one write
 * every command in this file ends in, for apply and for revert alike.
 *
 * An empty list goes through `removeSpritesFromTileForLayer`, which
 * both clears the shadow state and triggers the graphics rebuild.
 *
 * A non-empty list is written to the shadow directly via `setSpritesAt`
 * (the layer-manager helpers can only add a SINGLE sprite or clear all,
 * never "set this exact array" — the limitation that kept an `overlay`
 * terrain's `[floor, pathTile]` cell unexpressible), and then the
 * graphics rebuild is called **by hand**. Forgetting that call was a
 * real bug: the shadow state updated but the canvas kept showing the
 * painted sprite, so undo *appeared* to do nothing.
 */
function writeCellSprites(ctx: TileContext, tile: Tile, layerId: string, sprites: readonly TileSprite[]): void {
  if (sprites.length === 0) {
    removeSpritesFromTileForLayer(ctx.tileMap, ctx.mapResource, tile, layerId)
    return
  }
  setSpritesAt(ctx.editor, tile.x, tile.y, layerId, sprites)
  rebuildAllTileGraphics(ctx.tileMap, ctx.mapResource, tile)
  // A write can swap solid → walkable (or vice-versa); recompute so
  // collision matches what the user just saw.
  ctx.mapResource.refreshTileSolidFromEditor(ctx.tileMap, tile)
}

/**
 * Resolve the **plane-correct** `TileMap` + `MapResource` for the
 * command's target layer. A `MapScene` holds one tilemap per
 * `LayerPlane` (ground / hero / overlay — see
 * `TileMapPlaneComponent`), so "the" tilemap is ambiguous: an earlier
 * version of this helper grabbed the *first* tilemap in the scene,
 * which is always the ground plane (`buildPlaneTileMaps` adds
 * planes in ground → hero → overlay order). Every hero/overlay-layer
 * paint then mutated the wrong tilemap's shadow state — wrong render
 * z, and undo (whose `previousSprites` snapshot was read from the
 * plane-correct shadow that never saw the paint) erased earlier paints
 * instead of restoring them. Delegating to {@link findTileMapForLayer}
 * keeps this resolution identical to the interactive paths
 * (`TileEditorSystem`, `Engine.paintTileAt`).
 *
 * Returns `null` when the scene isn't a `MapScene` or isn't realised
 * yet (silent — commands may legitimately arrive before/after a map
 * is live). An unknown layer id or a missing plane tilemap is warned
 * explicitly and skipped: it is non-critical (a remote peer can paint
 * a layer the local map no longer has), but it must NOT silently fall
 * back to another plane's tilemap.
 */
function resolveContext(scene: Scene, layerId: string): TileContext | null {
  if (!(scene instanceof MapScene)) return null
  const mapResource = scene.mapResource
  if (!mapResource) return null
  const found = findTileMapForLayer(scene, layerId)
  if (!found) {
    console.warn(`[PaintTile] no plane tilemap resolves for layer "${layerId}" — command skipped`)
    return null
  }
  return { tileMap: found.tileMap, mapResource, editor: found.editor }
}

/** {@link resolveContext}, asked once per layer however many cells an edit has there. */
function layerContexts(scene: Scene): (layerId: string) => TileContext | null {
  const known = new Map<string, TileContext | null>()
  return (layerId) => {
    const context = known.has(layerId) ? (known.get(layerId) ?? null) : resolveContext(scene, layerId)
    known.set(layerId, context)
    return context
  }
}
