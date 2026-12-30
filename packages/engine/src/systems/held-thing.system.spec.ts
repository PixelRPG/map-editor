/** What a hero holds is seen in their hand. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, ImageSource, Scene, Sprite } from 'excalibur'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { type FigureLayer, FigureLayersComponent } from '../components/figure-layers.component.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { HeldThingComponent } from '../components/held-thing.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { drawnSprite } from '../services/drawn-sprite.fixture.ts'
import { moveFigure, setFigureLayer } from '../services/figure-layers.ts'
import type { Facing } from '../types/data/index.ts'
import { HeldThingSystem } from './held-thing.system.ts'

const CHILD = Array.from({ length: 16 }, (_, y) => (y < 2 ? '.'.repeat(16) : `...${'#'.repeat(10)}...`))
/** It points up to the left. */
const SPOON = ['##....', '###...', '.##...', '...#..', '....#.', '.....#']
/** Its spout is on the left. */
const CAN = ['........', '...##...', '#..####.', '.######.', '...####.', '...####.']

function rig() {
  const scene = new Scene()
  const pictures = { spoon: drawnSprite(SPOON), can: drawnSprite(CAN) }
  const asked: string[] = []
  const system = new HeldThingSystem((id) => {
    asked.push(id)
    return pictures[id as keyof typeof pictures]
  })
  const hero = (facing: Facing = 'left') => {
    const actor = new Actor({ width: 16, height: 16 })
    actor.addComponent(new PlayerActorComponent({}, facing, 64, `idle-${facing}`, 0))
    actor.graphics.use(drawnSprite(CHILD))
    scene.add(actor)
    return actor
  }
  system.onInitialize(scene.world, scene)
  return { system, hero, pictures, asked, step: () => system.onUpdate(16) }
}

const hold = (hero: Actor, id: string) => {
  hero.removeComponent(EquippedHandComponent, true)
  hero.addComponent(new EquippedHandComponent(id, 1, 400, 0))
}
const heldBy = (hero: Actor): FigureLayer | undefined => hero.get(FigureLayersComponent)?.layers.held

export default async () => {
  await describe('what a hero holds', async () => {
    if (typeof document === 'undefined') return

    await it('is in their hand from the moment they have it until they let go', async () => {
      const game = rig()
      const hero = game.hero()
      game.step()
      expect(heldBy(hero)).toBe(undefined)
      hold(hero, 'spoon')
      game.step()
      expect([heldBy(hero)?.at, heldBy(hero)?.isBehind]).toStrictEqual(['hand', true])
      hero.removeComponent(EquippedHandComponent, true)
      game.step()
      expect([heldBy(hero), hero.has(HeldThingComponent), hero.has(FigureLayersComponent)]).toStrictEqual([
        undefined,
        false,
        false,
      ])
    })

    await it('changes with the thing', async () => {
      const game = rig()
      const hero = game.hero()
      hold(hero, 'spoon')
      game.step()
      const spoon = heldBy(hero)?.picture
      hold(hero, 'can')
      game.step()
      expect([spoon?.width, heldBy(hero)?.picture.width]).toStrictEqual([6, 8])
    })

    await it('is on the side they look to', async () => {
      const game = rig()
      const hero = game.hero('left')
      hold(hero, 'spoon')
      game.step()
      const left = heldBy(hero)
      hero.get(PlayerActorComponent).facing = 'right'
      game.step()
      const right = heldBy(hero)
      expect([left?.isMirrored, right?.isMirrored, (left?.x ?? 0) + (right?.x ?? 1)]).toStrictEqual([false, true, 0])
    })

    await it('is another thing for each hero', async () => {
      const game = rig()
      const [first, second] = [game.hero(), game.hero()]
      hold(first, 'spoon')
      hold(second, 'can')
      game.step()
      expect([heldBy(first)?.picture.width, heldBy(second)?.picture.width]).toStrictEqual([6, 8])
    })

    await it('is left alone while a swing shows it, and back in the frame after', async () => {
      const game = rig()
      const hero = game.hero()
      hold(hero, 'spoon')
      game.step()
      const rest = heldBy(hero)
      const swung: FigureLayer = { picture: game.pictures.spoon, at: 'middle', x: 0, y: 0 }
      setFigureLayer(hero, 'held', swung)
      game.step()
      expect(heldBy(hero) === swung).toBe(true)
      setFigureLayer(hero, 'held', null)
      game.step()
      expect(heldBy(hero) === rest).toBe(true)
    })

    await it('does not take a swing off when the thing changes in the middle of it', async () => {
      const game = rig()
      const hero = game.hero()
      hold(hero, 'spoon')
      game.step()
      const swung: FigureLayer = { picture: game.pictures.spoon, at: 'middle', x: 0, y: 0 }
      setFigureLayer(hero, 'held', swung)
      hold(hero, 'can')
      game.step()
      expect(heldBy(hero) === swung).toBe(true)
    })

    await it('is not seen while they swim or lie on the ground', async () => {
      const game = rig()
      const hero = game.hero()
      hold(hero, 'spoon')
      hero.addComponent(new GroundEffectComponent(1, 4))
      game.step()
      const swims = heldBy(hero)
      hero.removeComponent(GroundEffectComponent, true)
      game.step()
      const stands = heldBy(hero)
      moveFigure(hero, { x: 0, y: 0, turn: 1.5 })
      game.step()
      expect([swims, stands === undefined, heldBy(hero)]).toStrictEqual([undefined, false, undefined])
    })

    await it('is not there for a thing without a picture, and is made once for each', async () => {
      const game = rig()
      const [hero, other] = [game.hero(), game.hero()]
      hold(hero, 'letter')
      for (let i = 0; i < 3; i++) game.step()
      expect([heldBy(hero), game.asked]).toStrictEqual([undefined, ['letter']])
      hold(hero, 'spoon')
      hold(other, 'spoon')
      for (let i = 0; i < 3; i++) game.step()
      expect(game.asked).toStrictEqual(['letter', 'spoon'])
      expect(heldBy(hero)?.picture === heldBy(other)?.picture).toBe(true)
    })

    await it('comes when its sheet is there', async () => {
      const game = rig()
      const hero = game.hero()
      const { spoon } = game.pictures
      game.pictures.spoon = new Sprite({ image: new ImageSource('later.png') })
      hold(hero, 'spoon')
      game.step()
      const before = heldBy(hero)
      game.pictures.spoon = spoon
      game.step()
      expect([before, heldBy(hero)?.at]).toStrictEqual([undefined, 'hand'])
    })

    await it('is gone with the system', async () => {
      const game = rig()
      const hero = game.hero()
      hold(hero, 'spoon')
      game.step()
      game.system.dispose()
      expect([heldBy(hero), hero.has(HeldThingComponent)]).toStrictEqual([undefined, false])
    })
  })
}
