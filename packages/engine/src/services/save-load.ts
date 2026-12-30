import { initialFlagValues } from '../components/game-save-state.component.ts'
import type { SaveFile } from '../format/save-file.ts'
import { type GameSaveRecord, migrateSaveRecord, type PlayerRecord } from '../format/save-record.ts'
import { isFacing } from '../types/data/Facing.ts'
import type { FlagData } from '../types/data/index.ts'
import type { HeroStart } from './hero-start.ts'

/** Why a run did not go on from a save. What was on the screen is still there. */
export enum SaveLoadFailure {
  /** No project is open. */
  NoProject = 'no-project',
  /** The save is of another project. */
  OtherGame = 'other-game',
  /** Somebody else's game is played here, and the world in it is the host's. */
  Guest = 'guest',
  /** The run was stopped before it could begin. */
  Stopped = 'stopped',
  /** There is no save in the slot, or a damaged one. */
  NoSave = 'no-save',
  /** The map could not be loaded. */
  Failed = 'failed',
}

/** Where the hero stands after a load. Anything but `Saved` is worth a word to the player. */
export enum SavePlace {
  /** Where they were when they saved, or beside it if somebody who walks about lives there. */
  Saved = 'saved',
  /** On the spawn point of that map: the tile is a wall by now, taken by something that stays there, or not on the map any more. */
  SpawnPoint = 'spawn-point',
  /** On the map the game begins with: the project has the other one no longer. */
  StartMap = 'start-map',
}

/** What a run begins with when it goes on from a save. */
export interface SavedRun {
  record: GameSaveRecord
  mapId: string
  /** Whether `mapId` is the map the save was taken on. */
  isSavedMap: boolean
  /** `null` = the spawn point. */
  at: HeroStart | null
  /** Where the other players were on `mapId`, those who were on it. */
  others: ReadonlyMap<string, HeroStart>
}

/** Read out of a save where the run goes on and with what. `file` stays as it is. */
export function savedRunOf(
  file: SaveFile,
  localPlayerId: string,
  project: { maps: readonly { id: string }[]; startup: { initialMapId: string }; flags?: readonly FlagData[] },
): SavedRun {
  const record = seatPlayer(migrateSaveRecord(structuredClone(file.record)), file.playerId, localPlayerId)
  // A flag the game got after the save begins as in a new game: without a value no condition about it is met.
  record.world.flags = { ...initialFlagValues(project.flags), ...record.world.flags }
  const me = record.players[localPlayerId]
  const mapId = project.maps.find(({ id }) => id === me?.mapId)?.id
  if (!me || mapId === undefined) {
    return { record, mapId: project.startup.initialMapId, isSavedMap: false, at: null, others: new Map() }
  }
  const others = Object.entries(record.players).flatMap(([playerId, player]) => {
    const at = playerId !== localPlayerId && player.mapId === mapId ? placeOf(player) : null
    return at ? [[playerId, at] as const] : []
  })
  return { record, mapId, isSavedMap: true, at: placeOf(me), others: new Map(others) }
}

/** Where whoever has this record stood; `null` = nowhere yet. */
export function placeOf({ tileX, tileY, facing }: PlayerRecord): HeroStart | null {
  return tileX === null || tileY === null ? null : { tileX, tileY, facing: isFacing(facing) ? facing : undefined }
}

/**
 * The person who saved goes on, under the id of this installation. The two
 * entries change places, so somebody who played along keeps theirs.
 */
function seatPlayer(record: GameSaveRecord, savedBy: string | null, localPlayerId: string): GameSaveRecord {
  if (savedBy === null || savedBy === localPlayerId || !Object.hasOwn(record.players, savedBy)) return record
  const { [savedBy]: mine, [localPlayerId]: other, ...others } = record.players
  return { ...record, players: { ...others, [localPlayerId]: mine, ...(other && { [savedBy]: other }) } }
}
