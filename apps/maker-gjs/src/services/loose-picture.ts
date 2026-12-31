import { pieceOfSprite, type SpriteSetData } from '@pixelrpg/engine'

/** What a tile of a sheet is, as far as somebody could take it away. */
export enum PictureKind {
  /** A thing by itself. */
  Alone = 'alone',
  /** One tile of a larger picture. */
  Part = 'part',
  /** It belongs to a house or to the ground: without it there would be a gap. */
  BuiltIn = 'built-in',
}

const BUILT_IN: ReadonlySet<string> = new Set([
  ...['terrain', 'water', 'path', 'floor', 'stairs', 'bridge'],
  ...['building', 'house', 'wall', 'roof', 'window', 'door', 'pillar'],
])

export function pictureKind(
  sheet: Pick<SpriteSetData, 'columns' | 'pieces' | 'terrains'>,
  spriteId: number,
  tags: readonly string[],
): PictureKind {
  if (pieceOfSprite(sheet, spriteId) !== null) return PictureKind.Part
  const isGround = sheet.terrains?.some(
    ({ tiles, members = [] }) => members.includes(spriteId) || Object.values(tiles).includes(spriteId),
  )
  return isGround || tags.some((tag) => BUILT_IN.has(tag)) ? PictureKind.BuiltIn : PictureKind.Alone
}
