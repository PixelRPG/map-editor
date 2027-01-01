/**
 * Apply/revert behaviour of `PlaceObjectCommand` / `RemoveObjectCommand`
 * at the data level: `mapData.objectPlacements` is the persisted +
 * collab-synced source of truth the commands mutate. Live entity
 * spawn/despawn rides the same code path but resolves through the
 * entity library — with an empty library the spawn half no-ops, which
 * keeps these tests free of graphics/runtime scaffolding.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, type Scene } from 'excalibur'

import {
  PendingPlacementMoveComponent,
  PlacementIdComponent,
  SelectedPlacementsComponent,
} from '../components/index.ts'

import type { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { isThingTaken, takenOff, takeOver } from '../services/friends-work.ts'
import { refreshSelectionHighlights } from '../services/selection-highlight.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { PlaceObjectCommand, RemoveObjectCommand } from './object-placement.command.ts'

interface PlacementFixture {
  scene: MapScene
  placements: () => ObjectPlacement[]
}

/**
 * Duck-typed `MapScene` (via `Object.create` so `instanceof MapScene`
 * holds without the constructor's engine wiring). `spawnPlacement` /
 * `despawnPlacement` are the real prototype methods: the empty
 * `entityLibrary` makes spawn resolve to null (no-op) and despawn
 * iterates the empty world.
 */
function makePlacementScene(initial: ObjectPlacement[] = []): PlacementFixture {
  const mapData = {
    columns: 20,
    rows: 20,
    layers: [{ id: 'l1', name: 'L', visible: true }],
    objectPlacements: [...initial],
  }
  const scene = Object.create(MapScene.prototype) as MapScene
  Object.assign(scene, {
    mapResource: { mapData } as unknown as MapResource,
    entityLibrary: [],
    world: { entityManager: { entities: [] } },
  })
  return { scene, placements: () => scene.mapResource.mapData?.objectPlacements ?? [] }
}

function makePlacement(id: string, tileX = 1, tileY = 2): ObjectPlacement {
  return { id, layerId: 'l1', tileX, tileY, defId: 'crate' }
}

/** The same, with `ids` selected, as after a tap on them. */
function selecting(ids: string[], initial: ObjectPlacement[]) {
  const fixture = makePlacementScene(initial)
  const entities: unknown[] = []
  Object.assign(fixture.scene, {
    world: { entities, entityManager: { entities } },
    add: (entity: unknown) => entities.push(entity),
  })
  SessionState.set(fixture.scene, new SelectedPlacementsComponent(ids))
  const selected = () => SessionState.get(fixture.scene, SelectedPlacementsComponent)?.placementIds ?? []
  return { ...fixture, selected }
}

export default async () => {
  await describe('a removed placement is let go of', async () => {
    await it('is no longer selected after a delete, and an undo of the delete leaves it so', async () => {
      const { scene, selected } = selecting(['p1'], [makePlacement('p1')])
      const command = new RemoveObjectCommand({ placement: makePlacement('p1') })
      command.apply(scene)
      expect(selected()).toStrictEqual([])
      command.revert(scene)
      expect(selected()).toStrictEqual([])
    })

    await it('is remembered as deleted until it is back, also in a copy of the map', async () => {
      const thing = makePlacement('p1')
      const { scene } = selecting([], [thing])
      const map = scene.mapResource.mapData
      const command = new RemoveObjectCommand({ placement: thing })
      command.apply(scene)
      const copy = structuredClone(map)
      const taken = takenOff(map)
      if (taken) takeOver(copy, taken)
      expect([isThingTaken(map, thing), isThingTaken(copy, thing)]).toStrictEqual([true, true])
      command.revert(scene)
      expect(isThingTaken(map, thing)).toBe(false)
      expect(takenOff(map)).toBeNull()
    })

    await it('is no longer selected after the placing of it is undone', async () => {
      const { scene, selected } = selecting(['p1'], [])
      const command = new PlaceObjectCommand({ placement: makePlacement('p1') })
      command.apply(scene)
      command.revert(scene)
      expect(selected()).toStrictEqual([])
    })

    await it('leaves the others selected, and an edit of the selected one too', async () => {
      const { scene, selected } = selecting(['p1', 'p2'], [makePlacement('p1'), makePlacement('p2')])
      new PlaceObjectCommand({ placement: makePlacement('p1', 3, 3) }).apply(scene)
      expect(selected()).toStrictEqual(['p1', 'p2'])
      new RemoveObjectCommand({ placement: makePlacement('p1') }).apply(scene)
      expect(selected()).toStrictEqual(['p2'])
    })

    await it('no longer waits for a tap that would move it', async () => {
      const { scene } = selecting(['p1'], [makePlacement('p1')])
      SessionState.set(scene, new PendingPlacementMoveComponent('p1'))
      new RemoveObjectCommand({ placement: makePlacement('p1') }).apply(scene)
      expect(SessionState.get(scene, PendingPlacementMoveComponent)).toBe(null)
    })

    await it('moves the frame to the new figure of a placement that was moved', async () => {
      // The ring is drawn on a canvas, which the Node leg does not have.
      if (typeof document === 'undefined') return
      const figure = (x: number) => {
        const actor = new Actor({ x, y: 8, width: 16, height: 16 })
        actor.addComponent(new PlacementIdComponent('p1'))
        actor.isActive = true
        return actor
      }
      const before = figure(8)
      const after = figure(40)
      const entities = [before]
      const scene = { entities, world: { entityManager: { entities } }, add: () => {} } as unknown as Scene
      const pool = new Map<string, { ring: Actor; target: Actor }>()
      refreshSelectionHighlights(scene, pool, ['p1'])
      expect(pool.get('p1')?.target).toBe(before)

      // A replaced actor stays in the world, inactive, until the frame ends.
      before.isActive = false
      entities.push(after)
      refreshSelectionHighlights(scene, pool, ['p1'])
      expect(pool.get('p1')?.target).toBe(after)
      expect(pool.get('p1')?.ring.pos.x).toBe(40)
    })
  })

  await describe('PlaceObjectCommand — apply/revert', async () => {
    await it('apply appends the placement to mapData.objectPlacements', async () => {
      const fixture = makePlacementScene()
      new PlaceObjectCommand({ placement: makePlacement('p1') }).apply(fixture.scene)

      expect(fixture.placements().map((p) => p.id)).toStrictEqual(['p1'])
    })

    await it('leaves out a thing on a layer somebody deleted in the same moment', async () => {
      const fixture = makePlacementScene()
      new PlaceObjectCommand({ placement: { ...makePlacement('p1'), layerId: 'gone' } }).apply(fixture.scene)

      expect(fixture.placements()).toStrictEqual([])
    })

    await it('apply replaces an existing placement with the same id (no duplicate)', async () => {
      const fixture = makePlacementScene([makePlacement('p1', 0, 0)])
      new PlaceObjectCommand({ placement: makePlacement('p1', 3, 3) }).apply(fixture.scene)

      expect(fixture.placements().length).toBe(1)
      expect(fixture.placements()[0].tileX).toBe(3)
    })

    await it('revert removes the placed object again', async () => {
      const fixture = makePlacementScene([makePlacement('keep')])
      const command = new PlaceObjectCommand({ placement: makePlacement('p1') })
      command.apply(fixture.scene)
      command.revert(fixture.scene)

      expect(fixture.placements().map((p) => p.id)).toStrictEqual(['keep'])
    })

    await it('revert of a same-id REPLACE restores the previous placement (not delete)', async () => {
      const fixture = makePlacementScene([makePlacement('p1', 0, 0)])
      const command = new PlaceObjectCommand({ placement: makePlacement('p1', 3, 3) })
      command.apply(fixture.scene)
      expect(fixture.placements()[0].tileX).toBe(3)

      command.revert(fixture.scene)
      expect(fixture.placements().length).toBe(1)
      expect(fixture.placements()[0].tileX).toBe(0)
    })

    await it('replace capture survives undo → redo → undo (first capture wins)', async () => {
      const fixture = makePlacementScene([makePlacement('p1', 0, 0)])
      const command = new PlaceObjectCommand({ placement: makePlacement('p1', 3, 3) })
      command.apply(fixture.scene)
      command.revert(fixture.scene)
      command.apply(fixture.scene) // redo — must NOT re-capture its own placement
      command.revert(fixture.scene)

      expect(fixture.placements()[0].tileX).toBe(0)
    })

    await it('changes only what it changed, also when it is taken back', async () => {
      const fixture = makePlacementScene([makePlacement('p1', 0, 0)])
      const moved = new PlaceObjectCommand({ placement: makePlacement('p1', 3, 3) })
      moved.apply(fixture.scene)
      // Somebody else names it meanwhile, and that edit began before the move.
      const named = { ...makePlacement('p1', 0, 0), overrides: { name: 'Box' } }
      new PlaceObjectCommand({ placement: named, replaced: makePlacement('p1', 0, 0) }).apply(fixture.scene)
      expect(fixture.placements()).toStrictEqual([{ ...makePlacement('p1', 3, 3), overrides: { name: 'Box' } }])

      moved.revert(fixture.scene)
      expect(fixture.placements()).toStrictEqual([named])
    })

    await it('leaves what somebody changed since, forwards and backwards', async () => {
      const at = (tileX: number, tileY: number) => makePlacement('p1', tileX, tileY)
      const own = (placement: ObjectPlacement, more: object) => ({ ...placement, overrides: more }) as ObjectPlacement
      const [say, wait] = [
        { type: 'say', text: 'Hello' },
        { type: 'wait', seconds: 1 },
      ]
      // Before, as one left it, as it is now, what the undo makes of it, and then the redo.
      const cases: [string, ...ObjectPlacement[]][] = [
        ['the place', at(0, 0), at(3, 3), at(5, 5), at(5, 5), at(5, 5)],
        ['a place in the same row', at(0, 0), at(3, 0), at(3, 5), at(3, 5), at(3, 5)],
        [
          'the place, not the name',
          own(at(0, 0), { name: 'A' }),
          own(at(3, 3), { name: 'B' }),
          own(at(5, 5), { name: 'B' }),
          own(at(5, 5), { name: 'A' }),
          own(at(5, 5), { name: 'B' }),
        ],
        [
          'the first words of its own',
          at(0, 0),
          own(at(0, 0), { name: 'B' }),
          own(at(0, 0), { name: 'B', components: [say] }),
          own(at(0, 0), { components: [say] }),
          own(at(0, 0), { name: 'B', components: [say] }),
        ],
        [
          'the first part of its own',
          at(0, 0),
          own(at(0, 0), { components: [wait] }),
          own(at(0, 0), { components: [wait, say] }),
          own(at(0, 0), { components: [say] }),
          own(at(0, 0), { components: [wait, say] }),
        ],
        [
          'a part that somebody took away',
          own(at(0, 0), { components: [say, wait] }),
          own(at(0, 0), { components: [{ ...say, text: 'Bye' }, wait] }),
          own(at(0, 0), { components: [wait] }),
          own(at(0, 0), { components: [wait] }),
          own(at(0, 0), { components: [wait] }),
        ],
      ]
      for (const [what, replaced, placement, now, undone, redone] of cases) {
        const fixture = makePlacementScene([structuredClone(now)])
        const command = new PlaceObjectCommand({ placement, replaced })
        command.revert(fixture.scene)
        expect([what, 'undo', fixture.placements()]).toStrictEqual([what, 'undo', [undone]])
        command.reapply(fixture.scene)
        expect([what, 'redo', fixture.placements()]).toStrictEqual([what, 'redo', [redone]])
      }
    })

    await it('takes a place as one, so that nothing ends where nobody put it', async () => {
      const fixture = makePlacementScene([makePlacement('p1', 0, 5)])
      new PlaceObjectCommand({ placement: makePlacement('p1', 3, 0), replaced: makePlacement('p1', 0, 0) }).apply(
        fixture.scene,
      )
      expect(fixture.placements()).toStrictEqual([makePlacement('p1', 3, 0)])
    })

    await it('has a step in one list only, which a friend changed while it went into an answer', async () => {
      const say = (text: string) => ({ id: 'say', type: 'show-text', text })
      const ask = (...actions: object[]) => ({
        id: 'ask',
        type: 'ask',
        prompt: '?',
        options: ['yes', 'no'].map((id) => ({ id, label: id, actions: id === 'yes' ? actions : [] })),
      })
      const holding = (...actions: object[]) =>
        ({ ...makePlacement('p1'), overrides: { components: [{ type: 'actions', actions }] } }) as ObjectPlacement
      const [before, moved] = [holding(say('Hello'), ask()), holding(ask(say('Hello')))]
      const fixture = makePlacementScene([holding(say('Good day'), ask())])
      const move = new PlaceObjectCommand({ placement: moved, replaced: before })
      move.apply(fixture.scene)
      expect(fixture.placements()).toStrictEqual([moved])
      const there = makePlacementScene([holding(ask(say('Good day')))])
      // Taken out of the answer it would be in both lists, as the friend changed it, so all stays.
      move.revert(there.scene)
      expect(there.placements()).toStrictEqual([holding(ask(say('Good day')))])
    })

    await it('does not bring back a thing somebody deleted meanwhile', async () => {
      const fixture = makePlacementScene([makePlacement('p1', 0, 0)])
      const moved = new PlaceObjectCommand({ placement: makePlacement('p1', 3, 3) })
      moved.apply(fixture.scene)
      new RemoveObjectCommand({ placement: makePlacement('p1', 3, 3) }).apply(fixture.scene)
      moved.apply(fixture.scene)
      moved.revert(fixture.scene)
      expect(fixture.placements()).toStrictEqual([])
    })

    await it('byte-identical duplicate delivery does not stamp `replaced` (replay stays a fresh place)', async () => {
      const fixture = makePlacementScene()
      const first = new PlaceObjectCommand({ placement: makePlacement('p1') })
      first.apply(fixture.scene)
      // Same content arrives again (snapshot overlap) — apply
      // converges and revert still means "delete", not "restore".
      const dup = new PlaceObjectCommand({ placement: makePlacement('p1') })
      dup.apply(fixture.scene)
      expect(dup.payload.replaced).toBe(undefined)

      dup.revert(fixture.scene)
      expect(fixture.placements().length).toBe(0)
    })

    await it('is a no-op on a non-MapScene scene (defensive)', async () => {
      const command = new PlaceObjectCommand({ placement: makePlacement('p1') })
      // Plain object scene — apply/revert must not throw.
      command.apply({} as Scene)
      command.revert({} as Scene)
    })
  })

  await describe('RemoveObjectCommand — apply/revert', async () => {
    await it('apply removes exactly the targeted placement', async () => {
      const fixture = makePlacementScene([makePlacement('p1'), makePlacement('p2')])
      new RemoveObjectCommand({ placement: makePlacement('p1') }).apply(fixture.scene)

      expect(fixture.placements().map((p) => p.id)).toStrictEqual(['p2'])
    })

    await it('revert restores the captured placement (remove → undo round-trip)', async () => {
      const fixture = makePlacementScene([makePlacement('p1'), makePlacement('p2')])
      const command = new RemoveObjectCommand({ placement: makePlacement('p1') })
      command.apply(fixture.scene)
      command.revert(fixture.scene)

      expect(
        fixture
          .placements()
          .map((p) => p.id)
          .sort(),
      ).toStrictEqual(['p1', 'p2'])
    })
  })
}
