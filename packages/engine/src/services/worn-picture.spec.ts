/** Clothes with a sheet of their own: which picture goes with which one of the figure, and where it lies. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Animation, type Sprite } from 'excalibur'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type {
  CharacterAnimation,
  CharacterAnimationRole,
  Facing,
  GameProjectData,
  SpriteSetData,
} from '../types/data/index.ts'
import { read } from '../utils/shipped-game.fixture.ts'
import { drawnSprite } from './drawn-sprite.fixture.ts'
import { sunkAnimation } from './sunk-animation.ts'
import { wornFrame, wornLayer } from './worn-picture.ts'

const role = (id: string, ...cells: (number | string)[]): CharacterAnimation => ({
  id,
  // `3m` is picture 3 in a mirror.
  frames: cells.map((cell) => ({
    spriteId: Number.parseInt(String(cell), 10),
    duration: 100,
    ...(String(cell).endsWith('m') ? { mirrored: true } : {}),
  })),
})

export default async () => {
  await describe('which picture of clothes goes with one of the figure', async () => {
    const seen = (clothes: CharacterAnimation[], ...of: [Facing, boolean?, number?]) => {
      const frame = wornFrame(clothes, ...of)
      return frame && [`${frame.spriteId}${frame.mirrored ? 'm' : ''}`, frame.isOfStep]
    }

    await it('is the one of the same role and the same step, whatever its cell', async () => {
      const clothes = [role('walk-down', 7, 2, 7, 5), role('idle-down', 9)]
      expect(seen(clothes, 'down')).toStrictEqual(['9', false])
      expect([0, 1, 2, 3].map((step) => seen(clothes, 'down', true, step))).toStrictEqual([
        ['7', true],
        ['2', true],
        ['7', true],
        ['5', true],
      ])
    })

    await it('is the standing one in every step when there is no other, and the first step for somebody who stands', async () => {
      expect(seen([role('idle-up', 4)], 'up', true, 3)).toStrictEqual(['4', false])
      expect(seen([role('walk-up', 4, 5)], 'up')).toStrictEqual(['4', false])
      expect(seen([role('idle-up', 4), role('walk-up', 4, 4)], 'up', true, 1)).toStrictEqual(['4', false])
    })

    await it('is the other side in a mirror where a side is not drawn', async () => {
      const left = [role('idle-left', 3), role('walk-left', 3, '4m')]
      expect(seen(left, 'right')).toStrictEqual(['3m', false])
      expect(seen(left, 'right', true, 1)).toStrictEqual(['4', true])
      expect(seen([role('idle-right', 6)], 'left')).toStrictEqual(['6m', false])
      expect(seen([...left, role('idle-right', 6)], 'right')).toStrictEqual(['6', false])
    })

    await it('is none for the front or the back of clothes without one', async () => {
      const left = [role('idle-left', 3), role('idle-down')]
      expect([seen(left, 'down'), seen(left, 'up', true, 1), seen([], 'left')]).toStrictEqual([null, null, null])
    })
  })

  await describe('clothes on a figure', async () => {
    if (typeof document === 'undefined') return

    const HEIGHT = 16
    /** A child whose head begins in row `top`. */
    const child = (top: number) =>
      drawnSprite(Array.from({ length: HEIGHT }, (_, y) => (y < top ? '.'.repeat(16) : `...${'#'.repeat(10)}...`)))
    const moving = (...tops: number[]) =>
      new Animation({ frames: tops.map((top) => ({ graphic: child(top), duration: 100 })) })
    const clothesOf = (...roles: CharacterAnimation[]) =>
      ({
        data: { characterAnimations: roles },
        sprites: Object.fromEntries([0, 1, 2].map((id) => [id, child(10)])),
      }) as unknown as SpriteSetResource

    const wears = (sheet: SpriteSetResource, sunkPx = 0) => {
      const pictures: Partial<Record<CharacterAnimationRole, Animation>> = {
        'idle-down': moving(3),
        'walk-down': moving(3, 2, 3, 2),
      }
      const figure = new Actor({ width: 16, height: HEIGHT })
      const hero = new PlayerActorComponent(pictures, 'down', 64, 'idle-down', 0)
      figure.addComponent(hero)
      const layer = wornLayer(sheet, 'down')
      return (shown: 'idle-down' | 'walk-down', step = 0) => {
        const whole = pictures[shown] as Animation
        const animation = sunkPx ? sunkAnimation(whole, sunkPx).animation : whole
        hero.currentRole = shown
        figure.graphics.use(animation)
        animation.goToFrame(step)
        return layer?.ofStep?.(figure) ?? null
      }
    }

    await it('lie on it, and go up with its head in a step', async () => {
      const at = wears(clothesOf(role('idle-down', 0)))
      expect([at('idle-down')?.y, ...[0, 1, 2, 3].map((step) => at('walk-down', step)?.y)]).toStrictEqual([
        0, 0, -1, 0, -1,
      ])
    })

    await it('stay where they were drawn when they were drawn for the step', async () => {
      const at = wears(clothesOf(role('idle-down', 0), role('walk-down', 0, 1, 0, 2)))
      expect([0, 1, 2, 3].map((step) => at('walk-down', step)?.y)).toStrictEqual([0, 0, 0, 0])
    })

    await it('end where the figure ends in the water, and their upper edge stays', async () => {
      for (const [clothes, lift] of [
        [clothesOf(role('idle-down', 0)), 1],
        [clothesOf(role('idle-down', 0), role('walk-down', 0, 1)), 0],
      ] as const) {
        const at = wears(clothes, 3)('walk-down', 1)
        const picture = at?.picture as Sprite
        const top = (at?.y ?? 0) - picture.height / 2
        expect([top, top + picture.height, picture.sourceView.height]).toStrictEqual([
          -8 - lift,
          8 - 3,
          HEIGHT - 3 + lift,
        ])
      }
    })

    await it('leave the pictures of the sheet whole', async () => {
      const sheet = clothesOf(role('idle-down', 0))
      wears(sheet, 3)('idle-down')
      expect(sheet.sprites[0].height).toBe(HEIGHT)
    })

    await it('are made once for each picture', async () => {
      const at = wears(clothesOf(role('idle-down', 0)))
      const first = at('walk-down', 1)
      at('walk-down', 2)
      expect(at('walk-down', 1) === first).toBe(true)
    })

    await it('fit the figures of the harvest they were drawn for, from every side', async () => {
      const { items = [], spriteSets = [] } = read<GameProjectData>('harvest/game-project.json')
      const sheetOf = (id: string) => {
        const path = spriteSets.find((set) => set.id === id)?.path.slice(2)
        return path ? read<SpriteSetData>(`harvest/${path}`) : undefined
      }
      const worn = items.flatMap(({ look }) => look?.sheets ?? [])
      expect(worn.length > 0).toBe(true)
      for (const { figure, spriteSetId } of worn) {
        const [own, clothes] = [figure, spriteSetId].map(sheetOf)
        expect(clothes?.kind).toBe('clothes')
        expect([clothes?.spriteWidth, clothes?.spriteHeight]).toStrictEqual([own?.spriteWidth, own?.spriteHeight])
        for (const facing of ['down', 'left', 'right', 'up'] as const) {
          expect(wornFrame(clothes?.characterAnimations ?? [], facing) !== null).toBe(true)
        }
      }
    })

    await it('are none for a side without a picture, or with one that is not on the sheet', async () => {
      expect(wornLayer(clothesOf(role('idle-left', 0)), 'down')).toBe(null)
      expect(wornLayer(clothesOf(role('idle-down', 77)), 'down')).toBe(null)
    })
  })
}
