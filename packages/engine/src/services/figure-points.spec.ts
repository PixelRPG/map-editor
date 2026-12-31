/** Where a hand and a head are, read off the picture. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Animation } from 'excalibur'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { CharacterDefinition } from '../types/data/index.ts'
import { buildHero } from './build-hero.ts'
import { drawnSprite } from './drawn-sprite.fixture.ts'
import { figurePoints, pointsOf } from './figure-points.ts'

/** Hair, a face, arms that stick out, and legs; a stick in its right hand would be at the left edge. */
const STANDS = ['........', '..##....', '..###...', '..##....', '.#####..', '..##....', '..##....', '........']
/** The same with its head a pixel lower. */
const STEPS = ['........', '........', '..##....', '..###...', '.#####..', '..##....', '.#.#....', '........']

function sheet(rows: readonly string[]) {
  const width = rows[0].length
  return { width, words: Uint32Array.from(rows.join(''), (dot) => (dot === '#' ? 0xff000000 : 0)) }
}

const AREA = { x: 0, y: 0, width: 8, height: 8 }

export default async () => {
  await describe('the points of a figure', async () => {
    await it('are the top and the foot of what is drawn, and the edge of it three quarters down', async () => {
      const points = pointsOf(sheet(STANDS), AREA, 'down')
      expect(points).toStrictEqual({
        head: { x: 3.5, y: 1 },
        hand: { x: 2, y: 5.5 },
        feet: { x: 3.5, y: 7 },
        headWidth: 3,
        isHandBehind: false,
      })
    })

    await it('have the right hand, or the one in front of somebody seen from the side', async () => {
      const hand = (facing: 'up' | 'down' | 'left' | 'right') => {
        const points = pointsOf(sheet(STANDS), AREA, facing)
        return [points?.hand.x, points?.isHandBehind]
      }
      expect([hand('down'), hand('left'), hand('right'), hand('up')]).toStrictEqual([
        [2, false],
        [2, false],
        [4, false],
        [4, true],
      ])
    })

    await it('are where one sees them in a picture that is drawn the other way round', async () => {
      const points = pointsOf(sheet(STANDS), AREA, 'left', true)
      expect([points?.head.x, points?.hand.x]).toStrictEqual([4.5, 4])
    })

    await it('have the middle of the head, whatever sticks out below it', async () => {
      const withTail = STANDS.map((row, y) => (y === 5 ? '..######' : row))
      expect(pointsOf(sheet(withTail), AREA, 'down')?.head).toStrictEqual({ x: 3.5, y: 1 })
    })

    await it('are nowhere in an empty picture', async () => {
      expect(pointsOf(sheet(['..', '..']), { x: 0, y: 0, width: 2, height: 2 }, 'down')).toBe(null)
    })

    await it('go up and down with the head in each step, for they come from how somebody stands', async () => {
      if (typeof document === 'undefined') return
      const animation = (rows: string[]) => new Animation({ frames: [{ graphic: drawnSprite(rows), duration: 100 }] })
      const [stands, walks] = [animation(STANDS), animation(STEPS)]
      const hero = new Actor({ width: 8, height: 8 })
      hero.addComponent(new PlayerActorComponent({ 'idle-down': stands, 'walk-down': walks }, 'down', 0, 'idle-down'))
      hero.graphics.use(stands)
      expect(figurePoints(hero)).toStrictEqual({
        head: { x: -0.5, y: -3 },
        hand: { x: -2, y: 1.5 },
        feet: { x: -0.5, y: 3 },
        headWidth: 3,
        isHandBehind: false,
      })
      hero.graphics.use(walks)
      const { head, hand } = figurePoints(hero)
      expect([head.y, hand.y]).toStrictEqual([-2, 2.5])
    })

    await it('are where somebody put them on the sheet, and go up and down with the head all the same', async () => {
      if (typeof document === 'undefined') return
      const animation = (rows: string[], flipHorizontal = false) => {
        const graphic = drawnSprite(rows)
        graphic.flipHorizontal = flipHorizontal
        return new Animation({ frames: [{ graphic, duration: 100 }] })
      }
      const [stands, walks] = [animation(STANDS), animation(STEPS)]
      const [left, right] = [animation(STANDS), animation(STANDS, true)]
      const hero = new Actor({ width: 8, height: 8 })
      const pc = new PlayerActorComponent(
        { 'idle-down': stands, 'walk-down': walks, 'idle-left': left, 'idle-right': right },
        'down',
        0,
        'idle-down',
      )
      pc.points = { down: { head: { x: 1, y: 2 } }, left: { hand: { x: -3, y: 4.5 } } }
      hero.addComponent(pc)
      hero.graphics.use(stands)
      const seen = (facing?: 'left' | 'right') => {
        const { head, hand } = figurePoints(hero, facing)
        return [head.x, head.y, hand.x, hand.y]
      }
      // The hand is still the guess, the head is one lower than what is drawn there.
      expect(seen()).toStrictEqual([1, -2, -2, 1.5])
      expect([seen('left').slice(2), seen('right').slice(2)]).toStrictEqual([
        [-3, 0.5],
        [3, 0.5],
      ])
      hero.graphics.use(walks)
      expect(seen()).toStrictEqual([1, -1, -2, 2.5])
    })

    await it('come to a hero with the sheet they wear, and not with a figure nobody drew', async () => {
      if (typeof document === 'undefined') return
      const points = { down: { hand: { x: -3, y: 4.5 } } }
      const mapResource = {
        mapData: { layers: [] },
        getSpriteSetResource: () => undefined,
        getTileMapForPlane: () => undefined,
      } as unknown as MapResource
      const wears = (spriteSet?: SpriteSetResource) => {
        const character = { id: 'h', name: 'h', kind: 'hero', spriteSetId: 'child' } as CharacterDefinition
        const hero = buildHero('p', { tileX: 0, tileY: 0 }, { mapResource, character, spriteSet, library: [] })
        return hero.get(PlayerActorComponent).points
      }
      const sheet = {
        data: { id: 'child', characterAnimations: [], points },
        sprites: {},
      } as unknown as SpriteSetResource
      expect([wears(sheet), wears()]).toStrictEqual([points, null])
    })

    await it('are the middle of somebody without a picture', async () => {
      expect(figurePoints(new Actor()).hand).toStrictEqual({ x: 0, y: 0 })
    })
  })
}
