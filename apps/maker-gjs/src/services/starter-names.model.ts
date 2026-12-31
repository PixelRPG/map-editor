import { editedPieces, type SpriteSetData } from '@pixelrpg/engine'

/** Whether both sets cut their picture the same way, so a cell of one is the same cell of the other. */
export function isCutAlike(a: SpriteSetData, b: SpriteSetData): boolean {
  const cut = ({ columns, rows, spriteWidth, spriteHeight, margin = 0, spacing = 0 }: SpriteSetData) =>
    [columns, rows, spriteWidth, spriteHeight, margin, spacing].join()
  return cut(a) === cut(b)
}

/**
 * `own` with the pieces of `starter`, the names of the same cells and their tags,
 * where nobody changed them, and nothing else of it. Nobody can change a name.
 * `own` itself where it has all of that.
 */
export function withTagsOf(own: SpriteSetData, starter: SpriteSetData): SpriteSetData {
  const cell = ({ row, col }: { row: number; col: number }) => row * own.columns + col
  const named = new Map(starter.sprites.map((sprite) => [cell(sprite), sprite]))
  const sprites = own.sprites.map((sprite) => {
    const { name = sprite.name, tags } = named.get(cell(sprite)) ?? {}
    const words = sprite.tags ?? tags
    if (name === sprite.name && words === sprite.tags) return sprite
    return { ...sprite, ...(name && { name }), ...(words && { tags: words }) }
  })
  // In the order a friend's app gives them when it hears of them.
  const pieces = own.pieces ?? (starter.pieces && editedPieces([], [], starter.pieces))
  const isSame = pieces === own.pieces && sprites.every((sprite, at) => sprite === own.sprites[at])
  return isSame ? own : { ...own, ...(pieces && { pieces }), sprites }
}
