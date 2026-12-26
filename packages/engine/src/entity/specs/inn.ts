import { InnComponent } from '../../components/inn.component.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { LocalizedText } from '../../types/data/LocalizedText.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

interface InnData extends ComponentData {
  type: 'inn'
  price: number
  line?: LocalizedText
}

/** Inn — pay `price` gold, get all hit points back. `line` is what the keeper says first. */
export const innSpec: ComponentSpec = {
  type: 'inn',
  system: 'economy',
  editor: { label: N_('Inn'), icon: 'go-home-symbolic', markerColor: '#ffaa33', basic: true },
  needs: [{ type: 'trigger', on: 'action-button' }],
  fields: [
    { key: 'price', label: N_('Price'), input: 'int', unit: 'count', required: true, basic: true, default: 5, min: 0 },
    { key: 'line', label: N_('Greeting'), input: 'localized-text', basic: true },
  ],
  build: (data) => new InnComponent((data as InnData).price, (data as InnData).line),
}
