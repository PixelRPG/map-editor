import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { GameIndex, linkOf, placesOnMaps } from './find-in-game.model.ts'

const says = (text: unknown) => ({ type: 'actions', actions: [{ id: 'a', type: 'show-text', text, speaker: 'Tom' }] })
const thing = (id: string, name: string, components: unknown[] = []) => ({ id, name, components })
const at = (id: string, defId: string, more = {}) => ({ id, defId, layerId: 'l', tileX: 0, tileY: 0, ...more })

const game = () => {
  const project = {
    id: 'g',
    name: 'Game',
    playerActorId: 'hero',
    maps: [
      { id: 'harbour', name: 'Harbour' },
      { id: 'island', name: 'Island' },
    ],
    entityLibrary: [
      thing('hero', 'Mia'),
      thing('tom', 'Tom', [says({ en: 'The bridge is broken.', de: 'Die Brücke ist kaputt.' })]),
      thing('tree', 'Tree'),
      thing('tomb', 'Old tombstone'),
      thing('boat', 'Boat'),
    ],
    items: [{ id: 'key', name: { en: 'Golden key', de: 'Goldener Schlüssel' }, kind: 'key' }],
    tasks: [{ id: 'mend', title: 'Mend the bridge', note: 'Ask Tom.' }],
  } as unknown as GameProjectData
  const maps = [
    {
      id: 'harbour',
      name: 'Harbour',
      objectPlacements: [at('t1', 'tree'), at('p1', 'tom'), at('t2', 'tree'), at('b', 'tomb')],
    },
    {
      id: 'island',
      name: 'Island',
      objectPlacements: [at('p2', 'tom'), at('p3', 'tom', { overrides: { name: 'Captain' } })],
    },
  ] as unknown as MapData[]
  return { project, maps, characterIds: ['hero', 'tom'] }
}

const titles = (list: { entries: readonly { title: string; mapName: string | null }[] }) =>
  list.entries.map(({ title, mapName }) => (mapName ? `${title} @ ${mapName}` : title))

export default async () => {
  await describe('finding things in the game', async () => {
    await it('finds a person on every map, the best one first', async () => {
      const found = new GameIndex(game()).search('tom', 20)
      expect(titles(found)).toStrictEqual(['Tom @ Harbour', 'Tom @ Island', 'Old tombstone @ Harbour', 'Ask Tom.'])
    })

    await it('finds where the light of a map is chosen, before the words that speak of it', async () => {
      const link = { action: 'win.map-mood', target: 'island' }
      const mood = { id: 'mood', title: 'Mood of “Island”', now: 'Full light', words: 'dark bridge night', link }
      const index = new GameIndex({ ...game(), settings: [mood] })
      for (const typed of ['night', 'dar', 'Mood']) {
        const [found] = index.search(typed, 20).entries
        expect([found?.title, found?.now, found?.link]).toStrictEqual(['Mood of “Island”', 'Full light', link])
      }
      expect(index.search('bridge', 20).entries.map(({ kind }) => kind)[0]).toBe('setting')
      expect(index.browse(['island'], 20).entries.some(({ kind }) => kind === 'setting')).toBe(false)
    })

    await it('finds who says something, in any language of the game', async () => {
      const index = new GameIndex(game())
      for (const typed of ['bridge broken', 'bruecke', 'Brücke']) {
        const found = index.search(typed, 20).entries.find(({ kind }) => kind === 'words')
        expect([found?.title, found?.owner?.ownerName]).toStrictEqual(['The bridge is broken.', 'Tom'])
        expect(found?.link).toStrictEqual({
          action: 'win.open-character',
          target: 'tom',
          row: {
            kind: 'text',
            path: ['components', 0, 'actions', 0, 'text'],
            words: ['The bridge is broken.', 'Die Brücke ist kaputt.'],
          },
        })
      }
    })

    await it('finds what was meant only where nothing is called so, and says that it guessed', async () => {
      const index = new GameIndex(game())
      const guess = index.search('Harbuor', 20)
      expect([titles(guess), guess.isGuess]).toStrictEqual([['Harbour @ Harbour'], true])
      expect(index.search('Harbour', 20).isGuess).toBeUndefined()
      expect(index.search('Zebra', 20)).toStrictEqual({ entries: [], more: 0 })
    })

    await it('finds maps, tasks and items, a name before words', async () => {
      const index = new GameIndex(game())
      expect(titles(index.search('bridge', 20))).toStrictEqual(['Mend the bridge', 'The bridge is broken.'])
      expect(index.search('isl', 20).entries[0].link).toStrictEqual({
        action: 'win.open-scene-by-id',
        target: 'island',
      })
      expect(index.search('schlüssel', 20).entries[0].link).toStrictEqual({ action: 'win.edit-item', target: 'key' })
    })

    await it('shows a thing that stands somewhere often once, and goes from one to the next', async () => {
      const [trees, ...rest] = new GameIndex(game()).search('tree', 20).entries
      expect(rest.length).toBe(0)
      expect(trees.placementIds).toStrictEqual(['t1', 't2'])
      const target = (selected: string | null) => linkOf(trees, selected)?.target
      expect(target(null)).toStrictEqual(['harbour', 't1'])
      expect(target('t1')).toStrictEqual(['harbour', 't2'])
      expect(target('t2')).toStrictEqual(['harbour', 't1'])
    })

    await it('knows a thing by the name it has on its map', async () => {
      const [captain] = new GameIndex(game()).search('captain', 20).entries
      expect(linkOf(captain)?.target).toStrictEqual(['island', 'p3'])
    })

    await it('leads to the page of what stands nowhere', async () => {
      const index = new GameIndex(game())
      expect(linkOf(index.search('boat', 20).entries[0])).toStrictEqual({ action: 'win.open-object', target: 'boat' })
      expect(index.search('mia', 20).entries[0].isHero).toBe(true)
    })

    await it('tells doors of one name apart by where they lead', async () => {
      const { project, maps, characterIds } = game()
      const door = (targetMapId: string) => ({ components: [{ type: 'teleport', targetMapId }] })
      const input = {
        project: { ...project, entityLibrary: [thing('door', 'Door', door('island').components)] } as GameProjectData,
        maps: [
          { ...maps[0], objectPlacements: [at('d1', 'door'), at('d2', 'door', { overrides: door('cave') })] },
          maps[1],
          { id: 'cave', name: 'Cave', objectPlacements: [at('d3', 'door', { overrides: door('') })] },
        ] as unknown as MapData[],
        characterIds,
      }
      const index = new GameIndex(input)
      const doors = index.search('door', 20).entries
      expect(doors.map(({ mapName, leadsTo, placementIds }) => [mapName, leadsTo, placementIds])).toStrictEqual([
        ['Harbour', 'Island', ['d1']],
        ['Harbour', 'Cave', ['d2']],
        ['Cave', undefined, ['d3']],
      ])
      // The map by its name first, then every door that leads there.
      expect(index.search('cave', 20).entries.map(({ title, placementIds }) => [title, placementIds])).toStrictEqual([
        ['Cave', []],
        ['Door', ['d2']],
      ])
    })

    await it('finds scenes, what the game remembers and own sounds, and leads to their row', async () => {
      const { project, ...rest } = game()
      const grown = {
        ...project,
        routines: [{ id: 'r', name: 'Bell scene', actions: [] }],
        flags: [{ id: 'f', name: 'Bell rung', kind: 'boolean', initial: false, scope: 'global' }],
        sounds: [
          { id: 's', name: { en: 'Bell', de: 'Glocke' }, path: 'sounds/bell.wav', kind: 'sfx' },
          { id: 'b', name: 'Bell', path: 'builtin:bell', kind: 'sfx' },
        ],
      } as unknown as GameProjectData
      const found = new GameIndex({ project: grown, ...rest }).search('bell', 20).entries
      expect(found.map(({ kind, link }) => [kind, link])).toStrictEqual([
        ['sound', { action: 'win.game-section', target: 'sounds', row: { kind: 'listed', id: 's' } }],
        ['scene', { action: 'win.edit-routine', target: 'r' }],
        ['flag', { action: 'win.game-section', target: 'flags', row: { kind: 'listed', id: 'f' } }],
      ])
    })

    await it('shows every map with what is on it while nothing is typed, a full one no more than its share', async () => {
      const list = new GameIndex(game()).browse(['island', 'harbour'], 5)
      expect(titles(list)).toStrictEqual(['Island @ Island', 'Tom @ Island', 'Harbour @ Harbour', 'Tree @ Harbour'])
      expect(list.more).toBe(3)
    })

    await it('says how many more there are', async () => {
      const list = new GameIndex(game()).search('tom', 1)
      expect([list.entries.length, list.more]).toStrictEqual([1, 3])
    })

    await it('tells where a thing of the library stands', async () => {
      const places = placesOnMaps('tom', game().maps)
      expect(places.map(({ mapName, placementIds }) => [mapName, placementIds.length])).toStrictEqual([
        ['Harbour', 1],
        ['Island', 2],
      ])
      expect(linkOf(places[1], 'p2')?.target).toStrictEqual(['island', 'p3'])
    })

    await it('notices that something is gone or fewer than before', async () => {
      const input = game()
      const [trees] = new GameIndex(input).search('tree', 20).entries
      const map = input.maps[0] as { objectPlacements: { id: string }[] }
      map.objectPlacements = map.objectPlacements.filter(({ id }) => id !== 't1')
      expect(new GameIndex(input).now(trees)?.placementIds).toStrictEqual(['t2'])
      map.objectPlacements = []
      expect(new GameIndex(input).now(trees)).toBe(null)
    })
  })
}
