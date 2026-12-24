import type Gdk from '@girs/gdk-4.0'
import { gettext as _, ngettext } from 'gettext'
import type { EntityDefinition } from '@pixelrpg/engine'
import { markerColorFor, roundStops, walksRound } from '@pixelrpg/engine'
import {
  doorTargetState,
  type DoorTargetSummary,
  GdkSpriteSetResource,
  type GdkSpriteSheet,
  readDoorTeleport,
} from '@pixelrpg/gjs'
import { visualOf } from '../../services/entity-visuals.ts'
import type { LoadedProject } from '../../services/project-loader.ts'

/** Sprite sheets keyed by sprite-set id; `null` marks a failed load. */
export type ObjectSheets = ReadonlyMap<string, GdkSpriteSheet | null>

/** A placeable library object as the Brush page's Things grid renders it. */
export interface ObjectBrushOption {
  id: string
  name: string
  paintable: Gdk.Paintable | null
  color?: string
}

/** Every sprite set referenced by the given definitions. */
export function spriteSetIdsFor(defs: Iterable<EntityDefinition | null>): Set<string> {
  const ids = new Set<string>()
  for (const def of defs) {
    const vis = visualOf(def)
    if (vis) ids.add(vis.spriteSetId)
  }
  return ids
}

/**
 * Load each sprite set once — most decoration objects share one set and
 * `getSpriteSet` is async. A failed set maps to `null` so callers fall
 * back to the marker colour instead of retrying.
 */
export async function loadObjectSheets(
  resource: LoadedProject['resource'],
  setIds: Iterable<string>,
): Promise<ObjectSheets> {
  const sheets = new Map<string, GdkSpriteSheet | null>()
  await Promise.all(
    Array.from(setIds).map(async (setId) => {
      try {
        const engineSet = await resource.getSpriteSet(setId)
        if (!engineSet) {
          sheets.set(setId, null)
          return
        }
        const gdkSet = await GdkSpriteSetResource.fromEngineResource(engineSet)
        sheets.set(setId, gdkSet.spriteSheet ?? null)
      } catch (error) {
        console.warn(`[object-descriptors] Failed to load sprite set "${setId}" for the Things grid:`, error)
        sheets.set(setId, null)
      }
    }),
  )
  return sheets
}

/**
 * The definition's sprite as a paintable, or `null`. Aspect-preserving:
 * these render in CONTAIN-fit swatches, where the default stretching
 * paintable distorts (squashed in grid cells, sliver-thin in rows).
 * Also how the depth glyphs get the project's player sprite.
 */
export function paintableFor(def: EntityDefinition | null, sheets: ObjectSheets): Gdk.Paintable | null {
  const vis = visualOf(def)
  if (!vis) return null
  return sheets.get(vis.spriteSetId)?.sprites[vis.spriteId]?.createPaintable({ keepAspectRatio: true }) ?? null
}

/**
 * The "Goes to" sentence for a door, or `null` when the thing carries no
 * teleport and therefore is not a door at all.
 *
 * The model decides WHAT the state is; this decides how to say it.
 * `broken` keeps the target id in the sentence on purpose — it is the
 * only clue left about which map went missing, and the user is the one
 * who renamed or deleted it.
 */
export function doorSummaryFor(
  def: EntityDefinition | null,
  mapNames: ReadonlyMap<string, string>,
): DoorTargetSummary | null {
  const teleport = readDoorTeleport(def?.components)
  if (!teleport) return null
  const state = doorTargetState(teleport, mapNames)
  if (state.kind === 'unset') return { summary: _('Nowhere yet'), broken: false }
  if (state.kind === 'broken') {
    return { summary: _('Missing map “%s”').replace('%s', state.targetMapId), broken: true }
  }
  return { summary: `${state.mapName} · (${state.tile.x}, ${state.tile.y})`, broken: false }
}

/**
 * How many stops the round of a person or an enemy has, or `null` for a thing
 * that walks none. `missed` is asked only when there is a stop to miss.
 */
export function roundSummaryFor(def: EntityDefinition | null, missed: () => number): string | null {
  if (!def || !walksRound(def.components)) return null
  const stops = roundStops(def.components).length
  if (stops === 0) return _('No stops yet')
  const all = ngettext('%d stop', '%d stops', stops).replace('%d', String(stops))
  const lost = missed()
  if (lost === 0) return all
  // Translators: the number of stops that is out of reach comes after the number of all stops: "4 stops · 1 out of reach".
  return `${all} · ${_('%d out of reach').replace('%d', String(lost))}`
}

/** No resolvable sprite → the definition's marker colour, mirroring the map. */
function swatchColorFor(def: EntityDefinition | null, paintable: Gdk.Paintable | null): string | undefined {
  if (paintable || !def) return undefined
  return markerColorFor(def.components)
}

/**
 * Brush swatches for the Brush page's Things grid, so picking an object
 * looks and feels exactly like picking a tile.
 */
export function buildBrushOptions(defs: readonly EntityDefinition[], sheets: ObjectSheets): ObjectBrushOption[] {
  return defs.map((def) => {
    const paintable = paintableFor(def, sheets)
    return { id: def.id, name: def.name, paintable, color: swatchColorFor(def, paintable) }
  })
}
