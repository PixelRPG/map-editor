import { describe, expect, it } from '@gjsify/unit'
import type { ImageSource } from 'excalibur'
import type { SpriteSetData } from '../types/index.ts'
import { MovingSprite } from '../services/moving-sprite.ts'
import { SpriteSetFormat } from '../format/SpriteSetFormat.ts'
import { GameProjectResource } from './GameProjectResource.ts'
import { SpriteSetResource } from './SpriteSetResource.ts'

const DATA: SpriteSetData = {
  version: '1.0.0',
  id: 'water',
  name: 'Water',
  image: { id: 'water-image', path: 'pictures/water.png', type: 'image' },
  spriteWidth: 16,
  spriteHeight: 16,
  columns: 2,
  rows: 1,
  sprites: [
    { id: 0, col: 0, row: 0 },
    { id: 1, col: 1, row: 0 },
  ],
}

/** As much of a loaded picture as cutting sprites out of it asks for; Node has no `Image`. */
const PICTURE = { ready: new Promise(() => {}), width: 32, height: 16 } as unknown as ImageSource

/** A set whose picture fails until `file.good` says otherwise. The decoder itself is not under test. */
function setWithFile(file: { good: boolean }, data = DATA): SpriteSetResource {
  const set = new SpriteSetResource('/game/spritesets/water.json', { inlineData: data })
  Object.assign(set, {
    loadImage: async () => {
      if (!file.good) throw new Error('not a picture')
      return PICTURE
    },
  })
  return set
}

export default async () => {
  await describe('a sprite set whose picture did not load', async () => {
    await it('says so, and keeps what it knows about its tiles', async () => {
      const set = setWithFile({ good: false })
      await set.load()
      expect(set.pictureMissing).toBe(true)
      expect(set.data.sprites.length).toBe(2)
      expect(Object.keys(set.sprites).length).toBe(0)
    })

    await it('gets its sprites in the same object when the picture loads later', async () => {
      const file = { good: false }
      const set = setWithFile(file)
      await set.load()
      expect(await set.retryPicture()).toBe(false)
      file.good = true
      expect(await set.retryPicture()).toBe(true)
      expect(set.pictureMissing).toBe(false)
      expect(Object.keys(set.sprites)).toStrictEqual(['0', '1'])
    })

    await it('is fine without a picture when it names none', async () => {
      const { image: _none, ...bare } = DATA
      const set = setWithFile({ good: false }, bare as SpriteSetData)
      await set.load()
      expect(set.pictureMissing).toBe(false)
    })
  })

  await describe('how large the pictures of a sheet stand', async () => {
    const sizes = (set: SpriteSetResource) => [
      ...Object.values(set.sprites).map(({ width, height }) => [width, height]),
      ...(set.animations.swim?.frames ?? []).map(({ graphic }) => [graphic?.width, graphic?.height]),
    ]
    const swimming = { ...DATA, animations: [{ id: 'swim', name: 'Swim', frames: [{ spriteId: 1, duration: 100 }] }] }

    await it('is what the sheet says', async () => {
      const set = setWithFile({ good: true }, { ...swimming, worldHeight: 32 } as unknown as SpriteSetData)
      await set.load()
      expect(sizes(set)).toStrictEqual([32, 32, 32].map((edge) => [edge, edge]))
    })

    await it('follows a new choice in the sprites that are already cut', async () => {
      const set = setWithFile({ good: true }, swimming as unknown as SpriteSetData)
      await set.load()
      expect(sizes(set)).toStrictEqual([16, 16, 16].map((edge) => [edge, edge]))
      expect(set.takeSize(undefined)).toBe(false)
      expect(set.takeSize(48)).toBe(true)
      expect(sizes(set)).toStrictEqual([48, 48, 48].map((edge) => [edge, edge]))
      expect(set.sprites[1]?.sourceView.width).toBe(16)
      expect(set.takeSize(undefined)).toBe(true)
      expect(sizes(set)).toStrictEqual([16, 16, 16].map((edge) => [edge, edge]))
    })
  })

  await describe('a picture that moves by itself', async () => {
    const moves = { frames: [0, 1].map((spriteId) => ({ spriteId, duration: 250 })) }
    const moving = { ...DATA, sprites: DATA.sprites.map((one) => (one.id === 0 ? { ...one, moves } : one)) }
    const isMoving = ({ sprites }: SpriteSetResource) => [0, 1].map((id) => sprites[id] instanceof MovingSprite)

    await it('is cut out as one, and as large as the others', async () => {
      const set = setWithFile({ good: true }, moving)
      await set.load()
      expect(isMoving(set)).toStrictEqual([true, false])
      set.takeSize(48)
      expect([0, 1].map((id) => set.sprites[id].width)).toStrictEqual([48, 48])
    })

    await it('is in the file as it was after a save, also in an app that does not know how it moves', async () => {
      const steps = [
        { id: 'picture', duration: 400 },
        { id: 'a', duration: 200, x: 1, y: 2, colours: { a: '#ffffff' }, rows: ['.a-'] },
      ]
      // The second one is what somebody may think of next year.
      for (const moves of [
        { steps, neighbours: 'wind' },
        { path: [1, 2], steps: 'many' },
      ]) {
        const file = { ...DATA, sprites: [{ id: 0, col: 0, row: 0, moves }] }
        const saved = SpriteSetFormat.serialize(SpriteSetFormat.open(JSON.stringify(file)))
        expect(JSON.parse(saved).sprites[0].moves).toStrictEqual(moves)
      }
    })

    await it('begins and ends while the sheet is loaded', async () => {
      const set = setWithFile({ good: true })
      await set.load()
      const seen = [moving, structuredClone(moving), DATA].map(({ sprites }) => [
        set.takeMovement(sprites),
        isMoving(set),
      ])
      expect(seen).toStrictEqual([
        [true, [true, false]],
        [false, [true, false]],
        [true, [false, false]],
      ])
      expect(set.data).toStrictEqual(DATA)
    })
  })

  await describe('points put right on a sheet', async () => {
    await it('are taken along, also when the last one goes, and the same ones change nothing', async () => {
      const set = setWithFile({ good: true })
      await set.load()
      const points = { down: { hand: { x: 3, y: 9 } } }
      const seen = [points, structuredClone(points), undefined].map((now) => [set.takePoints(now), set.data.points])
      expect(seen).toStrictEqual([
        [true, points],
        [false, points],
        [true, undefined],
      ])
    })
  })

  await describe('more pictures on a sheet', async () => {
    const more = { ...DATA, rows: 2, sprites: [...DATA.sprites, { id: 2, col: 0, row: 1 }] }

    await it('are cut into the same object', async () => {
      const set = setWithFile({ good: true })
      await set.load()
      expect(await set.takePictures(() => ({ ...more, image: undefined }))).toBe(true)
      expect(Object.keys(set.sprites)).toStrictEqual(['0', '1', '2'])
      expect(set.data.image?.id).toBe('water-image')
    })

    await it('keep what was changed on the sheet while the file was read', async () => {
      const set = setWithFile({ good: true })
      await set.load()
      set.data = more
      const reading = set.takePictures()
      set.data = { ...more, name: 'Sea' }
      await reading
      expect([set.data.name, set.data.sprites.length]).toStrictEqual(['Sea', 3])
    })
  })

  await describe('GameProjectResource.missingPictures', async () => {
    await it('names the set and its file, and only while the picture is missing', async () => {
      const file = { good: false }
      const project = new GameProjectResource('/game/game-project.json')
      const [broken, fine] = [setWithFile(file), setWithFile({ good: true })]
      await broken.load()
      await fine.load()
      project.spriteSets.set('water', broken).set('grass', fine)

      expect(project.missingPictures()).toStrictEqual([{ spriteSetId: 'water', name: 'Water', file: 'water.png' }])
      expect(await project.retryMissingPictures()).toBe(false)
      file.good = true
      expect(await project.retryMissingPictures()).toBe(true)
      expect(project.missingPictures()).toStrictEqual([])
    })
  })
}
