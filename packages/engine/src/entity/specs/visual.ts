import { SpriteRefComponent } from '../../components/index.ts'
import { depthModeOf } from '../../services/depth-sort.ts'
import type { ComponentData } from '../../types/data/index.ts'
import type { ComponentSpec } from '../component-spec.ts'
import { N_ } from '../../utils/i18n.ts'

/**
 * Visual — the entity's look. v1 carries a flat sprite reference
 * (spriteSetId + spriteId + optional animationId), matching the shipped
 * `SpriteRef`. PR-3 generalises this to a `Visual = sprite | appearance`
 * union once the appearance-graphic builder lands; until then it builds a
 * `SpriteRefComponent` and the spawn pipeline attaches the graphic.
 */
interface VisualData extends ComponentData {
  type: 'visual'
  spriteSetId: string
  spriteId: number
  animationId?: string
  depth?: 'sorted' | 'behind' | 'in-front'
}

export const visualSpec: ComponentSpec = {
  type: 'visual',
  system: 'core',
  editor: { label: N_('Appearance'), icon: 'image-x-generic-symbolic', basic: true },
  fields: [
    { key: 'spriteSetId', label: N_('Appearance'), input: 'appearance-ref', required: true, basic: true },
    { key: 'spriteId', label: N_('Picture number'), input: 'int', unit: 'count', basic: true, default: 0, min: 0 },
    { key: 'animationId', label: N_('Animation'), input: 'animation-ref' },
    {
      key: 'depth',
      label: N_('Where it is drawn'),
      input: 'select',
      basic: true,
      default: 'sorted',
      options: [
        { value: 'sorted', label: N_('Whoever stands further down is in front'), icon: 'depth-sorted-symbolic' },
        { value: 'behind', label: N_('Behind'), icon: 'depth-behind-symbolic' },
        { value: 'in-front', label: N_('In front'), icon: 'depth-in-front-symbolic' },
      ],
    },
  ],
  build: (data) => {
    const d = data as VisualData
    return new SpriteRefComponent(d.spriteSetId, d.spriteId ?? 0, d.animationId, depthModeOf(d.depth))
  },
}
