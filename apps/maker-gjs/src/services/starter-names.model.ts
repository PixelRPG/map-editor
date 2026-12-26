import type { SpriteSetData } from '@pixelrpg/engine'

/** Whether both sets cut their picture the same way, so a cell of one is the same cell of the other. */
export function isCutAlike(a: SpriteSetData, b: SpriteSetData): boolean {
  const cut = ({ columns, rows, spriteWidth, spriteHeight, margin = 0, spacing = 0 }: SpriteSetData) =>
    [columns, rows, spriteWidth, spriteHeight, margin, spacing].join()
  return cut(a) === cut(b)
}

/** `own` with the pieces of `starter` and the tags of the same cells, where nobody changed them, and nothing else of it. */
export function withTagsOf(own: SpriteSetData, starter: SpriteSetData): SpriteSetData {
  const cell = ({ row, col }: { row: number; col: number }) => row * own.columns + col
  const tags = new Map(starter.sprites.map((sprite) => [cell(sprite), sprite.tags]))
  return {
    ...own,
    ...(!own.pieces && starter.pieces && { pieces: starter.pieces }),
    sprites: own.sprites.map((sprite) => {
      const known = sprite.tags ? undefined : tags.get(cell(sprite))
      return known ? { ...sprite, tags: known } : sprite
    }),
  }
}
