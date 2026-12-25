/** The one file without which there is no game is named when it does not read. */

import { describe, expect, it } from '@gjsify/unit'
import { GameProjectResource } from './GameProjectResource.ts'
import { ProjectFileError } from './project-file.error.ts'

const PROJECT = {
  version: '1.0.0',
  id: 'game',
  name: 'Game',
  startup: { initialMapId: 'hills' },
  maps: [{ id: 'hills', name: 'Hills', path: './maps/hills.json', type: 'map' }],
  spriteSets: [{ id: 'water', path: './spritesets/water.json', type: 'spriteset', firstGid: 1 }],
}
const SPRITE_SET = {
  version: '1.0.0',
  id: 'water',
  name: 'Water',
  spriteWidth: 16,
  spriteHeight: 16,
  columns: 1,
  rows: 1,
  sprites: [],
}
const MAP = {
  version: '1.0.0',
  id: 'hills',
  name: 'Hills',
  tileWidth: 16,
  tileHeight: 16,
  columns: 1,
  rows: 1,
  layers: [{ id: 'ground', name: 'Ground', type: 'tile', visible: true, sprites: [] }],
}

/** Node's `fetch` reads no files, and the files are not the point: these are the texts on the disk. */
async function failureWith(broken: string): Promise<unknown> {
  const texts: Record<string, string> = {
    'game-project.json': JSON.stringify(PROJECT),
    'water.json': JSON.stringify(SPRITE_SET),
    'hills.json': JSON.stringify(MAP),
    [broken]: '{ "version": ',
  }
  const fetch = globalThis.fetch
  globalThis.fetch = (async (url: string) => new Response(texts[String(url).split('/').pop() ?? ''])) as typeof fetch
  try {
    await new GameProjectResource('/game/game-project.json', { headless: true }).load()
    return null
  } catch (error) {
    return error
  } finally {
    globalThis.fetch = fetch
  }
}

export default async () => {
  await describe('a file of the game that does not read', async () => {
    await it('is named', async () => {
      const error = await failureWith('game-project.json')
      expect(error instanceof ProjectFileError).toBe(true)
      expect((error as ProjectFileError).file).toBe('game-project.json')
    })

    // `open-with-missing-files.spec.ts` says what happens instead.
    for (const file of ['water.json', 'hills.json']) {
      await it(`does not keep the game shut: ${file}`, async () => {
        expect(await failureWith(file)).toBeNull()
      })
    }

    await it('is none when all three read', async () => {
      expect(await failureWith('nothing.json')).toBeNull()
    })
  })
}
