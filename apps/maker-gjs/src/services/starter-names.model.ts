import type { Picture } from '@pixelrpg/drawing'
import { editedPieces, type SpriteSetData } from '@pixelrpg/engine'

/** Whether both sets cut their picture the same way, so a cell of one is the same cell of the other. */
export function isCutAlike(a: SpriteSetData, b: SpriteSetData): boolean {
  const cut = ({ columns, rows, spriteWidth, spriteHeight, margin = 0, spacing = 0 }: SpriteSetData) =>
    [columns, rows, spriteWidth, spriteHeight, margin, spacing].join()
  return cut(a) === cut(b)
}

/** What became of the pictures of the starter in a game's own copy, cell by cell (`column,row`). */
export interface StarterCells {
  /** Those that look exactly as they came. */
  readonly same: ReadonlySet<string>
  /** Those that show nothing any more. */
  readonly wiped: ReadonlySet<string>
}

export const cellName = ({ col, row }: { col: number; row: number }): string => `${col},${row}`

/**
 * Compare a sheet with the starter's, pixel by pixel; `null` when it is another
 * one. Its picture may have grown at the bottom, and somebody may have drawn on
 * some of it: it is still the starter's as long as more than half is as it came.
 */
export function starterCells(own: SheetPicture, starter: SheetPicture): StarterCells | null {
  if (!isCutAlike({ ...own.data, rows: starter.data.rows }, starter.data)) return null
  if (own.picture.width < starter.picture.width || own.picture.height < starter.picture.height) return null
  const [same, wiped] = [new Set<string>(), new Set<string>()]
  let drawn = 0
  for (const sprite of starter.data.sprites) {
    const now = comparedCell(own.picture, starter.picture, sprite, starter.data)
    if (now === 'empty') continue
    drawn++
    if (now === 'same') same.add(cellName(sprite))
    if (now === 'wiped') wiped.add(cellName(sprite))
  }
  return same.size * 2 > drawn ? { same, wiped } : null
}

/** A sheet with the pixels of its picture. */
export interface SheetPicture {
  readonly data: SpriteSetData
  readonly picture: Picture
}

/** What of one cell of the starter `own` still shows. `empty`: the starter has nothing there itself. */
function comparedCell(
  own: Picture,
  starter: Picture,
  { col, row }: { col: number; row: number },
  { spriteWidth, spriteHeight, margin = 0, spacing = 0 }: SpriteSetData,
): 'same' | 'changed' | 'wiped' | 'empty' {
  const [left, top] = [margin + col * (spriteWidth + spacing), margin + row * (spriteHeight + spacing)]
  const [ownStride, stride] = [own.stride ?? own.width * 4, starter.stride ?? starter.width * 4]
  let [isSame, isWiped, isEmpty] = [true, true, true]
  for (let y = top; y < top + spriteHeight; y++) {
    for (let x = left; x < left + spriteWidth; x++) {
      const [a, b] = [y * ownStride + x * 4, y * stride + x * 4]
      const [alpha, before] = [own.data[a + 3], starter.data[b + 3]]
      if (alpha) isWiped = false
      if (before) isEmpty = false
      // The colour of a pixel nobody sees can be another one after a file was written anew.
      if (alpha === 0 && before === 0) continue
      for (let i = 0; i < 4; i++) if (own.data[a + i] !== starter.data[b + i]) isSame = false
    }
  }
  if (isEmpty) return 'empty'
  if (isSame) return 'same'
  return isWiped ? 'wiped' : 'changed'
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
