import { asObject, type FriendRecord } from '../format/save-record.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import type { BodyName } from '../types/body-name.ts'
import type { SpriteRef } from '../types/MenuPage.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'

/*
 * What comes over a line is the word of another device: any of it may be
 * missing, too large or something else. Each of these answers the value as it
 * has to be, or `null`, and never throws.
 */

/** Fields of an object nobody has checked. */
export type Raw = Record<string, unknown>

/** Longer names are none that a project gives. */
const MAX_NAME = 500
/** More in one list than any map has. */
export const MAX_LIST = 20_000
/** Beyond this no map reaches, in world pixels; also the most of anything that is counted. */
const MAX_NUMBER = 1e9

export const rawOf = (value: unknown): Raw | null => asObject(value)

/** A name somebody gave a player, a thing, a map or a sound. */
export function nameIn(value: unknown): string | null {
  return typeof value === 'string' && value !== '' && value !== '__proto__' && value.length <= MAX_NAME ? value : null
}

export function numberIn(value: unknown): number | null {
  return typeof value === 'number' && Math.abs(value) <= MAX_NUMBER ? value : null
}

/** A whole number from 0 up. */
export function countIn(value: unknown): number | null {
  const number = numberIn(value)
  return number !== null && Number.isInteger(number) && number >= 0 ? number : null
}

/** Every entry read with `read`; `null` when it is no list, too long, or has one that cannot be read. */
export function listIn<T>(value: unknown, read: (entry: unknown) => T | null, most = MAX_LIST): T[] | null {
  if (!Array.isArray(value) || value.length > most) return null
  const list: T[] = []
  for (const entry of value) {
    const one = read(entry)
    if (one === null) return null
    list.push(one)
  }
  return list
}

/** Words in one language or in several. How long they may be is up to the size of a message. */
export function textIn(value: unknown): LocalizedText | null {
  if (typeof value === 'string') return value
  const raw = rawOf(value)
  return raw && Object.values(raw).every((words) => typeof words === 'string') ? (raw as Record<string, string>) : null
}

/** A tile, also one beside the map. */
export function tileIn(value: unknown): TileCoord | null {
  const raw = rawOf(value)
  const [tileX, tileY] = [numberIn(raw?.tileX), numberIn(raw?.tileY)]
  return tileX === null || tileY === null ? null : { tileX, tileY }
}

export function bodyNameIn(value: unknown): BodyName | null {
  const raw = rawOf(value)
  if (!raw) return null
  const playerId = nameIn(raw.playerId)
  if (playerId !== null) return { playerId }
  const placementId = nameIn(raw.placementId)
  if (placementId === null) return null
  if (raw.homeMapId === undefined) return { placementId }
  const homeMapId = nameIn(raw.homeMapId)
  return homeMapId === null ? null : { placementId, homeMapId }
}

/** A picture of a sheet of the game. */
export function spriteIn(value: unknown): SpriteRef | null {
  const raw = rawOf(value)
  const [spriteSetId, spriteId] = [nameIn(raw?.spriteSetId), countIn(raw?.spriteId)]
  return spriteSetId === null || spriteId === null ? null : { spriteSetId, spriteId }
}

export function friendIn(value: unknown): FriendRecord | null {
  const raw = rawOf(value)
  const [mapId, placementId, entityId] = [nameIn(raw?.mapId), nameIn(raw?.placementId), nameIn(raw?.entityId)]
  if (mapId === null || placementId === null || entityId === null) return null
  return { mapId, placementId, entityId, ...(raw?.helps === true && { helps: true }) }
}

/** `value` where there is one, else nothing at all; `false` when it is there and makes no sense. */
export function maybe<K extends string, T>(
  raw: Raw,
  key: K,
  read: (value: unknown) => T | null,
): { [P in K]?: T } | false {
  if (raw[key] === undefined) return {}
  const value = read(raw[key])
  return value === null ? false : ({ [key]: value } as { [P in K]?: T })
}
