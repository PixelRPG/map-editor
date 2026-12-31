import {
  type ComponentData,
  type EntityDefinition,
  getComponentData,
  type TriggerMode,
  withNameText,
} from '@pixelrpg/engine'

import { ENTITY_TEMPLATES } from '../../services/entity-templates.ts'
import { CARRYING_TRAITS } from './carrying.ts'
import { refuse } from './faults.ts'
import { somebodyNew } from './newcomer.ts'
import { isWall } from './places.ts'
import { readStates } from './states.ts'
import { amountsOf } from './step-words.ts'
import { aboutOf, blocks, looks, onlyWhile, talk, type Traits, withPart, withTraits } from './traits.ts'
import { A_NEW_NAME, type ChangeKind } from './work.ts'

const STARTS: Readonly<Record<string, { readonly on: TriggerMode; readonly once?: true }>> = {
  press: { on: 'action-button' },
  walk_onto: { on: 'walk-onto' },
  near: { on: 'near' },
  // The engine keeps for the whole game what came once.
  on_arrival: { on: 'auto', once: true },
  each_arrival: { on: 'auto' },
}

export const THING: Traits<EntityDefinition> = {
  own_memory: {
    about:
      'a name, or a list: what each one remembers for itself, so that of three chests only one is open. All else the game remembers once',
    make(entity, asked, { names }) {
      for (const name of asked.texts('own_memory') ?? []) names.ownMemory(name, asked.nameOf('own_memory'))
      return entity
    },
  },
  looks: {
    about: 'one picture, "garden#188" or "garden:Sign"; look_at_pictures shows them. Without it nobody sees it',
    make: looks,
  },
  gives: {
    about: 'the item one takes by walking onto it, "Flour" or {"Flour": 2}; it looks like that without "looks"',
    make(entity, asked, { names }) {
      const at = asked.nameOf('gives')
      const [[name, qty], ...more] = amountsOf(asked.value('gives'), at)
      if (more.length > 0) refuse(at, 'one thing gives one item. For more, a "talk" with "give"')
      const itemId = names.get('item', name, at)
      const old = getComponentData(entity, 'item')
      const icon = names.draft.data.items?.find(({ id }) => id === itemId)?.icon
      const isSeen = getComponentData(entity, 'visual') !== undefined
      const seen = icon && !isSeen ? withPart(entity, { type: 'visual', ...icon }) : entity
      const giving = withPart(seen, { ...old, type: 'item', itemId, qty })
      return old ? giving : withPart(giving, { type: 'trigger', on: 'walk-onto' })
    },
  },
  talk: { about: 'what one reads and what happens: words, or rows, see "talk"; false for nothing', make: talk },
  starts: {
    about:
      'when the talk comes: press, walk_onto, near, or by itself as the hero comes to the map, on_arrival once in the game and each_arrival every time. Without it press, and walk_onto for what nobody sees, unless it is all on walls, as on a painted shelf',
    make(entity, asked) {
      const start = STARTS[asked.oneOf('starts', Object.keys(STARTS)) ?? 'press']
      const { once, ...old }: Partial<ComponentData> = getComponentData(entity, 'trigger') ?? {}
      // "Once" of an arrival is not meant for a press.
      const kept = once !== undefined && old.on !== 'auto' && start.on !== 'auto' ? { once } : {}
      return withPart(entity, { ...old, ...kept, type: 'trigger', ...start })
    },
  },
  blocks: { ...blocks, about: `${blocks.about}. Without it what one sees and presses does` },
  only_while: onlyWhile,
  while: {
    about:
      'what is another way while something is so: [{"when": "it is open", "looks": "garden#4", "blocks": false, "talk": "Empty."}]. The first that is so counts; [] takes all away',
    make(entity, asked, work) {
      const states = readStates(asked.value('while'), asked.nameOf('while'), entity, work)
      const { states: _old, ...rest } = entity
      if (states.length === 0) return rest
      const isPressed = states.some(({ components }) => components.some(({ type }) => type === 'actions'))
      const needsTrigger = isPressed && !getComponentData(entity, 'trigger')
      return { ...(needsTrigger ? withPart(rest, { type: 'trigger', on: 'action-button' }) : rest), states }
    },
  },
  ...CARRYING_TRAITS,
}

/** Something new. */
export const thing: ChangeKind = {
  itself: A_NEW_NAME,
  fields: { ...aboutOf(THING), at: 'where it is, ["map", column, row], or a list of such places' },
  example: {
    thing: 'Old chest',
    looks: 'garden#189',
    at: ['village', 14, 17],
    own_memory: 'the old chest is open',
    talk: { say: 'There is flour inside!', give: 'Flour', set: 'the old chest is open' },
    while: { when: 'the old chest is open', looks: 'garden#190', talk: 'It is empty.' },
  },
  begin(asked, work) {
    const isUnseen = !asked.has('looks') && !asked.has('gives')
    const doesSomething = asked.has('talk') || asked.has('while')
    return somebodyNew('thing', asked, work, {
      begun: (id, text, { languages }) => withNameText({ id, name: '', components: [] }, text, languages),
      made(entity, places) {
        // Nobody walks onto a painted shelf, so one presses before it.
        const isInWalls = places.length > 0 && places.every((place) => isWall(place, work.ground))
        const on = isInWalls ? 'action-button' : 'walk-onto'
        const components = isUnseen && doesSomething ? [{ type: 'trigger', on }] : []
        return finished(withTraits({ ...entity, components }, THING, asked, work), asked.has('blocks'))
      },
    })
  },
}

/** With what nobody said and everybody expects: one does not walk through a chest. */
function finished(entity: EntityDefinition, isBlockingSaid: boolean): EntityDefinition {
  const on = getComponentData(entity, 'trigger')?.on ?? 'action-button'
  const isSolid = !isBlockingSaid && getComponentData(entity, 'visual') !== undefined && on === 'action-button'
  const { components } = isSolid ? withPart(entity, { type: 'collision' }) : entity
  const template = templateOf({ ...entity, components })
  const icon = ENTITY_TEMPLATES.find(({ id }) => id === template)?.icon
  return { ...entity, components, editorData: { template, ...(icon ? { icon } : {}) } }
}

/** The card of the maker it would have been made with. */
function templateOf(entity: EntityDefinition): string {
  if (getComponentData(entity, 'item')) return 'item'
  if (!getComponentData(entity, 'visual')) return 'trigger'
  return getComponentData(entity, 'actions') && !entity.states ? 'sign' : 'custom'
}
