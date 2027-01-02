/**
 * What a list offers follows the project, in the Library as on a map. GJS
 * only, so it runs where there is a screen: the controllers draw pictures.
 */

import { describe, expect, it, on } from '@gjsify/unit'
import type { MapData } from '@pixelrpg/engine'
import type { ComponentRefOptions } from '@pixelrpg/gjs'

import type { CastView } from '../widgets/cast-view.ts'
import type { ObjectsView } from '../widgets/objects-view.ts'
import { CastController } from './cast-controller.ts'
import { noFiles } from './no-files.test-data.ts'
import { ObjectsController } from './objects-controller.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectSyncSession } from './project-store.ts'

const granny = { id: 'granny', name: 'Granny', components: [{ type: 'movement' }] }
const meadow = (): MapData =>
  ({ id: 'meadow', name: 'Meadow', columns: 4, rows: 4, layers: [], spriteSets: [], objectPlacements: [] }) as never

/** A project in a store, and the last lists the two pages of the Library were given. */
function open() {
  const map = meadow()
  const data = {
    id: 'game',
    name: 'Game',
    version: '1',
    startup: { initialMapId: 'meadow' },
    maps: [{ id: 'meadow', name: 'Meadow', path: './maps/meadow.json', type: 'map' }],
    spriteSets: [],
    entityLibrary: [granny],
  }
  const io = noFiles()
  const store = new ProjectStore(io)
  const lists: Record<'things' | 'cast', ComponentRefOptions> = { things: {}, cast: {} }
  const quiet = {
    several: {},
    connect: () => 0,
    setItems() {},
    setObjects() {},
    setComponentRegistry() {},
  }
  const told = { things: 0, cast: 0 }
  const things = {
    ...quiet,
    askRefOptions: (): ComponentRefOptions => ({}),
    refreshRefOptions() {
      told.things++
      lists.things = things.askRefOptions()
    },
  }
  let ask = (): ComponentRefOptions => ({})
  const cast = {
    ...quiet,
    bindCallbacks: (callbacks: { getRefOptions: typeof ask }) => {
      ask = callbacks.getRefOptions
    },
    setSheets() {},
    setCharacters() {},
    refreshRefOptions() {
      told.cast++
      lists.cast = ask()
    },
  }
  new ObjectsController(things as unknown as ObjectsView, store, {} as never)
  new CastController(cast as unknown as CastView, store, {} as never)
  const resource = { path: '/tmp/none/game-project.json', data, spriteSets: new Map(), maps: new Map() }
  resource.maps.set('meadow', { mapData: map })
  store.setProject({ projectPath: resource.path, scenes: [], teleports: [], resource } as unknown as LoadedProject)
  const toldBy = (run: () => void) => {
    Object.assign(told, { things: 0, cast: 0 })
    run()
    return { ...told }
  }
  return { store, map, toldBy, lists: () => [lists.things, lists.cast] }
}

function place(map: MapData, id: string): void {
  map.objectPlacements = [
    ...(map.objectPlacements ?? []),
    { id, defId: 'granny', layerId: 'l', tileX: 1, tileY: 1 } as never,
  ]
}
const people = (lists: ComponentRefOptions[]) => lists.map(({ placements = [] }) => placements.map((p) => p.label))

export default async () => {
  await on('Gjs', async () => {
    await describe('the lists of the Library', async () => {
      await it('offer somebody who was just put on the open map', async () => {
        const { store, map, lists } = open()
        expect(people(lists())).toStrictEqual([[], []])
        place(map, 'p1')
        store.thingsChanged()
        expect(people(lists())).toStrictEqual([['Granny'], ['Granny']])
      })

      await it('offer somebody a friend put on a map that is not open here', async () => {
        const { store, map, lists } = open()
        const session = {} as ProjectSyncSession
        store.setCollabSession(session)
        place(map, 'p1')
        session.closedMaps?.changed('meadow')
        expect(people(lists())).toStrictEqual([['Granny'], ['Granny']])
      })

      await it('follow the names of maps, the sounds and the flags', async () => {
        const { store, lists } = open()
        store.maps.renameMap('meadow', 'Village')
        expect(lists().map(({ maps }) => maps?.[0].label)).toStrictEqual(['Village', 'Village'])
        store.setSounds([{ id: 'bell', kind: 'sfx', name: 'Bell', path: 'sounds/bell.ogg' } as never])
        expect(lists().map(({ sounds }) => sounds?.some(({ value }) => value === 'bell'))).toStrictEqual([true, true])
        store.createFlag('Seen')
        expect(lists().map(({ flags }) => flags?.length)).toStrictEqual([1, 1])
      })

      await it('follow once after a step, with all that changed in it, and an edit after it again', async () => {
        const { store, map, lists, toldBy } = open()
        const step = () =>
          store.asOneStep(() => {
            store.maps.renameMap('meadow', 'Village')
            store.createFlag('Seen')
            place(map, 'p1')
            store.thingsChanged()
          })
        expect(toldBy(step)).toStrictEqual({ things: 1, cast: 1 })
        expect(people(lists())).toStrictEqual([['Granny'], ['Granny']])
        expect(lists().map(({ maps, flags }) => [maps?.[0].label, flags?.length])).toStrictEqual([
          ['Village', 1],
          ['Village', 1],
        ])
        expect(toldBy(() => store.createFlag('Heard'))).toStrictEqual({ things: 1, cast: 1 })
        expect(lists().map(({ flags }) => flags?.length)).toStrictEqual([2, 2])
      })
    })
  })
}
