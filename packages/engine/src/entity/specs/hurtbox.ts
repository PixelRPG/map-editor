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
  editor: {
    label: N_('Can be hit'),
    icon: 'dialog-warning-symbolic',
    basic: true,
    note: N_('Hits take hearts away.'),
  },
  fields: [],
  build: () => new HurtboxComponent(),
}
