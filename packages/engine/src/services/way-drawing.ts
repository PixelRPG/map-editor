import type { Actor, Scene } from 'excalibur'
import { MovementComponent, type WayDraft } from '../components/index.ts'
import { DEFAULT_TILES_PER_SEC } from '../entity/specs/movement.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { MoveStep } from '../types/data/move-route.ts'
import type { TileCoord } from './actor-tile.ts'
import { placementById } from './map-lookup.ts'
import { traceWalk, type WalkPath, withWayTo } from './move-route-path.ts'
import { previewedWalk, tilesOpenTo, walkerIdOf } from './route-overlay.ts'
import { findPlacementActor } from './selection-highlight.ts'

/** What a tap did to a way that is being drawn: it began it, went on, or could not get there. */
export type WayTap = 'started' | 'added' | 'no-way' | 'too-far'

/** The steps drawn so far. */
export function drawnSteps({ preview }: WayDraft): readonly MoveStep[] {
  return preview.walks[preview.walks.length - 1]?.steps ?? []
}

/** The tile the drawn walk sets off from; `null` until somebody says it. */
export function wayStart(scene: Scene, mapResource: MapResource, draft: WayDraft): TileCoord | null {
  if (draft.start) return draft.start
  const id = walkerIdOf(draft.preview)
  const placed = id ? placementById(mapResource.mapData, id) : undefined
  if (!placed) return null
  // The walks before this one in the list have moved them already.
  const before = previewedWalk(scene, mapResource, withSteps(draft, []).preview)
  const { tileX, tileY } = before?.path.tiles.at(-1) ?? placed
  return { tileX, tileY }
}

/** The drawing as the map shows it; `null` until it has a start. */
export function drawnWay(
  scene: Scene,
  mapResource: MapResource,
  draft: WayDraft,
): { walker: Actor | null; walkerId: string; path: WalkPath } | null {
  const start = wayStart(scene, mapResource, draft)
  if (!start) return null
  const id = walkerIdOf(draft.preview)
  const walker = (id && findPlacementActor(scene, id)) || null
  return { walker, walkerId: id ?? '', path: trace(scene, mapResource, draft, start) }
}

function trace(scene: Scene, mapResource: MapResource, draft: WayDraft, start: TileCoord): WalkPath {
  const id = walkerIdOf(draft.preview)
  const speed = id ? findPlacementActor(scene, id)?.get(MovementComponent)?.tilesPerSec : undefined
  const { throughWalls } = draft.preview.walks[draft.preview.walks.length - 1]
  const canEnter = tilesOpenTo(scene, mapResource, draft.preview, start)(throughWalls)
  return traceWalk(start, drawnSteps(draft), canEnter, 1000 / (speed || DEFAULT_TILES_PER_SEC))
}

/** The way after a tap on `tile`: the first one says where it begins, when nothing else does. */
export function tapWay(
  scene: Scene,
  mapResource: MapResource,
  draft: WayDraft,
  tile: TileCoord,
): { draft: WayDraft; did: WayTap } {
  const before = [...draft.before, { start: draft.start, steps: drawnSteps(draft) }]
  const start = wayStart(scene, mapResource, draft)
  if (!start) return { draft: { ...draft, start: tile, before }, did: 'started' }

  const { throughWalls } = draft.preview.walks[draft.preview.walks.length - 1]
  const from = trace(scene, mapResource, draft, start).tiles.at(-1) ?? start
  if (from.tileX === tile.tileX && from.tileY === tile.tileY) return { draft, did: 'added' }
  const canEnter = tilesOpenTo(scene, mapResource, draft.preview, start)(throughWalls)
  const steps = withWayTo(drawnSteps(draft), from, tile, canEnter)
  if (!steps) return { draft, did: 'no-way' }
  const next = { ...withSteps(draft, steps), before }
  // A walk is over after a while, however long its way is.
  const end = trace(scene, mapResource, next, start).tiles.at(-1)
  if (end?.tileX !== tile.tileX || end.tileY !== tile.tileY) return { draft, did: 'too-far' }
  return { draft: next, did: 'added' }
}

/**
 * The way without its last piece. After the taps of this drawing come the
 * walks that were there before it, so a way can be drawn anew; a turn or a
 * wait goes with the walk it came after. `null` when nothing is left to take.
 */
export function undoWay(draft: WayDraft): WayDraft | null {
  const last = draft.before.at(-1)
  if (last) return { ...withSteps(draft, last.steps), start: last.start, before: draft.before.slice(0, -1) }
  const steps = drawnSteps(draft)
  const walk = steps.findLastIndex(({ kind }) => kind === 'walk')
  return walk < 0 ? null : withSteps(draft, steps.slice(0, walk))
}

function withSteps(draft: WayDraft, steps: readonly MoveStep[]): WayDraft {
  const { walks } = draft.preview
  const walk = walks[walks.length - 1]
  return { ...draft, preview: { ...draft.preview, walks: [...walks.slice(0, -1), { ...walk, steps: [...steps] }] } }
}
