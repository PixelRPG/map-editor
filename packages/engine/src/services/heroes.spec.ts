import { describe, expect, it } from '@gjsify/unit'
import { Actor, Scene } from 'excalibur'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { heroesIn, heroOf, isHeroOf, nearestHero } from './heroes.ts'

const FOOT = 12

function hero(playerId: string, x: number, footY: number): Actor {
  const actor = new Actor({ x, y: footY - FOOT })
  actor.addComponent(new PlayerActorComponent({}, 'down', 96, 'idle-down', FOOT))
  actor.addComponent(new PlayerComponent(playerId))
  return actor
}

export default async () => {
  await describe('whose hero is meant', async () => {
    await it('knows the hero of each player, whoever came first', async () => {
      const scene = new Scene()
      const [ana, ben] = [hero('ana', 0, 0), hero('ben', 0, 0)]
      scene.add(ana)
      scene.add(ben)
      expect([heroOf(scene, 'ana') === ana, heroOf(scene, 'ben') === ben]).toStrictEqual([true, true])
      expect([isHeroOf(ben, 'ben'), isHeroOf(ana, 'ben'), isHeroOf(new Actor(), 'ben')]).toStrictEqual([
        true,
        false,
        false,
      ])
    })

    await it('gives a player without a hero nobody else’s', async () => {
      const scene = new Scene()
      expect(heroOf(scene, 'ana')).toBeNull()
      scene.add(hero('ana', 0, 0))
      expect(heroOf(scene, 'ben')).toBeNull()
    })

    await it('counts the heroes that are there now', async () => {
      const scene = new Scene()
      const ana = hero('ana', 0, 0)
      expect(heroesIn(scene).length).toBe(0)
      scene.add(ana)
      scene.add(new Actor())
      scene.add(hero('ben', 0, 0))
      expect(heroesIn(scene).map((one) => one.get(PlayerComponent)?.playerId)).toStrictEqual(['ana', 'ben'])
      scene.world.entityManager.removeEntity(ana, false)
      expect(heroesIn(scene).map((one) => one.get(PlayerComponent)?.playerId)).toStrictEqual(['ben'])
    })

    await it('measures the nearest from the feet', async () => {
      const [ana, ben] = [hero('ana', 0, 40), hero('ben', 0, 100)]
      const nearest = (y: number) => nearestHero([ana, ben], { x: 0, y })?.get(PlayerComponent)?.playerId
      expect([nearest(69), nearest(71)]).toStrictEqual(['ana', 'ben'])
      // Just as near to both.
      expect(nearest(70)).toBe('ana')
      expect([nearestHero([], { x: 0, y: 0 }), nearestHero([ben], { x: 0, y: 0 }) === ben]).toStrictEqual([null, true])
    })
  })
}
