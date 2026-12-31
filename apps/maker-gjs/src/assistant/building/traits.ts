import type { ComponentData, EntityDefinition } from '@pixelrpg/engine'

import type { Asked } from '../asked.ts'
import { Faults } from './faults.ts'
import { lookAsked } from './look.ts'
import { withTalk } from './talk.ts'
import { readWhen } from './when.ts'
import type { Work } from './work.ts'

/** One field that says what something is like, new or not: it makes another one of it. */
export interface Trait<T> {
  /** What help says of it. */
  readonly about: string
  make(target: T, asked: Asked, work: Work): T
}

/** In the order they are done, whatever the order in a call. */
export type Traits<T> = Readonly<Record<string, Trait<T>>>

/** `target` with every trait that was asked for; all that is refused is told together. */
export function withTraits<T>(target: T, traits: Traits<T>, asked: Asked, work: Work): T {
  const faults = new Faults()
  const done = Object.entries(traits)
    .filter(([key]) => asked.has(key))
    .reduce((now, [, trait]) => faults.try(() => trait.make(now, asked, work)) ?? now, target)
  faults.end()
  return done
}

export const aboutOf = <T>(traits: Traits<T>): Record<string, string> =>
  Object.fromEntries(Object.entries(traits).map(([key, { about }]) => [key, about]))

/** `entity` with `component` in the place of the one of its kind. */
export function withPart(entity: EntityDefinition, component: ComponentData): EntityDefinition {
  const others = entity.components.filter(({ type }) => type !== component.type)
  return { ...entity, components: [...others, component] }
}

export const looks: Trait<EntityDefinition>['make'] = (entity, asked, work) => {
  const look = lookAsked(asked.neededText('looks'), asked.nameOf('looks'), work)
  const old = entity.components.find(({ type }) => type === 'visual')
  if (!old) return { ...entity, components: [look, ...entity.components] }
  const { animationId: _walk, ...rest } = old
  return { ...entity, components: entity.components.map((one) => (one === old ? { ...rest, ...look } : one)) }
}

export const talk: Trait<EntityDefinition>['make'] = (entity, asked, { names }) =>
  withTalk(entity, asked.value('talk'), asked.nameOf('talk'), names)

export const onlyWhile: Trait<EntityDefinition> = {
  about: 'there only while this is so, see "when"; "always" takes that away',
  make(entity, asked, { names }) {
    const value = asked.value('only_while')
    const others = entity.components.filter(({ type }) => type !== 'presence')
    if (value === 'always') return { ...entity, components: others }
    const when = readWhen(value, asked.nameOf('only_while'), names)
    return { ...entity, components: [...others, { type: 'presence', when }] }
  },
}

export const blocks: Trait<EntityDefinition> = {
  about: 'true or false: nobody walks through',
  make: (entity, asked) =>
    withPart(entity, { type: 'collision', ...(asked.flag('blocks') ? {} : { blocking: false }) }),
}
