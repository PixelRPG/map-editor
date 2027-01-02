import { asObject } from '../utils/checks.ts'
import { type GameSaveRecord, isRecordVersion, migrateSaveRecord } from './save-record.ts'

/**
 * One save on disk: the record of a playthrough and what a card needs to
 * show it without loading the game.
 *
 * There is one version, `record.schemaVersion`. The rest of the file only
 * ever gains keys. A key this build does not know stays in the object and
 * is written again. Design: `docs/concepts/save-record.md`.
 */
export interface SaveFile {
  /** `GameProjectData.id`: whose save this is. */
  projectId: string
  projectName: string
  /** ISO 8601 in UTC; `null` when the file does not say it readably. */
  savedAt: string | null
  mapName: string
  playTimeMs: number
  /**
   * The key in `record.players` of the person who saved. The id belongs to
   * an installation, so on another machine this is what says who goes on.
   */
  playerId: string | null
  record: GameSaveRecord
}

/** Why a file cannot be loaded; what a card says about it. */
export enum SaveDamage {
  /** There is nothing in it. */
  Empty = 'empty',
  /** Not JSON, as after a write that was cut off. */
  Unreadable = 'unreadable',
  /** JSON, and not a save: no project id, no record or no version. */
  NotASave = 'not-a-save',
  /** A save of another project. */
  OtherGame = 'other-game',
  /** A whole part of the playthrough is missing or is something else. */
  Incomplete = 'incomplete',
}

export type ParsedSaveFile = { file: SaveFile } | { damaged: SaveDamage }

const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/
const WORLD_OBJECTS = ['flags', 'things', 'components', 'mapMusic', 'mapMood']
const PLAYER_OBJECTS = ['bag', 'equipped', 'components']

/**
 * Read a save of the project `projectId`. Never throws and trusts nothing:
 * a file that cannot be loaded as a whole comes back as {@link SaveDamage}.
 * A single value that makes no sense is left out instead.
 */
export function parseSaveFile(text: string, projectId: string): ParsedSaveFile {
  if (text.trim() === '') return { damaged: SaveDamage.Empty }
  let parsed: unknown
  try {
    // `undefined` takes the key out: as a plain key `__proto__` would survive every copy.
    parsed = JSON.parse(text, (key, value) => (key === '__proto__' ? undefined : value))
  } catch {
    return { damaged: SaveDamage.Unreadable }
  }

  const raw = asObject(parsed)
  const record = asObject(raw?.record)
  if (!raw || !record || typeof raw.projectId !== 'string' || !isRecordVersion(record.schemaVersion)) {
    return { damaged: SaveDamage.NotASave }
  }
  if (raw.projectId !== projectId) return { damaged: SaveDamage.OtherGame }
  if (!isComplete(record)) return { damaged: SaveDamage.Incomplete }

  const { projectName, savedAt, mapName, playTimeMs, playerId } = raw
  return {
    file: {
      ...raw,
      projectId,
      projectName: typeof projectName === 'string' ? projectName : '',
      savedAt: isUtcTime(savedAt) ? savedAt : null,
      mapName: typeof mapName === 'string' ? mapName : '',
      playTimeMs: isDuration(playTimeMs) ? playTimeMs : 0,
      playerId: typeof playerId === 'string' ? playerId : null,
      record: migrateSaveRecord(record),
    },
  }
}

/** The text of a save file; {@link parseSaveFile} reads it back to an equal one. */
export function serializeSaveFile(file: SaveFile): string {
  return JSON.stringify(file)
}

/**
 * Whether every part of the record is a part at all. One that is absent may
 * be from before it existed and counts as empty; one that is something else
 * was destroyed, and going on would save over what is left.
 */
function isComplete(record: Record<string, unknown>): boolean {
  const world = asObject(record.world)
  const players = asObject(record.players)
  if (!world || !players) return false
  if (!areObjects(world, WORLD_OBJECTS)) return false
  if (['removedThings', 'defeatedOnce', 'doneOnce'].some((key) => key in world && !Array.isArray(world[key])))
    return false
  return Object.values(players).every((value) => {
    const player = asObject(value)
    return player !== null && areObjects(player, PLAYER_OBJECTS)
  })
}

function areObjects(holder: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.every((key) => !(key in holder) || asObject(holder[key]) !== null)
}

function isUtcTime(value: unknown): value is string {
  return typeof value === 'string' && UTC_TIME.test(value) && !Number.isNaN(Date.parse(value))
}

function isDuration(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= Number.MAX_SAFE_INTEGER
}
