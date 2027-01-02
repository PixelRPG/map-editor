import {
  applyMapSpriteSetsSet,
  type Engine,
  firstGidOfAdded,
  type GameProjectResource,
  type MapData,
  type SpriteSetReference,
} from '@pixelrpg/engine'

import { type MapSheet, sheetsOfMap } from './map-sheets.ts'
import { broadcastMapSpriteSets, type ProjectOpSender } from './project-store-broadcast.ts'
import type { ProjectStoreEvents } from './project-store-events.ts'
import { attachSpriteSetReference, mapReferenceForSpriteSet } from './starter-packs.ts'
import type { TypedEmitter } from './typed-emitter.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** What {@link SheetsOnMaps} needs of the open project. */
export interface SheetsOnMapsHost {
  resource(): GameProjectResource | null
  /** Every map of the game, with what was edited on it. */
  maps(): MapData[]
  /** The engine of the open map, which has a map object of its own. */
  liveEngine(): Pick<Engine, 'currentMapId' | 'gameProjectResource'> | null
  /** Whether the game has the sheet, also while it is still being read. */
  isThere(id: string): boolean
  /** How many numbers the tiles of a sheet take; 0 as long as it is not read. */
  gidSpan(id: string): number
  /** Write the file of a map. */
  save(map: MapData): void
  /** The way out to the friends, `null` without a session. */
  out(): ProjectOpSender | null
}

/**
 * Which sheets lie ready on which map. A map names its sheets itself, and its
 * list is stored and sent as a whole, so all who build have the same. A sheet
 * stays on a map as long as a tile of it lies there.
 */
export class SheetsOnMaps {
  constructor(
    private readonly _host: SheetsOnMapsHost,
    private readonly _events: Pick<TypedEmitter<ProjectStoreEvents>, 'emit'>,
  ) {}

  /** The sheets of a map, with how many tiles of each lie there at this moment. */
  of(mapId: string): MapSheet[] {
    const resource = this._host.resource()
    const map = resource?.maps.get(mapId)?.mapData
    return resource && map ? sheetsOfMap(resource, map, (id) => this._countTiles(mapId, id)) : []
  }

  has(mapId: string, spriteSetId: string): boolean {
    return this._refsOf(mapId).some(({ id }) => id === spriteSetId)
  }

  /**
   * Put sheets of the project on a map, and say how to take off again what is new there.
   * That holds as long as no tile of it lies there, whoever laid it. `null`
   * when there is nothing to add, or nothing to add it to.
   */
  put(mapId: string, ...spriteSetIds: string[]): UndoOffer | null {
    const missing = spriteSetIds.filter((id) => !this.has(mapId, id))
    this.attach(mapId, missing)
    const added = missing.filter((id) => this.has(mapId, id))
    if (added.length === 0) return null
    return {
      left: () => added.every((id) => this.has(mapId, id) && this._countTiles(mapId, id) === 0),
      undo: () => this._detach(mapId, added),
    }
  }

  /**
   * Take sheets off a map that has no tile of any of them; the game keeps them. `null`
   * when they stay, because something of one lies there.
   */
  takeOff(mapId: string, ...spriteSetIds: string[]): UndoOffer | null {
    const sheets = this.of(mapId).filter(({ id }) => spriteSetIds.includes(id))
    if (sheets.length === 0 || sheets.some(({ tiles, isFloor }) => tiles > 0 || isFloor)) return null
    const taken = sheets.map(({ id }) => id)
    this._detach(mapId, taken)
    return {
      left: () => taken.every((id) => this._host.isThere(id) && !this.has(mapId, id)),
      undo: () => this.attach(mapId, taken),
    }
  }

  /**
   * Give the map `mapId` the sheets a copied piece draws from. At once, because
   * the piece is laid right after. A sheet that is no longer in the project, or
   * whose picture did not load, is left out: its tiles would show nothing.
   */
  attach(mapId: string, spriteSetIds: readonly string[]): void {
    const resource = this._host.resource()
    for (const id of spriteSetIds) {
      if (this._host.isThere(id) && resource?.spriteSets.has(id)) this.name(mapId, id)
    }
  }

  /** Write the sheet into the list of the map, also one whose picture is not read yet. */
  name(mapId: string, spriteSetId: string): void {
    const firstGid = firstGidOfAdded(spriteSetId, this._refsOf(mapId), (id) => this._host.gidSpan(id))
    this._change(mapId, (refs) => attachSpriteSetReference(refs, mapReferenceForSpriteSet(spriteSetId, firstGid)))
  }

  /** A deleted sheet is back: the maps that had it and are still there get it again. */
  putBack(spriteSetId: string, mapIds: Iterable<string>): void {
    for (const mapId of mapIds) if (this._host.resource()?.maps.has(mapId)) this.name(mapId, spriteSetId)
  }

  /**
   * The whole list of a map, as a friend sent it or as it was before. Tells nobody else.
   * It may name a sheet that is still on its way from them: that one joins the map when it is here.
   */
  set(mapId: string, spriteSets: readonly SpriteSetReference[]): boolean {
    const map = this._host.resource()?.maps.get(mapId)
    const were = map?.mapData?.spriteSets ?? []
    const patched = applyMapSpriteSetsSet(this._host.maps(), { mapId, spriteSets })
    if (!map || !patched) return false
    for (const { id } of were) if (!patched.spriteSets.some((ref) => ref.id === id)) map.dropSpriteSet(id)
    map.takeSpriteSets()
    this._host.save(patched)
    this._events.emit('map-sheets-changed', { mapId })
    this._events.emit('sprite-sets-changed', {})
    return true
  }

  /** The game lost the sheet, so no map names it any more: one that does asks for its file when the game opens again. */
  dropFromAll(spriteSetId: string): string[] {
    const onMaps: string[] = []
    for (const [mapId, map] of this._host.resource()?.maps ?? []) {
      const { mapData } = map
      if (!mapData?.spriteSets?.some((ref) => ref.id === spriteSetId)) continue
      onMaps.push(mapId)
      mapData.spriteSets = mapData.spriteSets.filter((ref) => ref.id !== spriteSetId)
      map.dropSpriteSet(spriteSetId)
      this._host.save(mapData)
      this._events.emit('map-sheets-changed', { mapId })
    }
    return onMaps
  }

  /** A friend deleted a sheet that stays: their maps lost its name with it, so they are told which have it. */
  tellAgain(spriteSetId: string): void {
    for (const { id: mapId, spriteSets = [] } of this._host.maps()) {
      const without = spriteSets.filter((ref) => ref.id !== spriteSetId)
      if (without.length < spriteSets.length) broadcastMapSpriteSets(this._host.out(), mapId, spriteSets, without)
    }
  }

  /** The engine has a map object of its own, and a stroke is in ours only once the map is saved. */
  private _countTiles(mapId: string, spriteSetId: string): number {
    const engine = this._host.liveEngine()
    const live = engine?.gameProjectResource?.getMapResource(mapId)
    const maps = live && engine?.currentMapId === mapId ? [live] : [live, this._host.resource()?.maps.get(mapId)]
    return Math.max(...maps.map((map) => map?.tilesOf(spriteSetId).length ?? 0))
  }

  private _refsOf(mapId: string): readonly SpriteSetReference[] {
    return this._host.resource()?.maps.get(mapId)?.mapData?.spriteSets ?? []
  }

  private _detach(mapId: string, spriteSetIds: readonly string[]): void {
    this._change(mapId, (refs) => refs.filter(({ id }) => !spriteSetIds.includes(id)))
  }

  private _change(mapId: string, change: (refs: readonly SpriteSetReference[]) => readonly SpriteSetReference[]): void {
    const before = this._refsOf(mapId)
    const next = change(before)
    if (next === before || !this.set(mapId, next)) return
    broadcastMapSpriteSets(this._host.out(), mapId, next, before)
  }
}
