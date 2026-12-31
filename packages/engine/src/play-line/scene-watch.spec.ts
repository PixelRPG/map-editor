import { describe, expect, it } from '@gjsify/unit'
import { Actor, Entity, Scene } from 'excalibur'
import {
  CameraFocusComponent,
  CompanionComponent,
  type DroppedThing,
  DroppedThingComponent,
  PlacementIdComponent,
  PlayerComponent,
  ReturningThingsComponent,
  TriggerFiredComponent,
} from '../components/index.ts'
import type { MapData } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SceneWatch } from './scene-watch.ts'

const IDS = ['well', 'apple', 'door']
const map = {
  id: 'm',
  tileWidth: 16,
  tileHeight: 16,
  objectPlacements: IDS.map((id, tileX) => ({ id, tileX, tileY: 0 })),
} as unknown as MapData

/** The three things of the map at home, with ids of the engine that are far from anything that crosses. */
function scene() {
  const stage = new Scene()
  for (let i = 0; i < 50; i++) new Entity()
  const bodies = Object.fromEntries(
    IDS.map((id, tileX) => {
      const body = new Actor({ x: (tileX + 0.5) * 16, y: 8 })
      body.addComponent(new PlacementIdComponent(id))
      stage.world.add(body)
      return [id, body]
    }),
  )
  return { stage, bodies, watch: new SceneWatch(stage, map) }
}

export default async () => {
  await describe('what is told of a scene', async () => {
    await it('names a placed thing by its place among the ids of the map, never by its id in the engine', async () => {
      const { stage, bodies, watch } = scene()
      bodies.well.addComponent(new TriggerFiredComponent())
      stage.world.remove(bodies.apple, false)
      // Sorted: apple, door, well.
      expect(watch.cast()).toStrictEqual({ away: [0], others: [], fired: [2] })
      // Somebody who is to come back is away like everybody else; when, only the leader needs to know.
      SessionState.set(stage, new ReturningThingsComponent([{ placementId: 'apple', atMs: 99 }]))
      expect(watch.cast()).toStrictEqual({ away: [0], others: [], fired: [2] })
      const told = JSON.stringify([watch.cast(), watch.places(), watch.view()])
      for (const { id } of stage.world.entities) expect(told.includes(String(id))).toBe(false)
    })

    await it('tells who is there once for each change', async () => {
      const { stage, bodies, watch } = scene()
      expect(watch.newCast()).not.toBe(null)
      expect(watch.newCast()).toBe(null)
      bodies.door.addComponent(new TriggerFiredComponent())
      expect(watch.newCast()?.fired).toStrictEqual([1])
      expect(watch.newCast()).toBe(null)
      const hero = new Actor()
      hero.addComponent(new PlayerComponent('player-2'))
      stage.world.add(hero)
      expect(watch.newCast()?.others).toStrictEqual([{ key: 3, is: { hero: 'player-2', number: 1 } }])
      expect(watch.newCast()).toBe(null)
    })

    await it('names a thing that was placed later by its id, with a number above those of the map', async () => {
      const stage = new Scene()
      const built = { ...map, objectPlacements: [...(map.objectPlacements ?? [])] }
      const watch = new SceneWatch(stage, built)
      const stand = (id: string, tileX: number) => {
        const body = new Actor({ x: (tileX + 0.5) * 16, y: 8 })
        body.addComponent(new PlacementIdComponent(id))
        stage.world.add(body)
        return body
      }
      for (const [tileX, id] of IDS.entries()) stand(id, tileX)
      expect([watch.newCast()?.others, watch.since()]).toStrictEqual([[], null])
      // It sorts before every other id, and the others keep their numbers all the same.
      built.objectPlacements.push({ id: 'aaa', tileX: 5, tileY: 0 } as never)
      const first = stand('aaa', 5)
      watch.mapChanged()
      expect(watch.newCast()).toStrictEqual({ away: [], others: [{ key: 3, is: { thing: 'aaa' } }], fired: [] })
      expect(watch.since()).toStrictEqual({ placed: ['aaa'], removed: [] })
      // An edit builds it anew: another body, the same thing, and no place to tell while it is at home.
      stage.world.remove(first, false)
      stand('aaa', 5)
      expect(watch.newCast()).toBe(null)
      expect(watch.places()).toStrictEqual([])
    })

    await it('says who is there again after the map was changed, and knows the new homes', async () => {
      const stage = new Scene()
      const built = { ...map, objectPlacements: (map.objectPlacements ?? []).map((one) => ({ ...one })) }
      const watch = new SceneWatch(stage, built)
      const door = new Actor({ x: 2.5 * 16, y: 8 })
      door.addComponent(new PlacementIdComponent('door'))
      stage.world.add(door)
      expect(watch.newCast()).not.toBe(null)
      expect([watch.newCast(), watch.places()]).toStrictEqual([null, []])
      // Its home is elsewhere now, and it stayed: whoever looks on has to hear where it is.
      built.objectPlacements[2].tileX = 7
      watch.mapChanged()
      expect(watch.newCast()).toStrictEqual({ away: [0, 2], others: [], fired: [] })
      expect(watch.places().map(({ key, x }) => [key, x])).toStrictEqual([[1, 40]])
    })

    await it('says of a friend where they live and of a dropped thing what it is', async () => {
      const { stage, watch } = scene()
      const home = { mapId: 'other', placementId: 'ben', entityId: 'ben' }
      const friend = new Actor()
      const companion = new CompanionComponent(home, 'Ben', 0, { tileX: 0, tileY: 0 })
      friend.addComponent(companion)
      const thing: DroppedThing = { id: 'drop-1', itemId: 'gem', tileX: 1, tileY: 2, layerId: 'ground' }
      const drop = new Actor()
      drop.addComponent(new DroppedThingComponent(thing))
      drop.addComponent(new PlacementIdComponent('drop-1'))
      stage.world.add(friend)
      stage.world.add(drop)
      const [first, second] = watch.cast().others
      expect(first).toStrictEqual({ key: 3, is: { friend: home, hasLeft: !companion.following } })
      expect(second).toStrictEqual({ key: 4, is: { drop: thing } })
    })

    await it('tells the place of whoever has moved, and goes on with it when they are back', async () => {
      const { bodies, watch } = scene()
      expect(watch.places()).toStrictEqual([])
      bodies.door.pos.x += 5
      expect(watch.places().map(({ key, x }) => [key, x])).toStrictEqual([[1, 45]])
      bodies.door.pos.x -= 5
      expect(watch.places().map(({ key, x }) => [key, x])).toStrictEqual([[1, 40]])
    })

    await it('tells a wish of the camera once, and the same one again when it is wished for anew', async () => {
      const { stage, watch } = scene()
      watch.newView()
      SessionState.set(stage, new CameraFocusComponent('m', 4, 5, 300))
      expect(watch.newView()?.focus).toStrictEqual({ tileX: 4, tileY: 5, easeMs: 300 })
      expect(watch.newView()).toBe(null)
      SessionState.set(stage, new CameraFocusComponent('m', 4, 5, 300))
      expect(watch.newView()?.focus?.easeMs).toBe(300)
    })
  })
}
