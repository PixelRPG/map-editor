import type { Scene } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import {
  boundsOf,
  isInBounds,
  type MapBounds,
  mapBottom,
  mapLeft,
  mapRight,
  mapTop,
  nearestInBounds,
  sameBounds,
} from '../services/map-bounds.ts'
import { contentOutside, fillOf, type MapContent, packStacks, runsInside, unpackTiles } from '../services/map-cut.ts'
import {
  copyTileSprite,
  parseShadowCoordKey,
  shadowCoordKey,
  type TileSprite,
} from '../services/map-editor-shadow.service.ts'
import { layOf, type NewGround } from '../services/new-ground.ts'
import { continuedGround } from '../services/map-continue.ts'
import { rebuildMap } from '../services/map-rebuild.ts'
import { forgetTaken, isThingTaken } from '../services/friends-work.ts'
import { forgetPlacement } from '../services/placement-store.service.ts'
import { terrainCatalogForMap } from '../services/terrain-catalog.ts'
import { editNameOf, type GroundPlace, type TileHistory, tileHistoryOf, undoNameOf } from '../services/tile-history.ts'
import { addCells, sharedCells, unzonedCells } from '../services/zone-cells.ts'
import type { LayerData, MapData, ObjectPlacement, SpriteDataMap } from '../types/data/index.ts'
import { isMapSize, resizeError } from './resize-map.check.ts'
import type { Command, CommandDirection } from './types.ts'

/** Payload of {@link ResizeMapCommand}. */
export interface ResizeMapPayload extends NewGround {
  before: MapBounds
  after: MapBounds
  /** What was cut off, for the way back. Absent = nothing. */
  gone?: MapContent
}

/** The four sides of a map, each as the column or row where it is. */
const SIDES = [mapLeft, mapTop, mapRight, mapBottom] as const

/**
 * Give a map more room, or less, on any of its sides. No cell gets another
 * name: only the edge moves ({@link MapData.origin}). So all that says where
 * something is stays true as it is, also on other maps, in undo steps and in
 * edits that are on their way.
 *
 * Each side counts for itself, and only where `before` and `after` differ. Two
 * people who move different sides both get what they wanted, and an undo leaves
 * a side alone that somebody has moved since.
 *
 * Cutting takes the things that `gone` names. One it does not name was put
 * there by somebody who did not know of the cut, and goes to the nearest cell:
 * both sides then end with the same things, whatever crossed on the wire.
 */
export class ResizeMapCommand implements Command<ResizeMapPayload> {
  static readonly KIND = 'map.resize'
  readonly kind = ResizeMapCommand.KIND

  constructor(readonly payload: ResizeMapPayload) {
    this.lay = layOf(payload ?? {})
  }

  /** The `gone` that was found to be sound: it can be long, and is asked for often. */
  private checked: MapContent | null | undefined = null

  /**
   * The new ground lies on top of what the cells had before, from the time when
   * the map was as big already, so that somebody's undo of an old stroke does
   * not bring an old tile up. Laid out by whoever did the step: peers need no
   * sheet for it.
   */
  private get newGround(): NewGround {
    const { fill, ground } = this.payload
    return { ...(fill ? { fill } : {}), ...(ground ? { ground } : {}) }
  }
  /** What this step lays on one new cell of a layer. */
  private readonly lay: ReturnType<typeof layOf>

  /** The step that gives the map of `resource` these `bounds`. */
  static of(resource: MapResource, bounds: MapBounds): ResizeMapCommand {
    resource.syncShadowToMapData()
    const map = resource.mapData
    const fill = fillOf(map)
    const ground = fill && continuedGround(map, fill, bounds, terrainCatalogForMap(resource))
    const command = new ResizeMapCommand({
      before: boundsOf(map),
      after: boundsOf(bounds),
      ...(fill ? { fill } : {}),
      ...(ground ? { ground } : {}),
    })
    command.takeStock(map)
    return command
  }

  get label(): string {
    const { columns, rows } = this.payload.after
    return `Resize map to ${columns} × ${rows}`
  }

  apply(scene: Scene): void {
    this.make(scene)
  }

  /** The edits `below` which it goes stay visible on the new cells, as in `TileCommand.make`. */
  make(scene: Scene, place: GroundPlace = {}): void {
    this.move(scene, 'apply', (map, added) => {
      tileHistoryOf(map).cover(editNameOf(this), added, this.newGround, place)
      return this.groundFor(added)
    })
  }

  /** `isLift`: as if it had not been made yet. It is made again in a moment. */
  revert(scene: Scene, { isLift = false, below }: GroundPlace & { isLift?: boolean } = {}): void {
    this.move(scene, 'revert', (map, added, to) => {
      const history = tileHistoryOf(map)
      if (isLift) history.takeOff(editNameOf(this))
      else history.uncover(editNameOf(this), cellsOutside(map, to), this.newGround)
      const { gone, before } = this.payload
      putThingsBack(map, gone)
      putZonesBack(map, gone, runsOf(added))
      const wanted = new Set(added.map(({ x, y }) => shadowCoordKey(x, y)))
      // Somebody may have made the map longer on another side since: there the cut has nothing for the way back.
      // And after a redo that found the edge moved already it has nothing at all.
      const fresh = added.filter(({ x, y }) => !gone || !isInBounds(before, x, y))
      if (!isLift) history.cover(undoNameOf(editNameOf(this)), fresh, this.newGround, { below })
      const tiles = this.groundFor(fresh)
      for (const packed of gone?.tiles ?? []) {
        if (!map.layers.some(({ id }) => id === packed.layerId)) continue
        tiles.set(packed.layerId, new Map([...(tiles.get(packed.layerId) ?? []), ...stacksOf(packed, wanted)]))
      }
      return tiles
    })
  }

  /** Where the edges of `map` are after a step in this direction, or `null` when it moves none. */
  target(map: MapBounds, direction: CommandDirection): MapBounds | null {
    if (!this.isSound()) return null
    const { before, after } = this.payload
    const [left, top, right, bottom] = SIDES.map((side) => {
      if (side(before) === side(after)) return side(map)
      if (direction !== 'revert') return side(after)
      return side(map) === side(after) ? side(before) : side(map)
    })
    const to = boundsOf({ columns: right - left, rows: bottom - top, origin: { x: left, y: top } })
    return isMapSize(to) && !sameBounds(to, map) ? to : null
  }

  /**
   * Look again at what this step takes away or brings back, since others may
   * have changed it. Only for the person who does the step, just before it: the
   * others have to do what this one saw.
   */
  refresh(resource: MapResource, direction: 'redo' | 'revert'): void {
    const map = resource.mapData
    if (!map) return
    if (direction === 'redo') {
      resource.syncShadowToMapData()
      this.takeStock(map)
      return
    }
    const { gone, before, after } = this.payload
    if (!gone) return
    // Tiles somebody painted, and undid while their cells were cut off. The ground and not what shows here:
    // a stroke may be undone at the friend already, and each side lays the strokes it knows of on top itself.
    const history = tileHistoryOf(map)
    for (const [at, packed] of gone.tiles.entries()) {
      const stale = history
        .cellsOf(packed.layerId)
        .filter(({ tileX, tileY }) => isInBounds(before, tileX, tileY) && !isInBounds(after, tileX, tileY))
      if (stale.length === 0) continue
      const stacks = stacksOf(packed)
      for (const cell of stale) {
        const key = shadowCoordKey(cell.tileX, cell.tileY)
        history.setMissingGround(cell, stacks.get(key) ?? [])
        stacks.set(key, history.groundOf(cell) ?? history.shown(cell) ?? [])
      }
      gone.tiles[at] = packStacks(packed.layerId, stacks)
    }
  }

  /**
   * Whether a step in this direction would take away what this step did not
   * bring or know of: work of somebody else, that nobody asked to be cut.
   */
  wouldTakeOthers(map: MapData, direction: 'redo' | 'revert'): boolean {
    const to = this.target(map, direction)
    if (!to) return false
    const known = new Set(this.payload.gone?.things.map(({ id }) => id))
    const isCut = (x: number, y: number) => !isInBounds(to, x, y)
    if ((map.objectPlacements ?? []).some(({ id, tileX, tileY }) => isCut(tileX, tileY) && !known.has(id))) return true
    if (direction === 'redo') return false
    if (contentOutside({ ...map, layers: [] }, to).zones.length > 0) return true
    const history = tileHistoryOf(map)
    return map.layers.some((layer) => {
      return history.cellsOf(layer.id).some((cell) => {
        if (!isCut(cell.tileX, cell.tileY)) return false
        const own = this.lay({ ...cell, layerId: layer.id })
        return JSON.stringify(history.shown(cell) ?? own) !== JSON.stringify(own)
      })
    })
  }

  /** A payload can come from a peer; one that is wrong moves no edge and so does nothing at all. */
  private isSound(): boolean {
    if (this.checked !== null && this.checked === this.payload.gone) return true
    const problem = resizeError(this.payload)
    if (problem) {
      console.warn(`[ResizeMapCommand] Ignoring a resize: ${problem}`)
      return false
    }
    this.checked = this.payload.gone
    return true
  }

  private takeStock(map: MapData): void {
    const to = this.target(map, 'redo')
    const gone = to && contentOutside(map, to)
    if (gone && gone.tiles.length + gone.things.length + gone.zones.length > 0) this.payload.gone = gone
    else delete this.payload.gone
  }

  private groundFor(cells: readonly Cell[]): Map<string, CellStacks> {
    const { fill } = this.payload
    if (!fill) return new Map()
    const stacks = cells.map(
      ({ x, y }) => [shadowCoordKey(x, y), this.lay({ layerId: fill.layerId, tileX: x, tileY: y })] as const,
    )
    return new Map([[fill.layerId, new Map(stacks)]])
  }

  /** Move the edges. `bring` answers what lies on the cells that are new, by layer. */
  private move(
    scene: Scene,
    direction: CommandDirection,
    bring: (map: MapData, added: readonly Cell[], to: MapBounds) => Map<string, CellStacks>,
  ): void {
    if (!isMapScene(scene)) return
    const to = this.target(scene.mapResource.mapData, direction)
    if (!to) return
    const taken = direction === 'revert' ? [] : (this.payload.gone?.things ?? []).map(({ id }) => id)
    rebuildMap(scene, (map) => {
      const added = cellsOutside(to, map)
      if (taken.length > 0) map.objectPlacements = map.objectPlacements?.filter(({ id }) => !taken.includes(id))
      const brought = bring(map, added, to)
      setBounds(map, to)
      settleOn(map, added, brought, tileHistoryOf(map))
    })
    for (const id of taken) forgetPlacement(scene, id)
  }
}

/**
 * Puts the map back as it is now, once `command` has been done on it, in
 * whichever direction. See `commands/lift.ts`; never leaves this app.
 */
export function liftResize(scene: MapScene, command: ResizeMapCommand): Command {
  const { mapResource } = scene
  mapResource.syncShadowToMapData()
  const map = mapResource.mapData
  const now = boundsOf(map)
  const kept = [command.target(map, 'apply'), command.target(map, 'revert')].map((to) => to ?? now)
  const outside = kept.map((bounds) => contentOutside(map, bounds))
  // Copies: other commands write into the lists of the map.
  const objectPlacements = map.objectPlacements && [...map.objectPlacements]
  const zones = map.zones && [...map.zones]
  const ground = [editNameOf(command), undoNameOf(editNameOf(command))].map(
    (name) => [name, tileHistoryOf(map).groundState(name)] as const,
  )
  const apply = (target: Scene) => {
    if (!isMapScene(target) || sameBounds(target.mapResource.mapData, now)) return
    rebuildMap(target, (data) => {
      const history = tileHistoryOf(data)
      const added = cellsOutside(now, data)
      for (const [name, state] of ground) history.putBack(name, state)
      const tiles = new Map<string, CellStacks>()
      for (const packed of outside.flatMap((content) => content.tiles)) {
        const stacks = tiles.get(packed.layerId) ?? new Map<string, readonly TileSprite[]>()
        for (const [key, stack] of stacksOf(packed)) stacks.set(key, stack)
        tiles.set(packed.layerId, stacks)
      }
      setBounds(data, now)
      if (objectPlacements) data.objectPlacements = objectPlacements
      if (zones) data.zones = zones
      else delete data.zones
      settleOn(data, added, tiles, history)
    })
  }
  return { kind: command.kind, label: command.label, payload: null, apply, revert: () => {} }
}

/**
 * Asked of the map and not of the class: the scene brings all systems along,
 * and one of them the list of commands, which would then be read before this
 * one is in it.
 */
function isMapScene(scene: Scene): scene is MapScene {
  return Boolean((scene as Partial<MapScene>).mapResource?.mapData)
}

type Cell = { readonly x: number; readonly y: number }
type CellStacks = Map<string, readonly TileSprite[]>

export function setBounds(map: MapData, bounds: MapBounds): void {
  const { columns, rows, origin } = boundsOf(bounds)
  map.columns = columns
  map.rows = rows
  if (origin) map.origin = { ...origin }
  else delete map.origin
}

/** The cells of `bounds` that are not in `other`. */
function cellsOutside(bounds: MapBounds, other: MapBounds): Cell[] {
  const cells: Cell[] = []
  for (let y = mapTop(bounds); y < mapBottom(bounds); y++) {
    for (let x = mapLeft(bounds); x < mapRight(bounds); x++) if (!isInBounds(other, x, y)) cells.push({ x, y })
  }
  return cells
}

/** Make everything on `map` fit its new edges, with `brought` and what was painted there on the `added` cells. */
function settleOn(
  map: MapData,
  added: readonly Cell[],
  brought: ReadonlyMap<string, CellStacks>,
  history: TileHistory,
): void {
  const isNew = new Set(added.map(({ x, y }) => shadowCoordKey(x, y)))
  for (const layer of map.layers) settleLayer(layer, map, isNew, new Map(brought.get(layer.id)), history)
  map.objectPlacements = map.objectPlacements?.map((thing) => {
    if (isInBounds(map, thing.tileX, thing.tileY)) return thing
    const { x, y } = nearestInBounds(map, thing.tileX, thing.tileY)
    return { ...thing, tileX: x, tileY: y }
  })
  map.zones = map.zones?.map((zone) => ({ ...zone, cells: runsInside(zone.cells, map) }))
  if (!map.objectPlacements) delete map.objectPlacements
  if (!map.zones) delete map.zones
}

function settleLayer(
  layer: LayerData,
  map: MapBounds,
  isNew: ReadonlySet<string>,
  stacks: Map<string, readonly TileSprite[]>,
  history: TileHistory,
): void {
  for (const cell of history.cellsOf(layer.id)) {
    const key = shadowCoordKey(cell.tileX, cell.tileY)
    if (!isNew.has(key)) continue
    history.setMissingGround(cell, stacks.get(key) ?? [])
    stacks.set(key, history.shown(cell) ?? [])
  }
  const kept = (layer.sprites ?? []).filter(({ x, y }) => isInBounds(map, x, y) && !isNew.has(shadowCoordKey(x, y)))
  const sprites: SpriteDataMap[] = kept
  for (const [key, stack] of stacks) {
    if (!isNew.has(key)) continue
    const { tileX: x, tileY: y } = parseShadowCoordKey(key)
    for (const sprite of stack) sprites.push({ x, y, ...copyTileSprite(sprite) })
  }
  if (sprites.length > 0 || layer.sprites) layer.sprites = sprites
}

/**
 * In the order they had; what is new since comes last. Not what was on a layer
 * that is gone by now, nor what somebody deleted or an undo took off the map:
 * whoever made the cut may not have heard of that yet.
 */
function putThingsBack(map: MapData, gone: MapContent | undefined): void {
  const things = map.objectPlacements ?? []
  const there = new Set(things.map(({ id }) => id))
  const layers = new Set(map.layers.map(({ id }) => id))
  const back = (gone?.things ?? []).filter(
    (thing) => !there.has(thing.id) && layers.has(thing.layerId) && !isThingTaken(map, thing),
  )
  for (const { id } of back) forgetTaken(map, { thingId: id })
  if (back.length === 0) return
  const places = new Map(gone?.order?.map((id, place) => [id, place]))
  const placeOf = ({ id }: ObjectPlacement) => places.get(id) ?? places.size
  map.objectPlacements = [...things, ...back].sort((a, b) => placeOf(a) - placeOf(b))
}

/** Zones of the cut that still are there get their cells again, but for those somebody has given to another one. */
function putZonesBack(map: MapData, gone: MapContent | undefined, added: MapContent['zones'][number]['cells']): void {
  for (const { zoneId, cells } of gone?.zones ?? []) {
    const back = unzonedCells(map, sharedCells(cells, added))
    map.zones = map.zones?.map((zone) => (zone.id === zoneId ? { ...zone, cells: addCells(zone.cells, back) } : zone))
  }
}

function runsOf(cells: readonly Cell[]): MapContent['zones'][number]['cells'] {
  return addCells(
    [],
    cells.map(({ x, y }) => [y, x, x] as const),
  )
}

function stacksOf(packed: MapContent['tiles'][number], wanted?: ReadonlySet<string>): CellStacks {
  const stacks: CellStacks = new Map()
  for (const { x, y, stack } of unpackTiles(packed)) {
    const key = shadowCoordKey(x, y)
    if (!wanted || wanted.has(key)) stacks.set(key, stack)
  }
  return stacks
}
