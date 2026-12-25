import { SpawnPointComponent } from '../../components/index.ts'
import type { ComponentData, Facing } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/** Spawn point — entity spawn marker (`'player'` or a project-specific id). */
interface SpawnPointData extends ComponentData {
  type: 'spawn-point'
  spawnId?: string
  facing?: Facing
}

export const spawnPointSpec: ComponentSpec = {
  type: 'spawn-point',
  system: 'core',
  editor: { label: N_('Start'), icon: 'mark-location-symbolic', markerColor: '#e01b24', basic: true },
  fields: [
    { key: 'spawnId', label: N_('Who starts here'), input: 'text', required: true, basic: true, default: 'player' },
    { key: 'facing', label: N_('Facing'), input: 'facing' },
  ],
  build: (data) => {
    const d = data as SpawnPointData
    return new SpawnPointComponent(d.spawnId ?? 'player', d.facing)
  },
}
