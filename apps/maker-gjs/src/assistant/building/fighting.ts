import {
  BUILT_IN_GAME_SYSTEMS,
  effectiveGameSystems,
  type EnemyLevel,
  type EntityDefinition,
  type GameProjectData,
  getComponentData,
} from '@pixelrpg/engine'

import { LEVEL_CHOICES, withLevel } from '../../services/behaviour-choice.ts'
import { ENTITY_TEMPLATES } from '../../services/entity-templates.ts'
import { FIGHTING, heroCannotFight, withHeroKit } from '../../services/hero-kit.ts'
import { refuse } from './faults.ts'
import type { Draft } from './draft.ts'
import { stepsFrom } from './talk.ts'
import { type Trait, withPart } from './traits.ts'

const LEVELS = LEVEL_CHOICES.map(({ value }) => value)
/** What somebody keeps who becomes an enemy, or is one no more. */
const KEPT = ['visual', 'presence', 'outfit']

export const isEnemy = (entity: Pick<EntityDefinition, 'components'>): boolean =>
  getComponentData(entity, 'hostile') !== undefined

/** `entity` with the parts of a template in the place of its own. */
function madeLike(entity: EntityDefinition, parts: EntityDefinition['components']): EntityDefinition {
  const kept = entity.components.filter(({ type }) => KEPT.includes(type))
  const others = parts.filter(({ type }) => !kept.some((one) => one.type === type))
  return { ...entity, components: [...kept, ...structuredClone(others)] }
}

const enemyParts = () => BUILT_IN_GAME_SYSTEMS[FIGHTING].templates?.find(({ id }) => id === 'enemy')?.components ?? []
const personParts = () =>
  (ENTITY_TEMPLATES.find(({ id }) => id === 'npc')?.components ?? []).filter(({ type }) => type !== 'dialogue')

const enemy: Trait<EntityDefinition> = {
  about: `${LEVELS.join(', ')}: comes for the hero, hurts by touch, and can be beaten. It does not talk; false: a person again`,
  make(entity, asked, { names }) {
    if (asked.value('enemy') === false) return isEnemy(entity) ? madeLike(entity, personParts()) : entity
    const level = asked.oneOf<EnemyLevel>('enemy', LEVELS) ?? 'easy'
    if (isEnemy(entity)) return withLevel(entity, level)
    const said = getComponentData(entity, 'actions')?.actions
    if (Array.isArray(said) && said.length > 0) {
      names.draft.notes.push(`${entity.name} does not talk any more: what was said is gone.`)
    }
    return withLevel(madeLike(entity, enemyParts()), level)
  },
}

const defeated: Trait<EntityDefinition> = {
  about: 'of an enemy: what happens when it is beaten, words or rows as in "talk"; it is gone for good then',
  make(entity, asked, { names }) {
    const at = asked.nameOf('defeated')
    if (!isEnemy(entity)) refuse(at, 'is for an enemy: say "enemy" as well')
    const old = getComponentData(entity, 'actions')
    const actions = stepsFrom((old?.actions ?? []) as never[], asked.value('defeated'), at, { names })
    const trigger = { ...getComponentData(entity, 'trigger'), type: 'trigger', on: 'defeated' }
    return withPart(withPart(entity, trigger), { ...old, type: 'actions', actions })
  },
}

const hearts: Trait<EntityDefinition> = {
  about: 'of whoever one plays, or an enemy: how many hearts',
  make(entity, asked) {
    const count = asked.numberFrom('hearts', 1, 99)
    const old = getComponentData(entity, 'stats')
    const whole = isEnemy(entity) ? entity : withHeroKit(entity, ['weapon'])
    return withPart(whole, { ...getComponentData(whole, 'stats'), ...old, type: 'stats', maxHp: count, hp: count })
  },
}

const FIGHTS = { always: false, held: true } as const

const fights: Trait<EntityDefinition> = {
  about:
    'of whoever one plays: always hits, or held, only with something in the hand (an item with "worn": "hand"); false: never',
  make(entity, asked) {
    if (isEnemy(entity)) asked.refuse('fights', 'is for whoever one plays; an enemy hurts by touch')
    if (asked.value('fights') === false) {
      return { ...entity, components: entity.components.filter(({ type }) => type !== 'weapon') }
    }
    const when = asked.oneOf<keyof typeof FIGHTS>('fights', ['always', 'held']) ?? 'always'
    const ready = withHeroKit(entity)
    return withPart(ready, { ...getComponentData(ready, 'weapon'), type: 'weapon', needsHeldItem: FIGHTS[when] })
  },
}

export const FIGHTING_TRAITS = { enemy, defeated, hearts, fights }

/**
 * The first enemy switches fighting on, and then the hero gets what a fight
 * takes, as in the maker. Later on a hero without a weapon is meant.
 */
export function readyForFights(before: GameProjectData, { data, notes }: Draft): void {
  const isOn = (project: GameProjectData) => effectiveGameSystems(project).some(({ id }) => id === FIGHTING)
  if (isOn(before) || !heroCannotFight(data)) return
  data.entityLibrary = data.entityLibrary?.map((one) => {
    if (one.id !== data.playerActorId) return one
    const ready = withHeroKit(one)
    const most = getComponentData(ready, 'stats')?.maxHp
    notes.push(
      `${one.name} can hit now and has ${most} hearts, for there is somebody to fight. "hearts" and "fights" change it.`,
    )
    return ready
  })
}
