import type { ComponentData, EntityDefinition, NpcBehavior } from '@pixelrpg/engine'
import { NPC_BEHAVIORS } from '@pixelrpg/engine'

/**
 * "What it does" — the plain-words choice over `npc-route.behavior`.
 *
 * The component editor would show the same field as a generic select;
 * the Things detail and the new-thing dialog hand the author this
 * choice instead and hide that field there, so one field never has two
 * controls. Pure on purpose: the widget only renders {@link BEHAVIOUR_CHOICES}
 * and reports a pick, everything that decides lives here with its spec.
 */

/** Marks a msgid for extraction; the widget translates it when it renders a row. */
const N_ = (msgid: string): string => msgid

/** One of the four things a person can do, in the words a child reads. */
export interface BehaviourChoice {
  readonly value: NpcBehavior
  readonly title: string
  readonly subtitle: string
  readonly icon: string
}

/** Every choice, in the order the editor lists them. */
export const BEHAVIOUR_CHOICES: readonly BehaviourChoice[] = [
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
    title: N_('Follows a route'),
    subtitle: N_('Walks the same way again and again.'),
    icon: 'route-symbolic',
  },
  {
    value: 'follow',
    title: N_('Follows the player'),
    subtitle: N_('Keeps close to your hero.'),
    icon: 'avatar-default-symbolic',
  },
]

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
