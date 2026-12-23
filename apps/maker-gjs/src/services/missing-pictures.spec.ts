import { describe, expect, it } from '@gjsify/unit'
import type { MissingPicture } from '@pixelrpg/engine'
import { MissingPictures, type PictureSource } from './missing-pictures.ts'

/** Pictures that are missing until their id is in `good`. */
function source(ids: string[], good: Set<string>): PictureSource {
  let missing = ids
  return {
    missingPictures: () =>
      missing.map((id): MissingPicture => ({ spriteSetId: id, name: id.toUpperCase(), file: `${id}.png` })),
    retryMissingPictures: async () => {
      const before = missing.length
      missing = missing.filter((id) => !good.has(id))
      return missing.length < before
    },
  }
}

function setup(project: PictureSource, canvas: PictureSource | null = null) {
  const said: string[] = []
  const pictures = new MissingPictures({
    project: () => project,
    canvas: () => canvas,
    report: (missing) => said.push(`missing ${missing.map((m) => m.name).join(' ')}`),
    withdraw: () => said.push('-'),
    picturesBack: (count) => said.push(`back ${count}`),
  })
  return { pictures, said }
}

const none = new Set<string>()

export default async () => {
  await describe('MissingPictures', async () => {
    await it('says nothing while every picture is there', async () => {
      const { pictures, said } = setup(source([], none), source([], none))
      pictures.projectOpened()
      pictures.mapOpened(['water'])
      expect(said).toStrictEqual(['-', '-'])
    })

    await it('names each picture once, though project and canvas both miss it', async () => {
      const { pictures, said } = setup(source(['water'], none), source(['water'], none))
      pictures.mapOpened(['water'])
      expect(said).toStrictEqual(['-', 'missing WATER'])
    })

    await it('stays quiet on a map that is not drawn with the picture', async () => {
      const { pictures, said } = setup(source(['water'], none), source(['water'], none))
      pictures.projectOpened()
      pictures.mapOpened(['grass'])
      expect(said).toStrictEqual(['-', 'missing WATER', '-'])
    })

    await it('says what only the canvas misses, even when it is no tileset of the map', async () => {
      const { pictures, said } = setup(source([], none), source(['hero'], none))
      pictures.mapOpened(['grass'])
      expect(said).toStrictEqual(['-', 'missing HERO'])
    })

    await it('says what is back, and what still is not', async () => {
      const good = new Set(['water'])
      const { pictures, said } = setup(source(['water', 'grass'], good), source(['water'], good))
      await pictures.retry()
      expect(said).toStrictEqual(['-', 'back 1', '-', 'missing GRASS'])
    })

    await it('answers a retry that did not help', async () => {
      const { pictures, said } = setup(source(['water'], none))
      await pictures.retry()
      expect(said).toStrictEqual(['-', '-', 'missing WATER'])
    })
  })
}
