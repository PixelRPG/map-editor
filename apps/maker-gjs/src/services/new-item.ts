import {
  gearSlot,
  type ItemDefinition,
  newItemId,
  newText,
  type SlotId,
  type SpriteRef,
  type TextLanguages,
} from '@pixelrpg/engine'

/** What a new weapon adds to every hit. */
export const NEW_WEAPON_STRENGTH = 1

/** Whether `item` is something for the hand, and so what a weapon can give. */
export function isWeapon(item: ItemDefinition): boolean {
  return gearSlot(item) === 'hand'
}

interface NewItemOptions {
  readonly languages: TextLanguages
  /** Keeps the ids of two people apart. */
  readonly mark: string | undefined
  readonly picture?: SpriteRef | null
  /** What it adds to every hit; with one it is a weapon. */
  readonly strength?: number
  /** Gear for this place on somebody. */
  readonly slot?: SlotId
}

/** An item called `name` to put beside `items`. */
export function newItem(
  items: readonly ItemDefinition[],
  name: string,
  { languages, mark, picture, strength, slot }: NewItemOptions,
): ItemDefinition {
  return {
    id: newItemId(items, name, mark),
    name: newText(name, languages),
    ...kindOf(strength, slot),
    ...(picture ? { icon: { spriteSetId: picture.spriteSetId, spriteId: picture.spriteId } } : {}),
  }
}

function kindOf(
  strength: number | undefined,
  slot: SlotId | undefined,
): Pick<ItemDefinition, 'kind' | 'slot' | 'modifiers'> {
  if (strength !== undefined) return { kind: 'gear', slot: 'hand', modifiers: { attack: strength } }
  return slot ? { kind: 'gear', slot } : { kind: 'thing' }
}
