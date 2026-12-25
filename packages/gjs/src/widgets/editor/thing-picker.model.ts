// Pure model behind the "which thing" picker: the things on the maps as a
// list of choices. GTK- and gettext-free so it can be specced.

import type { ComponentData } from '@pixelrpg/engine'

/** One thing on one map. A copied map keeps its ids, so an id can show up once per map. */
export interface ThingChoice {
  readonly value: string
  /** `''` for a thing without a name. */
  readonly label: string
  readonly mapId: string
  readonly mapName: string
  readonly tileX: number
  readonly tileY: number
  /** Whether a move route can walk it; absent where the editor cannot know. */
  readonly walks?: boolean
  /** Whether the player can talk to it. */
  readonly talks?: boolean
  /** It has a picture and nothing else, like a tuft of grass. */
  readonly scenery?: boolean
  /** What it is made from: who it is, wherever it stands. */
  readonly entityId?: string
  /** What the library calls it, where the name on the map is another. */
  readonly entityName?: string
  /** Its picture, as its `visual` component has it. */
  readonly visual?: ComponentData
}

/** One row of the picker: an action stores an id, so there is one row per id. */
export interface ThingEntry {
  readonly value: string
  readonly label: string
  /** Where it is: the map, and the place on it when the name alone does not tell two things apart. */
  readonly detail: string
  /** The heading above it; only what is there to look at has one. */
  readonly heading?: string
}

/** The words the entries are made of; the widget side translates them. */
export interface ThingWords {
  /** Above the things that only have a picture. */
  readonly scenery: string
  readonly unnamed: string
  /** A thing told apart from another of the same name by where it stands. */
  at(mapName: string, tileX: number, tileY: number): string
}

/** `id` as it is on the current map, else on the first map that has it. */
export function findThing(things: readonly ThingChoice[], id: string, currentMapId?: string): ThingChoice | null {
  return things.find((t) => t.value === id && t.mapId === currentMapId) ?? things.find((t) => t.value === id) ?? null
}

/** Whether `id` is a thing, but not one of the map this list is on; a run there skips it. */
export function isOnAnotherMap(things: readonly ThingChoice[], id: string, currentMapId?: string): boolean {
  if (currentMapId === undefined) return false
  const found = findThing(things, id, currentMapId)
  return found !== null && found.mapId !== currentMapId
}

/**
 * The picker's rows: the current map's things first, then map by map, each map
 * sorted by name. A thing on several maps (a copy) is one row naming them all.
 * What only has a picture comes last, under a heading: a map can hold hundreds
 * of them, and hardly a scene is about one.
 */
export function thingEntries(things: readonly ThingChoice[], words: ThingWords, currentMapId?: string): ThingEntry[] {
  const nameOf = (thing: ThingChoice) => thing.label || words.unnamed
  const maps = [...new Set(things.map((t) => t.mapId))].sort(
    (a, b) => Number(b === currentMapId) - Number(a === currentMapId),
  )
  const sorted = maps.flatMap((mapId) =>
    things
      .filter((t) => t.mapId === mapId)
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true })),
  )
  const namesakes = new Map<string, number>()
  const key = (thing: ThingChoice) => JSON.stringify([thing.mapId, nameOf(thing)])
  for (const thing of sorted) namesakes.set(key(thing), (namesakes.get(key(thing)) ?? 0) + 1)

  const entries = new Map<string, ThingEntry>()
  for (const thing of sorted) {
    const listed = entries.get(thing.value)
    if (listed) {
      entries.set(thing.value, { ...listed, detail: `${listed.detail}, ${thing.mapName}` })
      continue
    }
    const detail =
      (namesakes.get(key(thing)) ?? 0) > 1 ? words.at(thing.mapName, thing.tileX, thing.tileY) : thing.mapName
    const heading = thing.scenery ? { heading: words.scenery } : {}
    entries.set(thing.value, { value: thing.value, label: nameOf(thing), detail, ...heading })
  }
  const listed = [...entries.values()]
  return [...listed.filter((entry) => !entry.heading), ...listed.filter((entry) => entry.heading)]
}
