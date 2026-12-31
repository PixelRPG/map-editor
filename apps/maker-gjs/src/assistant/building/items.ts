import { ITEM_SLOTS, type ItemDefinition, MODIFIER_LIMIT, newItemId, type SlotId } from '@pixelrpg/engine'

import type { Asked } from '../asked.ts'
import { refuse } from './faults.ts'
import { pictureAsked } from './look.ts'
import { stepsFrom } from './talk.ts'
import { aboutOf, type Trait, type Traits, withTraits } from './traits.ts'
import { A_NEW_NAME, type ChangeKind } from './work.ts'

const MOST_GOLD = 999_999

const adds = (key: 'attack' | 'defense', field: string, about: string): Trait<ItemDefinition> => ({
  about,
  make(item, asked) {
    if (item.kind !== 'gear') asked.refuse(field, 'is for what is worn or held: say where with "worn"')
    const modifiers = { ...item.modifiers, [key]: asked.numberFrom(field, -MODIFIER_LIMIT, MODIFIER_LIMIT) }
    return { ...item, modifiers }
  },
})

export const ITEM: Traits<ItemDefinition> = {
  looks: {
    about: 'one picture, "garden#188" or "garden:Sign"',
    make: (item, asked, work) => ({
      ...item,
      icon: pictureAsked(asked.neededText('looks'), asked.nameOf('looks'), work),
    }),
  },
  key: {
    about: 'true: it opens something, and is never sold or used up',
    make(item, asked) {
      if (asked.has('worn')) asked.refuse('key', 'does not go with "worn"')
      return asked.flag('key') ? { ...bare(item), kind: 'key' } : { ...item, kind: 'thing' }
    },
  },
  worn: {
    about: `where it is held or worn: ${ITEM_SLOTS.join(', ')}; false for nowhere`,
    make: (item, asked) =>
      asked.value('worn') === false
        ? { ...bare(item), kind: 'thing' }
        : { ...item, kind: 'gear', slot: asked.oneOf<SlotId>('worn', ITEM_SLOTS) },
  },
  strength: adds('attack', 'strength', 'what it adds to a hit, for one that is held'),
  protects: adds('defense', 'protects', 'what it takes from a hit, for one that is worn'),
  price: {
    about: 'what a shop asks for it, in gold; false: it is not for sale',
    make(item, asked) {
      const { price: _old, ...rest } = item
      return asked.value('price') === false ? rest : { ...rest, price: asked.numberFrom('price', 0, MOST_GOLD) }
    },
  },
  use: {
    about: 'what happens when one uses it from the bag: rows, see "talk"; false for nothing',
    make(item, asked, { names }) {
      const { use: old, ...rest } = item
      if (asked.value('use') === false) return rest
      const actions = stepsFrom(old?.actions ?? [], asked.value('use'), asked.nameOf('use'), { names })
      return { ...rest, use: { consumed: old?.consumed ?? item.kind === 'thing', actions } }
    },
  },
  used_up: {
    about: 'whether it is gone then; true without it',
    make(item, asked) {
      if (!item.use) return asked.refuse('used_up', 'needs a "use"')
      return { ...item, use: { ...item.use, consumed: asked.flag('used_up') } }
    },
  },
}

/** Without what only gear has. */
function bare({ slot: _slot, modifiers: _modifiers, swing: _swing, look: _look, ...item }: ItemDefinition) {
  return item
}

/** Something new for the bag. A "thing" with "gives" lies on a map, and a "talk" can give it. */
export const item: ChangeKind = {
  itself: A_NEW_NAME,
  fields: aboutOf(ITEM),
  example: { item: 'Honey cake', looks: 'garden#237', price: 5, use: { say: 'How sweet!', heal: 2 } },
  begin(asked: Asked, work) {
    const { names } = work
    const { draft } = names
    const { data } = draft
    const text = draft.words(asked.value('item'), asked.nameOf('item'))
    const known = (typeof text === 'string' ? [text] : Object.values(text)).find((one) => names.isCalled('item', one))
    if (known !== undefined) {
      refuse(asked.nameOf('item'), `there is an item "${known}" already. {"change": "${known}", …} changes it`)
    }
    const id = newItemId(data.items ?? [], names.firstWords(text), draft.mark)
    data.items = [...(data.items ?? []), { id, name: text, kind: 'thing' }]
    return () => {
      data.items = data.items?.map((one) => (one.id === id ? withTraits(one, ITEM, asked, work) : one))
    }
  },
}
