import { CarriableComponent, THROW_HITS, type ThrowHit } from '../../components/carriable.component.ts'
import { N_ } from '../../utils/i18n.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'

interface CarriableData extends ComponentData {
  readonly breaks?: boolean
  readonly dropItemId?: string
  readonly hit?: ThrowHit
}

/**
 * Carriable — the hero lifts it with the action button, carries it over the head, and throws
 * it or puts it down. A thing whose button already does something else keeps doing that.
 * One that breaks can have an item in it. What it does to an enemy it is thrown at goes by itself, too.
 */
export const carriableSpec: ComponentSpec = {
  type: 'carriable',
  system: 'carrying',
  editor: {
    label: N_('Can be carried'),
    icon: 'go-up-symbolic',
    basic: true,
    note: N_('Your hero lifts it with the button, and throws it with the next press.'),
  },
  needs: [
    { type: 'collision', blocking: true },
    { type: 'trigger', on: 'action-button' },
  ],
  fields: [
    { key: 'breaks', label: N_('Breaks when it is thrown'), input: 'bool', basic: true, default: false },
    {
      key: 'dropItemId',
      label: N_('Something is in it'),
      input: 'item',
      basic: true,
      labelIf: { key: 'breaks', is: [true], label: N_('What is in it'), elseHidden: true },
    },
    {
      key: 'hit',
      label: N_('If it hits an enemy'),
      input: 'select',
      default: 'heart',
      // What a newer version knows besides these does here what the usual one does.
      keepsUnknown: true,
      options: [
        { value: 'heart', label: N_('The enemy loses a heart') },
        { value: 'stars', label: N_('The enemy only sees stars') },
        { value: 'nothing', label: N_('Nothing happens') },
      ],
    },
  ],
  build: (data) => {
    const { breaks, dropItemId, hit } = data as CarriableData
    return new CarriableComponent(
      breaks === true,
      breaks === true && dropItemId ? dropItemId : null,
      THROW_HITS.find((known) => known === hit),
    )
  },
}
