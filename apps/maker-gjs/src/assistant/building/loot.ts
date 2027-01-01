import {
  BUILT_IN_COMPONENT_SPECS,
  type ComponentData,
  type EntityDefinition,
  type GameProjectData,
  getComponentData,
  resolveText,
} from '@pixelrpg/engine'

import { isRecord, refuse, shown } from './faults.ts'
import { type Trait, withPart } from './traits.ts'

/** What is left of an enemy that is beaten. */
const leaves: Trait<EntityDefinition> = {
  about:
    'of an enemy: the item that lies there when it is beaten, "Date", or {"Date": 0.5} for every second time; false for nothing',
  make(entity, asked, { names }) {
    const at = asked.nameOf('leaves')
    const { dropItemId: _old, dropChance: _share, ...foe } = foeOf(entity, at)
    const value = asked.value('leaves')
    if (value === false) return withPart(entity, foe)
    const [[name, dropChance], ...more] = sharesOf(value, at)
    if (more.length > 0) refuse(at, 'one enemy leaves one item. For more, "defeated" with "give"')
    return withPart(entity, { ...foe, dropItemId: names.get('item', name, at), dropChance })
  },
}

const comesBack: Trait<EntityDefinition> = {
  about: 'of an enemy: true, and it is there again a while after it was beaten, once nobody looks',
  make(entity, asked) {
    return withPart(entity, { ...foeOf(entity, asked.nameOf('comes_back')), respawn: asked.flag('comes_back') })
  },
}

export const LOOT_TRAITS = { leaves, comes_back: comesBack }

function foeOf(entity: EntityDefinition, at: string): ComponentData {
  return getComponentData(entity, 'hostile') ?? refuse(at, 'is for an enemy: say "enemy" as well')
}

/** An item, or items with how often each: 1 is every time. */
function sharesOf(value: unknown, at: string): (readonly [name: unknown, share: number])[] {
  if (!isRecord(value)) return [[value, 1]]
  const shares = Object.entries(value).map(([name, share]) =>
    typeof share === 'number' && share > 0 && share <= 1
      ? ([name, share] as const)
      : refuse(
          `${at}.${name}`,
          `expected how often, 0.5 for every second time and 1 for each, not ${shown(share)}. Several at once: "defeated" with "give"`,
        ),
  )
  return shares.length > 0 ? shares : refuse(at, 'expected the name of an item, not {}')
}

/** `leaves Date`, `comes back`, for an enemy that does. */
export function lootWords(entity: EntityDefinition, { items }: GameProjectData): string[] {
  const foe = getComponentData(entity, 'hostile')
  if (!foe) return []
  const { dropItemId: id, dropChance: share = USUAL_SHARE, respawn } = foe
  const name = resolveText(items?.find((one) => one.id === id)?.name, 'en', 'en') || id
  const often = share === 1 ? '' : ` now and then (${share})`
  return [...(id ? [`leaves ${name}${often}`] : []), ...(respawn === true ? ['comes back'] : [])]
}

/** What the game does where a file says nothing. */
const USUAL_SHARE = BUILT_IN_COMPONENT_SPECS.hostile.fields.find(({ key }) => key === 'dropChance')?.default
