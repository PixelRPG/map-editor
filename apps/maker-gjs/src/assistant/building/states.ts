import { type ComponentData, type EntityDefinition, type EntityState, sameJsonValue } from '@pixelrpg/engine'

import { Asked } from '../asked.ts'
import { eachOf } from './faults.ts'
import { lookAsked, lookSaid } from './look.ts'
import type { Names } from './names.ts'
import { newId } from './step-ids.ts'
import { talkOf, withTalk } from './talk.ts'
import type { Row } from './talk-rows.ts'
import { readWhen, writeWhen } from './when.ts'
import type { Work } from './work.ts'

const SAYS = ['looks', 'blocks', 'talk'] as const
const typeOf = { looks: 'visual', blocks: 'collision', talk: 'actions' } as const

/** What is another way while something is so, as an open chest: the first `when` that is so counts. */
export function readStates(value: unknown, at: string, entity: EntityDefinition, work: Work): EntityState[] {
  const isList = Array.isArray(value)
  const list = isList ? value : [value]
  const old = entity.states ?? []
  const taken = new Set(old.map(({ id }) => id))
  return eachOf(list, (entry, i) => {
    const asked = new Asked(entry, ['when', ...SAYS], isList ? `${at}[${i}]` : at)
    const said = SAYS.filter((key) => asked.has(key))
    const when = asked.has('when')
      ? readWhen(asked.value('when'), asked.nameOf('when'), work.names)
      : asked.refuse('when', 'is missing')
    if (said.length === 0) asked.refuse('when', `changes nothing yet. Beside it: ${SAYS.join(', ')}`)
    const was = old.find((one) => sameJsonValue(one.when, when)) ?? (list.length === old.length ? old[i] : undefined)
    const id = was?.id ?? newId('state', taken)
    taken.add(id)
    // What has no word here stays as the maker wrote it.
    const others = (was?.components ?? []).filter(({ type }) => !SAYS.some((key) => typeOf[key] === type))
    const make: Record<(typeof SAYS)[number], () => ComponentData> = {
      looks: () => lookOver(entity, lookAsked(asked.neededText('looks'), asked.nameOf('looks'), work)),
      blocks: () => ({ type: 'collision', ...(asked.flag('blocks') ? {} : { blocking: false }) }),
      talk: () => {
        const { components } = withTalk(
          { ...entity, components: was?.components ?? [] },
          asked.value('talk'),
          asked.nameOf('talk'),
          work.names,
        )
        return components.find(({ type }) => type === 'actions') as ComponentData
      },
    }
    return { id, when, components: [...others, ...eachOf(said, (key) => make[key]())] }
  })
}

/** It stands before or behind the hero as it always does. */
function lookOver({ components }: EntityDefinition, look: ComponentData): ComponentData {
  const depth = components.find(({ type }) => type === 'visual')?.depth
  return depth === undefined ? look : { ...look, depth }
}

/** The states of something as {@link readStates} takes them. */
export function writeStates(entity: EntityDefinition, names: Names): Row[] {
  return (entity.states ?? []).map(({ id, when, components }) => {
    const of = (key: (typeof SAYS)[number]) => components.find(({ type }) => type === typeOf[key])
    const [visual, collision, actions] = SAYS.map(of)
    const rows = talkOf({ ...entity, components }, names)
    return {
      ...(when ? { when: writeWhen(when, names) } : { state: id }),
      ...(visual ? { looks: lookSaid(visual) } : {}),
      ...(collision ? { blocks: collision.blocking !== false } : {}),
      ...(actions ? { talk: rows.length > 0 ? rows : false } : {}),
    }
  })
}
