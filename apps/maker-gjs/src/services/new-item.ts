import { gearSlot, type ItemDefinition, newItemId, newText, type SpriteRef, type TextLanguages } from '@pixelrpg/engine'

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
}

/** An item called `name` to put beside `items`. */
export function newItem(
  items: readonly ItemDefinition[],
  name: string,
  { languages, mark, picture, strength }: NewItemOptions,
): ItemDefinition {
  return {
    id: newItemId(items, name, mark),
    name: newText(name, languages),
    ...(strength === undefined ? { kind: 'thing' } : { kind: 'gear', slot: 'hand', modifiers: { attack: strength } }),
    ...(picture ? { icon: { spriteSetId: picture.spriteSetId, spriteId: picture.spriteId } } : {}),
  }
}
