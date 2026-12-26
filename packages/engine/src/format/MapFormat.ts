import type { MapData } from '../types'
import { isLayerPlane } from '../types/data/LayerData'
import { mapOriginError } from '../types/data/MapData'
import {
  entryCheckOf,
  MAP_LISTS,
  MAP_VALUES,
  setUnreadMapEntriesAside,
  warnMood,
  withUnreadMapEntries,
} from './map-entries.ts'
import { migrateMapDefinitions } from './migrate-definitions.ts'
import { migrateMapDialogue } from './migrate-dialogue'
import { migrateMapLayers } from './migrate-layers.ts'

/**
 * Error thrown when map data validation fails.
 *
 * @class MapValidationError
 * @extends Error
 * @since 0.1.0
 */
export class MapValidationError extends Error {
  /**
   * The field that failed validation
   */
  public readonly field?: string

  /**
   * The value that caused the validation failure
   */
  public readonly value?: unknown

  constructor(message: string, field?: string, value?: unknown) {
    super(message)
    this.name = 'MapValidationError'
    this.field = field
    this.value = value
  }
}

/**
 * Handles serialization, deserialization, and validation of map data.
 * Provides platform-independent map format processing.
 *
 * @class MapFormat
 * @since 0.1.0
 */
// biome-ignore lint/complexity/noStaticOnlyClass: Used as a namespace for cohesive serializer/validator functions; conversion would break barrelsby's `export *` re-export pattern.
export class MapFormat {
  /**
   * Validates map data structure and throws detailed errors for invalid data.
   *
   * @param data - The map data to validate
   * @throws {MapValidationError} When validation fails
   *
   * @example
   * ```typescript
   * try {
   *   MapFormat.validate(mapData);
   *   console.log('Map data is valid');
   * } catch (error) {
   *   if (error instanceof MapValidationError) {
   *     console.error(`Validation failed for ${error.field}:`, error.message);
   *   }
   * }
   * ```
   */
  static validate(data: MapData): void {
    MapFormat.validateFrame(data)
    for (const list of ['music', 'floor'] as const) {
      const error = data[list] === undefined ? null : MAP_VALUES[list](data[list])
      if (error) throw new MapValidationError(error, list, data[list])
    }
    warnMood('Map', data.mood)
    for (const list of MAP_LISTS) {
      const entries: unknown = data[list]
      if (entries === undefined) continue
      if (!Array.isArray(entries)) throw new MapValidationError(`${list} must be an array`, list, entries)
      const check = entryCheckOf(list, data)
      entries.forEach((entry: unknown, index) => {
        const error = check(entry, index)
        if (error) throw new MapValidationError(error.message, error.field, error.value)
      })
    }
  }

  /**
   * Check what a map cannot do without: its size, where it begins, its tiles
   * and the sheets their numbers count on. A guess at one of those would be
   * written over the tiles with the next save. Everything else in a map is an
   * entry that {@link MapFormat.open} can put aside.
   *
   * @throws {MapValidationError} When one of them cannot be read
   */
  static validateFrame(data: MapData): void {
    if (!data) {
      throw new MapValidationError('Map data is required', 'data')
    }

    // Validate version
    if (!data.version) {
      throw new MapValidationError('Map version is required', 'version')
    }

    if (typeof data.version !== 'string') {
      throw new MapValidationError('Map version must be a string', 'version', data.version)
    }

    // Validate tile dimensions
    if (!data.tileWidth || typeof data.tileWidth !== 'number' || data.tileWidth <= 0) {
      throw new MapValidationError('Tile width must be a positive number', 'tileWidth', data.tileWidth)
    }

    if (!data.tileHeight || typeof data.tileHeight !== 'number' || data.tileHeight <= 0) {
      throw new MapValidationError('Tile height must be a positive number', 'tileHeight', data.tileHeight)
    }

    // Validate map dimensions
    if (!data.columns || typeof data.columns !== 'number' || data.columns <= 0) {
      throw new MapValidationError('Map columns must be a positive number', 'columns', data.columns)
    }

    if (!data.rows || typeof data.rows !== 'number' || data.rows <= 0) {
      throw new MapValidationError('Map rows must be a positive number', 'rows', data.rows)
    }

    if (data.origin !== undefined) {
      const message = mapOriginError(data.origin)
      if (message) throw new MapValidationError(message, 'origin', data.origin)
    }

    // None at all is a map as well: two people can delete the last two layers in one moment.
    if (!Array.isArray(data.layers)) {
      throw new MapValidationError('Layers must be an array', 'layers', data.layers)
    }

    // Validate sprite sets — optional. Empty / missing means the map has
    // no painted tiles yet (e.g. the blank-starter template). Layers
    // can still exist and accept paint operations once a sprite set is
    // added through the editor.
    if (data.spriteSets != null && !Array.isArray(data.spriteSets)) {
      throw new MapValidationError('Sprite sets must be an array', 'spriteSets', data.spriteSets)
    }

    const spriteSets = data.spriteSets ?? []

    // Validate each sprite set reference
    spriteSets.forEach((spriteSet, index) => {
      if (!spriteSet.id || typeof spriteSet.id !== 'string') {
        throw new MapValidationError(
          `Sprite set at index ${index} must have a valid id`,
          `spriteSets[${index}].id`,
          spriteSet.id,
        )
      }

      if (!spriteSet.path || typeof spriteSet.path !== 'string') {
        throw new MapValidationError(
          `Sprite set "${spriteSet.id}" must have a valid path`,
          `spriteSets[${index}].path`,
          spriteSet.path,
        )
      }

      if (spriteSet.type !== 'spriteset') {
        throw new MapValidationError(
          `Sprite set "${spriteSet.id}" must have type "spriteset"`,
          `spriteSets[${index}].type`,
          spriteSet.type,
        )
      }
    })

    data.layers.forEach((layer, index) => {
      // A layer that is put aside as a whole, or that a friend with a newer app brought in, takes its tiles along.
      if (layer?.plane !== undefined && !isLayerPlane(layer.plane)) return
      const sprites: unknown = layer?.sprites
      if (sprites == null || (Array.isArray(sprites) && sprites.every(isTileOnMap))) return
      throw new MapValidationError(
        `Layer "${layer.id}" has tiles this build cannot read`,
        `layers[${index}].sprites`,
        sprites,
      )
    })
  }

  /**
   * The text of the map's file, with every entry in it that was put aside. A
   * map with an entry this build cannot read is written as well: a friend with
   * a newer app can bring one in while the map is open, and all the other work
   * on it must not stay unsaved because of that.
   *
   * @throws {MapValidationError} When the map could not be opened again
   */
  static serialize(data: MapData): string {
    MapFormat.validateFrame(data)
    return JSON.stringify(withUnreadMapEntries(data), null, 2)
  }

  /**
   * Read the text of a map and refuse it if anything in it cannot be read. For
   * the maps we ship and for checks; a game is opened with {@link MapFormat.open}.
   *
   * @throws {MapValidationError} When the text is no JSON or no valid map
   */
  static deserialize(json: string): MapData {
    const data = MapFormat.parse(json)
    MapFormat.validate(data)
    return data
  }

  /**
   * Read the text of a map, and put aside what this build cannot read (see
   * {@link MapData.unread}), so that a map from a newer app opens.
   *
   * @throws {MapValidationError} When {@link MapFormat.validateFrame} does, or
   *   when none of the layers can be read: a map without its ground looks empty
   *   and would be painted anew.
   */
  static open(json: string): MapData {
    const data = MapFormat.parse(json)
    const layers: unknown = data.layers
    let reasons: string[] = []
    if (Array.isArray(layers)) {
      reasons = setUnreadMapEntriesAside(data)
      if (layers.length > 0 && data.layers.length === 0) {
        throw new MapValidationError('None of the layers can be read', 'layers', layers)
      }
    }
    MapFormat.validateFrame(data)
    if (reasons.length > 0) {
      console.warn(`[MapFormat] Map "${data.id}": left out what cannot be read: ${reasons.join('; ')}`)
    }
    warnMood('Map', data.mood)
    return data
  }

  private static parse(json: string): MapData {
    if (!json || typeof json !== 'string') {
      throw new MapValidationError('JSON string is required for deserialization', 'json', json)
    }
    let data: MapData
    try {
      data = JSON.parse(json) as MapData
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      throw new MapValidationError(`Failed to parse JSON: ${message}`, 'json', json)
    }
    if (!data || typeof data !== 'object') throw new MapValidationError('Map data is required', 'data')
    return migrateMapDialogue(migrateMapDefinitions(migrateMapLayers(withUnreadMapEntries(data))))
  }
}

/** Whether `value` names a cell. More is not asked: a tile without a sheet has always been skipped. */
function isTileOnMap(value: unknown): boolean {
  const { x, y } = (value ?? {}) as { x?: unknown; y?: unknown }
  return Number.isFinite(x) && Number.isFinite(y)
}
