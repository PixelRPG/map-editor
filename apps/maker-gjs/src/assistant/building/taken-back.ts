import {
  type EntityDefinition,
  GameProjectFormat,
  heroOfPlayer,
  renamedThing,
  sameJsonValue,
  takenBack,
  type GameProjectData,
} from '@pixelrpg/engine'

import { Refusal } from '../tool.ts'
import { bridgesTakenBack } from './bridges.ts'
import type { Changed, Difference } from './difference.ts'
import type { Draft } from './draft.ts'
import { floorTakenBack } from './grounds.ts'
import { airTakenBack } from './map-air.ts'
import type { Sheets } from './map-canvas.ts'
import { putMapBack, takeMapsBack } from './map-taken-back.ts'
import { calledNow, renameIn } from './names-changed.ts'
import { unpaint } from './painted.ts'
import { takeRoom, uncut } from './sizes.ts'
import { systemsTakenBack } from './systems-taken-back.ts'
import { setHero } from './who-plays.ts'

type Entry = { readonly id: string; readonly name?: unknown; readonly title?: unknown }

/**
 * Takes the piece of work `name` out of `draft` again. What came since and has
 * nothing to do with it stays. Where the very same was changed since, it is
 * refused: neither that work nor half of an undo would be what somebody wants.
 */
export function takeBack(
  draft: Draft,
  {
    records,
    maps: whole = [],
    places,
    painted,
    systems,
    start,
    sizes = [],
    names = [],
    heroes = [],
    airs = [],
    floors = [],
    bridges = [],
  }: Difference,
  name: string,
  sheets: Sheets,
): void {
  const { data, maps } = draft
  const later = new Set<string>()
  const without = <T extends Entry>(list: readonly T[], id: string, change: Changed<T>, called: string): T[] => {
    const now = list.find((one) => one.id === id)
    if (!now) return change.after || !change.before ? [...list] : [...list, change.before]
    if (!change.after) return [...list]
    const { before, after } = sinceRenamed(change, now)
    if (!before) {
      if (!sameJsonValue(now, after)) later.add(called)
      return list.filter((one) => one !== now)
    }
    const next = takenBack<T>(now, after as T, before, () => later.add(called))
    // A row put above another one since: then the same steps would be there twice.
    if (isBroken(next) && !isBroken(now)) later.add(called)
    return list.map((one) => (one === now ? next : one))
  }
  const resized = sizes.flatMap((size) => {
    const map = maps.find(({ id }) => id === size.mapId)
    return map ? [{ map, size }] : []
  })
  const ofThatSize = resized.filter(({ map, size }) => {
    const isSo = uncut(map, size, sheets)
    if (!isSo) later.add(`the size of ${map.id}`)
    return isSo
  })
  for (const { list, id, ...change } of records) {
    const entries = (data[list] ?? []) as Entry[]
    const next = without(entries, id, change as Changed<Entry>, nameOf(change.after ?? change.before, draft))
    Object.assign(data, { [list]: next } satisfies Partial<Record<keyof GameProjectData, unknown>>)
  }
  for (const { mapId, id, ...change } of places) {
    const map = maps.find((one) => one.id === mapId)
    const { tileX, tileY } = change.after ?? change.before ?? {}
    if (map) map.objectPlacements = without(map.objectPlacements ?? [], id, change, `${mapId} ${tileX},${tileY}`)
  }
  for (const change of painted) {
    const map = maps.find((one) => one.id === change.mapId)
    const tiles = map ? unpaint(map, change) : 0
    if (tiles > 0) later.add(`${tiles} ${tiles === 1 ? 'tile' : 'tiles'} of ${change.mapId}`)
  }
  for (const { map, size } of ofThatSize) {
    if (!takeRoom(map, size, sheets)) later.add(`what is on the new part of ${map.id}`)
  }
  for (const { mapId, before, after } of names) {
    const now = calledNow(data, mapId, draft.languages)
    if (now !== null && sameJsonValue(now, after)) renameIn(draft, mapId, before)
    else if (now !== null && !sameJsonValue(now, before)) later.add(`the name of ${mapId ?? 'the game'}`)
  }
  for (const change of floors) if (!floorTakenBack(maps, change)) later.add(`the ground of ${change.mapId}`)
  draft.bridges.push(...bridges.flatMap((change) => bridgesTakenBack(change, sheets)))
  for (const change of airs) if (!airTakenBack(maps, change)) later.add(`the ${change.part} of ${change.mapId}`)
  if (systems) data.gameSystems = systemsTakenBack(data.gameSystems, systems, (what) => later.add(what))
  for (const { player, before, after } of heroes) {
    const now = heroOfPlayer(data, player)
    if (now === after) setHero(data, player, before)
    else if (now !== before) later.add(player === 1 ? 'who the hero is' : `who player ${player} is`)
  }
  // The map it began on comes back before it begins there again, and the one it leaves goes after that.
  const [toGo, toCome] = [whole.filter(({ after }) => after), whole.filter(({ after }) => !after)]
  for (const change of toCome) putMapBack(draft, change)
  if (start?.before && data.startup.initialMapId === start.after) {
    if (data.maps.some(({ id }) => id === start.before)) {
      data.startup = { ...data.startup, initialMapId: start.before }
    } else later.add(`the map ${start.before}, where the game began and which is gone`)
  } else if (start && data.startup.initialMapId !== start.before) later.add('where the game begins')
  // The doors of this piece of work are gone by now; those that are left came later.
  const onMaps = takeMapsBack(draft, toGo, name)
  if (later.size === 0 && onMaps.length === 0) return
  const mend =
    onMaps.length > 0
      ? 'take the map away as it is with "remove" and "with_all"'
      : 'make it as it should be with "change"'
  const again = `The same was changed again since "${name}": ${[...later].join(', ')}. `
  throw new Refusal(
    `${onMaps.map((line) => `${line}\n`).join('')}${later.size > 0 ? again : ''}Take that back first, or ${mend}.`,
  )
}

/** With another name somebody speaks under that one, which is no other talk. */
function sinceRenamed<T extends Entry>({ before, after }: Changed<T>, now: T): Changed<T> {
  if (!isEntity(before) || !isEntity(after) || !isEntity(now)) return { before, after }
  if (before.name !== after.name || now.name === after.name) return { before, after }
  return {
    before: renamedThing(before, now.name) as unknown as T,
    after: renamedThing(after, now.name) as unknown as T,
  }
}

const isEntity = (value: unknown): value is EntityDefinition =>
  typeof value === 'object' && value !== null && 'components' in value && 'name' in value

/** Whether somebody or something is no longer what a file takes. */
const isBroken = (entry: unknown): boolean => isEntity(entry) && GameProjectFormat.entityError(entry) !== null

function nameOf(entry: Entry | null, { languages }: Draft): string {
  const said = entry?.name ?? entry?.title
  if (typeof said === 'string') return `"${said}"`
  const own = (said ?? {}) as Readonly<Record<string, string>>
  return `"${own[languages.default] ?? Object.values(own)[0] ?? entry?.id}"`
}
