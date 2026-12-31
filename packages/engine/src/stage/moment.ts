import type { SaveFile } from '../format/save-file.ts'
import { emptyPlayerRecord, emptySaveRecord } from '../format/save-record.ts'
import type { FlagValue } from '../types/data/EntityDefinition.ts'
import type { Facing } from '../types/data/index.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import { StageError } from './stage.error.ts'

/**
 * A moment of the story to look at or to play on from, without playing up to
 * it: what is said here has come true, all else is as in a new game.
 */
export interface Moment {
  /** The id of the map; absent = where the game begins. */
  readonly map?: string
  /** The tile the hero stands on; absent = where they come in. */
  readonly at?: { readonly x: number; readonly y: number; readonly facing?: Facing }
  readonly flags?: Readonly<Record<string, FlagValue>>
  /** Item id → how many. */
  readonly bag?: Readonly<Record<string, number>>
  readonly gold?: number
}

type Known = Pick<GameProjectData, 'id' | 'name' | 'maps' | 'startup' | 'flags' | 'items'>

/**
 * `moment` as a save of `project` that `playerId` wrote: the engine goes on from it like from any other.
 *
 * @throws StageError for a map, flag or item the game does not have. A save forgives such a thing, a wrong name should not be.
 */
export function momentAsSave(project: Known, moment: Moment, playerId: string): SaveFile {
  const mapId = moment.map ?? project.startup.initialMapId
  const map = knownIn('map', project.maps, mapId)
  for (const flag of Object.keys(moment.flags ?? {})) knownIn('flag', project.flags, flag)
  for (const item of Object.keys(moment.bag ?? {})) knownIn('item', project.items, item)
  const { at } = moment
  const record = emptySaveRecord()
  record.world.flags = { ...moment.flags }
  record.players[playerId] = {
    ...emptyPlayerRecord(),
    mapId,
    tileX: at?.x ?? null,
    tileY: at?.y ?? null,
    facing: at?.facing ?? null,
    bag: { ...moment.bag },
    gold: moment.gold ?? 0,
  }
  return {
    projectId: project.id,
    projectName: project.name,
    savedAt: null,
    mapName: map.name ?? mapId,
    playTimeMs: 0,
    playerId,
    record,
  }
}

/**
 * `file` with everybody on another map, at `at`: the same moment of the story, seen from there. It is as if
 * they had just come, so what goes off on arrival does so again.
 */
export function savedElsewhere(file: SaveFile, mapId: string, at: NonNullable<Moment['at']>): SaveFile {
  const { world, players } = file.record
  const { [mapId]: _visit, ...wentOff } = world.wentOff ?? {}
  const stand = { mapId, tileX: at.x, tileY: at.y, facing: at.facing ?? null }
  return {
    ...file,
    record: {
      ...file.record,
      world: { ...world, ...(world.wentOff && { wentOff }) },
      players: Object.fromEntries(Object.entries(players).map(([id, player]) => [id, { ...player, ...stand }])),
    },
  }
}

/** The one of `list` with this id. @throws StageError that names those there are. */
export function knownIn<T extends { readonly id: string }>(
  what: string,
  list: readonly T[] | undefined,
  id: string,
): T {
  const found = list?.find((one) => one.id === id)
  if (found) return found
  const ids = (list ?? []).map((one) => `"${one.id}"`)
  throw new StageError(`The game has no ${what} "${id}". It has ${ids.length > 0 ? ids.join(', ') : 'none'}.`)
}
