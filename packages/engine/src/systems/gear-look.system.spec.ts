/** What a hero holds and has on their head is seen on them. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Animation, ImageSource, Scene, Sprite } from 'excalibur'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { type FigureLayer, FigureLayersComponent } from '../components/figure-layers.component.ts'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { GearLookComponent } from '../components/gear-look.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { WornGearComponent } from '../components/worn-gear.component.ts'
import { drawnSprite } from '../services/drawn-sprite.fixture.ts'
import { moveFigure, setFigureLayer, topOf } from '../services/figure-layers.ts'
import type { Facing } from '../types/data/index.ts'
import { GearLookSystem } from './gear-look.system.ts'

const CHILD = Array.from({ length: 16 }, (_, y) => (y < 2 ? '.'.repeat(16) : `...${'#'.repeat(10)}...`))
/** It points up to the left. */
const SPOON = ['##....', '###...', '.##...', '...#..', '....#.', '.....#']
/** Its spout is on the left. */
const CAN = ['........', '...##...', '#..####.', '.######.', '...####.', '...####.']

/** Twelve wide, on a picture with room around it. */
const HAT = ['.'.repeat(16), ...Array.from({ length: 8 }, () => `..${'#'.repeat(12)}..`), '.'.repeat(16)]

function rig() {
  const scene = new Scene()
  const pictures: Record<string, Sprite | undefined> = {
    spoon: drawnSprite(SPOON),
    can: drawnSprite(CAN),
    hat: drawnSprite(HAT),
  }
  const asked: string[] = []
  const system = new GearLookSystem((id) => {
    asked.push(id)
    return pictures[id]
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
const wear = (hero: Actor, head: string) => {
  hero.removeComponent(WornGearComponent, true)
  hero.addComponent(new WornGearComponent({ head }))
}
const onHead = (hero: Actor): FigureLayer | undefined => hero.get(FigureLayersComponent)?.layers.head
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
      expect([heldBy(hero), hero.has(GearLookComponent), hero.has(FigureLayersComponent)]).toStrictEqual([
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
      const swung: FigureLayer = { picture: game.pictures.spoon as Sprite, at: 'middle', x: 0, y: 0 }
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
      const swung: FigureLayer = { picture: game.pictures.spoon as Sprite, at: 'middle', x: 0, y: 0 }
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

    await it('is made once for all who hold it', async () => {
      const game = rig()
      const [hero, other] = [game.hero(), game.hero()]
      hold(hero, 'spoon')
      hold(other, 'spoon')
      for (let i = 0; i < 3; i++) game.step()
      expect(game.asked).toStrictEqual(['spoon'])
      expect(heldBy(hero)?.picture === heldBy(other)?.picture).toBe(true)
    })

    await it('is not there without a picture, and comes when its sheet is in the game and when it is loaded', async () => {
      const game = rig()
      const hero = game.hero()
      const { spoon } = game.pictures
      hold(hero, 'spoon')
      const seen: boolean[] = []
      for (const picture of [undefined, new Sprite({ image: new ImageSource('later.png') }), spoon]) {
        game.pictures.spoon = picture
        for (let i = 0; i < 2; i++) game.step()
        seen.push(heldBy(hero) !== undefined)
      }
      expect(seen).toStrictEqual([false, false, true])
    })

    await it('is gone with the system', async () => {
      const game = rig()
      const hero = game.hero()
      hold(hero, 'spoon')
      game.step()
      game.system.dispose()
      expect([heldBy(hero), hero.has(GearLookComponent)]).toStrictEqual([undefined, false])
    })
  })

  await describe('what a hero has on their head', async () => {
    if (typeof document === 'undefined') return

    await it('is there as long as they wear it, also while they hold something, swim or lie on the ground', async () => {
      const game = rig()
      const hero = game.hero()
      wear(hero, 'hat')
      hold(hero, 'spoon')
      game.step()
      const hat = onHead(hero)
      expect([hat?.at, hat?.isBehind, heldBy(hero)?.at]).toStrictEqual(['head', undefined, 'hand'])
      hero.addComponent(new GroundEffectComponent(1, 4))
      moveFigure(hero, { x: 0, y: 0, turn: 1.5 })
      game.step()
      expect([onHead(hero) === hat, heldBy(hero)]).toStrictEqual([true, undefined])
      hero.removeComponent(WornGearComponent, true)
      game.step()
      expect([onHead(hero), hero.has(GearLookComponent)]).toStrictEqual([undefined, false])
    })

    await it('is as large from every side, also on a head that is narrower from there', async () => {
      const game = rig()
      const hero = game.hero('down')
      const stands = (rows: string[]) => new Animation({ frames: [{ graphic: drawnSprite(rows), duration: 100 }] })
      const narrow = CHILD.map((row) => row.replace('###', '...'))
      hero.removeComponent(PlayerActorComponent, true)
      const pictures = { 'idle-down': stands(CHILD), 'idle-left': stands(narrow) }
      hero.addComponent(new PlayerActorComponent(pictures, 'down', 64, 'idle-down', 0))
      wear(hero, 'hat')
      game.step()
      const front = onHead(hero)?.picture
      hero.get(PlayerActorComponent).facing = 'left'
      game.step()
      expect([front !== undefined, onHead(hero)?.picture === front]).toStrictEqual([true, true])
    })

    await it('lifts what stands over them', async () => {
      const game = rig()
      const hero = game.hero()
      const bare = topOf(hero)
      wear(hero, 'hat')
      game.step()
      expect(topOf(hero) < bare).toBe(true)
    })
  })
}
