import {
  BUILT_IN_COMPONENT_SPECS,
  BUILT_IN_GAME_SYSTEMS,
  type ComponentData,
  defaultComponentData,
  effectiveGameSystems,
  type EntityDefinition,
  type GameProjectData,
  heroOfPlayer,
  playersOf,
} from '@pixelrpg/engine'

import { type InGameInput, itemsGiven, knowsEveryMap, listsInGame } from './lists-in-game.ts'
import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

/**
 * What turning fighting on does to the hero, and what a further player lacks.
 *
 * A bare hero can neither hit nor be hit, so fighting alone would do nothing.
 * The hero gets the components a fight needs, with the defaults of their
 * specs, and keeps every one that is there already. It only ever happens
 * inside a person's own tap, and each step comes with its exact way back.
 */

/** The game system of a fight. */
export const FIGHTING = 'combat-action'

/** The part of the {@link ProjectStore} the kit is written through. */
export type HeroKitStore = Pick<ProjectStore, 'data' | 'upsertEntity' | 'setGameSystemEnabled' | 'setGameSystems'>

/** What a tap changed, as far as a sentence about it needs to know. */
export interface FightingChange {
  readonly turnedOn: boolean
  /** `equipped`: the hero got something. `ready`: it had everything. `none`: no hero is chosen. */
  readonly hero: 'equipped' | 'ready' | 'none'
  /** Who got something when it was not the hero but the figure of a further player. */
  readonly name?: string
}

export type FightingReport = FightingChange & UndoOffer

/**
 * The window's side of it: a toast that says what is ready now. Its Undo names
 * `step` once it is taken back.
 */
export interface FightingHost {
  reportFighting(change: FightingChange, step: string, offer: UndoOffer): void
}

type Project = Pick<GameProjectData, 'entityLibrary' | 'playerActorId' | 'moreHeroes' | 'gameSystems'>

function heroOf(project: Project | null): EntityDefinition | null {
  return project?.entityLibrary?.find((entity) => entity.id === project.playerActorId) ?? null
}

/** The weapon is the licence to swing. A hero without a hurtbox is one nobody can hurt, which can be meant. */
function isArmed(hero: EntityDefinition): boolean {
  return hero.components.some((component) => component.type === 'weapon')
}

/** Whether fighting is on for a hero who cannot hit; `false` without a hero. */
export function heroCannotFight(project: Project | null): boolean {
  const hero = heroOf(project)
  return hero !== null && !isArmed(hero) && effectiveGameSystems(project).some((system) => system.id === FIGHTING)
}

/**
 * The hero who only hits with something in the hand, while an enemy waits and
 * nobody in the game gives anything for it; `null` when all is well or not certain.
 */
export function heroWithoutSwing(input: InGameInput & { readonly project: Project }): EntityDefinition | null {
  const { project } = input
  const hero = heroOf(project)
  if (!hero?.components.some(({ type, needsHeldItem }) => type === 'weapon' && needsHeldItem === true)) return null
  if (!knowsEveryMap(input) || !effectiveGameSystems(project).some(({ id }) => id === FIGHTING)) return null
  const inGame = listsInGame(input)
  if (!inGame.some(({ components }) => components.some(({ type }) => type === 'hostile'))) return null
  const given = itemsGiven(inGame)
  const begun = hero.components.find(({ type }) => type === 'outfit')?.hand
  const isHeld = (project.items ?? []).some(({ id, slot }) => slot === 'hand' && (given.has(id) || id === begun))
  return isHeld ? null : hero
}

/** The figure of a further player who cannot hit. */
export interface UnarmedPlayer {
  readonly player: number
  readonly id: string
  readonly name: string
}

/**
 * The figures of the further players that cannot hit while fighting is on. Only
 * those who can play: a name for a third player says nothing in a game for two.
 * The hero is not among them, and nobody is twice.
 */
export function othersWhoCannotFight(project: Project | null): UnarmedPlayer[] {
  if (!project || !effectiveGameSystems(project).some((system) => system.id === FIGHTING)) return []
  const seen = new Set([project.playerActorId])
  return Array.from({ length: playersOf(project) - 1 }, (_none, i) => i + 2).flatMap((player) => {
    const figure = project.entityLibrary?.find(({ id }) => id === heroOfPlayer(project, player))
    if (!figure || seen.has(figure.id) || isArmed(figure)) return []
    seen.add(figure.id)
    return [{ player, id: figure.id, name: figure.name }]
  })
}

/** What a fight takes, in the order the inspector lists it. */
export const kitSpecs = () => [
  BUILT_IN_COMPONENT_SPECS.stats,
  ...BUILT_IN_GAME_SYSTEMS[FIGHTING].components.filter((spec) => spec.type !== 'hostile'),
]

/** `hero` with every part of a fight they lack, but those of `without`. */
export function withHeroKit(hero: EntityDefinition, without: readonly string[] = []): EntityDefinition {
  const added = missingKit(hero).filter(({ type }) => !without.includes(type))
  return added.length > 0 ? { ...hero, components: [...hero.components, ...added] } : hero
}

/** The parts of a fight `hero` lacks. */
function missingKit(hero: EntityDefinition): ComponentData[] {
  const present = new Set(hero.components.map((component) => component.type))
  return kitSpecs()
    .filter((spec) => !present.has(spec.type))
    .map((spec) => defaultComponentData(spec))
}

/** Give the hero what it lacks. `null` when there is no hero or nothing to give. */
export function giveHeroKit(store: HeroKitStore): FightingReport | null {
  return giveKit(store, heroOf(store.data))
}

/** {@link giveHeroKit} for the figure of a further player. */
export function givePlayerKit(store: HeroKitStore, id: string): FightingReport | null {
  const figure = store.data?.entityLibrary?.find((entity) => entity.id === id) ?? null
  const report = giveKit(store, figure)
  return report && figure && { ...report, name: figure.name }
}

function giveKit(store: HeroKitStore, before: EntityDefinition | null): FightingReport | null {
  const data = store.data
  const added = before ? missingKit(before) : []
  if (!data || !before || added.length === 0) return null
  store.upsertEntity({ ...before, components: [...before.components, ...added] }, 'game')
  const isAdded = new Set(added.map((component) => JSON.stringify(component)))
  const heroNow = () =>
    store.data === data ? data.entityLibrary?.find((entity) => entity.id === before.id) : undefined
  return {
    turnedOn: false,
    hero: 'equipped',
    left: () => heroNow()?.components.some((component) => isAdded.has(JSON.stringify(component))) ?? false,
    undo() {
      const now = heroNow()
      if (!now) return
      // Only what still is as it was given: a part somebody changed meanwhile is theirs now.
      const components = now.components.filter((component) => !isAdded.has(JSON.stringify(component)))
      if (components.length < now.components.length) store.upsertEntity({ ...now, components }, 'game')
    },
  }
}

/**
 * Switch a game system on. The way back leaves the record as it was, with no
 * `enabled: false` for a system it did not name, and spares other switches.
 */
export function turnSystemOn(
  store: Pick<HeroKitStore, 'data' | 'setGameSystemEnabled' | 'setGameSystems'>,
  id: string,
): () => void {
  const data = store.data
  const before = data?.gameSystems ?? {}
  store.setGameSystemEnabled(id, true)
  const after = data?.gameSystems ?? {}
  return () => {
    if (data && store.data === data) store.setGameSystems(before, after)
  }
}

/** Switch fighting on and make the hero ready for it: one step, one way back. */
export function turnFightingOn(store: HeroKitStore): FightingReport | null {
  if (!store.data) return null
  // The system first: a peer must know it when the hero's parts arrive.
  const turnOff = turnSystemOn(store, FIGHTING)
  const kit = giveHeroKit(store)
  return {
    turnedOn: true,
    hero: kit ? 'equipped' : heroOf(store.data) ? 'ready' : 'none',
    left: () => JSON.stringify([store.data?.gameSystems?.[FIGHTING], kit?.left()]),
    undo() {
      kit?.undo()
      turnOff()
    },
  }
}

/** Get everything ready for a new enemy; `null` when it all is. */
export function readyForEnemy(store: HeroKitStore): FightingReport | null {
  if (!effectiveGameSystems(store.data).some((system) => system.id === FIGHTING)) return turnFightingOn(store)
  return heroCannotFight(store.data) ? giveHeroKit(store) : null
}
