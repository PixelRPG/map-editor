import type { ComponentData, EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { sameJsonValue } from '../utils/json-edit.ts'

/** The override block of an {@link ObjectPlacement}, named for readability. */
export type PlacementOverrides = NonNullable<ObjectPlacement['overrides']>

/**
 * The inverse of `mergePlacementComponents`: given the base definition
 * a placement resolves to and the definition as the user just edited
 * it, return the per-instance overrides that reproduce the edit — or
 * `undefined` when the edit left nothing to override.
 *
 * Only DIFFERENCES ride along, so a placement whose component the user
 * edited and then set back to the library's value stops carrying an
 * override at all. That keeps a map file from filling with copies of
 * the library.
 *
 * **A component on the base cannot be removed per placement.** The
 * override model replaces wholesale per `type` and has no tombstone, so
 * a type missing from `edited` is NOT a deletion — it simply isn't
 * overridden and the base's component shows through. Hosts therefore
 * offer "remove" only for the types the placement itself added
 * (`EntityComponentsEditor.setNonRemovableTypes`).
 */
export function placementOverridesFrom(
  base: Pick<EntityDefinition, 'name' | 'names' | 'components'>,
  edited: Pick<EntityDefinition, 'name' | 'names' | 'components'>,
): PlacementOverrides | undefined {
  const components: ComponentData[] = []
  for (const component of edited.components) {
    const baseComponent = base.components.find((candidate) => candidate.type === component.type)
    if (baseComponent && sameJsonValue(baseComponent, component)) continue
    components.push({ ...component })
  }
  const overrides: PlacementOverrides = {}
  const isRenamed = edited.name !== base.name
  const hasOwnWords = !sameJsonValue(edited.names ?? {}, base.names ?? {})
  if (isRenamed || hasOwnWords) {
    overrides.name = edited.name
    // The words of the library in other languages are not those of a name of its own.
    if (edited.names && hasOwnWords) overrides.names = edited.names
  }
  if (components.length) overrides.components = components
  return overrides.name === undefined && !overrides.components ? undefined : overrides
}
