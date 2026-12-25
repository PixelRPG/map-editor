import {
  BodyComponent,
  type BoundingBox,
  type Collider,
  Colliders,
  type CompositeCollider,
  type ExcaliburGraphicsContext,
  GraphicsComponent,
  type Tile,
  TileMap,
  type TileMapOptions,
  Vector,
  vec,
} from 'excalibur'
import { CollisionRegionsComponent } from '../components/collision-regions.component.ts'
import { createRegionGrid, regionIndexOfTile } from '../services/collision-regions.ts'
import { BakedChunksComponent } from '../components/baked-chunks.component.ts'
import { drawBakedChunks } from '../services/baked-chunks.ts'

/**
 * Excalibur's private dirty flag, which the base class re-arms on
 * construction and on position changes. The spec fails if an upgrade
 * renames it, so the gate cannot silently stop gating.
 */
interface TileMapColliderInternals {
  _collidersDirty: boolean
  _composite: CompositeCollider
  _strategy: CompositeCollider['compositeStrategy']
  _updateColliders: () => void
}

/** What a plane of a map is made from: Excalibur's own options, and where the map begins. */
export interface PlaneOptions extends TileMapOptions {
  origin?: { readonly x: number; readonly y: number }
}

/**
 * A `TileMap` that builds its collision geometry only on request.
 *
 * Stock Excalibur rebuilds the tilemap's `CompositeCollider` on the
 * first update and again after every `tile.solid` change — one box per
 * blocking tile, thousands on a ported world — and then re-transforms
 * every one of them each frame in `CollisionSystem`. The editor never
 * simulates, so that is pure cost there (`docs/design/excalibur-1.md`
 * §2.2). Here the build is skipped while {@link collisionActive} is
 * false and replayed in one go when it turns true.
 *
 * Do not flip the flag directly — `setCollisionActive` in
 * `services/collision-mode.ts` is the one switch, so the scene's
 * physics world and its tilemaps cannot disagree.
 */
export class PlaneTileMap extends TileMap {
  private _collisionActive = false

  /** The cell at the top left, see `MapData.origin`. */
  readonly origin: Readonly<{ x: number; y: number }>

  constructor(options: PlaneOptions) {
    super(options)
    this.origin = { x: options.origin?.x ?? 0, y: options.origin?.y ?? 0 }
    this.placeTiles()
    // The base constructor starts dirty; with collision off there is
    // nothing to build until someone asks for it.
    this.internals._collidersDirty = false
    // Excalibur's own build meshes EVERY solid tile into one composite;
    // ours builds only the regions marked active (§ P4).
    this.internals._updateColliders = () => this.rebuildColliders()
    this.regions = new CollisionRegionsComponent(createRegionGrid(options))
    this.addComponent(this.regions)
    this.sleepBody()
  }

  /**
   * Excalibur numbers its tiles from (0,0). Ours carry the cell of the map they
   * are, so that every reader of `tile.x` means the same cell on every map.
   */
  private placeTiles(): void {
    const { x, y } = this.origin
    if (x === 0 && y === 0) return
    for (const tile of this.tiles) {
      const cell: { -readonly [K in 'x' | 'y']: Tile[K] } = tile
      cell.x += x
      cell.y += y
      tile.flagDirty()
    }
    const graphics = this.get(GraphicsComponent)
    graphics.localBounds = graphics.localBounds.translate(vec(x * this.tileWidth, y * this.tileHeight))
  }

  override getTile(x: number, y: number): Tile | null {
    // The base constructor may ask before the field is there.
    return super.getTile(x - (this.origin?.x ?? 0), y - (this.origin?.y ?? 0))
  }

  /** Region mask; written by `CollisionRegionSystem`. */
  readonly regions: CollisionRegionsComponent
  private readonly originalOffsets = new WeakMap<Collider, Vector>()

  /** The colliders in the composite, by region index. A region without an entry has none built. */
  private readonly built = new Map<number, Collider[]>()
  /** Regions whose tiles changed since they were built. */
  private readonly stale = new Set<number>()
  /** Something other than {@link changeTile} asked for a build, so any region may be out of date. */
  private allStale = false

  /**
   * Bring the composite in line with the active regions now (not on the next
   * update), so the collision system of the same frame sees it. Called by
   * the region system when the mask changed.
   */
  applyRegions(): void {
    if (!this._collisionActive) return
    this.internals._collidersDirty = false
    this.rebuildColliders()
  }

  /**
   * Build what is missing or out of date and drop what nobody is near any
   * more. No box crosses a region border ({@link meshRegion}), so a region
   * can be built without looking at its neighbours, and the ones that did
   * not change keep their colliders.
   */
  private rebuildColliders(): void {
    const { grid, active } = this.regions
    for (const index of [...this.built.keys()]) {
      if (!active[index] || this.allStale || this.stale.has(index)) this.dropRegion(index)
    }
    this.allStale = false
    this.stale.clear()
    const added: Collider[] = []
    for (let index = 0; index < grid.count; index++) {
      if (active[index] && !this.built.has(index)) added.push(...this.buildRegion(index))
    }
    if (added.length === 0) return
    this.collider.update()
    for (const collider of added) this.collider.$colliderAdded.notifyAll(collider)
  }

  private dropRegion(index: number): void {
    const composite = this.internals._composite
    for (const collider of this.built.get(index) ?? []) {
      this.collider.$colliderRemoved.notifyAll(collider)
      composite.removeCollider(collider)
    }
    this.built.delete(index)
  }

  private buildRegion(index: number): Collider[] {
    const { regionColumns } = this.regions.grid
    const { custom, boxes } = this.meshRegion(index % regionColumns, Math.floor(index / regionColumns))
    const colliders = [
      ...custom,
      ...boxes.map((b) => Colliders.Box(b.width, b.height, Vector.Zero, vec(b.left - this.pos.x, b.top - this.pos.y))),
    ]
    for (const collider of colliders) {
      collider.owner = this
      this.internals._composite.addCollider(collider)
    }
    this.built.set(index, colliders)
    return colliders
  }

  /**
   * Excalibur's meshing, confined to one region: vertical runs of plain
   * solid tiles become one box, and a box merges with a neighbour column's
   * box of the same height. Boxes never cross a region border, so a wall
   * on the border is two boxes sharing an edge — the same shape Excalibur
   * already produces where its look-behind gives up.
   */
  private meshRegion(rx: number, ry: number): { custom: Collider[]; boxes: BoundingBox[] } {
    const { grid } = this.regions
    const x0 = rx * grid.regionTiles
    const y0 = ry * grid.regionTiles
    const x1 = Math.min(grid.columns, x0 + grid.regionTiles)
    const y1 = Math.min(grid.rows, y0 + grid.regionTiles)
    const custom: Collider[] = []
    const boxes: BoundingBox[] = []
    let current: BoundingBox | null = null
    const flush = () => {
      if (current && !this.combineBack(current, boxes)) boxes.push(current)
      current = null
    }
    for (let x = x0; x < x1; x++) {
      for (let y = y0; y < y1; y++) {
        const tile = this.tiles[x + y * this.columns]
        if (!tile.isSolid) {
          flush()
          continue
        }
        const own = tile.getColliders()
        if (own.length > 0) {
          for (const collider of own) {
            let original = this.originalOffsets.get(collider)
            if (!original) {
              original = collider.offset
              this.originalOffsets.set(collider, original)
            }
            collider.offset = vec(tile.x * this.tileWidth * this.scale.x, tile.y * this.tileHeight * this.scale.y).add(
              original,
            )
            custom.push(collider)
          }
          flush()
        } else {
          current = current ? current.combine(tile.defaultGeometry) : tile.defaultGeometry
        }
      }
      flush()
    }
    return { custom, boxes }
  }

  private combineBack(current: BoundingBox, out: BoundingBox[]): boolean {
    let lookBack = this.meshingLookBehind
    for (let i = out.length - 1; i >= 0; i--) {
      if (lookBack-- < 0) return false
      const prev = out[i]
      if (prev.top === current.top && prev.bottom === current.bottom && prev.right === current.left) {
        out[i] = prev.combine(current)
        return true
      }
    }
    return false
  }

  /**
   * Park the tilemap's `Fixed` body in Excalibur's dormant state, once
   * and for good: a tilemap never moves.
   *
   * This is the whole of O2 (`docs/design/excalibur-1.md` §5). Every one
   * of a tilemap's thousands of tile boxes shares this *single*
   * `BodyComponent` — the composite's member colliders are re-owned by
   * the map when the processor tracks them. `SparseHashGridCollisionProcessor.broadphase`
   * scans the neighbours of every tracked proxy except those whose body
   * is sleeping, so one `sleep()` lifts the entire static grid out of
   * that loop and leaves only the handful of moving bodies in it.
   *
   * Collision is unaffected: a wall still sits in its grid cells and is
   * still found as the *neighbour* of a moving body, and `Pair.isDormant`
   * only cancels a pair when both bodies sleep or the awake one is
   * itself `Fixed` — never for the `Active` hero. `collision-mode.spec.ts`
   * holds that line.
   *
   * Nothing in Excalibur would do this for us: bodies are only put to
   * sleep by the Realistic solver's contact islands, and we run Arcade.
   * `canSleep` is set explicitly because the default comes from the
   * physics config, which a project may turn off for its own actors.
   */
  private sleepBody(): void {
    const body = this.get(BodyComponent)
    if (!body) return
    body.canSleep = true
    body.sleep()
  }

  /**
   * Draw from the baked chunk textures when the plane carries a
   * {@link BakedChunksComponent}; otherwise stock per-tile drawing.
   */
  override draw(ctx: ExcaliburGraphicsContext, elapsed: number): void {
    const baked = this.get(BakedChunksComponent)
    if (!baked || !this.isInitialized) {
      super.draw(ctx, elapsed)
      return
    }
    drawBakedChunks(this, baked, ctx, elapsed)
  }

  /** Whether this tilemap currently owns collision geometry. */
  get collisionActive(): boolean {
    return this._collisionActive
  }

  setCollisionActive(active: boolean): void {
    if (active === this._collisionActive) return
    this._collisionActive = active
    if (active) {
      // Built by the next `update()`, i.e. before the collision system
      // of the same frame reads it.
      this.internals._collidersDirty = true
      return
    }
    this.internals._collidersDirty = false
    this.regions.active.fill(0)
    this.dropColliders()
  }

  override flagCollidersDirty(): void {
    if (!this._collisionActive) return
    this.allStale = true
    super.flagCollidersDirty()
  }

  /**
   * Run `change`, which alters what blocks on `tile` and on no other. Only the
   * region of the tile is built again, and away from every active region
   * nothing: the region reads the tile when somebody comes near.
   */
  changeTile(tile: Tile, change: () => void): void {
    const wasDirty = this.internals._collidersDirty
    const wasAllStale = this.allStale
    change()
    if (!this._collisionActive) return
    this.allStale = wasAllStale
    const { grid, active } = this.regions
    const region = regionIndexOfTile(grid, tile.x, tile.y)
    if (active[region]) this.stale.add(region)
    else this.internals._collidersDirty = wasDirty
  }

  /**
   * Hand the built boxes back so the collision processor tracks nothing
   * from this map. Leaves the same state as a freshly constructed map.
   */
  private dropColliders(): void {
    for (const index of [...this.built.keys()]) this.dropRegion(index)
    this.stale.clear()
    this.allStale = false
  }

  private get internals(): TileMapColliderInternals {
    return this as unknown as TileMapColliderInternals
  }
}
