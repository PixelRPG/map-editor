import { describe, expect, it } from '@gjsify/unit'
import {
  type CharacterDefinition,
  characterToEntity,
  type GameProjectData,
  type MapData,
  type ObjectPlacement,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { deleteEntity } from './entity-deletion.ts'
import { createThing } from './new-thing.ts'
import { puttingBack, takenThingIds } from './placed-things.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectStoreIo } from './project-store.ts'
import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'
import type { UndoOffer } from './undo-toasts.ts'

const IO = {
  writeText: () => true,
  pathInFolder: (folder: string, path: string) => folder + path,
  exists: () => false,
  readInFolder: () => null,
} as unknown as ProjectStoreIo
const ROSE = characterToEntity({ id: 'npc', name: 'Rose', kind: 'npc', spriteSetId: 'a' } as CharacterDefinition)

const project = (over: Partial<GameProjectData> = {}) =>
  ({
    id: 'p',
    name: 'P',
    version: '1',
    maps: [{ id: 'beach' }],
    spriteSets: [],
    entityLibrary: [],
    ...over,
  }) as GameProjectData
const place = (id: string, over: Partial<ObjectPlacement>) =>
  ({ id, layerId: 'ground', tileX: 1, tileY: 0, ...over }) as ObjectPlacement
const mapOf = (...objectPlacements: ObjectPlacement[]) => ({ id: 'beach', name: 'Beach', objectPlacements }) as MapData

/** A store as the window has it, on the game of `side`. */
function storeOf(side: Side): ProjectStore {
  const store = new ProjectStore(IO)
  store.liveEngine = () => side.engine
  store.setProject({ resource: side.resource } as unknown as LoadedProject)
  store.setCollabSession(side.session)
  return store
}

/** Rose stands twice in the room and once in the cave, on both sides. */
async function roseOnMaps() {
  const rig = await twoGames()
  const { host } = rig
  host.resource?.data.entityLibrary?.push(structuredClone(ROSE))
  host.map('room').objectPlacements?.push(place('one', { defId: 'npc' }), place('two', { defId: 'npc', tileX: 3 }))
  host
    .map('cave')
    .objectPlacements?.push(
      place('three', { defId: 'npc', overrides: { components: [{ type: 'dialogue', lines: ['Hi'] }] } }),
    )
  await rig.join()
  const stores = { host: storeOf(host), guest: storeOf(rig.guest) }
  const asked: (readonly string[])[] = []
  const askers: (readonly string[])[] = []
  const needers: (readonly string[])[] = []
  const offers: UndoOffer[] = []
  const remove = (store: ProjectStore, id = 'npc') =>
    deleteEntity(
      store,
      {
        confirmEntityDelete(_name, uses, onConfirmed) {
          asked.push(uses.maps)
          askers.push(uses.askers)
          needers.push(uses.needers)
          onConfirmed()
        },
        reportEntityDeleted: (_name, offer) => void offers.push(offer),
      },
      'cast',
      id,
      () => {},
    )
  return { rig, stores, asked, askers, needers, offers, remove }
}

const roses = (side: Side) =>
  ['room', 'cave'].flatMap((id) => side.map(id).objectPlacements?.filter(({ defId }) => defId === 'npc') ?? [])
const isInLibrary = (side: Side) => side.resource?.data.entityLibrary?.some(({ id }) => id === 'npc')
const same = ({ host, guest }: Rig) =>
  expect(['room', 'cave'].map((id) => guest.digest(id))).toStrictEqual(['room', 'cave'].map((id) => host.digest(id)))

export default async () => {
  await describe('the ids a new thing must not get', async () => {
    await it('has the library, the hero and what stands on a map', async () => {
      const data = project({ entityLibrary: [ROSE], playerActorId: 'gone-hero' })
      const taken = takenThingIds(data, [mapOf(place('a', { defId: 'gone-npc' }), place('b', {}))])
      expect([...taken].sort()).toStrictEqual(['gone-hero', 'gone-npc', 'npc'])
    })

    await it('a new person does not stand where a deleted one still does', async () => {
      const store = new ProjectStore(IO)
      const data = project()
      const maps = new Map([['beach', { mapData: mapOf(place('a', { defId: 'person' })) }]])
      store.setProject({
        resource: { path: '/g/p.json', data, spriteSets: new Map(), maps },
      } as unknown as LoadedProject)
      const made = createThing(store, [], 'npc', (msgid) => msgid)
      expect(made?.id).toBe('person-2')
    })

    await it('the id of a deleted thing stays taken while the game is open', async () => {
      const store = new ProjectStore(IO)
      const data = project({ entityLibrary: [ROSE] })
      const loaded = { resource: { path: '/g/p.json', data, spriteSets: new Map(), maps: new Map() } }
      store.setProject(loaded as unknown as LoadedProject)
      store.removeEntity('npc', 'cast')
      expect(store.takenThingIds().has('npc')).toBe(true)
      store.setProject(loaded as unknown as LoadedProject)
      expect(store.takenThingIds().has('npc')).toBe(false)
    })

    await it('taking back "New" is not offered any more once the thing is on a map', async () => {
      const store = new ProjectStore(IO)
      const map = mapOf()
      const maps = new Map([['beach', { mapData: map }]])
      const resource = { path: '/g/p.json', data: project(), spriteSets: new Map(), maps }
      store.setProject({ resource } as unknown as LoadedProject)
      const made = createThing(store, [], 'npc', (msgid) => msgid)
      const before = made?.left()
      map.objectPlacements?.push(place('a', { defId: made?.id }))
      expect(made?.left() === before).toBe(false)
    })
  })

  await it('nobody is put back on a place that is no longer on the map', async () => {
    const back = puttingBack({ mapId: 'beach', placement: place('a', { defId: 'npc', tileX: 3 }) })
    expect(back({ ...mapOf(), columns: 4, rows: 1 }) === null).toBe(false)
    expect(back({ ...mapOf(), columns: 3, rows: 1 })).toBe(null)
  })

  await describe('deleting a person who stands on maps', async () => {
    if (!DOM_AVAILABLE) return

    for (const who of ['host', 'guest'] as const) {
      await it(`${who}: names the maps, takes the person off them, and brings all back with one undo`, async () => {
        const { rig, stores, asked, offers, remove } = await roseOnMaps()
        const before = JSON.stringify(roses(rig.host))
        remove(stores[who])
        await wait(20)
        expect(asked).toStrictEqual([['room', 'cave']])
        for (const side of [rig.host, rig.guest])
          expect([roses(side).length, isInLibrary(side)]).toStrictEqual([0, false])
        same(rig)

        expect(offers[0].left()).toBe(true)
        offers[0].undo()
        await wait(20)
        for (const side of [rig.host, rig.guest]) {
          expect(JSON.stringify(roses(side))).toBe(before)
          expect(isInLibrary(side)).toBe(true)
        }
        same(rig)
        await rig.close()
      })
    }

    await it('takes them off a map that was made right before, too, and puts them back there', async () => {
      const { rig, stores, asked, offers, remove } = await roseOnMaps()
      const copy = stores.host.duplicateMap('room', 'Copy') ?? ''
      const there = (side: Side) => side.map(copy).objectPlacements?.filter(({ defId }) => defId === 'npc').length
      remove(stores.host)
      expect(asked[0]).toContain('Copy')
      await wait(20)
      expect([rig.host, rig.guest].map(there)).toStrictEqual([0, 0])
      offers[0].undo()
      await wait(20)
      expect([rig.host, rig.guest].map(there)).toStrictEqual([2, 2])
      await rig.close()
    })

    await it('names the scenes that need them', async () => {
      const { rig, stores, needers, remove } = await roseOnMaps()
      const [{ id }] = roses(rig.host)
      const walk = {
        id: 'w',
        type: 'move-route' as const,
        target: 'placement' as const,
        targetPlacementId: id,
        steps: [],
      }
      if (stores.host.data) stores.host.data.routines = [{ id: 'greet', name: 'Greet', actions: [walk] }]
      remove(stores.host)
      expect(needers).toStrictEqual([['Greet']])
      await rig.close()
    })

    await it('works on the map that is open too, here or at the friend', async () => {
      const { rig, stores, offers, remove } = await roseOnMaps()
      await rig.host.openMap('room')
      await rig.guest.openMap('cave')
      remove(stores.host)
      await wait(20)
      for (const side of [rig.host, rig.guest]) expect(roses(side).length).toBe(0)
      offers[0].undo()
      await wait(20)
      for (const side of [rig.host, rig.guest]) expect(roses(side).length).toBe(3)
      same(rig)
      await rig.close()
    })

    await it('names what asks for them, and gives the id to nobody else', async () => {
      const { rig, stores, asked, askers, remove } = await roseOnMaps()
      const doneWhen = { type: 'talked-to' as const, entityId: 'h1' }
      if (stores.host.data) stores.host.data.tasks = [{ id: 'visit', title: 'Visit', doneWhen }]
      remove(stores.host, 'h1')
      expect([asked, askers]).toStrictEqual([[[]], [['Visit']]])
      const { resource } = rig.host
      if (!resource) throw new Error('no game')
      expect(takenThingIds(resource.data, []).has('h1')).toBe(true)
      await rig.close()
    })

    await it('asks nothing about one that stands nowhere', async () => {
      const { rig, stores, asked, offers, remove } = await roseOnMaps()
      remove(stores.host, 'h1')
      expect([asked.length, offers.length]).toStrictEqual([0, 1])
      await rig.close()
    })
  })
}
