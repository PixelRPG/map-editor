import { describe, expect, it } from '@gjsify/unit'

import type { GameProjectData, MapData, SpriteSetData } from '../types/index.ts'

import { isPlainFilename, staysInProject } from './project-paths.ts'
import {
  applyProjectSnapshot,
  PROJECT_SNAPSHOT_VERSION,
  type ProjectSnapshot,
  parseProjectSnapshot,
} from './project-snapshot.ts'

type Part = Record<string, unknown>

/** A game as the maker writes it, with every kind of path one can have. */
function game(project: Part = {}, map: Part = {}, set: Part = {}): ProjectSnapshot {
  return {
    version: PROJECT_SNAPSHOT_VERSION,
    projectFilename: 'game-project.json',
    project: {
      version: '1.0.0',
      id: 'demo',
      name: 'Demo',
      startup: { initialMapId: 'cave', title: { image: { id: 't', type: 'image', path: 'ui/title.png' } } },
      maps: [{ id: 'cave', type: 'map', path: './maps/cave.json' }],
      spriteSets: [{ id: 'rocks', type: 'spriteset', path: './spritesets/rocks.json', firstGid: 1 }],
      sounds: [
        { id: 'step', name: 'Step', kind: 'sfx', path: 'builtin:step' },
        { id: 'own', name: 'Own', kind: 'sfx', path: 'sounds/own.ogg', licenseFile: './sounds/own.txt' },
      ],
      ui: { skin: { base: 'plain', image: { id: 'windows', type: 'image', path: 'ui/skin-1.png' } } },
      ...project,
    } as unknown as GameProjectData,
    maps: [
      {
        path: './maps/cave.json',
        data: {
          version: '1.0.0',
          id: 'cave',
          name: 'Cave',
          columns: 2,
          rows: 2,
          tileWidth: 16,
          tileHeight: 16,
          layers: [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites: [] }],
          spriteSets: [{ id: 'rocks', type: 'spriteset', path: '../spritesets/rocks.json', firstGid: 1 }],
          ...map,
        } as unknown as MapData,
      },
    ],
    spriteSets: [
      {
        path: './spritesets/rocks.json',
        data: {
          version: '1.0.0',
          id: 'rocks',
          name: 'Rocks',
          image: { id: 'main', type: 'image', path: 'rocks.png' },
          columns: 1,
          rows: 1,
          spriteWidth: 16,
          spriteHeight: 16,
          sprites: [{ id: 0, col: 0, row: 0 }],
          ...set,
        } as unknown as SpriteSetData,
        images: [],
      },
    ],
  }
}

/** How a snapshot is received, and how often it wrote a file before it was refused. */
async function outcome(snapshot: ProjectSnapshot) {
  let parsed = true
  try {
    parseProjectSnapshot(JSON.stringify(snapshot))
  } catch {
    parsed = false
  }
  let applied = true
  let writes = 0
  const write = async () => void writes++
  try {
    await applyProjectSnapshot(snapshot, '/copy', write, (...parts) => parts.join('/'), write)
  } catch {
    applied = false
  }
  return { parsed, applied, wrote: writes > 0 }
}

const TAKEN = { parsed: true, applied: true, wrote: true }
const REFUSED = { parsed: false, applied: false, wrote: false }
const OUTSIDE = [
  '../../x.json',
  '/x.json',
  'C:/x.json',
  'a\\x.json',
  'a/../../x.json',
  'https://a.example/x.json',
  'a\0b',
]

export default async () => {
  await describe('the paths inside a received project', async () => {
    await it('takes every path a game of the maker has', async () => {
      expect(await outcome(game())).toStrictEqual(TAKEN)
      for (const path of ['data:image/png;base64,AAAA', 'https://a.example/rocks.png', '../pictures/rocks.png']) {
        expect(await outcome(game({}, {}, { image: { id: 'main', type: 'image', path } }))).toStrictEqual(TAKEN)
      }
      expect(
        await outcome(game({ sounds: undefined, ui: undefined, startup: { initialMapId: 'cave' } })),
      ).toStrictEqual(TAKEN)
    })

    const picture = (path: string) => ({ id: 'p', type: 'image', path })
    const places: Array<[string, (path: string) => ProjectSnapshot]> = [
      ['a map', (path) => game({ maps: [{ id: 'cave', type: 'map', path }] })],
      ['a picture set', (path) => game({ spriteSets: [{ id: 'rocks', type: 'spriteset', path, firstGid: 1 }] })],
      ['a sound', (path) => game({ sounds: [{ id: 's', name: 'S', kind: 'sfx', path }] })],
      [
        'the licence of a sound',
        (path) => game({ sounds: [{ id: 's', name: 'S', kind: 'sfx', path: 'a.ogg', licenseFile: path }] }),
      ],
      ['the window picture', (path) => game({ ui: { skin: { base: 'plain', image: picture(path) } } })],
      ['the title picture', (path) => game({ startup: { initialMapId: 'cave', title: { image: picture(path) } } })],
      ['the picture set of a map', (path) => game({}, { spriteSets: [{ id: 'rocks', path, firstGid: 1 }] })],
    ]
    for (const [what, make] of places) {
      await it(`refuses ${what} outside the project`, async () => {
        for (const path of OUTSIDE) expect(await outcome(make(path))).toStrictEqual(REFUSED)
      })
    }

    await it('refuses the picture of a set outside the project, or on the disk of the other computer', async () => {
      for (const path of ['../../x.png', '/x.png', 'file:///x.png']) {
        expect(await outcome(game({}, {}, { image: picture(path) }))).toStrictEqual(REFUSED)
      }
    })

    await it('refuses an id that is no file name', async () => {
      for (const id of ['../x', 'a/b', '', 7, undefined]) {
        for (const snapshot of [
          game({
            maps: [
              { id: 'cave', path: 'maps/cave.json', type: 'map' },
              { id, path: 'maps/b.json', type: 'map' },
            ],
          }),
          game({ spriteSets: [{ id, type: 'spriteset', path: 'spritesets/rocks.json', firstGid: 1 }] }),
          game({}, { id }),
          game({}, { spriteSets: [{ id, path: '../spritesets/rocks.json', firstGid: 1 }] }),
          game({}, {}, { id }),
        ]) {
          expect(await outcome(snapshot)).toStrictEqual(REFUSED)
        }
      }
    })
  })

  await describe('staysInProject', async () => {
    await it('lets a path climb as far as the project folder', async () => {
      expect(staysInProject('maps', '../spritesets/a.json')).toBe(true)
      expect(staysInProject('./maps/deep', '../../a.json')).toBe(true)
      expect(staysInProject('maps', '../../a.json')).toBe(false)
      expect(staysInProject('', '../a.json')).toBe(false)
      expect(staysInProject('maps', '..')).toBe(false)
      expect(staysInProject('maps', '%2e%2e/%2e%2e/a.json')).toBe(false)
    })
  })

  await describe('isPlainFilename', async () => {
    await it('accepts ordinary ids', async () => {
      for (const id of ['hero', 'hero-2', 'hero.png']) expect(isPlainFilename(id)).toBe(true)
    })

    await it('rejects separators, traversal, NUL and the empty string', async () => {
      for (const id of ['', '..', '../../etc/passwd', 'sub/dir', 'back\\slash', 'nul\0byte', 'he..ro']) {
        expect(isPlainFilename(id)).toBe(false)
      }
    })
  })
}
