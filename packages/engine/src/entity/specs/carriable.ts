import { CarriableComponent } from '../../components/carriable.component.ts'
import { N_ } from '../../utils/i18n.ts'
import type { ComponentSpec } from '../component-spec.ts'

/**
 * Carriable — the hero lifts it with the action button, carries it over the head and puts
 * it down again. A thing whose button already does something else keeps doing that.
 */
export const carriableSpec: ComponentSpec = {
  type: 'carriable',
  system: 'carrying',
  editor: {
    label: N_('Can be carried'),
    icon: 'go-up-symbolic',
    basic: true,
    note: N_('Your hero lifts it with the button and puts it down somewhere else.'),
  },
  needs: [
    { type: 'collision', blocking: true },
    { type: 'trigger', on: 'action-button' },
  ],
  fields: [],
  build: () => new CarriableComponent(),
}
