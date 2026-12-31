import { type ComponentData, type EntityDefinition, sameJsonValue } from '@pixelrpg/engine'

/** What a thing looks like in one of its states since an edit. */
export interface ChangedLook {
  readonly state: string
  /** What the state has of its own; `null` where the thing looks as usual. */
  readonly look: ComponentData | null
}

/** The look of the state `id`; `undefined` where there is no such state. */
function lookIn(thing: EntityDefinition | null, id: string): ComponentData | null | undefined {
  const state = thing?.states?.find((one) => one.id === id)
  return state && (state.components.find(({ type }) => type === 'visual') ?? null)
}

/** The state that got another picture, or gave its own back, between two versions of a thing. */
export function changedStateLook(before: EntityDefinition, after: EntityDefinition): ChangedLook | null {
  for (const { id } of after.states ?? []) {
    const [was, look] = [lookIn(before, id), lookIn(after, id)]
    if (was !== undefined && look !== undefined && !sameJsonValue(was, look)) return { state: id, look }
  }
  return null
}

/** Whether nobody has chosen something else there since. */
export function isStillLook(now: EntityDefinition | null, { state, look }: ChangedLook): boolean {
  const there = lookIn(now, state)
  return there !== undefined && sameJsonValue(there, look)
}
