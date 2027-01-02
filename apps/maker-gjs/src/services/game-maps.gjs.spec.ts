import { describe, expect, it } from '@gjsify/unit'
import {
  createMapEditorDataOp,
  createMapRemoveOp,
  type GameProjectData,
  type MapCreatePayload,
  type MapData,
} from '@pixelrpg/engine'

import { noFiles } from './no-files.test-data.ts'
import type { LoadedProject } from './project-loader.ts'
import type { ProjectSyncSession } from './project-store-broadcast.ts'
import type { ProjectStoreEvents } from './project-store-events.ts'
import { ProjectStore } from './project-store.ts'

const map = (id: string, over: Partial<MapData> = {}) =>
  ({
    id,
    name: id,
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: 4,
    rows: 4,
    spriteSets: [],
    layers: [{ id: 'ground', name: 'Ground', visible: true, sprites: [] }],
    ...over,
  }) as MapData

/** A game of two maps with no way between them. */
function game({ canWrite = () => true }: { canWrite?: (path: string) => boolean } = {}) {
  const ids = ['town', 'cave']
  const data = {
    id: 'g',
    name: 'G',
    version: '1',
    startup: { initialMapId: 'town' },
    maps: ids.map((id) => ({ id, path: `./maps/${id}.json`, type: 'map' })),
    spriteSets: [],
    entityLibrary: [],
  } as unknown as GameProjectData
  const resource = {
    path: '/g/game-project.json',
    data,
    spriteSets: new Map(),
    maps: new Map(ids.map((id) => [id, { mapData: map(id) }])),
    addMap(mapData: MapData) {
      this.maps.set(mapData.id, { mapData })
    },
  }
  const store = new ProjectStore(noFiles({ writeText: canWrite }))
  store.setProject({ resource } as unknown as LoadedProject)
  const changes: ProjectStoreEvents['maps-changed'][] = []
  const notices: string[] = []
  store.on('maps-changed', (change) => changes.push(change))
  store.on('notice', ({ kind }) => notices.push(kind))
  return { store, resource, changes, notices, mapOf: (id: string) => resource.maps.get(id)?.mapData }
}

const theirs = (id: string, over: Partial<MapData> = {}): MapCreatePayload => ({
  reference: { id, path: `./maps/${id}.json`, type: 'map' },
  mapData: map(id, over),
})

/** A game that notes what happens to it, and what is true by the time it says that a map is there. */
function noted({ canWrite = true } = {}) {
  const log: unknown[] = []
  const one = game({
    canWrite: (path) => {
      log.push(path.replace('/g/', ''))
      return canWrite
    },
  })
  const { store, mapOf } = one
  const sendMapCreate = ({ reference, ...sent }: MapCreatePayload) => {
    log.push(['sent', reference.id, sent.mapData.id, 'followedBy' in sent ? sent.followedBy : 'nothing of its place'])
  }
  store.setCollabSession({ isGuest: true, sendMapCreate, sendProjectOp() {} } as unknown as ProjectSyncSession)
  store.on('maps-changed', ({ added }) => {
    const order = store.data?.maps?.map(({ id }) => id)
    if (added) log.push([added, order, !!mapOf(added), store.deleted.list('map').length])
  })
  return { ...one, log }
}

const caveGoes = createMapRemoveOp({ peerId: 'mia', seq: 0, mapId: 'cave' })

export default async () => {
  await describe('the maps of a game', async () => {
    await it('tells a map of a friend that comes back from a new one', async () => {
      const { store, changes } = game()
      store.applyRemoteProjectOp(caveGoes, 'mia')
      store.maps.applyRemoteMapCreate(theirs('cave'))
      store.maps.applyRemoteMapCreate(theirs('hill'))
      expect(changes).toStrictEqual([
        { removed: 'cave', byPeer: true },
        { added: 'cave', byPeer: true, isBack: true },
        { added: 'hill', byPeer: true, isBack: false },
      ])
    })

    await it('leaves out of a friend’s map the sheet that is gone here', async () => {
      const { store, mapOf } = game()
      const spriteSets = [{ id: 'trees', path: '../spritesets/trees.json', type: 'spriteset', firstGid: 1 }]
      store.maps.applyRemoteMapCreate(theirs('hill', { spriteSets } as Partial<MapData>))
      expect(mapOf('hill')?.spriteSets).toStrictEqual([])
    })

    await it('keeps the stroke that was in no file yet when a friend deletes the open map', async () => {
      const { store, resource, mapOf } = game()
      const syncShadowToMapData = () => {
        const open = mapOf('cave')
        if (open) open.layers[0].name = 'Painted'
      }
      const gameProjectResource = { maps: new Map(resource.maps), getMapResource: () => ({ syncShadowToMapData }) }
      store.liveEngine = () => ({ gameProjectResource }) as unknown as ReturnType<ProjectStore['liveEngine']>
      store.applyRemoteProjectOp(caveGoes, 'mia')
      expect(store.maps.mapsToBringBack()[0]?.mapData.layers[0].name).toBe('Painted')
    })

    await it('says of no map that it is cut off when nothing led to it before', async () => {
      const { store } = game()
      store.maps.removeMap('cave')
      expect(store.maps.bringMapBack('cave')?.isCutOff).toBe(false)
    })

    await it('writes the file of a map first, then the project, and says last that it is there: a new one and one that comes back', async () => {
      const { store, log } = noted()
      const { reference, mapData } = theirs('hill')
      store.maps.putMap({ reference, data: mapData })
      expect(log.splice(0)).toStrictEqual([
        'maps/hill.json',
        'game-project.json',
        ['sent', 'hill', 'hill', 'nothing of its place'],
        ['hill', ['town', 'cave', 'hill'], true, 0],
      ])
      const offer = store.maps.removeMap('cave')
      log.length = 0
      offer?.undo()
      const isBack = [
        'maps/cave.json',
        'game-project.json',
        ['sent', 'cave', 'cave', ['hill']],
        ['cave', ['town', 'cave', 'hill'], true, 0],
      ]
      expect(log.splice(0)).toStrictEqual(isBack)
      store.maps.removeMap('cave')
      log.length = 0
      store.maps.bringMapBack('cave')
      expect(log).toStrictEqual(isBack)
    })

    await it('leaves a map among the deleted ones when its file cannot be written', async () => {
      let isFull = false
      const { store, notices, changes } = game({ canWrite: () => !isFull })
      store.maps.removeMap('cave')
      isFull = true
      expect(store.maps.bringMapBack('cave')).toBe(null)
      expect([notices, changes.length]).toStrictEqual([['map-save-failed'], 1])
      expect(store.maps.mapsToBringBack().map(({ reference }) => reference.id)).toStrictEqual(['cave'])
    })

    await it('leaves out of a map that comes back the sheet that is gone by now', async () => {
      const { store, resource, mapOf } = game()
      const spriteSets = [{ id: 'trees', path: '../spritesets/trees.json', type: 'spriteset', firstGid: 1 }]
      resource.maps.set('cave', { mapData: map('cave', { spriteSets } as Partial<MapData>) })
      store.maps.removeMap('cave')?.undo()
      expect(mapOf('cave')?.spriteSets).toStrictEqual([])
    })

    await it('writes a map that is put there into the file its own entry names', async () => {
      const written: string[] = []
      const { store } = game({ canWrite: (path) => written.push(path) > 0 })
      const reference = { id: 'hill', path: './maps/by-the-river.json', type: 'map' } as const
      expect(store.maps.putMap({ reference, data: map('hill') })).toBe(true)
      expect(written[0]).toBe('/g/maps/by-the-river.json')
      expect(store.maps.putMap({ reference: { ...reference, id: '../hill' }, data: map('../hill') })).toBe(false)
      expect(store.data?.maps).toHaveLength(3)
    })

    await it('gives a new map no file that a deleted one comes back into', async () => {
      const { store } = game()
      store.maps.putMap({
        reference: { id: 'hill', path: './maps/by-the-river.json', type: 'map' },
        data: map('hill'),
      })
      store.maps.removeMap('hill')
      expect(store.maps.createMap('By the river', { columns: 4, rows: 4 })).toBe('by-the-river-2')
      expect(store.maps.createMap('Hill', { columns: 4, rows: 4 })).toBe('hill-2')
    })

    await it('takes the place of a card from a friend, and says which map it is', async () => {
      const { store, mapOf } = game()
      const moved: string[] = []
      store.on('map-editor-data-changed', ({ mapId }) => moved.push(mapId))
      const place = (mapId: string) =>
        createMapEditorDataOp({ peerId: 'mia', seq: 0, mapId, editorData: { atlasX: 7, atlasY: 8 } })
      store.applyRemoteProjectOp(place('cave'), 'mia')
      store.applyRemoteProjectOp(place('nowhere'), 'mia')
      expect(moved).toStrictEqual(['cave'])
      expect(mapOf('cave')?.editorData).toStrictEqual({ atlasX: 7, atlasY: 8 })
    })

    await it('says when the file of a map cannot be written, and keeps the edit', async () => {
      const { store, notices } = game({ canWrite: () => false })
      expect(store.maps.setMapMood('cave', 'night')).toBe(true)
      expect(notices).toStrictEqual(['map-save-failed'])
      expect(store.maps.mapMood('cave')).toBe('night')
    })
  })
}
