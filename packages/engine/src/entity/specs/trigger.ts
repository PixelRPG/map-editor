import { NEAR_TILES, TriggerComponent, type TriggerMode } from '../../components/index.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/** Trigger — how the entity activates (mirrors the shipped `TriggerSpec`). */
interface TriggerData extends ComponentData {
  type: 'trigger'
  on: TriggerMode
  once?: boolean
  tiles?: number
  scriptId?: string
}

/** A scene on entering a map is told once unless the author wants it otherwise; one from before has no mark and is told on every visit. */
export const triggerSpec: ComponentSpec = {
  type: 'trigger',
  system: 'core',
  editor: { label: N_('When it happens'), icon: 'media-playback-start-symbolic', markerColor: '#66ffcc', basic: true },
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
        { value: 'walk-onto', label: N_('Your hero walks onto it') },
        { value: 'walk-off', label: N_('Your hero walks away from it') },
        { value: 'action-button', label: N_('Your hero stands at it and presses the button') },
        { value: 'near', label: N_('Your hero comes near') },
        { value: 'auto', label: N_('On entering the map'), sets: { once: true } },
        { value: 'defeated', label: N_('It is defeated'), needs: 'hostile' },
        { value: 'none', label: N_('Never') },
      ],
    },
    {
      key: 'once',
      label: N_('Only once per visit'),
      input: 'bool',
      basic: true,
      labelIf: { key: 'on', is: ['auto', 'defeated'], label: N_('Only the first time'), elseHidden: true },
    },
    {
      key: 'tiles',
      label: N_('Distance for “Your hero comes near”'),
      input: 'int',
      unit: 'tiles',
      basic: true,
      default: NEAR_TILES,
      min: 1,
      max: 4,
      labelIf: { key: 'on', is: ['near'], label: N_('From how many tiles away'), elseHidden: true },
    },
    { key: 'scriptId', label: N_('Script'), input: 'text' },
  ],
  // The list of an enemy waits for its defeat, as that of the template does.
  startsAs: (beside) => (beside.some(({ type }) => type === 'hostile') ? { on: 'defeated' } : {}),
  build: (data) => {
    const d = data as TriggerData
    return new TriggerComponent(d.on, d.once ?? false, d.scriptId, d.tiles)
  },
}
