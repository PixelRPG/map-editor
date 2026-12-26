import { describe, expect, it } from '@gjsify/unit'
import { ActionsComponent, ColliderComponent, type Entity, MotionComponent, PointerComponent } from 'excalibur'
import { PlacementIdComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

type Game = Awaited<ReturnType<typeof open>>

const placed = ({ entities }: Game) => entities().filter((entity) => entity.has(PlacementIdComponent))
const ids = (game: Game) => placed(game).map((entity) => entity.get(PlacementIdComponent)?.id)

/** Every thing that comes into the world of the scene from now on, whoever builds it. */
function arrivals(scene: MapScene): string[] {
  const told: string[] = []
  scene.world.query([PlacementIdComponent]).entityAdded$.subscribe((thing) => {
    told.push(thing.get(PlacementIdComponent).id)
  })
  return told
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the things of a map on the way into a run', async () => {
    await it('are there for an editor as soon as the project is', async () => {
      expect(ids(await open())).toStrictEqual(['counter', 'caller'])
    })

    await it('are built by the run where it begins at once, and not before', async () => {
      const game = await open(undefined, { playsAtOnce: true })
      expect(ids(game)).toStrictEqual([])
      const told = arrivals(game.scene())
      expect(await game.engine.newGame()).toBe(true)
      expect(ids(game)).toStrictEqual(['counter', 'caller'])
      expect(told).toStrictEqual(['counter', 'caller'])
      expect(game.heroes().length).toBe(1)
      game.engine.setRuntimeMode(false)
      expect(ids(game)).toStrictEqual(['counter', 'caller'])
    })

    await it('are built once for a run that follows on another', async () => {
      const game = await open()
      await game.engine.newGame()
      const first = placed(game)
      const told = arrivals(game.scene())
      await game.engine.newGame()
      expect(told).toStrictEqual(['counter', 'caller'])
      expect(ids(game)).toStrictEqual(['counter', 'caller'])
      expect(placed(game).some((entity) => first.includes(entity))).toBe(false)
    })
  })

  await describe('what is computed for a thing in every step', async () => {
    await it('is nothing for one that stands, and its speed for one that can move', async () => {
      const game = await open(({ room }) => {
        room.objectPlacements = [place('counter', 0), place('h1', 1)]
      })
      const [stands, walks] = placed(game)
      const has = (thing: Entity) => [
        thing.has(ColliderComponent),
        thing.has(PointerComponent),
        thing.has(ActionsComponent),
        thing.has(MotionComponent),
      ]
      expect(has(stands)).toStrictEqual([false, false, false, false])
      expect(has(walks)).toStrictEqual([false, false, false, true])
    })
  })
}
