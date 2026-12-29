import {
  type ComponentData,
  definitionCanTalk,
  type EntityDefinition,
  type GameProjectData,
  isCharacterEntity,
  type MapData,
  needsWords,
  type Properties,
} from '@pixelrpg/engine'

import type { CheckupLink } from './game-checkup.model.ts'
import { thingCategory } from './thing-categories.ts'

/** What somebody may still want to do, one kind after the other. */
export const LEFT_KINDS = ['mute-person', 'empty-map', 'item', 'sound', 'scene', 'flag'] as const
export type LeftKind = (typeof LEFT_KINDS)[number]

/** One thing that is not finished yet, or meant to be so. Nothing is wrong with it. */
export interface LeftToDo {
  readonly kind: LeftKind
  readonly id: string
  readonly name: string
  readonly link: CheckupLink
}

/** An item, a sound, a scene or a flag, and who uses it. */
interface Used {
  readonly id: string
  readonly name: string
  readonly usages: readonly unknown[]
}

export interface LeftToDoInput {
  readonly project: Pick<GameProjectData, 'entityLibrary' | 'playerActorId' | 'moreHeroes'>
  readonly maps: readonly MapData[]
  readonly items: readonly Used[]
  /** Those somebody put into the game. */
  readonly sounds: readonly Used[]
  readonly routines: readonly Used[]
  readonly flags: readonly (Used & { readonly isListed: boolean })[]
}

/** What a thing is like; none of it is something to do or to say. */
const ONLY_LIKE_THAT = new Set([
  'visual',
  // Has words or not, see `definitionCanTalk`.
  'dialogue',
  'collision',
  'presence',
  'trigger',
  'movement',
  'stats',
  'hurtbox',
  'invulnerable',
  'custom-data',
  'spawn-point',
])

function doesSomething({ type, actions, behavior }: ComponentData): boolean {
  if (type === 'actions') return Array.isArray(actions) && actions.length > 0
  if (type === 'npc-route') return behavior !== 'still'
  return !ONLY_LIKE_THAT.has(type)
}

const isMute = (thing: EntityDefinition): boolean =>
  !definitionCanTalk(thing) &&
  ![thing.components, ...(thing.states ?? []).map(({ components }) => components)].flat().some(doesSomething)

/**
 * What nobody uses yet: people who say and do nothing, maps nothing stands on,
 * and items, sounds, scenes and remembered things no part of the game names.
 * Somebody on a map with a place for words and none in it is a hint of the
 * Checkup already (`withoutWords`), and is not said twice.
 */
export function leftToDo({ project, maps, ...lists }: LeftToDoInput): LeftToDo[] {
  const placed = new Set(maps.flatMap(({ objectPlacements = [] }) => objectPlacements.map(({ defId }) => defId)))
  const heroes = new Set([project.playerActorId, ...(project.moreHeroes ?? [])])
  const people = (project.entityLibrary ?? []).filter(
    (thing) => !heroes.has(thing.id) && (isCharacterEntity(thing) || thingCategory(thing) === 'npc'),
  )
  const mute = people.filter((thing) => isMute(thing) && !(placed.has(thing.id) && needsWords(thing)))
  // The first map of a new game is only just begun.
  const empty = maps.length > 1 ? maps.filter(({ objectPlacements = [] }) => objectPlacements.length === 0) : []
  const unused = (kind: LeftKind, all: readonly Used[], linkOf: (id: string) => CheckupLink): LeftToDo[] =>
    all.filter(({ usages }) => usages.length === 0).map(({ id, name }) => ({ kind, id, name, link: linkOf(id) }))
  const listed = (section: string) => (id: string) =>
    ({ action: 'win.game-section', target: section, row: { kind: 'listed', id } }) as const
  return [
    ...mute.map((thing): LeftToDo => {
      const action = isCharacterEntity(thing) ? 'win.open-character' : 'win.open-object'
      return { kind: 'mute-person', id: thing.id, name: thing.name, link: { action, target: thing.id } }
    }),
    ...empty.map(({ id, name }): LeftToDo => {
      const link = { action: 'win.open-scene-by-id', target: id }
      return { kind: 'empty-map', id, name: name?.trim() || id, link }
    }),
    ...unused('item', lists.items, (id) => ({ action: 'win.edit-item', target: id })),
    ...unused('sound', lists.sounds, listed('sounds')),
    ...unused('scene', lists.routines, (id) => ({ action: 'win.edit-routine', target: id })),
    ...unused(
      'flag',
      lists.flags.filter(({ isListed }) => isListed),
      listed('flags'),
    ),
  ]
}

/**
 * Where the game keeps that something is meant to be so: one property for each.
 * A property travels to friends by itself (`meta.update` changes only the keys
 * that differ, so two people can put away two rows at once), and an app from
 * before knows them all as text it leaves alone.
 */
export const meantSoKey = ({ kind, id }: Pick<LeftToDo, 'kind' | 'id'>): string => `meantSo.${kind}.${id}`

export const isMeantSo = (properties: Properties | undefined, left: Pick<LeftToDo, 'kind' | 'id'>): boolean =>
  properties?.[meantSoKey(left)] === true
