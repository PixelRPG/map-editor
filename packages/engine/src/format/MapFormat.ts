import { validateEntityDefinitionDetailed } from '../entity/validate'
import { migrateMapDialogue } from './migrate-dialogue'
import { addCells, sharedCells } from '../services/zone-cells'
import type { MapData } from '../types'
import { mapFloorError, mapMusicError, mapOriginError } from '../types/data/MapData'
import { mapMoodWarning } from '../types/data/MapMood'
import { isLayerPlane, LAYER_PLANES } from '../types/data/LayerData'
import { isObjectPlacement } from '../types/data/ObjectPlacement'
import { zoneError, type ZoneRun } from '../types/data/ZoneData'
import { isInBounds } from '../services/map-bounds.ts'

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

/** Say it when a place has a mood this build does not know. The map opens, and the value stays in it. */
function warnMood(place: string, mood: unknown): void {
  const warning = mapMoodWarning(mood)
  if (warning) console.warn(`[MapFormat] ${place}: ${warning}`)
}

/** Every zone is well formed, no id appears twice and no cell has two zones. */
function validateZones(data: MapData): void {
  const { zones } = data
  if (!Array.isArray(zones)) throw new MapValidationError('zones must be an array', 'zones', zones)
  const ids = new Set<string>()
  let taken: ZoneRun[] = []
  zones.forEach((zone, index) => {
    const refuse = (field: string, message: string): never => {
      throw new MapValidationError(`Zone at index ${index}: ${message}`, `zones[${index}].${field}`, zone)
    }
    const error = zoneError(zone, data)
    if (error) refuse(error.field, error.message)
    if (ids.has(zone.id)) refuse('id', `the id "${zone.id}" is taken`)
    const [shared] = sharedCells(taken, zone.cells)
    if (shared) refuse('cells', `the cell at column ${shared[1]}, row ${shared[0]} belongs to another zone too`)
    warnMood(`Zone "${zone.id}"`, zone.mood)
    ids.add(zone.id)
    taken = addCells(taken, zone.cells)
  })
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
   * Current version of the map format
   */
  static readonly CURRENT_VERSION = '1.0.0'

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

    // Validate layers
    if (!Array.isArray(data.layers)) {
      throw new MapValidationError('Layers must be an array', 'layers', data.layers)
    }

    if (data.layers.length === 0) {
      throw new MapValidationError('Map must have at least one layer', 'layers')
    }

    data.layers.forEach((layer, index) => {
      // A misspelt plane used to fall back to `ground` in silence — the
      // layer rendered, just on the wrong tilemap, and nothing said so.
      if (layer.plane !== undefined && !isLayerPlane(layer.plane)) {
        throw new MapValidationError(
          `Layer "${layer.id}" has unknown plane "${String(layer.plane)}" — expected one of ${LAYER_PLANES.join(', ')}`,
          `layers[${index}].plane`,
          layer.plane,
        )
      }
      // `elevation` is a typed forward declaration (see `LayerData`):
      // the shape is enforced now, the rendering is not built yet, so
      // a storey above 0 loads and says why it looks flat.
      if (layer.elevation !== undefined) {
        if (!Number.isInteger(layer.elevation) || layer.elevation < 0) {
          throw new MapValidationError(
            `Layer "${layer.id}" elevation must be an integer ≥ 0`,
            `layers[${index}].elevation`,
            layer.elevation,
          )
        }
        if (layer.elevation > 0) {
          console.warn(
            `[MapFormat] Layer "${layer.id}": Floor ${layer.elevation} is not rendered yet — the elevation runtime is not built, so this layer draws at storey 0`,
          )
        }
      }
      // The untyped `properties.z` convention was one of five ways to
      // order tiles and was deleted with the others. A file that still
      // carries it opens unchanged, but the author should hear that the
      // key does nothing now.
      if (layer.properties && Object.hasOwn(layer.properties, 'z')) {
        console.warn(
          `[MapFormat] Layer "${layer.id}" carries properties.z, which nothing reads — a layer's order inside its plane is its position in "layers"`,
        )
      }
    })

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

    if (data.music !== undefined) {
      const musicError = mapMusicError(data.music)
      if (musicError) throw new MapValidationError(musicError, 'music', data.music)
    }

    warnMood('Map', data.mood)
    if (data.zones !== undefined) validateZones(data)
    if (data.floor !== undefined) {
      const error = mapFloorError(data.floor)
      if (error) throw new MapValidationError(error, 'floor', data.floor)
    }

    // Validate object placements. Optional — missing / empty array
    // means the map has no objects yet (NPCs, items, teleports, …).
    if (data.objectPlacements !== undefined) {
      if (!Array.isArray(data.objectPlacements)) {
        throw new MapValidationError('objectPlacements must be an array', 'objectPlacements', data.objectPlacements)
      }
      const seenIds = new Set<string>()
      const layerIds = new Set(data.layers.map((l) => l.id))
      data.objectPlacements.forEach((placement, index) => {
        if (!isObjectPlacement(placement)) {
          throw new MapValidationError(
            `Invalid object placement at index ${index}`,
            `objectPlacements[${index}]`,
            placement,
          )
        }
        if (seenIds.has(placement.id)) {
          throw new MapValidationError(
            `Duplicate object placement id "${placement.id}"`,
            `objectPlacements[${index}].id`,
            placement.id,
          )
        }
        seenIds.add(placement.id)
        if (!layerIds.has(placement.layerId)) {
          throw new MapValidationError(
            `Object placement "${placement.id}" references unknown layer "${placement.layerId}"`,
            `objectPlacements[${index}].layerId`,
            placement.layerId,
          )
        }
        // Soft integrity check: an off-map placement (hand-edited data or
        // a map predating the placeObjectAt bounds guard) spawns an entity
        // the player can't reach. Warn rather than throw so the map still
        // loads + saves; the editor's placeObjectAt guard prevents new ones.
        if (!isInBounds(data, placement.tileX, placement.tileY)) {
          console.warn(
            `[MapFormat] Object placement "${placement.id}" at (${placement.tileX}, ${placement.tileY}) is outside the ${data.columns}×${data.rows} map bounds`,
          )
        }
        // Registry-aware check for an inline definition: reject
        // unregistered component types loudly (the structural guard above
        // only checks component shape).
        if (placement.inline) {
          const { errors, warnings } = validateEntityDefinitionDetailed(placement.inline)
          if (errors.length > 0) {
            throw new MapValidationError(
              `Object placement "${placement.id}" inline definition is invalid: ${errors[0]}`,
              `objectPlacements[${index}].inline`,
              placement.inline,
            )
          }
          for (const warning of warnings) console.warn(`[MapFormat] ${warning}`)
        }
      })
    }
  }

  /**
   * Serializes map data to a JSON string with proper formatting.
   *
   * @param data - The map data to serialize
   * @returns JSON string representation of the map data
   * @throws {MapValidationError} When data is invalid
   *
   * @example
   * ```typescript
   * const jsonString = MapFormat.serialize(mapData);
   * console.log('Map serialized to JSON');
   * ```
   */
  static serialize(data: MapData): string {
    MapFormat.validate(data)
    return JSON.stringify(data, null, 2)
  }

  /**
   * Deserializes a JSON string to map data with validation.
   *
   * @param json - The JSON string to deserialize
   * @returns Validated map data object
   * @throws {MapValidationError} When JSON is invalid or data doesn't pass validation
   * @throws {SyntaxError} When JSON parsing fails
   *
   * @example
   * ```typescript
   * try {
   *   const mapData = MapFormat.deserialize(jsonString);
   *   console.log('Map deserialized successfully');
   * } catch (error) {
   *   if (error instanceof MapValidationError) {
   *     console.error('Invalid map data:', error.message);
   *   } else {
   *     console.error('Failed to parse JSON:', error);
   *   }
   * }
   * ```
   */
  static deserialize(json: string): MapData {
    if (!json || typeof json !== 'string') {
      throw new MapValidationError('JSON string is required for deserialization', 'json', json)
    }

    let data: unknown
    try {
      data = JSON.parse(json)
    } catch (error) {
      throw new MapValidationError(
        `Failed to parse JSON: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'json',
        json,
      )
    }

    // Type assertion after parsing
    const mapData = migrateMapDialogue(data as MapData)
    MapFormat.validate(mapData)

    return mapData
  }

  /**
   * Checks if the provided data conforms to the MapData interface.
   * This is a type guard function for runtime type checking.
   *
   * @param data - The data to check
   * @returns True if the data is valid MapData
   *
   * @example
   * ```typescript
   * if (MapFormat.isValidMapData(data)) {
   *   // data is guaranteed to be MapData here
   *   console.log('Valid map data:', data.name);
   * }
   * ```
   */
  static isValidMapData(data: unknown): data is MapData {
    try {
      MapFormat.validate(data as MapData)
      return true
    } catch {
      return false
    }
  }
}
