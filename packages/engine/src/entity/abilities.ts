import type { ComponentData } from '../types/data/EntityDefinition.ts'
import type { ComponentSpec, ComponentSpecRegistry } from './component-spec.ts'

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
  return { ...data, ...startsAs?.(beside) }
}

/** From how many tiles away a thing with `components` notices the hero; 0 for not at all. */
export function sightOf(components: readonly ComponentData[], registry: ComponentSpecRegistry): number {
  return Math.max(0, ...components.map((data) => registry[data.type]?.sight?.(data) ?? 0))
}

/** What the components of a thing need to work and it does not have. */
export function missingNeeds(components: readonly ComponentData[], registry: ComponentSpecRegistry): ComponentData[] {
  const has = new Set(components.map(({ type }) => type))
  return needsOf([...has], registry).filter(({ type }) => !has.has(type))
}

/** `components` with one more, and with what that one needs. */
export function withAbility(
  components: readonly ComponentData[],
  spec: ComponentSpec,
  registry: ComponentSpecRegistry,
): ComponentData[] {
  const given = [...components, defaultComponentData(spec, components)]
  return [...given, ...needsOf([spec.type], registry).filter(({ type }) => !given.some((c) => c.type === type))]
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
  let left = components.filter((component) => component !== gone)
  for (const need of gone ? needsOf([gone.type], registry) : []) {
    const at = components.findIndex(({ type }) => type === need.type)
    if (at < 0 || kept.includes(need.type) || !isSame(components[at], need)) continue
    // Without a setting it looks the same whoever gave it. What was there first was not brought.
    if (Object.keys(need).length === 1 && at < index) continue
    const others = left.filter((component) => component !== components[at])
    const stillNeeded = needsOf(
      others.map(({ type }) => type),
      registry,
    )
    if (!stillNeeded.some(({ type }) => type === need.type)) left = others
  }
  return left
}

/** All that `types` need, and what that needs in turn; the nearest first, each type once. */
function needsOf(types: readonly string[], registry: ComponentSpecRegistry): ComponentData[] {
  const found = new Map<string, ComponentData>()
  const visit = (type: string): void => {
    for (const need of registry[type]?.needs ?? []) {
      // A game system that is switched off has nothing to give.
      if (found.has(need.type) || !registry[need.type]) continue
      found.set(need.type, { ...need })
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
