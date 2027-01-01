import type { EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { SpriteRef } from '../types/MenuPage.ts'

/** What `item` looks like: its own picture, or the one of the thing a player picks it up as. */
export function itemPicture(item: ItemDefinition, library: readonly EntityDefinition[] = []): SpriteRef | undefined {
  if (item.icon) return item.icon
  for (const { components } of library) {
    if (!components.some((part) => part.type === 'item' && part.itemId === item.id)) continue
    const visual = components.find(({ type }) => type === 'visual')
    if (visual?.spriteSetId) return { spriteSetId: String(visual.spriteSetId), spriteId: Number(visual.spriteId ?? 0) }
  }
  return undefined
}
