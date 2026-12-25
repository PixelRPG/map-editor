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

export const teleportSpec: ComponentSpec = {
  type: 'teleport',
  system: 'core',
  editor: { label: N_('Where it leads'), icon: 'send-to-symbolic', markerColor: '#66ccff', basic: true },
  fields: [
    { key: 'targetMapId', label: N_('Target map'), input: 'map-ref', required: true, basic: true },
    { key: 'targetTileX', label: N_('Target X'), input: 'int', required: true, basic: true, min: 0 },
    { key: 'targetTileY', label: N_('Target Y'), input: 'int', required: true, basic: true, min: 0 },
    { key: 'facing', label: N_('Arrive facing'), input: 'facing' },
    { key: 'label', label: N_('Atlas label'), input: 'text' },
  ],
  build: (data) => {
    const d = data as TeleportData
    return new TeleportComponent(d.targetMapId, d.targetTileX, d.targetTileY, d.facing)
  },
}
