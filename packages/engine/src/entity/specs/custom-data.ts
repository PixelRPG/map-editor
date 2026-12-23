import { CustomDataComponent } from '../../components/index.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/** Custom data — a free-form project-specific bag (escape hatch). */
interface CustomData extends ComponentData {
  type: 'custom-data'
  data?: Record<string, unknown>
}

export const customDataSpec: ComponentSpec = {
  type: 'custom-data',
  system: 'core',
  editor: { label: N_('Custom data'), icon: 'view-list-symbolic' },
  fields: [{ key: 'data', label: N_('Data (JSON)'), input: 'json' }],
  build: (data) => {
    const d = data as CustomData
    return new CustomDataComponent({ ...(d.data ?? {}) })
  },
}
