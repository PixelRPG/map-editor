/** The sheets of a project are read side by side, and which file is quicker changes nothing. */

import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, SpriteSetData } from '../types/data/index.ts'
import { GameProjectResource } from './GameProjectResource.ts'
import { SpriteSetResource } from './SpriteSetResource.ts'

const IDS = ['ground', 'plum', 'water']

/**
 * Load a project whose sheets are read when the spec says so: all reads that
 * began before the first one ended are in `begun`, then they end from the last
 * to the first, those in `broken` with an error.
 */
async function loadLastFirst(broken: string[] = []) {
  const begun: string[] = []
  const ends = new Map<string, () => void>()
  const read = new Map(IDS.map((id) => [id, new Promise<void>((resolve) => ends.set(id, resolve))]))
  const { load } = SpriteSetResource.prototype
  SpriteSetResource.prototype.load = async function (this: SpriteSetResource) {
    const id = this.path.split('/').pop()?.replace('.json', '') ?? ''
    begun.push(id)
    await read.get(id)
    if (broken.includes(id)) throw new Error(id)
    return {} as SpriteSetData
  }
  const resource = new GameProjectResource('/none/game-project.json', {
    projectData: {
      startup: { initialMapId: 'none' },
      maps: [],
      spriteSets: IDS.map((id) => ({ id, path: `./${id}.json`, type: 'spriteset', firstGid: 1 })),
    } as unknown as GameProjectData,
  })
  try {
    const failure = resource.load().catch((error: Error) => error.message)
    for (let turn = 0; turn < 20; turn++) await Promise.resolve()
    const together = [...begun]
    for (const id of [...IDS].reverse()) {
      ends.get(id)?.()
      for (let turn = 0; turn < 20; turn++) await Promise.resolve()
    }
    return {
      together,
      failure: await failure,
      sheets: [...resource.spriteSets.keys()],
      missing: resource.missingPictures().map(({ spriteSetId }) => spriteSetId),
    }
  } finally {
    SpriteSetResource.prototype.load = load
  }
}

export default async () => {
  await describe('the sheets of a project that is loaded', async () => {
    await it('do not wait for each other, and keep the order of the project', async () => {
      const { together, sheets } = await loadLastFirst()
      expect(together).toStrictEqual(IDS)
      expect(sheets).toStrictEqual(IDS)
    })

    await it('leave the broken ones out, and the game opens', async () => {
      const { failure, sheets, missing } = await loadLastFirst(['plum', 'water'])
      expect(typeof failure).toBe('object')
      expect(sheets).toStrictEqual(['ground'])
      expect(missing).toStrictEqual(['plum', 'water'])
    })
  })
}
