import { isClear, type Picture } from '@pixelrpg/drawing'
import { type CharacterAnimation, type Facing, type SpriteSetData, wornFrame } from '@pixelrpg/engine'

/** The sides one draws clothes from; the game shows the other side as the second in a mirror. */
export const CLOTHES_SIDES = ['down', 'left', 'up'] as const satisfies readonly Facing[]

/** Larger pictures are not drawn pixel by pixel. */
const LARGEST = 64
const STANDING_MS = 200

/** Whether one can draw clothes for `figure`, or go on with `clothes`: steps somebody drew elsewhere would be lost. */
export function canDrawClothes(figure: SpriteSetData | null | undefined, clothes?: SpriteSetData | null): boolean {
  if (!figure || Math.max(figure.spriteWidth, figure.spriteHeight) > LARGEST) return false
  const isStanding = ({ id, frames }: { id: string; frames: readonly unknown[] }) =>
    CLOTHES_SIDES.some((side) => id === `idle-${side}`) && frames.length === 1
  return !clothes || (clothes.characterAnimations ?? []).every(isStanding)
}

/** What of a sheet stands and looks `facing`, cut out of its `image`; nothing for a side it does not have. */
export function standingCell(data: SpriteSetData, image: Picture, facing: Facing): Picture | undefined {
  const frame = wornFrame(data.characterAnimations ?? [], facing)
  const sprite = frame && data.sprites.find(({ id }) => id === frame.spriteId)
  if (!sprite) return undefined
  const { spriteWidth: width, spriteHeight: height, margin = 0, spacing = 0 } = data
  const { stride = image.width * 4 } = image
  const [left, top] = [margin + sprite.col * (width + spacing), margin + sprite.row * (height + spacing)]
  if (left + width > image.width || top + height > image.height) return undefined
  const cell = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (top + y) * stride + (left + (frame.mirrored ? width - 1 - x : x)) * 4
      cell.set(image.data.subarray(from, from + 4), (y * width + x) * 4)
    }
  }
  return { data: cell, width, height }
}

/**
 * The picture of `data` for each side that can be drawn on where it lies: one of its own, and the way it is
 * shown. A side nobody drew yet has its empty place in a sheet of ours. `null` for a sheet that has not all three.
 */
export function sidesInPlace({ characterAnimations: roles = [], sprites }: SpriteSetData): readonly number[] | null {
  const taken = new Set(roles.flatMap(({ frames }) => frames.map(({ spriteId }) => spriteId)))
  const places = CLOTHES_SIDES.map((side, at) => {
    const frames = roles.find(({ id }) => id === `idle-${side}`)?.frames
    if (frames) return frames.length === 1 && !frames[0].mirrored ? frames[0].spriteId : null
    return sprites.some(({ id }) => id === at) && !taken.has(at) ? at : null
  })
  const own = places.filter((id) => id !== null)
  return new Set(own).size === CLOTHES_SIDES.length ? own : null
}

/** The roles of a sheet with something to see on these `sides` of {@link CLOTHES_SIDES}, each at its place. */
export const rolesOfSides = (places: readonly number[], isDrawn: readonly boolean[]): CharacterAnimation[] =>
  CLOTHES_SIDES.flatMap((side, at) =>
    isDrawn[at] ? [{ id: `idle-${side}`, frames: [{ spriteId: places[at], duration: STANDING_MS }] }] : [],
  )

/**
 * The pictures of all sides after drawing: one that was left alone (`null`) stays as it was at the
 * beginning, and one that was wiped is gone. `null` when nothing is left to see.
 */
export function sidesAfter(
  drawn: ReadonlyArray<Picture | null>,
  before: ReadonlyArray<Picture | undefined>,
): (Picture | null)[] | null {
  const now = drawn.map((picture, i) => picture ?? before[i] ?? null)
  const sides = now.map((picture) => (picture && !isClear(picture) ? picture : null))
  return sides.some(Boolean) ? sides : null
}

export interface ClothesFor {
  readonly id: string
  readonly name: string
  /** The sheet of the figure: clothes are as large, and stand as large in the game. */
  readonly figure: Pick<SpriteSetData, 'spriteWidth' | 'spriteHeight' | 'worldHeight'>
}

/** A sheet of clothes with `sides` beside each other, as {@link CLOTHES_SIDES} has them. */
export function clothesSheet(
  sides: ReadonlyArray<Picture | null>,
  { id, name, figure }: ClothesFor,
): { data: SpriteSetData; image: Picture } {
  const { spriteWidth: width, spriteHeight: height, worldHeight } = figure
  const image = { data: new Uint8Array(sides.length * width * height * 4), width: sides.length * width, height }
  const drawn = sides.flatMap((picture, col) => (picture ? [{ picture, col }] : []))
  for (const { picture, col } of drawn) {
    const { stride = width * 4 } = picture
    for (let y = 0; y < height; y++) {
      const row = picture.data.subarray(y * stride, y * stride + width * 4)
      image.data.set(row, (y * image.width + col * width) * 4)
    }
  }
  const data: SpriteSetData = {
    version: '1.0.0',
    id,
    name,
    kind: 'clothes',
    spriteWidth: width,
    spriteHeight: height,
    ...(worldHeight !== undefined && { worldHeight }),
    columns: sides.length,
    rows: 1,
    sprites: sides.map((_side, col) => ({ id: col, col, row: 0 })),
    characterAnimations: rolesOfSides([0, 1, 2], sides.map(Boolean)),
  }
  return { data, image }
}
