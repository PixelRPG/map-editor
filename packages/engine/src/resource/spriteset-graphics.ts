import { Animation, type AnimationStrategy, type ImageSource, Logger, type Sprite, SpriteSheet } from 'excalibur'
import type { AnimationData, SpriteDataSet, SpriteSetData } from '../types/index.ts'
import { type MovingSprite, movingSprite, spriteThatMoves } from '../services/moving-sprite.ts'
import type { ReadySteps, TileOfPicture } from '../services/ready-steps.ts'
import { frameGraphic } from '../utils/character.ts'
import { isDrawnMovement, isOwnMovement, isReadyMovement } from '../utils/picture-movement.ts'
import { shownCellSize, spriteSheetSpacingOf } from '../utils/sprite-set.utils.ts'
import { pieceOfSprite, spriteOfPiece } from './sheet-piece.ts'

/**
 * Turning a parsed {@link SpriteSetData} descriptor plus its loaded
 * images into Excalibur graphics.
 *
 * Split from `SpriteSetResource` because that class does two unrelated
 * things: resolve + fetch bytes (paths, `data:` URLs, inline data), and
 * slice those bytes into sprites and animations. Only the second half
 * is platform-independent pure-ish construction, and it is the half a
 * platform-specific subclass may want to reuse against its own images.
 *
 * Every step is lenient by design: a sprite-set is user-authored data
 * that can reference a sheet position or a sprite id that no longer
 * exists, and losing one sprite must not take the whole set (and with
 * it every map that uses it) down.
 */

const logger = Logger.getInstance()

/**
 * Slice `imageSource` into a grid per the descriptor's
 * `rows`/`columns`/`spriteWidth`/`spriteHeight`, offset by its
 * `margin`/`spacing` (see {@link spriteSheetSpacingOf}).
 *
 * Each sprite's `destSize` is pinned to the size it stands at in the game
 * ({@link shownCellSize}) so transparency and scaling survive later cloning.
 */
export function createSpriteSheet(imageSource: ImageSource, data: SpriteSetData): SpriteSheet {
  const hasImage = Boolean(data.image)
  const rows = hasImage ? data.rows : 0
  const columns = hasImage ? data.columns : 0
  const tileWidth = hasImage ? data.spriteWidth : 0
  const tileHeight = hasImage ? data.spriteHeight : 0
  const shown = shownCellSize({ spriteWidth: tileWidth, spriteHeight: tileHeight, worldHeight: data.worldHeight })
  const spacing = hasImage ? spriteSheetSpacingOf(data) : undefined

  const spriteSheet = SpriteSheet.fromImageSource({
    image: imageSource,
    grid: { rows, columns, spriteHeight: tileHeight, spriteWidth: tileWidth },
    spacing,
  })

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const sprite = spriteSheet.getSprite(col, row)
      if (sprite) {
        sprite.destSize.width = shown.width
        sprite.destSize.height = shown.height
      }
    }
  }

  return spriteSheet
}

/**
 * Build the `spriteId → Sprite` map from the descriptor's sprite
 * definitions, resolving each against the sheet its `properties.imageId`
 * names (falling back to the descriptor's own image).
 */
export function createSprites(
  data: SpriteSetData,
  spriteSheets: ReadonlyMap<string, SpriteSheet>,
): Record<number, Sprite> {
  const sprites: Record<number, Sprite> = {}
  if (data.sprites.length === 0) {
    logger.warn('SpriteSet has no sprites defined')
    return sprites
  }

  for (const sprite of data.sprites) {
    const imageId = resolveImageId(sprite, data, spriteSheets)
    const spriteSheet = spriteSheets.get(imageId)
    if (!spriteSheet) {
      logger.warn(`No spritesheet found for image ID ${imageId}`)
      continue
    }
    if (sprite.col < 0 || sprite.row < 0 || sprite.col >= spriteSheet.columns || sprite.row >= spriteSheet.rows) {
      logger.warn(`Sprite ID ${sprite.id} has invalid position (${sprite.col}, ${sprite.row}). Skipping.`)
      continue
    }
    // Excalibur's sheet lookup is the one step here that can throw on a
    // malformed sheet; one bad definition must not abandon the rest.
    try {
      const graphic = spriteSheet.getSprite(sprite.col, sprite.row)
      if (graphic) sprites[sprite.id] = graphic
      else logger.warn(`Failed to get sprite for sprite ID ${sprite.id} at position (${sprite.col}, ${sprite.row})`)
    } catch (error) {
      logger.error(`Error creating sprite for sprite ID ${sprite.id}: ${error}`)
    }
  }

  // Not a throw: an empty set still lets the project open, with the
  // affected tiles rendering blank rather than the editor refusing to load.
  if (Object.keys(sprites).length === 0) {
    logger.error('Failed to create any sprites from the sprite set')
  }
  return sprites
}

function resolveImageId(
  sprite: SpriteDataSet,
  data: SpriteSetData,
  spriteSheets: ReadonlyMap<string, SpriteSheet>,
): string {
  if (!data.image) return 'default'
  const declared = sprite.properties?.imageId
  if (typeof declared === 'string' && spriteSheets.has(declared)) return declared
  return data.image.id
}

/**
 * Build the `animationId → Animation` map. Frames referencing a missing
 * sprite are dropped, and an animation left with no frames is skipped
 * entirely — an `Animation` with zero frames throws at draw time.
 *
 * Each frame gets its OWN sprite clone: Excalibur graphics carry
 * per-instance state (opacity, destSize), so sharing one instance across
 * frames makes a tint applied to one frame bleed into the others.
 */
export function createAnimations(data: SpriteSetData, sprites: Record<number, Sprite>): Record<string, Animation> {
  const animations: Record<string, Animation> = {}
  for (const animation of data.animations ?? []) {
    const frames = buildFrames(animation, sprites)
    if (frames.length === 0) {
      logger.warn(`Animation ${animation.id} has no valid frames and will be skipped`)
      continue
    }
    logger.debug(`Creating animation ${animation.id} with ${frames.length} frames`)
    animations[animation.id] = new Animation({ frames, strategy: animation.strategy as AnimationStrategy })
    logger.debug(`Animation ${animation.id} created with strategy ${animation.strategy}`)
  }
  logger.info(`Created ${Object.keys(animations).length} animations`)
  return animations
}

function buildFrames(
  animation: AnimationData,
  sprites: Record<number, Sprite>,
): Array<{ graphic: Sprite; duration?: number }> {
  const frames: Array<{ graphic: Sprite; duration?: number }> = []
  for (const frame of animation.frames) {
    const sprite = sprites[frame.spriteId]
    if (!sprite) {
      logger.warn(`Animation ${animation.id} references missing sprite ID ${frame.spriteId}`)
      continue
    }
    frames.push({ graphic: frameGraphic(sprite, frame), duration: frame.duration })
  }
  return frames
}

/**
 * `sprites` with those that move by themselves (`SpriteDataSet.moves`) as such, so whoever shows one
 * shows it moving and has to know nothing of it. Steps that are not on the sheet are left out, and a
 * picture without any stands still. What moves in a ready-made way gets its steps from `ready`.
 */
export function withMovement(
  data: SpriteSetData,
  sprites: Record<number, Sprite>,
  ready: ReadySteps,
): Record<number, Sprite> {
  const moving: Record<number, MovingSprite> = {}
  const readyMade: Record<number, MovingSprite> = {}
  for (const { id, moves } of data.sprites) {
    const still = sprites[id]
    if (!still || moves === undefined) continue
    if (isReadyMovement(moves) || isOwnMovement(moves)) {
      const tiles = tilesOfPicture(data, sprites, id)
      const movements = ready.of(
        id,
        tiles.map(([, tile]) => tile),
        moves,
      )
      tiles.forEach(([tileId, { sprite }], at) => {
        readyMade[tileId] = spriteThatMoves(sprite, movements[at])
      })
      continue
    }
    const inPiece = pieceOfSprite(data, id) ?? undefined
    const sprite = isDrawnMovement(moves) && movingSprite(still, moves, (step) => sprites[step], inPiece)
    if (sprite) moving[id] = sprite
    else logger.warn(`Sprite ${id} of ${data.id} has no steps to move with and stands still`)
  }
  // Of two who let one picture move in the same moment, one may have drawn steps for a tile of it.
  return { ...sprites, ...moving, ...readyMade }
}

/** The tiles of the picture that begins with `id`, by their number. None for a tile further inside: the first one speaks for all. */
function tilesOfPicture(
  data: SpriteSetData,
  sprites: Record<number, Sprite>,
  id: number,
): (readonly [id: number, tile: TileOfPicture])[] {
  const inPiece = pieceOfSprite(data, id)
  if (!inPiece) return [[id, { sprite: sprites[id], cell: { x: 0, y: 0 } }]]
  const { piece, x, y } = inPiece
  if (x > 0 || y > 0) return []
  return Array.from({ length: piece.columns * piece.rows }, (_, at) => ({
    x: at % piece.columns,
    y: Math.floor(at / piece.columns),
  })).flatMap((cell) => {
    const tileId = spriteOfPiece(data, piece, cell.x, cell.y)
    return sprites[tileId] ? [[tileId, { sprite: sprites[tileId], cell }] as const] : []
  })
}
