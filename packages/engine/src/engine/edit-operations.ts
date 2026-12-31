import type { EventEmitter, TileMap } from 'excalibur'
import { type Command, PlaceObjectCommand, RemoveObjectCommand } from '../commands/index.ts'
import type { MapEditorComponent } from '../components/index.ts'
import { isPattern, isPieceStamp } from '../resource/tile-stamp.ts'
import { placementById } from '../services/map-lookup.ts'
import { fillWithPattern, layPiece } from '../services/map-piece.ts'
import { asPlaced } from '../services/start-flag.ts'
import { makePlacementId } from '../services/placement-id.ts'
import { buildEraseCommand, buildTerrainPaintCommand } from '../services/terrain-paint.service.ts'
import { buildTileFillCommand } from '../services/tile-fill.service.ts'
import { buildTilePaintCommand, findTileMapForLayer } from '../services/tile-paint.service.ts'
import { tallPiece } from '../services/tall-piece.ts'
import { buildTileStampCommand } from '../services/tile-stamp.service.ts'
import {
  isTileOutsideMap,
  resolveEditLayer,
  resolveMapBounds,
  type TileEditTarget,
  resolveTileEditTarget,
} from '../services/tile-edit-target.ts'
import { basePlacementDefinition, resolvePlacementDefinition } from '../entity/data-access.ts'
import { type PlacementOverrides, placementOverridesFrom } from '../entity/placement-overrides.ts'
import { roundStops, tapStop, withRoundStops } from '../entity/round.ts'
import type { EntityDefinition, EntityState, ObjectPlacement } from '../types/data/index.ts'
import type { EngineEventMap } from '../types/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { EditorSession } from './editor-session.ts'
import type { LayerOperations } from './layer-operations.ts'
import type { ActiveSceneAccessor } from './scene-binding.ts'
import { withAskers } from '../format/questions.ts'

/**
 * What edit operations need from the AI-assistant presence subsystem:
 * the pause gate that refuses its mutations, and the tile flash that
 * attributes an applied one. Narrow so the operations unit-test with a
 * stub instead of a live awareness channel.
 */
export interface EditAttribution {
  isPaused(): boolean
  isActive(): boolean
  flashTile(tileMap: TileMap, tileX: number, tileY: number): void
}

/** A programmatic tile edit: the headless equivalent of a pointer click. */
export interface TileEditRequest {
  /** `null` targets the active layer. */
  readonly layerId: string | null
  readonly tileX: number
  readonly tileY: number
  /**
   * Omitted → the active tile. For a paint, `0` / `null` erases; for a
   * fill, a non-positive sprite is refused (fill is a paint tool).
   */
  readonly spriteId?: number | null
  /** Initiating actor id, stamped onto the outgoing op for attribution. */
  readonly origin?: string
}

/** A programmatic terrain paint — a tile edit that names a brush instead of a sprite. */
export interface TerrainEditRequest {
  /** `null` targets the active layer. */
  readonly layerId: string | null
  readonly tileX: number
  readonly tileY: number
  /** The sprite set holding the terrain, and the terrain's id within it. */
  readonly spriteSetId: string
  readonly terrainId: string
  /** Initiating actor id, stamped onto the outgoing op for attribution. */
  readonly origin?: string
}

/** A programmatic object stamp. */
export interface ObjectPlaceRequest {
  /**
   * The library entry to instantiate. `null` only together with
   * {@link inline}, which then carries the definition instead.
   */
  readonly defId: string | null
  readonly layerId: string | null
  readonly tileX: number
  readonly tileY: number
  readonly origin?: string
  /**
   * A definition the placement carries ITSELF rather than pointing at
   * the library — the schema's `inline`, mutually exclusive with
   * `defId`. The caller hands over the whole definition and gets back a
   * self-contained placement, which is what a generated object needs
   * when no library entry describes it: the § 6.2 "door back" is a copy
   * of another map's door with a rewritten teleport, and the library
   * holds no door to point at.
   */
  readonly inline?: EntityDefinition
}

/** A resolved tile edit: the scene it lands on plus the accepted target. */
interface TileEditContext {
  readonly scene: MapScene
  readonly target: Extract<TileEditTarget<TileMap, MapEditorComponent>, { type: 'resolved' }>
}

export interface EditOperationsOptions {
  readonly activeScene: ActiveSceneAccessor
  readonly session: EditorSession
  readonly layers: LayerOperations
  readonly assistant: EditAttribution
  readonly events: EventEmitter<EngineEventMap>
  readonly execute: (command: Command, origin?: string, partOf?: Command) => void
}

/**
 * Programmatic map edits — what external tooling (D-Bus/MCP) and the AI
 * collaborator drive, as opposed to `TileEditorSystem`'s pointer path.
 *
 * Both paths build the SAME commands through the same builders and
 * route them through the same op-log, so an AI paint undoes and syncs
 * to peers exactly like a human one. What is unique to this side is the
 * guard chain in front of the command — resolved once by
 * {@link resolveEditLayer} / {@link resolveTileEditTarget} rather than
 * re-spelled per operation.
 *
 * **Every public method here is a mutating entry point and MUST run the
 * guard chain**, naming the gates it skips (`AssistantPauseGate`)
 * instead of omitting them. `edit-operations.spec.ts` enumerates this
 * class's public methods and fails on any it does not know about, so a
 * fifth operation cannot quietly ship without its gates — which is
 * exactly how `removeObject` went for as long as it did without a lock
 * check.
 */
export class EditOperations {
  private readonly activeScene: ActiveSceneAccessor
  private readonly session: EditorSession
  private readonly layers: LayerOperations
  private readonly assistant: EditAttribution
  private readonly events: EventEmitter<EngineEventMap>
  private readonly execute: (command: Command, origin?: string, partOf?: Command) => void

  constructor(options: EditOperationsOptions) {
    this.activeScene = options.activeScene
    this.session = options.session
    this.layers = options.layers
    this.assistant = options.assistant
    this.events = options.events
    this.execute = options.execute
  }

  /**
   * Paint (or erase) tiles at `(tileX, tileY)`. `false` when the guard
   * chain refuses: assistant paused, no active map, no resolvable /
   * unlocked layer, or out-of-bounds coords.
   *
   * An **explicit** `request.spriteId` paints exactly that one tile, so
   * the programmatic path (D-Bus / MCP) stays deterministic no matter
   * which brush a human has armed. **Omitting** it means "use the armed
   * brush", and the armed brush may be a multi-tile stamp — then this
   * lays the whole block from `(tileX, tileY)`, the same stroke the
   * pencil makes.
   */
  paintTile(request: TileEditRequest): boolean {
    const context = this.#resolveContext(request)
    if (!context) return false
    const { scene, target } = context
    const stamp = request.spriteId === undefined ? this.session.activeStamp : null
    const bounds = resolveMapBounds(scene.mapResource?.mapData, target.tileMap)
    const spriteId = stamp ? null : (this.#resolveSpriteId(request.spriteId) ?? null)
    const piece = isPieceStamp(stamp) ? stamp : tallPiece(scene.mapResource, stamp, target.layerId)
    if (piece) {
      const at = { origin: { x: request.tileX, y: request.tileY }, bounds, events: this.events }
      const laid = layPiece({ scene, stamp: piece, ...at }, (part, partOf) =>
        this.execute(part, request.origin, partOf),
      )
      if (laid) this.#flash(target.tileMap, request)
      return laid !== null
    }
    const command = stamp
      ? buildTileStampCommand({
          editor: target.editor,
          layerId: target.layerId,
          originX: request.tileX,
          originY: request.tileY,
          stamp,
          bounds,
          // So the stamp's global ids resolve to refs and a block laid
          // into a terrain re-resolves the ring around it (§6.2).
          mapResource: scene.mapResource,
        })
      : spriteId && spriteId > 0
        ? buildTilePaintCommand(
            target.editor,
            target.layerId,
            request.tileX,
            request.tileY,
            spriteId,
            scene.mapResource,
          )
        : buildEraseCommand({
            editor: target.editor,
            mapResource: scene.mapResource,
            layerId: target.layerId,
            tileX: request.tileX,
            tileY: request.tileY,
            bounds,
          })
    // A stamp entirely off the map builds nothing, nor does an erase on the bare floor.
    if (!command) return false
    this.execute(command, request.origin)
    this.#flash(target.tileMap, request)
    return true
  }

  /**
   * Bucket-fill the contiguous region matching the origin tile, as one
   * atomic command. Additionally `false` when no positive fill sprite
   * resolves (no erase-fill) or the region already shows it. As with
   * {@link paintTile}, leaving out `spriteId` means the brush in the hand,
   * and a block or a piece fills over and over.
   */
  fillTile(request: TileEditRequest): boolean {
    const context = this.#resolveContext(request)
    if (!context) return false
    const { scene, target } = context
    const { editor, layerId } = target
    // Region bounds come from the persisted extent, like every other
    // bounds reader — see `resolveMapBounds`.
    const bounds = resolveMapBounds(scene.mapResource?.mapData, target.tileMap)
    const { tileX: x, tileY: y } = request
    const stamp = request.spriteId === undefined ? this.session.activeStamp : null
    const spriteId = this.#resolveSpriteId(request.spriteId)
    if (stamp && isPattern(stamp)) {
      const fill = { scene, editor, layerId, origin: { x, y }, bounds, stamp, events: this.events }
      if (!fillWithPattern(fill, (part, partOf) => this.execute(part, request.origin, partOf))) return false
      this.#flash(target.tileMap, request)
      return true
    }
    const command =
      spriteId && spriteId > 0 ? buildTileFillCommand(editor, scene.mapResource, bounds, layerId, x, y, spriteId) : null
    if (!command) return false
    this.execute(command, request.origin)
    this.#flash(target.tileMap, request)
    return true
  }

  /**
   * Paint a TERRAIN at `(tileX, tileY)`: the brush's footprint plus
   * every neighbour whose piece the new cell changes, as ONE command —
   * one undo step, one op on the wire (TERRAIN.md §7.1).
   *
   * Same guard chain as {@link paintTile}. Additionally `false` when
   * the map's sprite sets define no such terrain, or when the cells
   * already show exactly this shape.
   */
  paintTerrain(request: TerrainEditRequest): boolean {
    const context = this.#resolveContext(request)
    if (!context) return false
    const { scene, target } = context
    const command = buildTerrainPaintCommand({
      editor: target.editor,
      mapResource: scene.mapResource,
      layerId: target.layerId,
      tileX: request.tileX,
      tileY: request.tileY,
      bounds: resolveMapBounds(scene.mapResource?.mapData, target.tileMap),
      terrain: { spriteSetId: request.spriteSetId, terrainId: request.terrainId },
    })
    if (!command) return false
    this.execute(command, request.origin)
    this.#flash(target.tileMap, request)
    return true
  }

  /**
   * Stamp an object onto the map — a library entry by `defId`, or a
   * definition the placement carries itself (`inline`). Returns the new
   * placement's id, which only this method can know (`makePlacementId`
   * mixes in a counter and a random suffix), so a caller that has
   * follow-up work on the object it just created can find it. A second start
   * moves the first ({@link asPlaced}), and this returns the id of that one.
   *
   * `null` when the guard chain refuses, neither `defId` nor `inline`
   * resolves to a definition, or the tile is off-map — an off-map
   * placement would spawn an entity the player can never reach and would
   * ride the op-log to peers.
   */
  placeObject(request: ObjectPlaceRequest): string | null {
    const scene = this.activeScene()
    const layer = resolveEditLayer({
      assistantPause: { mode: 'enforce', paused: this.assistant.isPaused() },
      hasActiveMap: scene !== null,
      requestedLayerId: request.layerId,
      activeLayerId: this.session.activeLayer,
      isLayerLocked: (layerId) => this.layers.isLocked(layerId),
    })
    if (layer.type === 'rejected' || !scene) return null
    // An inline definition IS the definition, so the library lookup
    // applies to `defId` alone. The two are mutually exclusive in the
    // schema (validators reject a placement carrying both), hence the
    // either/or rather than a merge.
    const { defId, inline } = request
    if (!inline && !scene.entityLibrary.some((entity) => entity.id === defId)) return null
    // Same bounds predicate + same authoritative source (persisted
    // `MapData.columns/rows`) as the tile paths and the pointer path.
    if (isTileOutsideMap(scene.mapResource?.mapData, request.tileX, request.tileY)) return null
    const id = makePlacementId(request.tileX, request.tileY)
    const placement: ObjectPlacement = {
      id,
      layerId: layer.layerId,
      tileX: request.tileX,
      tileY: request.tileY,
      // An inline definition's id is conventionally the placement's —
      // same rule `duplicatePlacement` follows for the copy it makes.
      ...(inline ? { inline: { ...inline, id } } : { defId: defId ?? undefined }),
    }
    const payload = asPlaced(placement, scene.mapResource?.mapData, scene.entityLibrary, (layerId) =>
      this.layers.isLocked(layerId),
    )
    if (!payload) return null
    this.execute(new PlaceObjectCommand(payload), request.origin)
    return payload.placement.id
  }

  /**
   * Remove an object placement by id, restoring it on undo.
   *
   * Two things make this entry point different from the other three,
   * and both are deliberate:
   *
   * 1. **The assistant-pause gate is skipped** (`{ mode: 'skip' }`).
   *    This is the ONLY remove path and the human's Props "Remove"
   *    button routes through it, so an engine-level gate silently
   *    disabled the user's own button while the AI was paused. The
   *    assistant's access is gated at the maker's Control/D-Bus
   *    boundary instead, where the caller is known to be the assistant.
   * 2. **The layer is dictated by the placement**, not resolved from
   *    the request / active layer. The lock that matters is the one on
   *    `placement.layerId` — the layer that actually owns the object.
   *
   * The lock itself is NOT skipped: a padlocked layer protects its
   * objects exactly as it protects its tiles.
   */
  removeObject(placementId: string, origin?: string): boolean {
    const scene = this.activeScene()
    if (!scene) return false
    const placement = placementById(scene.mapResource?.mapData, placementId)
    if (!placement) return false
    const layer = resolveEditLayer({
      assistantPause: { mode: 'skip' },
      hasActiveMap: true,
      requestedLayerId: placement.layerId,
      activeLayerId: null,
      isLayerLocked: (layerId) => this.layers.isLocked(layerId),
    })
    if (layer.type === 'rejected') return false
    this.execute(new RemoveObjectCommand({ placement }), origin)
    return true
  }

  /**
   * Duplicate a placement onto a neighbouring tile, returning the copy's
   * id (`null` when a guard refused or no neighbour is on the map).
   *
   * The **whole** placement is copied — `defId` *or* `inline`, plus
   * `overrides` — so duplicating an object the user has renamed or
   * re-configured keeps that work. Re-stamping from `defId` alone would
   * hand back a stock library instance and quietly drop the overrides.
   *
   * The copy lands on a neighbour, not the source tile: `makePlacementId`
   * encodes the tile, and two placements stacked on one cell are
   * indistinguishable on the canvas. First in-bounds direction of
   * right / left / down / up wins.
   *
   * Like {@link removeObject}, the layer is dictated by the placement and
   * its padlock still refuses — but the assistant-pause gate is
   * *enforced* here, because this adds an object just as
   * {@link placeObject} does.
   */
  duplicatePlacement(placementId: string, origin?: string): string | null {
    const scene = this.activeScene()
    const mapData = scene?.mapResource?.mapData
    const source = placementById(mapData, placementId)
    if (!source) return null
    const layer = resolveEditLayer({
      assistantPause: { mode: 'enforce', paused: this.assistant.isPaused() },
      hasActiveMap: true,
      requestedLayerId: source.layerId,
      activeLayerId: null,
      isLayerLocked: (layerId) => this.layers.isLocked(layerId),
    })
    if (layer.type === 'rejected') return null
    const spot = [
      { x: source.tileX + 1, y: source.tileY },
      { x: source.tileX - 1, y: source.tileY },
      { x: source.tileX, y: source.tileY + 1 },
      { x: source.tileX, y: source.tileY - 1 },
    ].find((candidate) => !isTileOutsideMap(mapData, candidate.x, candidate.y))
    if (!spot) return null
    // Deep copy via JSON: `overrides` / `inline` are nested objects, and
    // sharing them between two placements would make an edit to one
    // silently rewrite the other. The schema is JSON-serialisable by
    // contract (see AGENTS.md, transport-friendly schema).
    // What it asks about its own answers, the copy asks about those it gets.
    const id = makePlacementId(spot.x, spot.y)
    const placement: ObjectPlacement = withAskers(source, (by) =>
      by.kind === 'placement' && by.id === source.id ? { ...by, id } : null,
    )
    placement.id = id
    placement.tileX = spot.x
    placement.tileY = spot.y
    // An inline definition's id is conventionally the placement's, so
    // the copy needs its own rather than a twin of the source's.
    if (placement.inline) placement.inline = { ...placement.inline, id: placement.id }
    const payload = asPlaced(placement, mapData, scene?.entityLibrary ?? [], (layerId) => this.layers.isLocked(layerId))
    if (!payload) return null
    this.execute(new PlaceObjectCommand(payload), origin)
    return payload.placement.id
  }

  /**
   * Move a placement to another tile, keeping its id.
   *
   * The id stays: it is the stable key the selection, the save state and
   * every peer address this object by, and `makePlacementId` only
   * encodes coords *for readability* (see that function's note). Minting
   * a new id for a move would break the selection and read as
   * delete-plus-create on the undo stack.
   *
   * Rides a same-id {@link PlaceObjectCommand}, whose apply captures the
   * placement it overwrites in `replaced` — so revert puts the object
   * back on its old tile instead of deleting it, and a peer's revert
   * converges to the same state.
   *
   * Gates like {@link removeObject}: the layer is dictated by the
   * placement (a move stays on its own layer), and the assistant-pause
   * gate is skipped because this is the only move path and the human's
   * "Move" button routes through it — enforcing it would disable the
   * user's own button while they have the AI paused.
   */
  movePlacement(placementId: string, tileX: number, tileY: number, origin?: string): boolean {
    const scene = this.activeScene()
    const mapData = scene?.mapResource?.mapData
    const source = placementById(mapData, placementId)
    if (!source) return false
    const layer = resolveEditLayer({
      assistantPause: { mode: 'skip' },
      hasActiveMap: true,
      requestedLayerId: source.layerId,
      activeLayerId: null,
      isLayerLocked: (layerId) => this.layers.isLocked(layerId),
    })
    if (layer.type === 'rejected') return false
    if (isTileOutsideMap(mapData, tileX, tileY)) return false
    if (source.tileX === tileX && source.tileY === tileY) return false
    this.execute(new PlaceObjectCommand({ placement: { ...source, tileX, tileY } }), origin)
    return true
  }

  /**
   * Replace a placement's per-instance overrides — the Selected page's
   * edits to the name and components of this one object, leaving the
   * library definition it came from untouched.
   *
   * `undefined` clears the block, which is what
   * {@link placementOverridesFrom} returns once the user has set every
   * field back to the library's value. Gates exactly like
   * {@link movePlacement}.
   *
   * `states` are written into a thing that is only on this map. One from the
   * library has those of its kind, and they stay as they are.
   */
  setPlacementOverrides(
    placementId: string,
    overrides: PlacementOverrides | undefined,
    origin?: string,
    states?: readonly EntityState[],
  ): boolean {
    const scene = this.activeScene()
    const source = placementById(scene?.mapResource?.mapData, placementId)
    if (!source) return false
    const layer = resolveEditLayer({
      assistantPause: { mode: 'skip' },
      hasActiveMap: true,
      requestedLayerId: source.layerId,
      activeLayerId: null,
      isLayerLocked: (layerId) => this.layers.isLocked(layerId),
    })
    if (layer.type === 'rejected') return false
    const placement: ObjectPlacement = { ...source }
    // Deleted rather than set to `undefined`: the payload is a wire
    // message, and `JSON.stringify` drops an undefined value anyway —
    // keeping the key would make the local and remote shapes differ.
    // What a newer app wrote beside them is no part of the edit.
    const { name: _name, names: _names, components: _components, ...others } = source.overrides ?? {}
    if (overrides || Object.keys(others).length > 0) placement.overrides = { ...others, ...overrides }
    else delete placement.overrides
    if (states && source.inline) placement.inline = { ...source.inline, states: [...states] }
    // Named here, for the command sees no replacing in an edit that changes nothing, and its undo would take the thing.
    this.execute(new PlaceObjectCommand({ placement, replaced: source }), origin)
    return true
  }

  /**
   * One tap while a round is drawn: a stop comes on this tile, or the one on it
   * goes ({@link tapStop}). One tap is one command, so an undo takes back one tap
   * and a peer sees the round grow.
   *
   * The stops land in the placement's overrides. The first tap takes over those
   * its kind carries, and stops that are off the map are dropped on the way.
   * Gates exactly like {@link setPlacementOverrides}, which does the writing.
   */
  tapRoundStop(placementId: string, tileX: number, tileY: number, origin?: string): boolean {
    const scene = this.activeScene()
    const mapData = scene?.mapResource?.mapData
    const placement = placementById(mapData, placementId)
    if (!scene || !placement || isTileOutsideMap(mapData, tileX, tileY)) return false
    const base = basePlacementDefinition(placement, scene.entityLibrary)
    const now = resolvePlacementDefinition(placement, scene.entityLibrary)
    if (!base || !now) return false
    const before = roundStops(now.components).filter((stop) => !isTileOutsideMap(mapData, stop.tileX, stop.tileY))
    const { stops, gap } = tapStop(before, { tileX, tileY }, this.session.stopGap)
    const edited = { ...now, components: withRoundStops(now.components, stops) }
    if (!this.setPlacementOverrides(placementId, placementOverridesFrom(base, edited), origin)) return false
    this.session.stopGap = gap
    return true
  }

  /** The scene + resolved tile target, or `null` when a guard refused. */
  #resolveContext(request: TileEditRequest): TileEditContext | null {
    const scene = this.activeScene()
    const target = resolveTileEditTarget<TileMap, MapEditorComponent>({
      assistantPause: { mode: 'enforce', paused: this.assistant.isPaused() },
      hasActiveMap: scene !== null,
      requestedLayerId: request.layerId,
      activeLayerId: this.session.activeLayer,
      isLayerLocked: (layerId) => this.layers.isLocked(layerId),
      tileX: request.tileX,
      tileY: request.tileY,
      findTileMap: (layerId) => (scene ? findTileMapForLayer(scene, layerId) : null),
      mapBounds: scene?.mapResource?.mapData ?? null,
    })
    if (!scene || target.type === 'rejected') return null
    return { scene, target }
  }

  /** `undefined` means "use the armed tile"; an explicit value wins. */
  #resolveSpriteId(spriteId: number | null | undefined): number | null {
    return spriteId === undefined ? this.session.activeTile : spriteId
  }

  /**
   * Flash the edited tile in the assistant's colour so the user sees the
   * AI act. Only while the assistant is present — plain programmatic
   * callers (tests) must not grow stray highlight actors.
   */
  #flash(tileMap: TileMap, request: TileEditRequest): void {
    if (this.assistant.isActive()) this.assistant.flashTile(tileMap, request.tileX, request.tileY)
  }
}
