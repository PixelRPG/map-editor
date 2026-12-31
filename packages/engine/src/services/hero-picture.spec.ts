/** Which picture a hero shows: with something over the head and without, in water, and from step to step. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Animation } from 'excalibur'
import { GroundEffectComponent } from '../components/ground-effect.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { CharacterAnimation, CharacterDefinition, Facing } from '../types/data/index.ts'
import { buildCharacterAnimations } from '../utils/character.ts'
import { roleFromState } from '../utils/player-input.ts'
import { cellOf, figureSheet, roleOf } from './figure-sheet.fixture.ts'
import { carriedStep, showHero, standHero } from './hero-picture.ts'

const WALKS = [
  roleOf('idle-down', 0),
  roleOf('walk-down', 1, 0, 2, 0),
  roleOf('idle-left', 3),
  roleOf('walk-left', 4, 3),
  roleOf('idle-right', '3m'),
  roleOf('walk-right', '4m', '3m'),
]
/** In a step the head is one higher. */
const TOPS = [4, 3, 3, 4, 3, 4, 3, 3, 4, 4]

function heroWith(...carrying: CharacterAnimation[]) {
  const sheet = figureSheet(TOPS, ...WALKS, ...carrying)
  const built = buildCharacterAnimations({ id: 'h', spriteSetId: 'figure' } as CharacterDefinition, sheet)
  if (!built) throw new Error('no pictures')
  const hero = new Actor({ width: 16, height: 16 })
  const pc = new PlayerActorComponent(built.animations, 'down', 64, 'idle-down', 0)
  pc.carrying = built.carrying
  hero.addComponent(pc)
  standHero(hero, pc)
  return {
    hero,
    pc,
    /** The picture at `step` for somebody who looks that way, with a thing over the head. */
    carries(facing: Facing, isWalking = false, step = 0) {
      pc.hasArmsUp = true
      pc.facing = facing
      showHero(hero, roleFromState(facing, isWalking))
      const { current } = hero.graphics
      if (current instanceof Animation) current.goToFrame(step)
      return cellOf(hero)
    },
  }
}

export default async () => {
  await describe('the picture of a hero', async () => {
    if (typeof document === 'undefined') return

    await it('is the one for carrying while the hands are at a thing, and the usual one after', async () => {
      const { hero, pc, carries } = heroWith(roleOf('carry-down', 5), roleOf('carry-walk-down', 6, 5, 7, 5))
      expect(cellOf(hero)).toBe('0')
      expect([carries('down'), carries('down', true), carries('down', true, 2)]).toStrictEqual(['5', '6', '7'])
      pc.hasArmsUp = false
      showHero(hero)
      expect(cellOf(hero)).toBe('2')
    })

    await it('stays as it is for a figure nobody drew carrying, and for a side without such a picture', async () => {
      expect([heroWith().carries('down'), heroWith().carries('left', true)]).toStrictEqual(['0', '4'])
      const { carries } = heroWith(roleOf('carry-down', 5))
      expect([carries('down'), carries('left'), carries('right')]).toStrictEqual(['5', '3', '3m'])
    })

    await it('is the other side in a mirror where only one is drawn', async () => {
      const { carries } = heroWith(roleOf('carry-left', 8), roleOf('carry-walk-left', 9, 8))
      expect([carries('left'), carries('right'), carries('right', true)]).toStrictEqual(['8', '8m', '9m'])
    })

    await it('goes up and down with the steps where only standing is drawn, and nowhere else', async () => {
      const { hero, carries } = heroWith(
        roleOf('carry-down', 5),
        roleOf('carry-left', 8),
        roleOf('carry-walk-left', 9, 8),
      )
      const steps = [0, 1, 2, 3].map((step) => [carries('down', true, step), carriedStep(hero)])
      expect(steps).toStrictEqual([
        ['5', -1],
        ['5', 0],
        ['5', -1],
        ['5', 0],
      ])
      expect([carries('down'), carriedStep(hero)]).toStrictEqual(['5', 0])
      expect([carries('left', true), carriedStep(hero)]).toStrictEqual(['9', 0])
    })

    await it('goes on with the same step when the thing leaves the hands', async () => {
      const { hero, pc, carries } = heroWith(roleOf('carry-down', 5), roleOf('carry-walk-down', 6, 5, 7, 5))
      carries('down', true, 2)
      pc.hasArmsUp = false
      showHero(hero)
      expect((hero.graphics.current as Animation).currentFrameIndex).toBe(2)
    })

    await it('stops at the waterline with a thing, too', async () => {
      const { hero, carries } = heroWith(roleOf('carry-down', 5))
      hero.addComponent(new GroundEffectComponent(1, 3))
      expect([carries('down'), hero.graphics.current?.height]).toStrictEqual(['5', 13])
      hero.removeComponent(GroundEffectComponent, true)
      expect([carries('down'), hero.graphics.current?.height]).toStrictEqual(['5', 16])
    })
  })
}
