import { MAX_MAP_OFFSET } from '../../services/map-bounds.ts'
import type { SpriteSetReference } from '../reference/index'
import type { MapMood } from './MapMood'
import type { LayerData, ObjectPlacement, Properties, ZoneData } from './index'

/**
 * Represents the core data structure for a tile-based map
 * Compatible with Excalibur.js TileMap format
 */
export interface MapData {
  /**
   * Unique identifier for the map
   */
  id: string

  /**
   * Optional name of the tile map
   */
  name?: string

  /**
   * Array of sprite sets that are referenced in the map
   * Only references to external sprite set files are supported
   */
  spriteSets?: SpriteSetReference[]

  /**
   * Optional position of the tile map in world coordinates
   */
  pos?: { x: number; y: number }

  /**
   * Width of an individual tile in pixels
   */
  tileWidth: number

  /**
   * Height of an individual tile in pixels
   */
  tileHeight: number

  /**
   * The number of tile columns (width of the map in tiles)
   */
  columns: number

  /**
   * The number of tile rows (height of the map in tiles)
   */
  rows: number

  /**
   * The cell at the top left, when that is not (0,0): a map that was given
   * room above or on the left starts at a negative cell, one that was cut
   * there at a positive one. Nothing on the map changes its coordinates when
   * the map gets another size, so doors of other maps, rounds, saves and steps
   * to undo stay right. Read it through `services/map-bounds.ts`.
   */
  origin?: { x: number; y: number }

  /**
   * When true, tiles are rendered from the top of their graphic
   * When false (default), tiles are rendered from the bottom
   */
  renderFromTopOfGraphic?: boolean

  /**
   * Map format version identifier
   */
  version: string

  /**
   * Optional solid fill colour (`#rrggbb`) painted across the map
   * bounds *below* every tile layer. Sparse maps (ported games often
   * store only detail tiles over a flat room colour) rely on this to
   * not render as void — the engine adds a background rect and the
   * editor's previews fill with it. Absent = transparent.
   */
  backgroundColor?: string

  /**
   * Array of layers that make up the map
   * Each layer's tiles will be converted to Excalibur Tiles
   * Multiple layers allow for:
   * - Visual layering (ground, objects, overhead)
   * - Collision layers
   * - Object/trigger layers
   */
  layers: LayerData[]

  /**
   * The ground this map was made with. Where the eraser would leave a hole on
   * that layer, this tile comes back, so painting and erasing ends where it
   * began. Absent (also in every map made before this) = the eraser leaves
   * an empty cell.
   */
  floor?: MapFloor

  /**
   * Object instances on this map — NPCs, teleports, items, spawn
   * points, events. Each placement is tile-snapped and references
   * either a project-level `EntityDefinition` (via `defId`) or
   * carries the full definition inline.
   *
   * See `docs/concepts/object-system.md`.
   */
  objectPlacements?: ObjectPlacement[]

  /**
   * Optional custom properties for the map
   */
  properties?: Properties

  /**
   * Optional meshing lookbehind configuration
   * @see TileMapOptions.meshingLookBehind in Excalibur
   */
  meshingLookBehind?: number

  /**
   * The sound that plays while this map is on screen: a bank sound id
   * (`GameProjectData.sounds`) and an optional gain. Absent = no music.
   * Map data, not editor data: the game reads it.
   */
  music?: MapMusic

  /**
   * The light of this map in a run. Absent = full light. Read while the
   * `atmosphere` game system is on.
   */
  mood?: MapMood

  /** Named areas of the map. No two share a cell. Absent = none. */
  zones?: ZoneData[]

  /**
   * Optional editor-specific data
   */
  editorData?: MapEditorData

  /**
   * What this build could not read when it opened the map. A plain key, so
   * every copy of a map has it too: the one a friend gets, the one in the bin.
   * `MapFormat.serialize` puts each entry back in its place, so a file has this
   * key only for one whose place has been taken since.
   */
  unread?: UnreadMapEntry[]
}

/** One part of a map that a newer app wrote, see {@link MapData.unread}. */
export interface UnreadMapEntry {
  list: 'layers' | 'zones' | 'objectPlacements' | 'music' | 'floor'
  /** Where it stood in its list. Absent = `entry` is all there is under that name. */
  index?: number
  entry: unknown
}

/** Why `value` is not a valid {@link MapData.origin}, or `null` when it is. */
export function mapOriginError(value: unknown): string | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return 'origin must be an object'
  const { x, y } = value as Record<string, unknown>
  const isOffset = (value: unknown) => Number.isInteger(value) && Math.abs(value as number) <= MAX_MAP_OFFSET
  return isOffset(x) && isOffset(y) ? null : `origin.x and origin.y must be whole numbers up to ${MAX_MAP_OFFSET}`
}

/** The tile that lies under everything on one layer of a map. */
export interface MapFloor {
  /** The layer it lies on. A layer deleted since simply has no floor any more. */
  layerId: string
  spriteSetId: string
  spriteId: number
}

/** Why `value` is not a valid {@link MapFloor}, or `null` when it is. */
export function mapFloorError(value: unknown): string | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return 'floor must be an object'
  const floor = value as Record<string, unknown>
  for (const key of ['layerId', 'spriteSetId'] as const) {
    if (typeof floor[key] !== 'string' || floor[key].length === 0) return `floor.${key} is required`
  }
  if (!Number.isInteger(floor.spriteId) || (floor.spriteId as number) < 0) {
    return 'floor.spriteId must be a whole number from 0'
  }
  return null
}

/** A map's music: which bank sound, and how loud (0 to 1, absent = full). */
export interface MapMusic {
  soundId: string
  volume?: number
}

/** Whether both are the same sound at the same volume, or both nothing. */
export function sameMusic(a: MapMusic | null | undefined, b: MapMusic | null | undefined): boolean {
  return a?.soundId === b?.soundId && a?.volume === b?.volume
}

/** Why `value` is not a valid {@link MapMusic}, or `null` when it is. */
export function mapMusicError(value: unknown): string | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return 'music must be an object'
  const v = value as Record<string, unknown>
  if (typeof v.soundId !== 'string' || v.soundId.length === 0) return 'music.soundId is required'
  if (v.volume !== undefined && (typeof v.volume !== 'number' || !(v.volume >= 0 && v.volume <= 1))) {
    return 'music.volume must be a number from 0 to 1'
  }
  return null
}

/**
 * Editor-specific (non-runtime) data persisted with a map. Every field
 * is optional — a map without editor data is still a valid map. New
 * keys land here (and ride the `__project/map.editor-data` sync op as
 * a partial patch — see `sync/project-operations.ts`).
 */
export interface MapEditorData {
  /**
   * Grid settings for the editor
   */
  grid?: {
    visible: boolean
    color?: string
    opacity?: number
    size?: number
  }

  /**
   * Camera settings for the editor
   */
  camera?: {
    x: number
    y: number
    zoom: number
  }

  /**
   * Position of the map's card in the editor's atlas (world overview),
   * in atlas-space pixels. Absent until the user first drags the card —
   * the maker then falls back to an auto-layout.
   */
  atlasX?: number

  /** See {@link MapEditorData.atlasX}. */
  atlasY?: number

  /**
   * Custom editor properties
   */
  properties?: Properties
}
