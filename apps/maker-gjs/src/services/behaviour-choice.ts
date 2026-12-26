import {
  type ActionData,
  type ComponentData,
  type EnemyLevel,
  enemyLevelOf,
  type EntityDefinition,
  N_,
  NPC_BEHAVIORS,
  type NpcBehavior,
  withEnemyLevel,
} from '@pixelrpg/engine'
import { PRESS_AGAIN, SWITCH_TEMPLATE_ID } from './entity-templates.ts'
import { flagOfSwitch } from './openers.ts'

/**
 * "What it does" — the plain-words choice over `npc-route.behavior`, and over
 * `hostile.behaviour` for an enemy, and over what a switch does when it is on.
 *
 * The component editor would show the same field as a generic select;
 * the Things detail and the new-thing dialog hand the author this
 * choice instead and hide that field there, so one field never has two
 * controls. Pure on purpose: the widget only renders {@link BEHAVIOUR_CHOICES}
 * and reports a pick, everything that decides lives here with its spec.
 */

/** One of the things a person or an enemy can do, in the words a child reads. */
export interface BehaviourChoice<T extends string = string> {
  readonly value: T
  readonly title: string
  readonly subtitle: string
  readonly icon: string
}

/** Every choice, in the order the editor lists them. */
export const BEHAVIOUR_CHOICES: readonly BehaviourChoice<NpcBehavior>[] = [
  {
    value: 'still',
    title: N_('Stands still'),
    subtitle: N_('Waits right where you put it.'),
    icon: 'media-playback-pause-symbolic',
  },
  {
    value: 'wander',
    title: N_('Walks around'),
    subtitle: N_('Strolls about on its own.'),
    icon: 'find-location-symbolic',
  },
  {
    value: 'route',
    title: N_('Walks its round'),
    subtitle: N_('Walks the same way again and again.'),
    icon: 'route-symbolic',
  },
  {
    value: 'follow',
    title: N_('Follows the hero'),
    subtitle: N_('Keeps close to your hero, but goes through no door. The action “Comes along” does both.'),
    icon: 'avatar-default-symbolic',
  },
]

/**
 * What an enemy can do. One that walks its round has none at first and stands
 * still; its Selected page and the Checkup lead to drawing it.
 */
export const ENEMY_CHOICES: readonly BehaviourChoice<'chase' | 'stationary' | 'patrol'>[] = [
  {
    value: 'chase',
    title: N_('Chases your hero'),
    subtitle: N_('Runs after your hero when they come near.'),
    icon: 'avatar-default-symbolic',
  },
  {
    value: 'stationary',
    title: N_('Stands still'),
    subtitle: N_('Stays on its spot and does not run after anybody.'),
    icon: 'media-playback-pause-symbolic',
  },
  {
    value: 'patrol',
    title: N_('Walks its round'),
    subtitle: N_('Goes from stop to stop. You draw them on the map.'),
    icon: 'route-symbolic',
  },
]

/** How strong an enemy is: three words for the numbers further down on its page. */
export const LEVEL_CHOICES: readonly BehaviourChoice<EnemyLevel>[] = [
  {
    value: 'easy',
    title: N_('Easy'),
    subtitle: N_('Slow, and leaves your hero time between two hits. Good for a first fight.'),
    icon: 'emote-love-symbolic',
  },
  {
    value: 'normal',
    title: N_('Normal'),
    subtitle: N_('Quicker, and has one heart more.'),
    icon: 'face-angry-symbolic',
  },
  {
    value: 'hard',
    title: N_('Hard'),
    subtitle: N_('Fast, hits often and has many hearts.'),
    icon: 'sword-symbolic',
  },
]

/** What pressing a switch does. */
export const SWITCH_CHOICES: readonly BehaviourChoice<'once' | 'again'>[] = [
  {
    value: 'once',
    title: N_('Stays on'),
    subtitle: N_('Your hero presses it once, and what it opens stays open.'),
    icon: 'changes-allow-symbolic',
  },
  {
    value: 'again',
    title: N_('Goes on and off'),
    subtitle: N_('Pressed again it is off, and what it opened shuts.'),
    icon: 'view-refresh-symbolic',
  },
]

type Switchable = Pick<EntityDefinition, 'components' | 'states' | 'editorData'>

/** What a switch does when it is on: nothing, or go off again. `null` for one whose list somebody changed. */
function pressedChoice(entity: Switchable): 'once' | 'again' | null {
  const actions = entity.states
    ?.find(({ id }) => id === 'on')
    ?.components?.find(({ type }) => type === 'actions')?.actions
  if (!Array.isArray(actions)) return null
  if (actions.length === 0) return 'once'
  const [step] = actions as ActionData[]
  return actions.length === 1 && step.type === 'set-flag' && step.value === false ? 'again' : null
}

function withPressed<T extends Switchable>(entity: T, choice: string): T {
  const flag = flagOfSwitch({ editorData: { template: SWITCH_TEMPLATE_ID }, components: entity.components })
  if (!flag || pressedChoice(entity) === null) return entity
  const actions = choice === 'again' ? PRESS_AGAIN.map((step) => ({ ...step, flag })) : []
  const states = entity.states?.map((state) =>
    state.id === 'on'
      ? { ...state, components: state.components?.map((c) => (c.type === 'actions' ? { ...c, actions } : c)) }
      : state,
  )
  return { ...entity, states }
}

/** A group of choices, and the one that is picked. */
export interface OfferedChoices {
  readonly choices: readonly BehaviourChoice[]
  readonly picked: string
  /** What holds whichever is picked, as a msgid. */
  readonly note?: string
}

/** The choices of a thing made from `template`; `null` for a thing that just is. */
export function choicesFor(
  template: Pick<EntityDefinition, 'components' | 'states'> & { id: string },
): OfferedChoices | null {
  if (template.id === SWITCH_TEMPLATE_ID) {
    const picked = pressedChoice(template)
    return picked && { choices: SWITCH_CHOICES, picked }
  }
  const hostile = template.components.find((c) => c.type === 'hostile')
  // Data without a known behaviour chases, exactly as the engine reads it.
  if (hostile) {
    const picked = isEnemyChoice(hostile.behaviour) ? hostile.behaviour : 'chase'
    return { choices: ENEMY_CHOICES, picked, ...(hurts(hostile) ? { note: N_('Touching it hurts.') } : {}) }
  }
  if (!offersBehaviour({ components: template.components, editorData: { template: template.id } })) return null
  return { choices: BEHAVIOUR_CHOICES, picked: behaviourOf(template) }
}

/** How strong an enemy can be and is; `null` for everybody else. One with numbers of its own has none picked. */
export function levelsFor({ components }: Pick<EntityDefinition, 'components'>): OfferedChoices | null {
  if (!components.some(({ type }) => type === 'hostile')) return null
  const picked = enemyLevelOf(components)
  if (picked) return { choices: LEVEL_CHOICES, picked }
  return { choices: LEVEL_CHOICES, picked: '', note: N_('This enemy has numbers of its own. Pick one to change them.') }
}

/** `entity` as strong as `level` says. */
export function withLevel<T extends Pick<EntityDefinition, 'components'>>(entity: T, level: string): T {
  const choice = LEVEL_CHOICES.find(({ value }) => value === level)
  return choice ? { ...entity, components: withEnemyLevel(entity.components, choice.value) } : entity
}

/** `entity` doing `behaviour`, be it an enemy, a person or a switch. */
export function withChoice<T extends Switchable>(entity: T, behaviour: string): T {
  if (entity.editorData?.template === SWITCH_TEMPLATE_ID) return withPressed(entity, behaviour)
  if (!entity.components.some((c) => c.type === 'hostile')) return withBehaviour(entity, asBehaviour(behaviour))
  if (!isEnemyChoice(behaviour)) return entity
  return { ...entity, components: entity.components.map((c) => (c.type === 'hostile' ? { ...c, behaviour } : c)) }
}

/** Whether an enemy costs hearts by touch. One that says nothing about it does. */
function hurts({ contactDamage }: ComponentData): boolean {
  return typeof contactDamage !== 'number' || contactDamage >= 1
}

function isEnemyChoice(behaviour: unknown): behaviour is string {
  return ENEMY_CHOICES.some((choice) => choice.value === behaviour)
}

const ROUTE_TYPE = 'npc-route'

/** The route component of a definition, if it has one. */
function routeComponent(entity: Pick<EntityDefinition, 'components'>): ComponentData | undefined {
  return entity.components.find((c) => c.type === ROUTE_TYPE)
}

/** Narrow an unknown stored value to a behaviour; anything else is what the engine falls back to. */
export function asBehaviour(value: unknown): NpcBehavior {
  return NPC_BEHAVIORS.includes(value as NpcBehavior) ? (value as NpcBehavior) : 'still'
}

/** What the thing does now. Data without the field stands still, exactly as the engine reads it. */
export function behaviourOf(entity: Pick<EntityDefinition, 'components'>): NpcBehavior {
  return asBehaviour(routeComponent(entity)?.behavior)
}

/**
 * Whether the choice makes sense for this thing: it already carries a
 * route component, or it is a person made from the NPC template (which
 * may predate the component). A chest or a sign never shows the group.
 */
export function offersBehaviour(entity: Pick<EntityDefinition, 'components' | 'editorData'>): boolean {
  return routeComponent(entity) !== undefined || entity.editorData?.template === 'npc'
}

/**
 * The definition with its behaviour set to `behaviour`. Waypoints and
 * facing stay as they were; the route component is added when the thing
 * had none. Returns a new object — the input is never mutated, so the
 * caller keeps the "before" for an undo.
 */
export function withBehaviour<T extends Pick<EntityDefinition, 'components'>>(entity: T, behaviour: NpcBehavior): T {
  const existing = routeComponent(entity)
  if (existing) {
    return {
      ...entity,
      components: entity.components.map((c) => (c === existing ? { ...c, behavior: behaviour } : c)),
    }
  }
  return { ...entity, components: [...entity.components, { type: ROUTE_TYPE, behavior: behaviour }] }
}
