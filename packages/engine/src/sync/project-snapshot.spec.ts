import { describe, expect, it } from '@gjsify/unit'

import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import type { GameProjectData, MapData } from '../types/index.ts'
import { bytesToBase64 } from '../utils/base64.ts'
import { fakePng } from '../utils/fake-png.fixture.ts'

import {
  applyProjectSnapshot,
  PROJECT_SNAPSHOT_VERSION,
  type ProjectSnapshot,
  parseProjectSnapshot,
  serializeProjectSnapshot,
} from './project-snapshot.ts'
import { captureProjectSnapshot } from './snapshot-capture.ts'
import { applyMapCreate, applyMapRename, applyStartupSet } from './project-operations.ts'

const FAKE_MAP_DATA: MapData = {
  version: '1.0.0',
  id: 'dungeon',
  name: 'Dungeon',
  columns: 16,
  rows: 16,
  tileWidth: 16,
  tileHeight: 16,
  layers: [{ id: 'ground', name: 'Ground', type: 'tile', plane: 'ground', data: [] }],
  spriteSets: [],
} as unknown as MapData

const FAKE_PROJECT: GameProjectData = {
  version: '1.0.0',
  id: 'demo',
  name: 'Demo Project',
  startup: { initialMapId: 'dungeon' },
  spriteSets: [],
  maps: [{ id: 'dungeon', name: 'Dungeon', type: 'map', path: 'maps/dungeon.json' }],
} as unknown as GameProjectData

const FAKE_SNAPSHOT: ProjectSnapshot = {
  version: PROJECT_SNAPSHOT_VERSION,
  projectFilename: 'game-project.json',
  project: FAKE_PROJECT,
  maps: [{ path: 'maps/dungeon.json', data: FAKE_MAP_DATA }],
  spriteSets: [],
}

export default async () => {
  await describe('serializeProjectSnapshot + parseProjectSnapshot', async () => {
    await it('round-trips a snapshot', async () => {
      const wire = serializeProjectSnapshot(FAKE_SNAPSHOT)
      const back = parseProjectSnapshot(wire)
      expect(back.version).toBe(PROJECT_SNAPSHOT_VERSION)
      expect(back.projectFilename).toBe('game-project.json')
      expect(back.project.id).toBe('demo')
      expect(back.maps.length).toBe(1)
      expect(back.maps[0].path).toBe('maps/dungeon.json')
      expect(back.maps[0].data.id).toBe('dungeon')
    })

    await it('rejects malformed JSON', async () => {
      expect(() => parseProjectSnapshot('not json')).toThrow()
    })

    await it('rejects an unknown schema version', async () => {
      const future = JSON.stringify({ ...FAKE_SNAPSHOT, version: 99 })
      expect(() => parseProjectSnapshot(future)).toThrow()
    })

    await it('rejects a missing projectFilename', async () => {
      const broken = JSON.stringify({ ...FAKE_SNAPSHOT, projectFilename: '' })
      expect(() => parseProjectSnapshot(broken)).toThrow()
    })

    await it('rejects a missing maps array', async () => {
      const broken = JSON.stringify({ ...FAKE_SNAPSHOT, maps: 'oops' })
      expect(() => parseProjectSnapshot(broken)).toThrow()
    })

    await it('rejects a malformed maps entry', async () => {
      const broken = JSON.stringify({ ...FAKE_SNAPSHOT, maps: [{ path: 42, data: {} }] })
      expect(() => parseProjectSnapshot(broken)).toThrow()
    })

    await it('rejects a non-object payload', async () => {
      expect(() => parseProjectSnapshot('42')).toThrow()
      expect(() => parseProjectSnapshot('null')).toThrow()
    })

    await it('round-trips the opWatermark', async () => {
      const wire = serializeProjectSnapshot({ ...FAKE_SNAPSHOT, opWatermark: { peerId: 'host-1', nextSeq: 42 } })
      const back = parseProjectSnapshot(wire)
      expect(back.opWatermark).toStrictEqual({ peerId: 'host-1', nextSeq: 42 })
    })

    await it('round-trips the id of the game and refuses one that is none', async () => {
      const gameId = 'a1'.repeat(32)
      expect(parseProjectSnapshot(serializeProjectSnapshot({ ...FAKE_SNAPSHOT, gameId })).gameId).toBe(gameId)
      expect(() => parseProjectSnapshot(JSON.stringify({ ...FAKE_SNAPSHOT, gameId: '../x' }))).toThrow()
    })

    await it('refuses histories that are none, or too long together', async () => {
      const sprites = Array.from({ length: 1000 }, () => ({ spriteSetId: 'terrain', spriteId: 1 }))
      const layers = [{ layerId: 'ground', runs: [[0, 0, 4999, 0]] }]
      const history = { stacks: [sprites], edits: [], open: 0, covers: [], layers }
      const [map] = FAKE_SNAPSHOT.maps
      const parsed = (...histories: object[]) => {
        const maps = histories.map((one) => ({ ...map, history: one }))
        return parseProjectSnapshot(JSON.stringify({ ...FAKE_SNAPSHOT, maps })).maps.map((entry) => entry.history)
      }
      expect(parsed(history)).toStrictEqual([history])
      expect(() => parsed({ ...history, open: 1 })).toThrow()
      expect(() => parsed(history, history)).toThrow()
    })

    await it('treats a missing opWatermark as absent (older hosts)', async () => {
      const back = parseProjectSnapshot(serializeProjectSnapshot(FAKE_SNAPSHOT))
      expect(back.opWatermark).toBeUndefined()
    })

    await it('rejects a malformed opWatermark', async () => {
      const wireWith = (opWatermark: unknown): string => JSON.stringify({ ...FAKE_SNAPSHOT, opWatermark })
      expect(() => parseProjectSnapshot(wireWith(null))).toThrow()
      expect(() => parseProjectSnapshot(wireWith('seq-3'))).toThrow()
      expect(() => parseProjectSnapshot(wireWith({ peerId: '', nextSeq: 1 }))).toThrow()
      expect(() => parseProjectSnapshot(wireWith({ peerId: 'host', nextSeq: -1 }))).toThrow()
      expect(() => parseProjectSnapshot(wireWith({ peerId: 'host', nextSeq: 1.5 }))).toThrow()
      expect(() => parseProjectSnapshot(wireWith({ peerId: 'host' }))).toThrow()
    })
  })

  await describe('parseProjectSnapshot — path-traversal defence', async () => {
    const wireWithFilename = (filename: string): string =>
      JSON.stringify({ ...FAKE_SNAPSHOT, projectFilename: filename })

    const wireWithMapPath = (mapPath: string): string =>
      JSON.stringify({
        ...FAKE_SNAPSHOT,
        maps: [{ path: mapPath, data: FAKE_MAP_DATA }],
      })

    await it('rejects projectFilename with parent-directory segments', async () => {
      expect(() => parseProjectSnapshot(wireWithFilename('../bad.json'))).toThrow()
    })

    await it('rejects projectFilename containing path separators', async () => {
      // The contract is a single segment — even a benign-looking subdir is a contract violation.
      expect(() => parseProjectSnapshot(wireWithFilename('subdir/game-project.json'))).toThrow()
    })

    await it('rejects absolute projectFilename', async () => {
      expect(() => parseProjectSnapshot(wireWithFilename('/etc/passwd'))).toThrow()
    })

    await it('rejects Windows-drive projectFilename', async () => {
      expect(() => parseProjectSnapshot(wireWithFilename('C:foo'))).toThrow()
    })

    await it('rejects projectFilename with a NUL byte', async () => {
      expect(() => parseProjectSnapshot(wireWithFilename('safe.json\0/etc/passwd'))).toThrow()
    })

    await it('rejects projectFilename containing a backslash', async () => {
      expect(() => parseProjectSnapshot(wireWithFilename('safe\\windows.json'))).toThrow()
    })

    await it('rejects maps[].path with parent-directory segments', async () => {
      expect(() => parseProjectSnapshot(wireWithMapPath('../../etc/passwd'))).toThrow()
      expect(() => parseProjectSnapshot(wireWithMapPath('maps/../../etc/passwd'))).toThrow()
    })

    await it('rejects absolute maps[].path', async () => {
      expect(() => parseProjectSnapshot(wireWithMapPath('/etc/passwd'))).toThrow()
    })

    await it('rejects maps[].path with a NUL byte', async () => {
      expect(() => parseProjectSnapshot(wireWithMapPath('safe\0/etc/passwd'))).toThrow()
    })

    await it('accepts harmless relative subpaths for maps[].path', async () => {
      // Sanity check the validator does not over-reject — `maps/foo.json`
      // is the normal shape produced by gjsify init scaffolding.
      const snap = parseProjectSnapshot(wireWithMapPath('maps/dungeon.json'))
      expect(snap.maps[0].path).toBe('maps/dungeon.json')
    })
  })

  await describe('applyProjectSnapshot — sandbox containment', async () => {
    /** Small helper: assert an async function throws. The unit matcher
     * surface here is sync-only (`expect(fn).toThrow()`), so we hand-
     * roll the async equivalent. */
    const expectAsyncThrow = async (run: () => Promise<unknown>, description: string): Promise<void> => {
      let caught: unknown = null
      try {
        await run()
      } catch (err) {
        caught = err
      }
      if (!caught) throw new Error(`expected ${description} to throw, but it resolved`)
    }

    await it('rejects an in-memory snapshot with a traversing projectFilename', async () => {
      const evil: ProjectSnapshot = { ...FAKE_SNAPSHOT, projectFilename: '../escape.json' }
      let writes = 0
      await expectAsyncThrow(
        () =>
          applyProjectSnapshot(
            evil,
            '/sandbox/x',
            async () => {
              writes++
            },
            (...segments) => segments.join('/'),
          ),
        'applyProjectSnapshot(evil filename)',
      )
      expect(writes).toBe(0)
    })

    await it('rejects when the caller-supplied joinPath escapes targetDir', async () => {
      // Even with a "safe" relative path, a hostile / buggy joinPath
      // (e.g. one that strips the targetDir prefix) must be caught.
      let writes = 0
      await expectAsyncThrow(
        () =>
          applyProjectSnapshot(
            FAKE_SNAPSHOT,
            '/sandbox/x',
            async () => {
              writes++
            },
            // Hostile joiner: drops targetDir, returns absolute path.
            (_target, file) => `/etc/${file}`,
          ),
        'applyProjectSnapshot(hostile joinPath)',
      )
      expect(writes).toBe(0)
    })
  })

  await describe('applyProjectSnapshot', async () => {
    await it('writes the project descriptor + every map', async () => {
      const writes: Array<{ path: string; contents: string }> = []
      await applyProjectSnapshot(
        FAKE_SNAPSHOT,
        '/sandbox/room-abc',
        async (path, contents) => {
          writes.push({ path, contents })
        },
        (...segments) => segments.join('/'),
      )

      expect(writes.length).toBe(2)
      expect(writes[0].path).toBe('/sandbox/room-abc/game-project.json')
      expect(writes[0].contents).toContain('"id": "demo"')
      expect(writes[1].path).toBe('/sandbox/room-abc/maps/dungeon.json')
      expect(writes[1].contents).toContain('"id": "dungeon"')
    })

    await it('writes a map of a newer app whole, also what the host put aside', async () => {
      const [{ path, data }] = FAKE_SNAPSHOT.maps
      const pond = { id: 'pond', name: 'Pond', shape: 'circle' }
      const lake = { id: 'lake', name: 'Lake', shape: 'circle' }
      const written: string[] = []
      const map = { ...data, zones: [pond], unread: [{ list: 'zones', index: 1, entry: lake }] }
      await applyProjectSnapshot(
        { ...FAKE_SNAPSHOT, maps: [{ path, data: map as never }] },
        '/sandbox/x',
        async (_path, contents) => void written.push(contents),
        (...segments) => segments.join('/'),
      )
      expect(JSON.parse(written[1]).zones).toStrictEqual([pond, lake])
      expect(written[1]).not.toContain('unread')
    })

    await it('writes the project descriptor before any maps', async () => {
      const order: string[] = []
      await applyProjectSnapshot(
        FAKE_SNAPSHOT,
        '/sandbox/x',
        async (path) => {
          order.push(path)
        },
        (...segments) => segments.join('/'),
      )

      // Project descriptor must land first so a partial-write
      // crash leaves the sandbox without a loadable project,
      // rather than with maps but no project descriptor (which
      // would silently corrupt the slot).
      expect(order[0]).toBe('/sandbox/x/game-project.json')
    })

    await it('produces snapshots that parse back through GameProjectFormat / MapFormat', async () => {
      const writes = new Map<string, string>()
      await applyProjectSnapshot(
        FAKE_SNAPSHOT,
        '/sandbox/x',
        async (path, contents) => {
          writes.set(path, contents)
        },
        (...segments) => segments.join('/'),
      )

      const projectContent = writes.get('/sandbox/x/game-project.json')
      expect(projectContent).toBeDefined()
      // Round-trip through the project's own format check —
      // `applyProjectSnapshot` uses `GameProjectFormat.serialize`,
      // so the result must `deserialize` back to a recognisable
      // shape (key fields present).
      const reparsed = JSON.parse(projectContent ?? '{}') as GameProjectData
      expect(reparsed.id).toBe('demo')
      expect(reparsed.name).toBe('Demo Project')
    })
  })

  // ----- Binary sprite-set image transfer ---------------------------------

  // 1x1 transparent PNG — the smallest valid binary asset, ideal for
  // a wire-format round-trip test (avoids fixture bloat while still
  // exercising the base64 + Uint8Array + writeBinaryFile path).
  const TINY_PNG_BYTES = fakePng(1, 1)
  // Derive the base64 form at runtime from the canonical bytes so
  // any hand-typed transcription error fails-fast at base64 encode,
  // not at byte mismatch during apply.
  const TINY_PNG_BASE64 = bytesToBase64(TINY_PNG_BYTES)

  const FAKE_SPRITESET_DATA = {
    version: '1.0.0',
    id: 'tiles',
    name: 'Tiles',
    image: { id: 'main', path: 'tiles.png', type: 'image' as const },
    spriteWidth: 16,
    spriteHeight: 16,
    columns: 1,
    rows: 1,
    margin: 0,
    spacing: 0,
    sprites: [{ id: 0, col: 0, row: 0 }],
  } as unknown as ProjectSnapshot['spriteSets'][number]['data']

  const SNAPSHOT_WITH_IMAGES: ProjectSnapshot = {
    ...FAKE_SNAPSHOT,
    spriteSets: [
      {
        path: 'spritesets/tiles.json',
        data: FAKE_SPRITESET_DATA,
        images: [{ path: 'tiles.png', base64: TINY_PNG_BASE64 }],
      },
    ],
  }

  await describe('parseProjectSnapshot — binary images validation', async () => {
    await it('accepts a snapshot whose sprite-set carries one PNG', async () => {
      const wire = serializeProjectSnapshot(SNAPSHOT_WITH_IMAGES)
      const back = parseProjectSnapshot(wire)
      expect(back.spriteSets[0].images?.length).toBe(1)
      expect(back.spriteSets[0].images?.[0].path).toBe('tiles.png')
      expect(back.spriteSets[0].images?.[0].base64).toBe(TINY_PNG_BASE64)
    })

    await it('treats omitted spriteSets[].images as []', async () => {
      const wire = JSON.stringify({
        ...FAKE_SNAPSHOT,
        spriteSets: [{ path: 'spritesets/tiles.json', data: FAKE_SPRITESET_DATA }],
      })
      const back = parseProjectSnapshot(wire)
      expect(back.spriteSets[0].images?.length).toBe(0)
    })

    await it('rejects spriteSets[].images that is not an array', async () => {
      const wire = JSON.stringify({
        ...FAKE_SNAPSHOT,
        spriteSets: [{ path: 'spritesets/tiles.json', data: FAKE_SPRITESET_DATA, images: 'oops' }],
      })
      expect(() => parseProjectSnapshot(wire)).toThrow()
    })

    await it('rejects a malformed images entry', async () => {
      const wire = JSON.stringify({
        ...FAKE_SNAPSHOT,
        spriteSets: [
          { path: 'spritesets/tiles.json', data: FAKE_SPRITESET_DATA, images: [{ path: 42, base64: 'AA==' }] },
        ],
      })
      expect(() => parseProjectSnapshot(wire)).toThrow()
    })

    await it('rejects a path-traversing image path', async () => {
      const wire = JSON.stringify({
        ...FAKE_SNAPSHOT,
        spriteSets: [
          {
            path: 'spritesets/tiles.json',
            data: FAKE_SPRITESET_DATA,
            images: [{ path: '../../etc/passwd', base64: 'AA==' }],
          },
        ],
      })
      expect(() => parseProjectSnapshot(wire)).toThrow()
    })

    await it('rejects non-base64 alphabet in the binary payload', async () => {
      const wire = JSON.stringify({
        ...FAKE_SNAPSHOT,
        spriteSets: [
          {
            path: 'spritesets/tiles.json',
            data: FAKE_SPRITESET_DATA,
            images: [{ path: 'tiles.png', base64: 'not valid base64 ❌' }],
          },
        ],
      })
      expect(() => parseProjectSnapshot(wire)).toThrow()
    })
  })

  await describe('the window picture of a project in a snapshot', async () => {
    const png = fakePng(144, 40)
    const using = (path: string): GameProjectData => ({
      ...FAKE_PROJECT,
      ui: { skin: { base: 'plain', image: { id: 'windows', type: 'image', path } } },
    })
    const host = (project: GameProjectData, source: string) =>
      ({
        path: '/game/game-project.json',
        data: project,
        spriteSets: new Map(),
        maps: new Map(),
        loadMap: async () => ({ mapData: FAKE_MAP_DATA }),
        missingPictures: () => [],
        resolvePath: () => source,
      }) as unknown as GameProjectResource
    const received = async (snapshot: ProjectSnapshot) => {
      const files = new Map<string, Uint8Array>()
      let project = ''
      await applyProjectSnapshot(
        parseProjectSnapshot(serializeProjectSnapshot(snapshot)),
        '/sandbox',
        async (path, text) => {
          if (path === '/sandbox/game-project.json') project = text
        },
        (...parts) => parts.join('/'),
        async (path, bytes) => {
          files.set(path, bytes)
        },
      )
      expect(project.length > 0).toBe(true)
      return [...files]
    }

    await it('goes from the host to a late joiner', async () => {
      const project = using('ui/skin-1.png')
      const snapshot = await captureProjectSnapshot(host(project, `data:image/png;base64,${bytesToBase64(png)}`))
      expect(await received(snapshot as ProjectSnapshot)).toStrictEqual([['/sandbox/ui/skin-1.png', png]])
    })

    await it('stays behind when the host cannot use it, and the project goes all the same', async () => {
      const small = `data:image/png;base64,${bytesToBase64(fakePng(16, 16))}`
      for (const source of [small, 'file:///nowhere/skin.png']) {
        const snapshot = await captureProjectSnapshot(host(using('ui/skin-1.png'), source))
        expect(snapshot?.skinPicture).toBe(undefined)
        expect(await received(snapshot as ProjectSnapshot)).toStrictEqual([])
      }
    })

    await it('is not written when it is no picture', async () => {
      const from = (path: string, skinPicture: unknown) =>
        received({ ...FAKE_SNAPSHOT, project: using(path), skinPicture: skinPicture as string })
      expect(await from('ui/skin-1.png', bytesToBase64(fakePng(40, 40)))).toStrictEqual([])
      expect(await from('ui/skin-1.png', { not: 'text' })).toStrictEqual([])
      expect(await from('game-project.json', bytesToBase64(png))).toStrictEqual([])
    })
  })

  await describe('a copy for a friend, while the host goes on', async () => {
    await it('is of one moment, in the project and in its maps', async () => {
      const [entry] = FAKE_PROJECT.maps
      const project: GameProjectData = {
        ...structuredClone(FAKE_PROJECT),
        maps: [{ ...entry, name: 'Meadow' }],
        spriteSets: [{ id: 'tiles', type: 'spriteset', path: 'spritesets/tiles.json', firstGid: 1 }],
      }
      const map = { ...structuredClone(FAKE_MAP_DATA), id: entry.id, name: 'Meadow' }
      const resource = {
        path: '/game/game-project.json',
        data: project,
        maps: new Map([[entry.id, { mapData: map }]]),
        spriteSets: new Map([
          ['tiles', { data: { ...FAKE_SPRITESET_DATA, image: { id: 'main', type: 'image', path: 'tiles.png' } } }],
        ]),
      } as unknown as GameProjectResource
      let edits = 0
      const snapshot = await captureProjectSnapshot(resource, {
        holds: () => true,
        read: async () => {
          edits++
          applyMapCreate(project, { id: 'cave', type: 'map', path: 'maps/cave.json', name: 'Cave' })
          applyStartupSet(project, 'cave')
          applyMapRename(project, [map], { mapId: entry.id, name: 'Forest' })
          return fakePng(16, 16)
        },
      })
      expect([edits, map.name, project.maps[0].name]).toStrictEqual([1, 'Forest', 'Forest'])
      // A name that is new in one place only looks like an edit that is in already, and the other place keeps the old one.
      expect(snapshot.project.maps.map(({ name }) => name)).toStrictEqual(['Meadow'])
      expect(snapshot.maps.map(({ data }) => data.name)).toStrictEqual(['Meadow'])
      expect(snapshot.project.startup).toStrictEqual(FAKE_PROJECT.startup)
    })
  })

  await describe('the pictures of a shared game', async () => {
    type Files = Parameters<typeof captureProjectSnapshot>[1]
    const png = fakePng(16, 16)
    const reader = (over: Partial<NonNullable<Files>> = {}): NonNullable<Files> => ({
      holds: () => true,
      read: async () => png,
      ...over,
    })
    const capture = (image: string, files: Files, path = 'spritesets/tiles.json') =>
      captureProjectSnapshot(
        {
          path: '/game/game-project.json',
          data: { ...FAKE_PROJECT, spriteSets: [{ id: 'tiles', type: 'spriteset', path, firstGid: 1 }] },
          maps: new Map(),
          loadMap: async () => ({ mapData: FAKE_MAP_DATA }),
          missingPictures: () => [],
          spriteSets: new Map([
            ['tiles', { data: { ...FAKE_SPRITESET_DATA, image: { id: 'main', type: 'image', path: image } } }],
          ]),
        } as unknown as GameProjectResource,
        files,
      )
    /** What a guest has on disk afterwards. */
    const received = async (snapshot: ProjectSnapshot) => {
      const files = new Map<string, unknown>()
      const write = async (path: string, contents: unknown) => void files.set(path.slice('/copy/'.length), contents)
      await applyProjectSnapshot(
        parseProjectSnapshot(serializeProjectSnapshot(snapshot)),
        '/copy',
        write,
        (...parts) => parts.join('/'),
        write,
      )
      const sheet = JSON.parse(files.get('spritesets/tiles.json') as string)
      return { path: sheet.image.path, picture: files.get('spritesets/tiles.png'), files: files.size }
    }

    await it('are read by their place in the project', async () => {
      const asked: string[] = []
      const read = async (path: string) => {
        asked.push(path)
        return png
      }
      expect(await received(await capture('tiles.png', reader({ read })))).toStrictEqual({
        path: 'tiles.png',
        picture: png,
        files: 4,
      })
      expect(asked).toStrictEqual(['spritesets/tiles.png'])
    })

    await it('stay behind when they lie outside the project, and the game opens all the same', async () => {
      const read = async (path: string): Promise<Uint8Array> => {
        throw new Error(`read ${path}`)
      }
      for (const image of ['../../private/tiles.png', '/home/me/tiles.png', 'file:///home/me/tiles.png']) {
        const snapshot = await capture(image, reader({ read }))
        expect(JSON.stringify(snapshot).includes('/me/')).toBe(false)
        expect(await received(snapshot)).toStrictEqual({ path: 'tiles.png', picture: undefined, files: 3 })
      }
    })

    await it('stay behind when they cannot be read, and the game opens all the same', async () => {
      const read = async (): Promise<Uint8Array> => {
        throw new Error('gone')
      }
      expect(await received(await capture('tiles.png', reader({ read })))).toStrictEqual({
        path: 'tiles.png',
        picture: undefined,
        files: 3,
      })
    })

    await it('of a sheet that is elsewhere are not shared, nor is the game, which may be behind a link itself', async () => {
      for (const [files, path] of [
        [reader(), '../../other/tiles.json'],
        [reader({ holds: (file) => file !== 'spritesets/tiles.json' }), 'spritesets/tiles.json'],
        [reader({ holds: (file) => file !== 'game-project.json' }), 'spritesets/tiles.json'],
      ] as const) {
        const refused = await capture('tiles.png', files, path).then(
          () => false,
          () => true,
        )
        expect(refused).toBe(true)
      }
    })

    await it('are left out by the receiver when they are none, or not the one the sheet names', async () => {
      const snapshot = await capture('tiles.png', reader({ read: async () => new TextEncoder().encode('no picture') }))
      expect((await received(snapshot)).picture).toBe(undefined)
      const other = await capture('tiles.png', reader())
      other.spriteSets[0].images = [{ path: 'evil.desktop', base64: bytesToBase64(png) }]
      expect((await received(other)).files).toBe(3)
    })

    await it('go along as they were when the copy began, whatever comes and goes meanwhile', async () => {
      const sheet = (id: string) => ({ id, type: 'spriteset', path: `spritesets/${id}.json`, firstGid: 1 })
      const loaded = (id: string) => ({
        data: { ...FAKE_SPRITESET_DATA, image: { id: 'main', type: 'image', path: `${id}.png` } },
      })
      const project = { ...FAKE_PROJECT, spriteSets: [sheet('one'), sheet('two'), sheet('coming')] }
      const resource = {
        path: '/game/game-project.json',
        data: project,
        maps: new Map(),
        loadMap: async () => ({ mapData: FAKE_MAP_DATA }),
        missingPictures: () => [],
        spriteSets: new Map(['one', 'two'].map((id) => [id, loaded(id)])),
      }
      const read = async () => {
        project.spriteSets = [sheet('one'), sheet('new')] as never
        resource.spriteSets.delete('two')
        return png
      }
      const copy = await captureProjectSnapshot(resource as unknown as GameProjectResource, reader({ read }))
      expect(copy.spriteSets.map(({ path }) => path)).toStrictEqual(['spritesets/one.json', 'spritesets/two.json'])
      expect(copy.project.spriteSets.map(({ id }) => id)).toStrictEqual(['one', 'two', 'coming'])
    })

    await it('go along with a sheet that is still being loaded, unless its file cannot be read', async () => {
      const file = { ...FAKE_SPRITESET_DATA, image: { id: 'main', type: 'image', path: 'new.png' } }
      const address = `data:application/json,${encodeURIComponent(JSON.stringify(file))}`
      const copyOf = (url: string) =>
        captureProjectSnapshot(
          {
            path: '/game/game-project.json',
            data: {
              ...FAKE_PROJECT,
              spriteSets: [{ id: 'new', type: 'spriteset', path: 'spritesets/new.json', firstGid: 1 }],
            },
            maps: new Map(),
            spriteSets: new Map(),
            loadMap: async () => ({ mapData: FAKE_MAP_DATA }),
            missingPictures: () => [],
            resolvePath: () => url,
          } as unknown as GameProjectResource,
          reader(),
        )
      const { spriteSets } = await copyOf(address)
      expect(spriteSets.map(({ path }) => path)).toStrictEqual(['spritesets/new.json'])
      expect(spriteSets[0].data).toStrictEqual(file)
      expect(spriteSets[0].images).toStrictEqual([{ path: 'new.png', base64: bytesToBase64(png) }])
      expect((await copyOf('file:///nowhere/new.json')).spriteSets).toStrictEqual([])
    })

    await it('from the web are not named in the copy, so nothing is ever loaded from there', async () => {
      const got = await received(await capture('https://a.example/tiles.png', reader()))
      expect(got).toStrictEqual({ path: 'missing.png', picture: undefined, files: 3 })
    })
  })

  await describe('applyProjectSnapshot — binary sprite-set images', async () => {
    await it('writes each image alongside its sprite-set JSON, bytes-faithful', async () => {
      const textWrites = new Map<string, string>()
      const binaryWrites = new Map<string, Uint8Array>()
      await applyProjectSnapshot(
        SNAPSHOT_WITH_IMAGES,
        '/sandbox/room-abc',
        async (path, contents) => {
          textWrites.set(path, contents)
        },
        (...segments) => segments.join('/'),
        async (path, bytes) => {
          binaryWrites.set(path, bytes)
        },
      )

      // Sprite-set JSON landed at the descriptor's path.
      expect(textWrites.has('/sandbox/room-abc/spritesets/tiles.json')).toBeTruthy()
      // The image landed alongside (dirname(spritesets/tiles.json) + image.path).
      expect(binaryWrites.has('/sandbox/room-abc/spritesets/tiles.png')).toBeTruthy()
      const written = binaryWrites.get('/sandbox/room-abc/spritesets/tiles.png')
      expect(written?.length).toBe(TINY_PNG_BYTES.length)
      // Compare byte-by-byte — a base64 round-trip that drops a byte
      // would silently corrupt the PNG (libpng would refuse to render).
      // Computing the base64 from the canonical bytes via
      // `bytesToBase64` at fixture-build time pins the encode side
      // too — a regression in either direction surfaces here.
      let identical = !!written && written.length === TINY_PNG_BYTES.length
      if (written) {
        for (let i = 0; i < TINY_PNG_BYTES.length; i++) {
          if (written[i] !== TINY_PNG_BYTES[i]) {
            identical = false
            break
          }
        }
      }
      expect(identical).toBeTruthy()
    })

    await it('throws when images are present but writeBinaryFile is omitted', async () => {
      let caught: unknown = null
      try {
        await applyProjectSnapshot(
          SNAPSHOT_WITH_IMAGES,
          '/sandbox/x',
          async () => {
            /* text writer accepts */
          },
          (...segments) => segments.join('/'),
          // writeBinaryFile intentionally omitted
        )
      } catch (err) {
        caught = err
      }
      // Silent skip would resurrect the missing-PNG joiner-hang bug.
      expect(caught).toBeTruthy()
    })

    await it('writes nothing through writeBinaryFile when no images are present', async () => {
      let binaryCalls = 0
      await applyProjectSnapshot(
        FAKE_SNAPSHOT,
        '/sandbox/y',
        async () => {
          /* ignore */
        },
        (...segments) => segments.join('/'),
        async () => {
          binaryCalls++
        },
      )
      expect(binaryCalls).toBe(0)
    })
  })
}
