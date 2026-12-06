/**
 * The route overlay: drawn only while a walking person is selected in
 * edit mode, gone in a run, rebuilt when the route changes.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Scene } from 'excalibur'

import {
  EditorModeComponent,
  NpcRouteComponent,
  type NpcBehavior,
  type NpcWaypoint,
  PlacementIdComponent,
  SelectedPlacementsComponent,
} from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { SessionState } from '../utils/session-state.ts'
import { RouteOverlaySystem } from './route-overlay.system.ts'

const LOOP: NpcWaypoint[] = [
  { tileX: 2, tileY: 2 },
  { tileX: 6, tileY: 2 },
  { tileX: 6, tileY: 6 },
]

function rig() {
  const scene = new Scene()
  const mapResource = { mapData: { tileWidth: 16, tileHeight: 16 } } as unknown as MapResource
  const system = new RouteOverlaySystem(mapResource)
  scene.world.add(system)
  system.onInitialize(scene.world, scene)
  SessionState.set(scene, new EditorModeComponent())
  return { scene, system }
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
}
