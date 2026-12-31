import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { ComponentSpec, ComponentSpecRegistry } from './component-spec.ts'
import { enemyLevelOf, withEnemyLevel } from './enemy-level.ts'
import { chasesHero } from './round.ts'

/**
 * What an ability starts as, and what it brings along.
 *
 * Some components do nothing by themselves: an enemy that cannot be hit is
 * never beaten, and a hit takes nothing from somebody without hearts. Each spec
 * names what it `needs`, and everybody who gives or takes an ability asks here:
 * the page of a thing, the template of a new enemy and the Checkup.
 */

/** What a freshly given component carries: every field with a default, and what its spec `startsAs`. */
export function defaultComponentData(
  { type, fields, startsAs }: Pick<ComponentSpec, 'type' | 'fields' | 'startsAs'>,
  beside: readonly ComponentData[] = [],
): ComponentData {
  const data: ComponentData = { type }
  // Left out and not `undefined`: absent is how everything else spells "never set".
  for (const field of fields) if (field.default !== undefined) data[field.key] = field.default
  // Nor one that means nothing beside what was chosen, like how near is near for what is walked onto.
  for (const { key, labelIf } of fields) {
    if (labelIf?.elseHidden && !labelIf.is.includes(String(data[labelIf.key]))) delete data[key]
  }
  return { ...data, ...startsAs?.(beside) }
}

/** From how many tiles away a thing with `components` notices the hero; 0 for not at all. */
export function sightOf(components: readonly ComponentData[], registry: ComponentSpecRegistry): number {
  return Math.max(0, ...components.map((data) => registry[data.type]?.sight?.(data) ?? 0))
}

/** What the components of a thing need to work and it does not have; with `whose` only what those types need. */
export function missingNeeds(
  components: readonly ComponentData[],
  registry: ComponentSpecRegistry,
  whose: readonly string[] = components.map(({ type }) => type),
): ComponentData[] {
  const has = new Set(components.map(({ type }) => type))
  const asking = whose.filter((type) => has.has(type))
  return needsOf(asking, registry, components).filter(({ type }) => !has.has(type))
}

/**
 * The trigger for a thing that has words or actions and nothing that ever sets
 * them off, or `null` when all is well. A trigger in one of its states is
 * enough, and one that says "Never" was chosen. One that waits for the defeat of
 * somebody who is no enemy any more never comes, so it counts as none.
 */
export function missingTrigger(
  { components, states = [] }: Pick<EntityDefinition, 'components' | 'states'>,
  registry: ComponentSpecRegistry,
): ComponentData | null {
  const all = [components, ...states.map((state) => state.components)].flat()
  const waiting = all.filter((component) => hasContent(component, all)).map(({ type }) => type)
  const isFoe = all.some(({ type }) => type === 'hostile')
  const coming = all.filter(({ type, on }) => type !== 'trigger' || on !== 'defeated' || isFoe)
  return missingNeeds(coming, registry, waiting).find(({ type }) => type === 'trigger') ?? null
}

/** `components` with what {@link missingTrigger} or {@link missingNeeds} found, in the place of what is there of that type. */
export function withMissing(components: readonly ComponentData[], missing: readonly ComponentData[]): ComponentData[] {
  const newOf = ({ type }: ComponentData) => missing.find((one) => one.type === type)
  const added = missing.filter(({ type }) => !components.some((one) => one.type === type))
  return [...components.map((one) => newOf(one) ?? one), ...added]
}

/** Whether there is anything to set off in `component`. */
function hasContent(component: ComponentData, beside: readonly ComponentData[]): boolean {
  const { type, lines, actions, stock } = component
  // Who chases the hero does not talk.
  if (type === 'dialogue') return !chasesHero(beside) && Array.isArray(lines) && lines.some(hasWords)
  if (type === 'actions') return Array.isArray(actions) && actions.length > 0
  if (type === 'shop') return Array.isArray(stock) && stock.length > 0
  return true
}

const hasWords = (text: unknown): boolean =>
  typeof text === 'string' ? text.trim() !== '' : Object.values(text ?? {}).some(hasWords)

/** `components` with one more, and with what that one needs. */
export function withAbility(
  components: readonly ComponentData[],
  spec: ComponentSpec,
  registry: ComponentSpecRegistry,
): ComponentData[] {
  const given = [...components, defaultComponentData(spec, components)]
  return [...given, ...needsOf([spec.type], registry, given).filter(({ type }) => !given.some((c) => c.type === type))]
}

/**
 * `components` without the one at `index`, and without what it brought along:
 * what nothing else needs and nobody has changed. `kept` stays in any case.
 */
export function withoutAbility(
  components: readonly ComponentData[],
  index: number,
  registry: ComponentSpecRegistry,
  kept: readonly string[] = [],
): ComponentData[] {
  const gone = components[index]
  // An enemy got the hearts of its level, and they are its own only while it is on one.
  const level = gone?.type === 'hostile' ? enemyLevelOf(components) : null
  const asBrought = (need: ComponentData) => (level ? withEnemyLevel([need], level) : []).concat(need)
  let left = components.filter((component) => component !== gone)
  for (const need of gone ? needsOf([gone.type], registry, components) : []) {
    const at = components.findIndex(({ type }) => type === need.type)
    if (at < 0 || kept.includes(need.type) || !asBrought(need).some((one) => isSame(components[at], one))) continue
    // Without a setting it looks the same whoever gave it. What was there first was not brought.
    if (Object.keys(need).length === 1 && at < index) continue
    const others = left.filter((component) => component !== components[at])
    const stillNeeded = needsOf(
      others.map(({ type }) => type),
      registry,
      others,
    )
    if (!stillNeeded.some(({ type }) => type === need.type)) left = others
  }
  return left
}

/** All that `types` need in a thing with the components `beside`, and what that needs in turn; the nearest first, each type once. */
function needsOf(
  types: readonly string[],
  registry: ComponentSpecRegistry,
  beside: readonly ComponentData[],
): ComponentData[] {
  const found = new Map<string, ComponentData>()
  const visit = (type: string): void => {
    for (const need of registry[type]?.needs ?? []) {
      // A game system that is switched off has nothing to give.
      if (found.has(need.type) || !registry[need.type]) continue
      found.set(need.type, { ...need, ...registry[need.type].startsAs?.(beside) })
      visit(need.type)
    }
  }
  types.forEach(visit)
  return [...found.values()]
}

function isSame(a: ComponentData, b: ComponentData): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]))
}
