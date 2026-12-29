import { describe, expect, it } from '@gjsify/unit'
import { Actor, type Entity, EventEmitter, Scene } from 'excalibur'
import { CompanionComponent, PlacementIdComponent, PlayerComponent } from '../components/index.ts'
import { type BodyName, EngineEvent, type EngineEventMap } from '../types/index.ts'
import { bodyName, bodyOf, isBody, sayHit, sayMoved } from './body-name.ts'

function thing(scene: Scene, id: string, homeMapId?: string): Actor {
  const actor = new Actor()
  actor.addComponent(new PlacementIdComponent(id))
  if (homeMapId) {
    const home = { mapId: homeMapId, placementId: id, entityId: 'ann' }
    actor.addComponent(new CompanionComponent(home, 'Ann', 0, { tileX: 0, tileY: 0 }))
  }
  scene.add(actor)
  return actor
}

function hero(scene: Scene, playerId: string): Actor {
  const actor = new Actor()
  actor.addComponent(new PlayerComponent(playerId))
  scene.add(actor)
  return actor
}

export default async () => {
  await describe('the name of a body', async () => {
    await it('finds the same body on another device, whatever the engine there counted', async () => {
      const here = new Scene()
      const there = new Scene()
      thing(there, 'somebody-else')
      const pairs: [Entity, Entity][] = [
        [thing(here, 'p-foe'), thing(there, 'p-foe')],
        [hero(here, 'ana'), hero(there, 'ana')],
        [hero(here, 'me'), hero(there, 'me')],
      ]
      for (const [mine, theirs] of pairs) {
        const sent = JSON.parse(JSON.stringify(bodyName(mine))) as BodyName
        expect(mine.id).not.toBe(theirs.id)
        expect(bodyOf(there, sent)).toBe(theirs)
        expect(isBody(theirs, sent)).toBe(true)
      }
    })

    await it('tells a friend from the thing of this map with the same id', async () => {
      const scene = new Scene()
      const own = thing(scene, 'p-1')
      const friend = thing(scene, 'p-1', 'another-map')
      expect(bodyName(friend)).toStrictEqual({ placementId: 'p-1', homeMapId: 'another-map' })
      expect(bodyOf(scene, bodyName(friend) as BodyName)).toBe(friend)
      expect(bodyOf(scene, bodyName(own) as BodyName)).toBe(own)
    })

    await it('means the one that stays while a thing is built anew', async () => {
      const scene = new Scene()
      const before = thing(scene, 'p-1')
      const name = bodyName(before) as BodyName
      before.isActive = false
      // Nobody else yet: whoever has just been beaten is still who was hit.
      expect(bodyOf(scene, name)).toBe(before)
      expect(bodyOf(scene, bodyName(thing(scene, 'p-1')) as BodyName)).not.toBe(before)
    })

    await it('is nobody for who is not there, and says nothing of who has none', async () => {
      const scene = new Scene()
      expect([bodyOf(scene, { placementId: 'p-1' }), bodyOf(scene, { playerId: 'me' })]).toStrictEqual([null, null])
      const nameless = new Actor()
      expect(bodyName(nameless)).toBeNull()
      const events = new EventEmitter<EngineEventMap>()
      const said: unknown[] = []
      events.on(EngineEvent.NPC_TILE_CHANGED, (what) => void said.push(what))
      events.on(EngineEvent.DAMAGE_DEALT, (what) => void said.push(what))
      sayMoved(events, nameless)
      sayHit(events, { target: nameless, source: nameless, amount: 1 })
      expect(said).toHaveLength(0)
      const foe = thing(scene, 'p-1')
      sayMoved(events, foe, true)
      sayHit(events, { target: foe, source: hero(scene, 'me'), amount: 2 })
      expect(said).toStrictEqual([
        { who: { placementId: 'p-1' }, yields: true },
        { target: { placementId: 'p-1' }, source: { playerId: 'me' }, amount: 2 },
      ])
    })
  })
}
