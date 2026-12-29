/** Cutting the hero's picture at the waterline, on pictures off one shared sheet. */

import { describe, expect, it } from '@gjsify/unit'
import { Animation, type Graphic, ImageSource, Sprite } from 'excalibur'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { buildPlaceholderAnimations } from '../runtime/placeholder-character.ts'
import type { CharacterDefinition, SpriteSetData } from '../types/data/index.ts'
import { buildCharacterAnimations } from '../utils/character.ts'
import { createSprites, createSpriteSheet } from '../resource/spriteset-graphics.ts'
import { sunkAnimation } from './sunk-animation.ts'

/** A sprite's image and the placeholder's canvas need a DOM; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const WIDTH = 16
const HEIGHT = 32

/** A sheet of four pictures with an idle and a walk facing down, as `SpriteSetResource` cuts it. */
function makeSheet(height = HEIGHT, worldHeight?: number): SpriteSetResource {
  const data = {
    id: 'people',
    image: { id: 'main', path: 'people.png' },
    rows: 1,
    columns: 4,
    spriteWidth: WIDTH,
    spriteHeight: height,
    worldHeight,
    sprites: [0, 1, 2, 3].map((id) => ({ id, col: id, row: 0 })),
    characterAnimations: [
      { id: 'idle-down', frames: [{ spriteId: 0, duration: 100 }] },
      { id: 'walk-down', frames: [1, 2, 3].map((spriteId) => ({ spriteId, duration: 100 })) },
    ],
  } as unknown as SpriteSetData
  const sheets = new Map([['main', createSpriteSheet(new ImageSource('people.png'), data)]])
  return { data, sprites: createSprites(data, sheets), animations: {} } as unknown as SpriteSetResource
}

const person = { id: 'p', name: 'P', spriteSetId: 'people' } as unknown as CharacterDefinition
const animationsOf = (sheet: SpriteSetResource) => {
  const built = buildCharacterAnimations(person, sheet)
  if (!built) throw new Error('no animations')
  return built.animations
}
const spriteOf = (graphic: Graphic | undefined) => {
  if (!(graphic instanceof Sprite)) throw new Error('not a sprite')
  return graphic
}
const heights = (animation: Animation | undefined) =>
  animation?.frames.map(({ graphic }) => {
    const sprite = spriteOf(graphic)
    return [sprite.sourceView.height, sprite.destSize.height, sprite.height]
  })

export default async () => {
  await describe('sunkAnimation', async () => {
    if (!DOM_AVAILABLE) return

    await it('leaves the sheet, the picture it was cut from and everyone else on the sheet whole', async () => {
      const sheet = makeSheet()
      const hero = animationsOf(sheet)
      const neighbour = animationsOf(sheet)
      const shared = new Animation({ frames: [{ graphic: sheet.sprites[1], duration: 100 }] })
      const whole = [HEIGHT, HEIGHT, HEIGHT]

      sunkAnimation(shared, 8)
      const walk = hero['walk-down']
      if (walk) sunkAnimation(walk, 8)

      for (const sprite of Object.values(sheet.sprites)) {
        expect([sprite.sourceView.height, sprite.destSize.height, sprite.height]).toStrictEqual(whole)
      }
      expect(heights(walk)).toStrictEqual([whole, whole, whole])
      expect(heights(neighbour['walk-down'])).toStrictEqual([whole, whole, whole])
      expect(heights(animationsOf(sheet)['idle-down'])).toStrictEqual([whole])
    })

    await it('cuts every frame from below and neither squeezes nor moves what is left', async () => {
      const walk = animationsOf(makeSheet())['walk-down']
      if (!walk) throw new Error('no walk')
      const { animation, cutPx } = sunkAnimation(walk, 8)
      expect(cutPx).toBe(8)
      expect(heights(animation)).toStrictEqual([24, 24, 24].map((h) => [h, h, h]))
      expect(animation.frames.map(({ graphic }) => spriteOf(graphic).sourceView.x)).toStrictEqual([16, 32, 48])
      expect(animation.frames.map(({ graphic }) => spriteOf(graphic).sourceView.y)).toStrictEqual([0, 0, 0])
      expect(animation.frames.map(({ duration }) => duration)).toStrictEqual([100, 100, 100])
      expect(animation.width).toBe(WIDTH)
    })

    await it('cuts a drawing that stands smaller than it was drawn at the same line', async () => {
      const walk = animationsOf(makeSheet(192, 24))['walk-down']
      if (!walk) throw new Error('no walk')
      const { animation, cutPx } = sunkAnimation(walk, 6)
      expect(cutPx).toBe(6)
      expect(heights(animation)).toStrictEqual([144, 144, 144].map((h) => [h, 18, 18]))
    })

    await it('never takes more than three tenths of a small picture', async () => {
      const cut = (height: number, sunkPx: number) => {
        const idle = animationsOf(makeSheet(height))['idle-down']
        return idle && sunkAnimation(idle, sunkPx).cutPx
      }
      expect(cut(16, 8)).toBe(4)
      expect(cut(32, 8)).toBe(8)
      expect(cut(48, 8)).toBe(8)
      expect(cut(32, 16)).toBe(9)
      expect(cut(48, 24)).toBe(14)
      expect(cut(16, 7.6)).toBe(4)
      expect(cut(32, 7.6)).toBe(8)
    })

    await it('cuts the placeholder hero, whose frames differ in height', async () => {
      const walk = buildPlaceholderAnimations()['walk-down']
      const { animation, cutPx } = sunkAnimation(walk, 8)
      expect(cutPx).toBe(4)
      expect(animation.frames.map(({ graphic }) => graphic?.height)).toStrictEqual([12, 10])
      expect(walk.frames.map(({ graphic }) => graphic?.height)).toStrictEqual([16, 14])
    })
  })
}
