import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { layersFromBelow } from './layer-order.ts'
import { isLayerDataVisible } from './layer-visibility.ts'
import type { EntityDefinition, GameProjectData, MapData, SpriteSetData } from '../types/data/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { boundsIndex, boundsOf, isInBounds } from './map-bounds.ts'

/**
 * Compact, agent-oriented projection of a map — the data an external
 * driver (MCP/D-Bus agent) needs to REASON about a map without
 * reading pixels: where it can walk, what is placed where, and where
 * doors lead. Kilobytes instead of screenshots, and available with no
 * live engine, scene or visible window.
 *
 * Pure data-in/data-out (map JSON + sprite-set descriptors) so it is
 * unit-testable and identical between editor, future game-browser
 * runtime and headless tooling.
 */
export interface AgentMapData {
  id: string
  name: string
  columns: number
  rows: number
  /** The cell the first character of the first row stands for. Absent = (0,0). */
  origin?: { x: number; y: number }
  tileWidth: number
  tileHeight: number
  /**
   * One string per row, one char per column:
   * `.` walkable tile, `#` solid tile, ` ` void (no tile on any
   * visible layer — out of bounds for gameplay purposes).
   * Solidity folds every visible layer (any solid sprite at a cell
   * makes it solid, unless a bridge lies over it) plus blocking placements.
   */
  walkability: string[]
  placements: AgentPlacement[]
  spawnPoints: Array<{ id: string; tileX: number; tileY: number; spawnId: string; facing?: string }>
  teleports: Array<{
    id: string
    tileX: number
    tileY: number
    targetMapId: string
    targetTileX: number
    targetTileY: number
    label?: string
  }>
}

export interface AgentPlacement {
  id: string
  name: string
  tileX: number
  tileY: number
  layerId: string
  /** Component type ids, e.g. `["visual","trigger","teleport"]`. */
  components: string[]
}

/** Look up a component of `type` on a resolved definition. */
function componentOf(def: EntityDefinition | null, type: string): Record<string, unknown> | null {
  const found = def?.components?.find((c) => c.type === type)
  return found ? (found as unknown as Record<string, unknown>) : null
}

/**
 * Build the {@link AgentMapData} projection.
 *
 * `spriteSets` maps sprite-set id → descriptor (for the per-tile
 * `solid` flags); `entityLibrary` resolves `defId` placements the
 * same way spawning does ({@link resolvePlacementDefinition} — ONE
 * resolver, see entity/data-access.ts).
 */
export function buildAgentMapData(
  mapData: MapData,
  spriteSets: ReadonlyMap<string, SpriteSetData>,
  entityLibrary: GameProjectData['entityLibrary'] = [],
): AgentMapData {
  const columns = mapData.columns ?? 0
  const rows = mapData.rows ?? 0

  // ── walkability fold: void → '.', any solid sprite → '#'
  const VOID = 0
  const WALKABLE = 1
  const SOLID = 2
  const bounds = boundsOf({ columns, rows, origin: mapData.origin })
  const grid = new Uint8Array(columns * rows)
  for (const layer of layersFromBelow(mapData.layers ?? [])) {
    if (!isLayerDataVisible(layer) || !layer.sprites) continue
    for (const sprite of layer.sprites) {
      if (!isInBounds(bounds, sprite.x, sprite.y)) continue
      const i = boundsIndex(bounds, sprite.x, sprite.y)
      const def = spriteSets.get(sprite.spriteSetId)?.sprites?.find((s) => s.id === sprite.spriteId)
      const carries = def?.tileProperties?.carries && layer.plane !== 'overlay'
      if (grid[i] === SOLID && !carries) continue
      grid[i] = def?.solid ? SOLID : WALKABLE
    }
  }

  // ── placements: resolve via the canonical resolver, collect specials
  const placements: AgentPlacement[] = []
  const spawnPoints: AgentMapData['spawnPoints'] = []
  const teleports: AgentMapData['teleports'] = []
  for (const placement of mapData.objectPlacements ?? []) {
    const def = resolvePlacementDefinition(placement, entityLibrary)
    const types = def?.components?.map((c) => c.type) ?? []
    placements.push({
      id: placement.id,
      name: def?.name ?? placement.id,
      tileX: placement.tileX,
      tileY: placement.tileY,
      layerId: placement.layerId,
      components: types,
    })

    const blocking = componentOf(def, 'blocking')
    if (blocking && isInBounds(bounds, placement.tileX, placement.tileY)) {
      grid[boundsIndex(bounds, placement.tileX, placement.tileY)] = SOLID
    }
    const spawn = componentOf(def, 'spawn-point')
    if (spawn) {
      spawnPoints.push({
        id: placement.id,
        tileX: placement.tileX,
        tileY: placement.tileY,
        spawnId: typeof spawn.spawnId === 'string' ? spawn.spawnId : 'player',
        facing: typeof spawn.facing === 'string' ? spawn.facing : undefined,
      })
    }
    const teleport = componentOf(def, 'teleport')
    if (teleport) {
      teleports.push({
        id: placement.id,
        tileX: placement.tileX,
        tileY: placement.tileY,
        targetMapId: String(teleport.targetMapId ?? ''),
        targetTileX: Number(teleport.targetTileX ?? 0),
        targetTileY: Number(teleport.targetTileY ?? 0),
        label: typeof teleport.label === 'string' ? teleport.label : undefined,
      })
    }
  }

  // Indexed by the grid's cell state, so the three constants above are
  // the mapping — not a hand-ordered array that silently drifts if a
  // fourth state lands.
  const chars: string[] = []
  chars[VOID] = ' '
  chars[WALKABLE] = '.'
  chars[SOLID] = '#'
  const walkability: string[] = []
  for (let y = 0; y < rows; y++) {
    let row = ''
    for (let x = 0; x < columns; x++) row += chars[grid[y * columns + x]]
    walkability.push(row)
  }

  return {
    id: mapData.id,
    name: mapData.name ?? mapData.id,
    ...bounds,
    tileWidth: mapData.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
    tileHeight: mapData.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE,
    walkability,
    placements,
    spawnPoints,
    teleports,
  }
}
