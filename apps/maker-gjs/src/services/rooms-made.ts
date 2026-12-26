import type { Command, MapData } from '@pixelrpg/engine'

import { isSameRoom } from './room-behind.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** What undo and redo of a room need of the project (`ProjectStore`). */
export interface RoomStore {
  mapDatas(): MapData[]
  /** The names of the maps with a door to this one. */
  mapsLeadingTo(mapId: string): string[]
  startMapId(): string | null | undefined
  /** `isUndo`: not a map somebody deleted, so it is not kept for later. */
  removeMap(mapId: string, options: { isUndo: boolean }): UndoOffer | null
}

interface Room {
  readonly mapId: string
  /** As it was made, to see whether somebody has worked in it. */
  readonly made: string
  /** Brings it back; only while it is gone by an undo. */
  gone: UndoOffer | null
}

/**
 * The rooms that were made with one tap, each by the step that led a door to
 * it: the map goes and comes back with that step. A map is no command, so the
 * history cannot do it; it is deleted and brought back like any other map.
 */
export class RoomsMade {
  private readonly rooms = new WeakMap<Command, Room>()

  constructor(
    private readonly store: RoomStore,
    /** The door leads there no more, and the room stays: somebody has worked in it. */
    private readonly sayKept: (name: string) => void,
  ) {}

  /** `step` led a door to the new map `mapId`. */
  made(step: Command, mapId: string): void {
    const map = this.mapOf(mapId)
    if (map) this.rooms.set(step, { mapId, made: JSON.stringify(map), gone: null })
  }

  /** `step` is about to be done again. The room comes first, so the door has somewhere to lead. */
  beforeRedo(step: Command | null): void {
    const room = step && this.rooms.get(step)
    if (!room?.gone) return
    if (room.gone.left()) room.gone.undo()
    room.gone = null
  }

  /** `step` was undone. */
  undone(step: Command | null): void {
    const room = step && this.rooms.get(step)
    const map = room && this.mapOf(room.mapId)
    if (!room || !map) return
    if (this.store.startMapId() === room.mapId || this.store.mapsLeadingTo(room.mapId).length > 0) return
    if (!isSameRoom(map, JSON.parse(room.made) as MapData)) this.sayKept(map.name)
    else room.gone = this.store.removeMap(room.mapId, { isUndo: true })
  }

  private mapOf(mapId: string): MapData | undefined {
    return this.store.mapDatas().find(({ id }) => id === mapId)
  }
}
