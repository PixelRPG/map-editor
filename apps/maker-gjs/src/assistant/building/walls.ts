import { type SheetPiece, type SpriteSetData, spriteOfPiece } from '@pixelrpg/engine'

/** The words of a sheet for what is only a wall. A window has one of its own beside them. */
const WALL_WORDS: ReadonlySet<string> = new Set(['wall', 'building', 'terrain'])

/** Whether the sheet calls a picture a wall and nothing besides, as it does a window or a portrait. */
export function saysWall(sheet: SpriteSetData | null | undefined, spriteId: number): boolean {
  const { tags = [] } = sheet?.sprites.find(({ id }) => id === spriteId) ?? {}
  return tags.includes('wall') && tags.every((tag) => WALL_WORDS.has(tag))
}

/** Whether nothing shows through a picture of several tiles. */
export function coversAll({ data, hasHoles }: Coverable, piece: SheetPiece): boolean {
  const { columns, rows } = piece
  return Array.from({ length: columns * rows }, (_, i) =>
    spriteOfPiece(data, piece, i % columns, Math.floor(i / columns)),
  ).every((id) => !hasHoles(id))
}

interface Coverable {
  readonly data: SpriteSetData
  hasHoles(spriteId: number): boolean
}
