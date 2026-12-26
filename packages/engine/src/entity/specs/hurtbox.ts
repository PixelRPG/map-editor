import { HurtboxComponent } from '../../components/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * Hurtbox — can be hit.
 *
 * No fields: the **presence** of the component is the whole datum, the
 * same shape `collision` uses for "blocks movement". It is what separates
 * a slime from a signpost when a sword sweeps across both.
 */
export const hurtboxSpec: ComponentSpec = {
  type: 'hurtbox',
  system: 'combat-action',
  moves: true,
  editor: {
    label: N_('Can be hit'),
    icon: 'dialog-warning-symbolic',
    basic: true,
    note: N_('Hits take hearts away.'),
  },
  // Without hearts a hit has nothing to take. Three blows of a bare fist.
  needs: [{ type: 'stats', maxHp: 3, hp: 3, attack: 0, defense: 0 }],
  fields: [],
  build: () => new HurtboxComponent(),
}
