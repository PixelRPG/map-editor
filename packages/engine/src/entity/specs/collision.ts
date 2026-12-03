import { CollisionComponent } from '../../components/index.ts'
import type { ComponentSpec } from '../component-spec.ts'

/**
 * Collision — blocking. The shipped model had a `blocking?: boolean`
 * field; in the component model the **presence** of this component is the
 * blocking flag (no data).
 *
 * `SolidThingSystem` reads {@link CollisionComponent}: during a run the
 * placement's tile is solid in the ground plane and the hero cannot walk
 * through it; in the editor nothing blocks.
 */
export const collisionSpec: ComponentSpec = {
  type: 'collision',
  system: 'core',
  editor: { label: 'Blocks movement', icon: 'security-high-symbolic', basic: true },
  fields: [],
  build: () => new CollisionComponent(),
}
