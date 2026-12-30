import { describe, expect, it } from '@gjsify/unit'
import {
  type CharacterDefinition,
  characterToEntity,
  type GameProjectData,
  type MapData,
  type ObjectPlacement,
  PlaceObjectCommand,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { deleteEntities, deleteEntity, stepWithDeletion } from './entity-deletion.ts'
import { createThing } from './new-thing.ts'
import { puttingBack, takenThingIds } from './placed-things.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectStoreIo } from './project-store.ts'
import { bringPartBack } from './part-comes-back.ts'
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
  store.setProject({ resource: side.resource, editHistories: side.histories } as unknown as LoadedProject)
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
  const players: (readonly number[])[] = []
  const heroes: boolean[] = []
  const offers: UndoOffer[] = []
  const remove = (store: ProjectStore, id = 'npc') =>
    deleteEntity(
      store,
      {
        confirmEntityDelete(_names, uses, onConfirmed) {
          asked.push(uses.maps)
          askers.push(uses.askers)
          needers.push(uses.needers)
          players.push(uses.players)
          heroes.push(uses.isHero)
          onConfirmed()
        },
        reportEntitiesDeleted: (_gone, offer) => void offers.push(offer),
      },
      'cast',
      id,
      () => {},
    )
  return { rig, stores, asked, askers, needers, players, heroes, offers, remove }
}

const roses = (side: Side) =>
  ['room', 'cave'].flatMap((id) => side.map(id).objectPlacements?.filter(({ defId }) => defId === 'npc') ?? [])
/** The arrow of `side`, as the window does it. */
function arrow(side: Side, store: ProjectStore, which: 'undo' | 'redo') {
  const { engine } = side
  if (!engine) throw new Error('no map is open')
  stepWithDeletion(store, which, engine.nextStep(which), () => engine[which]())
}
const chair = (side: Side) => side.map('room').objectPlacements?.some(({ id }) => id === 'chair')
const putChair = (side: Side) =>
  side.engine?.executeCommand(new PlaceObjectCommand({ placement: place('chair', { defId: 'h1', tileX: 2 }) }))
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

    await it('says which further player they are, and only of those who can play', async () => {
      const { rig, stores, players, remove } = await roseOnMaps()
      const { data } = stores.host
      if (!data) throw new Error('no game')
      data.gameSystems = { 'game-ui': { enabled: true, config: { players: 3 } } }
      data.moreHeroes = ['', 'h1', 'h1']
      remove(stores.host, 'h1')
      expect(players).toStrictEqual([[3]])
      await rig.close()
    })

    await it('asks about the hero on no map, and the Undo makes them the hero again here and at the friend', async () => {
      const { rig, stores, asked, heroes, offers, remove } = await roseOnMaps()
      const heroHere = () => [stores.host, stores.guest].map(({ data }) => data?.playerActorId ?? null)
      expect(heroHere()).toStrictEqual(['h1', 'h1'])
      remove(stores.host, 'h1')
      await wait(20)
      expect([asked, heroes, heroHere()]).toStrictEqual([[[]], [true], [null, null]])
      offers[0].undo()
      await wait(20)
      expect(heroHere()).toStrictEqual(['h1', 'h1'])
      await rig.close()
    })

    await it('asks nothing about one that stands nowhere', async () => {
      const { rig, stores, asked, offers, remove } = await roseOnMaps()
      stores.host.upsertEntity({ id: 'chest', name: 'Chest', components: [] }, 'cast')
      remove(stores.host, 'chest')
      expect([asked.length, offers.length]).toStrictEqual([0, 1])
      await rig.close()
    })
  })
  await describe('deleting several at once', async () => {
    if (!DOM_AVAILABLE) return

    /** Rose and the chest are deleted together; both stand in the room, Rose in the cave too. */
    async function bothDeleted() {
      const all = await roseOnMaps()
      const { rig, stores } = all
      stores.host.upsertEntity({ id: 'chest', name: 'Chest', components: [] }, 'cast')
      const offers: UndoOffer[] = []
      const asked: unknown[] = []
      await rig.host.openMap('room')
      rig.host.engine?.executeCommand(new PlaceObjectCommand({ placement: place('box', { defId: 'chest' }) }))
      await wait(20)
      const host = {
        confirmEntityDelete: (names: readonly string[], uses: { maps: readonly string[] }, onConfirmed: () => void) => {
          asked.push([names, uses.maps])
          onConfirmed()
        },
        reportEntitiesDeleted: (_gone: unknown, offer: UndoOffer) => void offers.push(offer),
      }
      deleteEntities(stores.host, host, 'cast', ['npc', 'chest'], () => {})
      await wait(20)
      const left = (side: Side) =>
        ['npc', 'chest'].filter((id) => side.resource?.data.entityLibrary?.some((e) => e.id === id))
      const boxes = (side: Side) => side.map('room').objectPlacements?.filter(({ defId }) => defId === 'chest').length
      const state = (side: Side) => [left(side), roses(side).length, boxes(side)]
      return { ...all, asked, offers, state }
    }
    const GONE = [[], 0, 0]
    const BACK = [['npc', 'chest'], 3, 1]

    await it('asks once, says it once, and one Undo brings all back', async () => {
      const { rig, stores, asked, offers, state } = await bothDeleted()
      expect(asked).toStrictEqual([
        [
          ['Rose', 'Chest'],
          ['room', 'cave'],
        ],
      ])
      expect([rig.host, rig.guest].map(state)).toStrictEqual([GONE, GONE])
      expect([offers.length, stores.host.deleted.list('entity').length]).toStrictEqual([1, 2])
      offers[0].undo()
      await wait(20)
      expect([rig.host, rig.guest].map(state)).toStrictEqual([BACK, BACK])
      expect(stores.host.deleted.list('entity').length).toBe(0)
      same(rig)
      await rig.close()
    })

    await it('is one step for the arrow on a map, back and forth', async () => {
      const { rig, stores, state } = await bothDeleted()
      for (const [which, now] of [
        ['undo', BACK],
        ['redo', GONE],
        ['undo', BACK],
      ] as const) {
        arrow(rig.host, stores.host, which)
        await wait(20)
        expect([rig.host, rig.guest].map((side) => state(side).slice(1))).toStrictEqual([now.slice(1), now.slice(1)])
      }
      same(rig)
      await rig.close()
    })

    await it('leaves alone who came back another way', async () => {
      const { rig, stores, offers, state } = await bothDeleted()
      stores.host.upsertEntity({ id: 'chest', name: 'New chest', components: [] }, 'cast')
      expect(offers[0].left()).toBe(true)
      offers[0].undo()
      expect(state(rig.host).slice(1)).toStrictEqual([3, 0])
      expect(stores.host.findEntity('chest')?.name).toBe('New chest')
      expect(offers[0].left()).toBe(false)
      await rig.close()
    })
  })

  await describe('the arrow on a map a person was deleted from', async () => {
    if (!DOM_AVAILABLE) return

    /** A chair is put into the room, the room is left, and Rose is deleted in the Library. */
    async function deletedInLibrary() {
      const all = await roseOnMaps()
      const { rig, stores, remove } = all
      const before = JSON.stringify(roses(rig.host))
      await rig.host.openMap('room')
      putChair(rig.host)
      rig.host.closeMap()
      remove(stores.host)
      return { ...all, before }
    }

    await it('brings the person back everywhere, and only then takes back what was done before', async () => {
      const { rig, stores, before } = await deletedInLibrary()
      await rig.host.openMap('room')
      arrow(rig.host, stores.host, 'undo')
      await wait(20)
      for (const side of [rig.host, rig.guest]) {
        expect(roses(side).length).toBe(3)
        expect([isInLibrary(side), chair(side)]).toStrictEqual([true, true])
      }
      expect(JSON.stringify(roses(rig.host))).toBe(before)
      expect(stores.host.deleted.list('entity').length).toBe(0)
      arrow(rig.host, stores.host, 'undo')
      await wait(20)
      expect([roses(rig.host).length, chair(rig.host)]).toStrictEqual([3, false])
      same(rig)
      await rig.close()
    })

    await it('deletes again with redo, and brings back again', async () => {
      const { rig, stores } = await deletedInLibrary()
      await rig.host.openMap('room')
      for (const which of ['undo', 'redo'] as const) arrow(rig.host, stores.host, which)
      await wait(20)
      for (const side of [rig.host, rig.guest])
        expect([roses(side).length, isInLibrary(side)]).toStrictEqual([0, false])
      const [kept] = stores.host.deleted.list('entity')
      expect(kept.places.length).toBe(3)
      // The other map of the delete can take it back as well.
      await rig.host.openMap('cave')
      arrow(rig.host, stores.host, 'undo')
      await wait(20)
      for (const side of [rig.host, rig.guest]) expect([roses(side).length, isInLibrary(side)]).toStrictEqual([3, true])
      same(rig)
      await rig.close()
    })

    await it('first takes back what was done there since', async () => {
      const { rig, stores } = await deletedInLibrary()
      await rig.host.openMap('room')
      rig.host.engine?.executeCommand(new PlaceObjectCommand({ placement: place('late', { defId: 'h1', tileX: 0 }) }))
      arrow(rig.host, stores.host, 'undo')
      expect([isInLibrary(rig.host), chair(rig.host)]).toStrictEqual([false, true])
      arrow(rig.host, stores.host, 'undo')
      expect(isInLibrary(rig.host)).toBe(true)
      await rig.close()
    })

    await it('has nothing of the delete any more once the message or the list brought the person back', async () => {
      for (const way of ['message', 'list'] as const) {
        const { rig, stores, offers } = await deletedInLibrary()
        if (way === 'message') offers[0].undo()
        else expect(bringPartBack(stores.host, 'entity', 'npc')?.id).toBe('npc')
        const back = roses(rig.host).length
        await rig.host.openMap('room')
        arrow(rig.host, stores.host, 'undo')
        expect([way, roses(rig.host).length, chair(rig.host)]).toStrictEqual([way, back, false])
        await rig.close()
      }
    })

    await it('keeps to the own steps when a friend deleted', async () => {
      const { rig, stores, remove } = await roseOnMaps()
      await rig.guest.openMap('room')
      putChair(rig.guest)
      remove(stores.host)
      await wait(20)
      arrow(rig.guest, stores.guest, 'undo')
      await wait(20)
      expect([roses(rig.guest).length, isInLibrary(rig.guest), chair(rig.guest)]).toStrictEqual([0, false, false])
      same(rig)
      await rig.close()
    })

    await it('knows the delete on the map that was open, too', async () => {
      const { rig, stores, remove } = await roseOnMaps()
      await rig.host.openMap('room')
      remove(stores.host)
      arrow(rig.host, stores.host, 'undo')
      expect([roses(rig.host).length, isInLibrary(rig.host)]).toStrictEqual([3, true])
      await rig.close()
    })
  })
}
