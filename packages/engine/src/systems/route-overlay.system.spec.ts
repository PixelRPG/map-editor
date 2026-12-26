/**
 * The route overlay: a selected person's patrol, or the way of the walk whose
 * card is open. Gone in a run, rebuilt when what it shows changes.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, type Circle, EventEmitter, Scene } from 'excalibur'

import {
  CollisionComponent,
  EditorModeComponent,
  MovementComponent,
  NpcRouteComponent,
  type NpcBehavior,
  type NpcWaypoint,
  PlacementIdComponent,
  SelectedPlacementsComponent,
  type WalkPreview,
  WalkPreviewComponent,
} from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import { createRouteOverlay } from '../services/route-overlay.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { Facing } from '../types/data/Facing.ts'
import type { MoveRouteTarget } from '../types/data/ActionData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { RouteOverlaySystem } from './route-overlay.system.ts'

const LOOP: NpcWaypoint[] = [
  { tileX: 2, tileY: 2 },
  { tileX: 6, tileY: 2 },
  { tileX: 6, tileY: 6 },
]

function rig() {
  const scene = new Scene()
  const walls = new Set<string>()
  const placements: { id: string; tileX: number; tileY: number }[] = []
  const mapResource = {
    mapData: { columns: 20, rows: 20, tileWidth: 16, tileHeight: 16, objectPlacements: placements },
    getTileMapForPlane: () => ({
      getTile: (x: number, y: number) => ({ isSolid: walls.has(`${x},${y}`), getColliders: () => [] }),
    }),
    needsSwimming: () => false,
  } as unknown as MapResource
  const events = new EventEmitter<EngineEventMap>()
  const system = new RouteOverlaySystem(mapResource, events)
  scene.world.add(system)
  system.onInitialize(scene.world, scene)
  SessionState.set(scene, new EditorModeComponent())
  return { scene, system, events, walls, placements }
}

/** A thing placed on `tile`, on the map's list and in the scene; it walks when `speed` is set. */
function placed(r: ReturnType<typeof rig>, id: string, tile: [number, number], speed = 4): Actor {
  r.placements.push({ id, tileX: tile[0], tileY: tile[1] })
  const actor = new Actor({ x: tile[0] * 16 + 8, y: tile[1] * 16 + 8, width: 16, height: 16 })
  actor.addComponent(new PlacementIdComponent(id))
  if (speed > 0) actor.addComponent(new MovementComponent(speed))
  r.scene.add(actor)
  return actor
}

const walk = (dir: Facing, tiles: number, target: MoveRouteTarget = 'this', targetPlacementId?: string) => ({
  id: `walk-${dir}`,
  type: 'move-route' as const,
  target,
  targetPlacementId,
  steps: [{ kind: 'walk' as const, dir, tiles }],
})

function preview(scene: Scene, ownerId: string, ...walks: WalkPreview['walks']): void {
  SessionState.set(scene, new WalkPreviewComponent({ ownerId, walks }))
}

/** The names of the pieces drawn, without their walker and index. */
function kinds(scene: Scene): string[] {
  return pieces(scene)
    .map((p) => p.name.split(':')[0])
    .sort()
}

/** Where the arrow head stands, as a tile. */
function end(scene: Scene): string | undefined {
  const head = pieces(scene).find((p) => p.name.startsWith('route-end'))
  return head && `${Math.floor(head.pos.x / 16)},${Math.floor(head.pos.y / 16)}`
}

function person(scene: Scene, id: string, behavior: NpcBehavior, waypoints: NpcWaypoint[]): Actor {
  const actor = new Actor({ x: 40, y: 40, width: 16, height: 16 })
  actor.addComponent(new PlacementIdComponent(id))
  actor.addComponent(new NpcRouteComponent(waypoints, undefined, behavior))
  scene.add(actor)
  return actor
}

function select(scene: Scene, ...ids: string[]): void {
  SessionState.set(scene, new SelectedPlacementsComponent(ids))
}

/** The overlay pieces currently alive in the scene. */
function pieces(scene: Scene): Actor[] {
  return scene.world.entityManager.entities.filter(
    (e): e is Actor => e instanceof Actor && e.name.startsWith('route-') && !e.isKilled,
  )
}

export default async () => {
  await describe('route overlay', async () => {
    // Graphics need a DOM canvas, which only GJS / the browser provide.
    if (typeof document === 'undefined') return
    await it('draws a dot per stop and a leg per hop while the walking person is selected', async () => {
      const { scene } = rig()
      person(scene, 'anna', 'route', LOOP)
      expect(pieces(scene).length).toBe(0)
      select(scene, 'anna')
      expect(pieces(scene).filter((p) => p.name.startsWith('route-dot')).length).toBe(3)
      expect(pieces(scene).filter((p) => p.name.startsWith('route-leg')).length).toBe(3)
    })

    await it('draws how far the selected enemy sees, around where it stands, and nothing for one that does not come', async () => {
      const r = rig()
      const foe = (id: string, data: object) => {
        const actor = placed(r, id, [5, 5])
        const built = BUILT_IN_COMPONENT_SPECS.hostile.build({ type: 'hostile', ...data }, {} as never)
        for (const component of [built].flat()) if (component) actor.addComponent(component)
      }
      foe('wolf', { behaviour: 'chase', aggroTiles: 4 })
      foe('guard', { behaviour: 'patrol', aggroTiles: 4 })
      foe('mole', { behaviour: 'chase', aggroTiles: 0 })
      select(r.scene, 'wolf', 'guard', 'mole')
      const [sight, ...more] = pieces(r.scene)
      expect([sight.name, more.length]).toStrictEqual(['route-sight:wolf', 0])
      expect([sight.pos.x, sight.pos.y]).toStrictEqual([88, 88])
      expect((sight.graphics.current as Circle).radius).toBe(64)
      select(r.scene)
      expect(pieces(r.scene).length).toBe(0)
    })

    await it('removes the overlay when the person is deselected', async () => {
      const { scene } = rig()
      person(scene, 'anna', 'route', LOOP)
      select(scene, 'anna')
      select(scene)
      expect(pieces(scene).length).toBe(0)
    })

    await it('draws nothing for a person who does not follow a route, or has none', async () => {
      const { scene } = rig()
      person(scene, 'still', 'still', LOOP)
      person(scene, 'wander', 'wander', LOOP)
      person(scene, 'empty', 'route', [])
      select(scene, 'still', 'wander', 'empty')
      expect(pieces(scene).length).toBe(0)
    })

    await it('is gone in a run and comes back in edit mode for whoever is still selected', async () => {
      const { scene } = rig()
      person(scene, 'anna', 'route', LOOP)
      select(scene, 'anna')
      applyRuntimeMode(scene, true)
      expect(pieces(scene).length).toBe(0)
      applyRuntimeMode(scene, false)
      expect(pieces(scene).length).toBe(6)
    })

    await it('does not draw for a selection made during a run', async () => {
      const { scene } = rig()
      person(scene, 'anna', 'route', LOOP)
      applyRuntimeMode(scene, true)
      select(scene, 'anna')
      expect(pieces(scene).length).toBe(0)
    })

    await it('redraws when the route is edited, without growing', async () => {
      const { scene, system } = rig()
      const anna = person(scene, 'anna', 'route', LOOP)
      select(scene, 'anna')
      const route = anna.get(NpcRouteComponent)
      if (!route) throw new Error('fixture: no route')
      route.waypoints = [
        { tileX: 1, tileY: 1 },
        { tileX: 4, tileY: 1 },
      ]
      system.onUpdate(16)
      // Two stops: two dots and one leg walked there and back.
      expect(pieces(scene).length).toBe(3)
    })

    // The canvas has no picture of a part of a pixel; asking for one stops the whole drawing loop.
    await it('draws slanted legs and crosses in whole pixels', async () => {
      const stops = [
        { tileX: 1, tileY: 1 },
        { tileX: 4, tileY: 3 },
        { tileX: 2, tileY: 8 },
      ]
      const sizes = createRouteOverlay('ann', stops, 16, 16, new Set([2])).flatMap(({ graphics }) => {
        const { width, height } = graphics.current ?? { width: 0, height: 0 }
        return [width, height]
      })
      expect(sizes.length).toBe(14)
      expect(sizes.filter((size) => size < 1 || !Number.isInteger(size))).toStrictEqual([])
    })

    await it('does no work on a quiet frame', async () => {
      const { scene, system } = rig()
      person(scene, 'anna', 'route', LOOP)
      select(scene, 'anna')
      const before = pieces(scene)
      system.onUpdate(16)
      const after = pieces(scene)
      expect(after.length).toBe(before.length)
      expect(after.every((p, i) => p === before[i])).toBe(true)
    })
  })

  await describe('route overlay: the way of an open walk', async () => {
    if (typeof document === 'undefined') return

    await it('draws the start, the line and the end from where the thing is placed', async () => {
      const r = rig()
      placed(r, 'anna', [2, 2])
      select(r.scene, 'anna')
      preview(r.scene, 'anna', walk('right', 3))
      expect(kinds(r.scene)).toStrictEqual(['route-dot', 'route-end', 'route-leg'])
      expect(end(r.scene)).toBe('5,2')
      expect(pieces(r.scene).find((p) => p.name.startsWith('route-leg'))?.width).toBe(48)
    })

    await it('takes the overlay from the patrol and gives it back', async () => {
      const r = rig()
      const anna = placed(r, 'anna', [2, 2])
      anna.addComponent(new NpcRouteComponent(LOOP, undefined, 'route'))
      select(r.scene, 'anna')
      const patrol = kinds(r.scene)
      preview(r.scene, 'anna', walk('right', 3))
      expect(kinds(r.scene)).toStrictEqual(['route-dot', 'route-end', 'route-leg'])
      SessionState.unset(r.scene, WalkPreviewComponent)
      expect(kinds(r.scene)).toStrictEqual(patrol)
    })

    await it('goes with the card, another selection and a run, and returns after the run', async () => {
      const r = rig()
      placed(r, 'anna', [2, 2])
      placed(r, 'ben', [9, 9])
      select(r.scene, 'anna')
      preview(r.scene, 'anna', walk('right', 3))
      select(r.scene, 'ben')
      expect(pieces(r.scene).length).toBe(0)
      select(r.scene, 'anna')
      applyRuntimeMode(r.scene, true)
      expect(pieces(r.scene).length).toBe(0)
      applyRuntimeMode(r.scene, false)
      expect(pieces(r.scene).length).toBe(3)
      SessionState.unset(r.scene, WalkPreviewComponent)
      expect(pieces(r.scene).length).toBe(0)
    })

    await it('lets go of the engine events when its map is left', async () => {
      const r = rig()
      placed(r, 'anna', [2, 2])
      select(r.scene, 'anna')
      preview(r.scene, 'anna', walk('right', 3))
      r.system.dispose()
      r.walls.add('3,2')
      r.events.emit(EngineEvent.COMMAND_EXECUTED, {} as EngineEventMap[EngineEvent.COMMAND_EXECUTED])
      expect(end(r.scene)).toBe('5,2')
    })

    await it('draws nothing for the player, a thing elsewhere, one that cannot walk, or an empty way', async () => {
      const r = rig()
      const anna = placed(r, 'anna', [2, 2])
      anna.addComponent(new NpcRouteComponent(LOOP, undefined, 'route'))
      placed(r, 'sign', [4, 4], 0)
      select(r.scene, 'anna')
      for (const open of [
        walk('right', 3, 'player'),
        walk('right', 3, 'placement', 'on-another-map'),
        walk('right', 3, 'placement', 'sign'),
        { ...walk('right', 3), steps: [] },
      ]) {
        preview(r.scene, 'anna', open)
        expect(pieces(r.scene).length).toBe(0)
      }
    })

    await it('starts a later walk where the same walker’s earlier ones ended', async () => {
      const r = rig()
      placed(r, 'anna', [2, 2])
      placed(r, 'ben', [9, 9])
      select(r.scene, 'anna')
      preview(r.scene, 'anna', walk('right', 3), walk('left', 2, 'placement', 'ben'), walk('down', 1))
      expect(end(r.scene)).toBe('5,3')
    })

    await it('shows where a wall or a standing thing cuts a step, unless it walks through', async () => {
      const r = rig()
      placed(r, 'anna', [2, 2])
      placed(r, 'chest', [5, 2], 0).addComponent(new CollisionComponent())
      select(r.scene, 'anna')
      preview(r.scene, 'anna', walk('right', 6))
      expect(end(r.scene)).toBe('4,2')
      expect(kinds(r.scene)).toContain('route-cut')
      preview(r.scene, 'anna', { ...walk('right', 6), throughWalls: true })
      expect(end(r.scene)).toBe('8,2')
      expect(kinds(r.scene).includes('route-cut')).toBe(false)
    })

    await it('shows a walk that is blocked at once as a ring and a bar', async () => {
      const r = rig()
      placed(r, 'anna', [0, 0])
      select(r.scene, 'anna')
      preview(r.scene, 'anna', walk('left', 2))
      expect(kinds(r.scene)).toStrictEqual(['route-cut', 'route-dot'])
      const [ring, bar] = ['route-dot', 'route-cut'].map((kind) => pieces(r.scene).find((p) => p.name.startsWith(kind)))
      expect((ring?.pos.x ?? 0) - (bar?.pos.x ?? 0) > (ring?.width ?? 0) / 2).toBe(true)
    })

    await it('keeps its pieces until what it shows changes', async () => {
      const r = rig()
      placed(r, 'anna', [2, 2])
      select(r.scene, 'anna')
      preview(r.scene, 'anna', walk('right', 3))
      const before = pieces(r.scene)
      const commandRan = () =>
        r.events.emit(EngineEvent.COMMAND_EXECUTED, {} as EngineEventMap[EngineEvent.COMMAND_EXECUTED])
      r.system.onUpdate(16)
      commandRan()
      expect(pieces(r.scene).every((p, i) => p === before[i])).toBe(true)
      r.walls.add('4,2')
      commandRan()
      expect(end(r.scene)).toBe('3,2')
    })
  })
}
