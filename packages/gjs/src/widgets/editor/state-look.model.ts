// What a thing looks like while one of its states is on: as usual, or with a
// picture of the state's own. GTK- and gettext-free so it can be specced.

import type { ComponentData, EntityState } from '@pixelrpg/engine'

/** The parts of a thing its looks are made of. */
export interface LookParts {
  readonly components: readonly ComponentData[]
}

/** The look `parts` bring along themselves, of a thing or of one of its states. */
export const lookOf = ({ components }: LookParts): ComponentData | null =>
  components.find(({ type }) => type === 'visual') ?? null

/**
 * `states` with `look` as the picture of the state `id`; `null` for as usual.
 * A state that has none of its own gets no empty one, and all others stay the same.
 */
export function withStateLook(states: readonly EntityState[], id: string, look: ComponentData | null): EntityState[] {
  return states.map((state) => {
    const own = lookOf(state)
    if (state.id !== id || own === look) return state
    const { components } = state
    if (!look) return { ...state, components: components.filter((one) => one !== own) }
    return { ...state, components: own ? components.map((one) => (one === own ? look : one)) : [look, ...components] }
  })
}
