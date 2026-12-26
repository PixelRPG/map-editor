import { TeleportComponent } from '../../components/index.ts'
import type { ComponentData, Facing } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/** Teleport — scene-switch destination (mirrors `TeleportProperties`). */
interface TeleportData extends ComponentData {
  type: 'teleport'
  targetMapId: string
  targetTileX: number
  targetTileY: number
  facing?: Facing
  label?: string
}

/** A map that was given room on the left or above has tiles below 0. */
const LOWEST_TILE = -100000

export const teleportSpec: ComponentSpec = {
  type: 'teleport',
  system: 'core',
  editor: { label: N_('Where it leads'), icon: 'send-to-symbolic', markerColor: '#66ccff', basic: true },
  needs: [{ type: 'trigger', on: 'walk-onto' }],
  fields: [
    { key: 'targetMapId', label: N_('Goes to'), input: 'map-ref', required: true, basic: true },
    {
      key: 'targetTileX',
      label: N_('Tiles from the left'),
      input: 'int',
      unit: 'tiles',
      required: true,
      basic: true,
      default: 0,
      min: LOWEST_TILE,
    },
    {
      key: 'targetTileY',
      label: N_('Tiles from the top'),
      input: 'int',
      unit: 'tiles',
      required: true,
      basic: true,
      default: 0,
      min: LOWEST_TILE,
    },
    { key: 'facing', label: N_('Arrive facing'), input: 'facing' },
    { key: 'label', label: N_('Atlas label'), input: 'text' },
  ],
  build: (data) => {
    const d = data as TeleportData
    return new TeleportComponent(d.targetMapId, d.targetTileX, d.targetTileY, d.facing)
  },
}
