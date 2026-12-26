import type { SheetPiece, SpriteSetData } from '../types'
import { isTileProperties } from '../types/data/TileProperties'

const isSheetPiece = (value: unknown): value is SheetPiece => {
  const { col, row, columns, rows, above = 0 } = (value ?? {}) as Partial<SheetPiece>
  const isFrom = (least: number) => (count?: number) => Number.isInteger(count) && Number(count) >= least
  // Something has to stand on the ground.
  return [col, row, above].every(isFrom(0)) && [columns, rows].every(isFrom(1)) && above < Number(rows)
}

// biome-ignore lint/complexity/noStaticOnlyClass: Used as a namespace for cohesive serializer/validator functions; conversion would break barrelsby's `export *` re-export pattern.
export class SpriteSetFormat {
  /**
   * Validates sprite set data structure
   */
  static validate(data: SpriteSetData): boolean {
    if (!data.id) {
      throw new Error('SpriteSet ID is required')
    }

    // If using images array, validate each image
    if (data.image) {
      if (!data.image.id) {
        throw new Error('Each image source must have an ID')
      }
      if (!data.image.path) {
        throw new Error('Each image source must have a path')
      }
      if (!data.spriteWidth || !data.spriteHeight) {
        throw new Error('Each image source must specify sprite dimensions')
      }
      if (!data.columns || !data.rows) {
        throw new Error('Each image source must specify grid dimensions')
      }
    }

    const { worldHeight } = data
    if (worldHeight !== undefined && !(Number.isFinite(worldHeight) && worldHeight > 0)) {
      throw new Error('worldHeight must be a number above 0')
    }

    if (data.pieces !== undefined && !(Array.isArray(data.pieces) && data.pieces.every(isSheetPiece))) {
      throw new Error('pieces must be a list of blocks of cells')
    }

    if (!Array.isArray(data.sprites)) {
      throw new Error('Sprites must be an array')
    }

    // Validate per-sprite tileProperties (gameplay: walkable, surface,
    // footstep sound, encounter table). Optional field — missing means
    // the engine falls back to sensible defaults.
    data.sprites.forEach((sprite, index) => {
      if (sprite.tileProperties !== undefined && !isTileProperties(sprite.tileProperties)) {
        throw new Error(`Invalid tileProperties on sprite at index ${index}`)
      }
    })

    // Validate version
    if (!data.version) {
      throw new Error('SpriteSet version is required')
    }

    // Validate animations if present
    if (data.animations) {
      if (!Array.isArray(data.animations)) {
        throw new Error('Animations must be an array')
      }

      for (const anim of data.animations) {
        if (!anim.id) {
          throw new Error('Each animation must have an ID')
        }
        if (!Array.isArray(anim.frames) || anim.frames.length === 0) {
          throw new Error('Each animation must have at least one frame')
        }
      }
    }

    return true
  }

  /**
   * Serializes sprite set data to JSON string
   */
  static serialize(data: SpriteSetData): string {
    SpriteSetFormat.validate(data)
    return JSON.stringify(data, null, 2)
  }

  /**
   * Deserializes JSON string to sprite set data
   */
  static deserialize(json: string): SpriteSetData {
    const data = JSON.parse(json) as SpriteSetData
    SpriteSetFormat.validate(data)
    return data
  }
}
