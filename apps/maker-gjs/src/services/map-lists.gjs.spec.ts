import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

import { MapLists, type MapListsHost } from './map-lists.ts'
import type { ProjectStoreEvents } from './project-store.ts'

type Change = ProjectStoreEvents['maps-changed']

const mapData = (id: string, name: string) => ({
  id,
  name,
  columns: 4,
  rows: 4,
  tileWidth: 16,
  tileHeight: 16,
  layers: [],
  objectPlacements: [],
})

/** A game with a cave and a room, on `page`. `onDisk`: the maps that can still be loaded. */
function setUp({ page = 'world', open = null as string | null, onDisk = {} as Record<string, string> } = {}) {
  const log: string[] = []
  const maps = new Map([
    ['cave', { mapData: mapData('cave', 'Cave') }],
    ['room', { mapData: mapData('room', 'Room') }],
  ])
  const resource = {
    maps,
    data: {},
    loadMap: async (id: string) => {
      if (!onDisk[id]) throw new Error('no such file')
      maps.set(id, { mapData: mapData(id, onDisk[id]) })
    },
  }
  const project = { resource, projectPath: '/game', scenes: [], teleports: [], editHistories: { forget: () => {} } }
  const known = new Map([...maps].map(([id, { mapData }]) => [id, mapData as { id: string; name: string }]))
  const state = { page, tell: (_change: Change): void => {} }
  const scenes = {
    currentSceneId: open,
    get scenes() {
      return [...known.values()]
    },
    getScene: (id: string) => known.get(id) ?? null,
    setScenes(now: { id: string; name: string }[]) {
      known.clear()
      for (const scene of now) known.set(scene.id, scene)
    },
    forget: (id: string) => void log.push(`forget ${id}`),
  }
  const lists = new MapLists({
    store: {
      project,
      on: (_event: string, listener: (change: Change) => void) => {
        state.tell = listener
        return () => {}
      },
      thingsChanged: () => void log.push('things'),
    },
    scenes,
    toasts: {
      isUp: () => false,
      showToast: (text: string) => void log.push(text),
      showFriendsDeed: (text: string) => void log.push(text),
    },
    memory: { orderOf: () => 'made', usedIn: () => [] },
    atlas: () => ({ setWorld: (cards: { name: string }[]) => void log.push(`world ${cards.map((c) => c.name)}`) }),
    mapView: () => ({ setMaps: (all: { name: string }[], id: string) => void log.push(`list ${all.length} ${id}`) }),
    page: () => state.page,
    friend: () => 'Mia',
    leaveMap: () => {
      state.page = 'world'
      log.push('leave')
    },
    worldShown: () => {},
    listShown: () => {},
    mapsChanged: ({ added }: Change) => void log.push(`changed ${added ?? ''}`),
  } as unknown as MapListsHost)
  lists.start()
  return { lists, log, maps, state, tell: (change: Change) => state.tell(change) }
}

export default async () => {
  await describe('MapLists', async () => {
    await it('knows a new map before whoever asked for it goes on', async () => {
      const { lists, log, tell } = setUp({ page: 'map', open: 'cave', onDisk: { hut: 'Hut' } })
      tell({ added: 'hut' } as Change)
      await lists.ready
      expect(log).toStrictEqual(['world Cave,Room,Hut', 'list 3 cave', 'things', 'changed hut'])
    })

    await it('says so when the new map does not load, and goes on', async () => {
      const { lists, log, tell } = setUp()
      tell({ added: 'hut' } as Change)
      await lists.ready
      expect(log).toStrictEqual(['Failed to load map', 'world Cave,Room', 'things', 'changed hut'])
    })

    await it('leads away from a map a friend deleted, and says who it was', async () => {
      const { lists, log, maps, tell } = setUp({ page: 'map', open: 'cave' })
      maps.delete('cave')
      tell({ removed: 'cave', byPeer: true } as Change)
      await lists.ready
      expect(log.slice(0, 4)).toStrictEqual(['forget cave', 'leave', 'Mia deleted the map “Cave”.', 'world Room'])
    })

    await it('tells of a friend only on the World page, where the cards come and go', async () => {
      const { lists, log, tell } = setUp({ page: 'library', onDisk: { hut: 'Hut' } })
      tell({ added: 'hut', byPeer: true } as Change)
      await lists.ready
      expect(log.some((line) => line.includes('Mia'))).toBe(false)
    })

    await it('reads the maps once for a burst of edits', async () => {
      const { lists, log } = setUp()
      for (let i = 0; i < 5; i++) lists.mapEdited()
      expect(log.length).toBe(0)
      await until(() => log.length > 0)
      lists.catchUp()
      expect(log).toStrictEqual(['world Cave,Room'])
    })

    await it('keeps an edit made on a map for the way back', async () => {
      const { lists, log } = setUp({ page: 'map', open: 'cave' })
      lists.catchUp()
      expect(log.length).toBe(0)
      lists.mapEdited()
      lists.catchUp()
      expect(log).toStrictEqual(['world Cave,Room', 'list 2 cave'])
    })

    await it('leaves no timer behind', async () => {
      const { lists } = setUp()
      lists.mapEdited()
      lists.stop()
      expect((lists as unknown as { _timer: number })._timer).toBe(0)
    })
  })
}
