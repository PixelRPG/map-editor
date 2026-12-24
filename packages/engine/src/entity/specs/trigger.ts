import { TriggerComponent, type TriggerMode } from '../../components/index.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/** Trigger — how the entity activates (mirrors the shipped `TriggerSpec`). */
interface TriggerData extends ComponentData {
  type: 'trigger'
  on: TriggerMode
  once?: boolean
  scriptId?: string
}

export const triggerSpec: ComponentSpec = {
  type: 'trigger',
  system: 'core',
  editor: { label: N_('Trigger'), icon: 'media-playback-start-symbolic', markerColor: '#66ffcc', basic: true },
  fields: [
    {
      key: 'on',
      label: N_('When…'),
      keepsUnknown: true,
      input: 'select',
      required: true,
      basic: true,
      default: 'action-button',
      options: [
        { value: 'walk-onto', label: N_('Walk onto') },
        { value: 'walk-off', label: N_('Walk off') },
        { value: 'action-button', label: N_('Action button') },
        { value: 'auto', label: N_('On entering the map') },
        { value: 'defeated', label: N_('It is defeated'), needs: 'hostile' },
        { value: 'none', label: N_('None (passive)') },
      ],
    },
    {
      key: 'once',
      label: N_('Fire once per visit'),
      input: 'bool',
      labelIf: { key: 'on', is: 'defeated', label: N_('Only the first time') },
    },
    { key: 'scriptId', label: N_('Script'), input: 'text' },
  ],
  build: (data) => {
    const d = data as TriggerData
    return new TriggerComponent(d.on, d.once ?? false, d.scriptId)
  },
}
