/** A thing is edited while its world is alive: what it lived through is no part of the edit, and stays. */

import { describe, expect, it } from '@gjsify/unit'
import {
  AutoDueComponent,
  ControlLockComponent,
  DialogueStateComponent,
  PlacementIdComponent,
} from '../components/index.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { placementById } from '../services/map-lookup.ts'
import { attachPlacement } from '../services/placement-store.service.ts'
import { applyEntityUpsert } from '../sync/project-operations.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { named } from '../utils/named.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { say } from './talk-rig.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'
import { field, showOn } from './two-heroes-rig.ts'

const guard = (maxHp: number) => [
  { type: 'collision' },
  { type: 'stats', maxHp },
  { type: 'hurtbox' },
  { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 0, respawn: false },
]
const speaks = (on: string, once: boolean) => [
  { type: 'trigger', on, once },
  { type: 'actions', actions: [say('Hello')] },
]
const CHEST = [{ type: 'collision' }, ...speaks('action-button', true)]

const bodyIn = (scene: MapScene, id: string) =>
  scene.world.entities.find((one) => one.isActive && one.get(PlacementIdComponent)?.id === id)
const heartsIn = (scene: MapScene, id: string) => {
  const live = bodyIn(scene, id)?.get(StatsRuntimeComponent)
  return live && [live.hp, live.maxHp]
}
function hit(scene: MapScene, id: string, amount: number): void {
  const target = bodyIn(scene, id)
  if (target) scene.mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: named(target), amount })
}

/** Whoever leads builds, and the friend stands before a thing at 8/5 that is made of `components`. */
async function friendBefore(components: readonly unknown[], friendAt: readonly [number, number] = [7, 5]) {
  const rig = await playTwo({ things: [{ id: 'thing', at: [8, 5], components }] })
  const scene = rig.leader.game.scene()
  rig.leader.game.engine.buildInRun(true)
  const hero = rig.hero(rig.leader, GUEST)
  const [tileX, tileY] = friendAt
  if (hero)
    arriveAt({ scene, mapResource: scene.mapResource, events: scene.mapEvents }, hero, {
      tileX,
      tileY,
      facing: 'right',
    })
  await rig.pass(500)
  /** What the friend reads, until nothing holds them any more. Returns whether there was anything. */
  const reads = async () => {
    const wasTold = SessionState.get(scene, DialogueStateComponent) !== null
    for (let i = 0; i < 6 && SessionState.get(scene, ControlLockComponent); i++) await press()
    return wasTold
  }
  const press = async () => {
    rig.guest.wish = { actionHeld: true }
    await rig.pass(150)
    rig.guest.wish = {}
    await rig.pass(600)
  }
  return { ...rig, scene, engine: rig.leader.game.engine, press, reads }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a thing that is edited in a run', async () => {
    await it('keeps the hearts it has, at whoever builds and at the friend', async () => {
      const { engine, scene, guest, pass, along } = await friendBefore(guard(5))
      hit(scene, 'thing', 3)
      await pass(300)
      const hearts = () => [heartsIn(scene, 'thing'), heartsIn(guest.game.scene(), 'thing')]
      const hurt = hearts()
      expect(hurt[0]).toStrictEqual([2, 5])
      expect(engine.movePlacement('thing', 9, 5)).toBe(true)
      await pass(300)
      expect([hearts(), along.problem]).toStrictEqual([hurt, null])
      expect(engine.undo()).toBe(true)
      await pass(300)
      expect(hearts()).toStrictEqual(hurt)
    })

    await it('has never more hearts than there are now, and all the new ones while nobody has hurt it', async () => {
      const figures = { hurt: guard(5), whole: guard(5) }
      const game = await field({ start: [2, 2], canPaint: true, figures })
      const { engine, data } = game
      await engine.loadMap('room')
      showOn(game.scene().engine, { width: 96, height: 96 })
      const ids = ['hurt', 'whole'].map((id, i) => engine.placeObjectAt(id, 'ground', 6 + 2 * i, 8) ?? '')
      engine.setRuntimeMode(true)
      game.frame(3)
      hit(game.scene(), ids[0], 2)
      engine.buildInRun(true)
      game.frame(2)
      const hearts = () => ids.map((id) => heartsIn(game.scene(), id))
      const withHearts = (maxHp: number) => {
        for (const id of Object.keys(figures))
          applyEntityUpsert(data, { id, name: id, components: guard(maxHp) } as unknown as EntityDefinition)
        engine.projectChanged()
        game.frame(2)
        return hearts()
      }
      expect(hearts()).toStrictEqual([
        [3, 5],
        [5, 5],
      ])
      expect(withHearts(8)).toStrictEqual([
        [3, 8],
        [8, 8],
      ])
      expect(withHearts(2)).toStrictEqual([
        [2, 2],
        [2, 2],
      ])
    })

    await it('gives nothing twice, also when it was removed and is back by an undo', async () => {
      const { engine, pass, press, reads } = await friendBefore(CHEST)
      await press()
      expect(await reads()).toBe(true)
      expect(engine.movePlacement('thing', 8, 6)).toBe(true)
      expect(engine.undo()).toBe(true)
      await pass(300)
      await press()
      expect(await reads()).toBe(false)
      expect(engine.removeObject('thing')).toBe(true)
      await pass(300)
      expect(engine.undo()).toBe(true)
      await pass(300)
      await press()
      expect(await reads()).toBe(false)
    })

    await it('does not greet a friend anew who stands beside it, and does when they come again', async () => {
      const { engine, scene, guest, pass, reads } = await friendBefore(speaks('near', false))
      expect(await reads()).toBe(true)
      expect(engine.movePlacement('thing', 8, 4)).toBe(true)
      await pass(500)
      expect(SessionState.get(scene, DialogueStateComponent)).toBe(null)
      guest.wish = { moveX: -1, moveY: 0 }
      await pass(1500)
      guest.wish = { moveX: 1, moveY: 0 }
      await pass(1500)
      guest.wish = {}
      expect(await reads()).toBe(true)
    })

    await it('begins by itself as it was about to, though it was edited while another list was read', async () => {
      const game = await field({
        start: [2, 2],
        canPaint: true,
        things: [
          { id: 'first', at: [8, 5], components: speaks('auto', false) },
          { id: 'second', at: [9, 5], components: speaks('auto', false) },
        ],
      })
      const { engine } = game
      await engine.loadMap('room')
      showOn(game.scene().engine, { width: 96, height: 96 })
      engine.setRuntimeMode(true)
      game.frame(5)
      const due = () => game.entities().filter((one) => one.isActive && one.has(AutoDueComponent))
      const ids = () => due().map((one) => one.get(PlacementIdComponent)?.id)
      const [waits] = ids()
      expect(ids().length).toBe(1)
      attachPlacement(game.scene(), {
        ...placementById(game.scene().mapResource.mapData, waits ?? ''),
        tileY: 7,
      } as ObjectPlacement)
      expect(ids()).toStrictEqual([waits])
    })
  })
}
