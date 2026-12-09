import { InnComponent } from '../../components/inn.component.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { LocalizedText } from '../../types/data/LocalizedText.ts'
import type { ComponentSpec } from '../component-spec.ts'

interface InnData extends ComponentData {
  type: 'inn'
  price: number
  line?: LocalizedText
}

/** Inn — pay `price` gold, get all hit points back. `line` is what the keeper says first. */
export const innSpec: ComponentSpec = {
  type: 'inn',
  system: 'economy',
  editor: { label: 'Inn', icon: 'go-home-symbolic', markerColor: '#ffaa33', basic: true },
  fields: [
    { key: 'price', label: 'Price', input: 'int', required: true, basic: true, default: 5, min: 0 },
    { key: 'line', label: 'Greeting', input: 'localized-text', basic: true },
  ],
  build: (data) => new InnComponent((data as InnData).price, (data as InnData).line),
}
