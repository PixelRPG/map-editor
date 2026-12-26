import { CollisionComponent } from '../../components/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * Collision — blocking. The **presence** of the built component is the
 * runtime contract: `SolidThingSystem` reads {@link CollisionComponent}
 * and, during a run, makes the placement's tile solid in the ground plane.
 *
 * `blocking: false` builds nothing — the same `null` the data-only specs
 * return — because a state overlay cannot remove a component, only replace
 * its data. "The door stops blocking" is therefore a value, not an absence
 * (`docs/concepts/state-overlays.md`).
 */
export const collisionSpec: ComponentSpec = {
  type: 'collision',
  system: 'core',
  editor: { label: N_('Nobody walks through'), icon: 'security-high-symbolic', basic: true },
  fields: [{ key: 'blocking', label: N_('Nobody walks through'), input: 'bool', basic: true, default: true }],
  build: (data) => ((data as { blocking?: unknown }).blocking === false ? null : new CollisionComponent()),
}
