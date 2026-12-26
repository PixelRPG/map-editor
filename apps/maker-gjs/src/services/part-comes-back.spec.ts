import { describe, expect, it } from '@gjsify/unit'
import {
  type CharacterDefinition,
  characterToEntity,
  type EntityDefinition,
  type FlagData,
  type GameProjectData,
  type ItemDefinition,
  type ObjectPlacement,
  type RoutineDefinition,
  type TaskData,
  taskFlagId,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { type DeletedPart, DeletedParts, type DeletedPartsDisk, partId } from './deleted-parts.ts'
import { deletedOn } from './deleted-pages.ts'
import { deleteEntity } from './entity-deletion.ts'
import { removeItemWithUndo } from './items-edit.ts'
import { bringPartBack, type EntryKind, partsToBringBack } from './part-comes-back.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectStoreIo } from './project-store.ts'
import { removeRoutineWithUndo } from './routines-edit.ts'
import { removeTaskWithUndo } from './tasks-edit.ts'
import { type Side, twoGames, wait } from './two-games.test-data.ts'
import type { UndoOffer } from './undo-toasts.ts'

const IO = {
  writeText: () => true,
  pathInFolder: (folder: string, path: string) => folder + path,
  exists: () => false,
  readInFolder: () => null,
  remove: () => true,
} as unknown as ProjectStoreIo

const WHOLE = { mapsGone: [], placesTaken: [], hasNoPicture: false, lacksSomething: false }

const figure = (id: string, name: string) =>
  characterToEntity({ id, name, kind: 'npc', spriteSetId: 'people' } as CharacterDefinition)
const flag = (id: string, name: string): FlagData => ({ id, name, kind: 'yes-no', initial: false, scope: 'game' })
const task = (id: string): TaskData =>
  ({ id, title: id, doneWhen: { type: 'flag-is', flag: taskFlagId(id) } }) as TaskData
const key: ItemDefinition = { id: 'key', name: 'Key', kind: 'thing' }
const rest: RoutineDefinition = { id: 'rest', name: 'Rest', actions: [] }

/** The files the app keeps, as they lie there between two starts. */
function memoryDisk(): DeletedPartsDisk {
  const files = new Map<string, DeletedPart>()
  return {
    read: () => [...files.values()].map((part) => structuredClone(part)),
    write: (_path, part) => void files.set(`${part.kind}/${partId(part)}`, part),
    readPicture: () => null,
    remove: (_path, kind, id) => void files.delete(`${kind}/${id}`),
  }
}

/** Deletes as the pages do, and holds the Undo of each message. */
function hostOf() {
  const offers: UndoOffer[] = []
  const report = (_gone: unknown, offer: UndoOffer) => void offers.push(offer)
  const host = {
    confirmEntityDelete: (_names: readonly string[], _uses: unknown, onConfirmed: () => void) => onConfirmed(),
    reportEntitiesDeleted: report,
    reportItemRemoved: report,
    reportItemInUse() {},
    reportRoutineRemoved: report,
    reportRoutineInUse() {},
    reportTaskRemoved: report,
  }
  return { host, offers }
}

/** A game that can be closed and opened again. */
function game(over: Partial<GameProjectData> = {}) {
  const data = {
    id: 'g',
    name: 'G',
    version: '1',
    maps: [],
    spriteSets: [{ id: 'people' }],
    entityLibrary: [figure('rose', 'Rose'), figure('finn', 'Finn')],
    items: [key],
    routines: [rest],
    tasks: [task('one'), task('two'), task('three')],
    flags: [flag('lit', 'Lit'), ...['one', 'two', 'three'].map((id) => flag(taskFlagId(id), `${id}: done`))],
    ...over,
  } as unknown as GameProjectData
  const disk = memoryDisk()
  const { host, offers } = hostOf()
  const open = () => {
    const store = new ProjectStore(IO, new DeletedParts(disk))
    const resource = { path: '/g/game-project.json', data, spriteSets: new Map(), maps: new Map() }
    store.setProject({ resource } as unknown as LoadedProject)
    return store
  }
  const remove: Record<EntryKind, (store: ProjectStore, id: string) => unknown> = {
    entity: (store, id) => deleteEntity(store, host, 'cast', id, () => {}),
    item: (store, id) => removeItemWithUndo(store, host, id, 'en'),
    routine: (store, id) => removeRoutineWithUndo(store, host, id),
    task: (store, id) => removeTaskWithUndo(store, host, id),
    // As the Game page does it.
    flag(store, id) {
      const result = store.removeFlag(id)
      if (result.removed) store.deleted.keep({ kind: 'flag', flag: result.previous })
    },
  }
  return { data, open, remove, offers }
}

export default async () => {
  await describe('something deleted comes back', async () => {
    for (const [kind, id] of [
      ['entity', 'rose'],
      ['item', 'key'],
      ['routine', 'rest'],
      ['task', 'two'],
      ['flag', 'lit'],
    ] as const) {
      await it(`${kind}: whole, after the app was closed`, async () => {
        const { data, open, remove } = game()
        const before = JSON.stringify([
          data.items,
          data.routines,
          data.tasks,
          new Set(data.flags?.map((f) => f.id)).size,
        ])
        remove[kind](open(), id)
        const store = open()
        expect(partsToBringBack(store, kind).map(partId)).toStrictEqual([id])
        expect(bringPartBack(store, kind, id)).toStrictEqual({ id, missing: WHOLE })
        expect(
          JSON.stringify([data.items, data.routines, data.tasks, new Set(data.flags?.map((f) => f.id)).size]),
        ).toBe(before)
        expect(store.findEntity('rose')).toStrictEqual(figure('rose', 'Rose'))
        expect(partsToBringBack(open(), kind)).toStrictEqual([])
        expect(bringPartBack(store, kind, id)).toBe(null)
      })
    }

    await it('is not listed any more once the message took it back', async () => {
      const { open, remove, offers } = game()
      const store = open()
      for (const [kind, id] of [
        ['entity', 'rose'],
        ['item', 'key'],
        ['routine', 'rest'],
        ['task', 'two'],
      ] as const) {
        remove[kind](store, id)
        expect(store.deleted.list(kind).length).toBe(1)
        offers.pop()?.undo()
        expect([store.deleted.list(kind).length, open().deleted.list(kind).length]).toStrictEqual([0, 0])
      }
    })

    await it('stands on the page it was deleted on', async () => {
      const chest: EntityDefinition = { id: 'chest', name: 'Chest', components: [] }
      const { open, remove } = game({ entityLibrary: [figure('rose', 'Rose'), chest] })
      const store = open()
      remove.entity(store, 'rose')
      remove.entity(store, 'chest')
      expect(deletedOn(store, 'characters').map(partId)).toStrictEqual(['rose'])
      expect(deletedOn(store, 'things').map(partId)).toStrictEqual(['chest'])
    })

    await it('is the hero again, unless somebody else is by now', async () => {
      const { data, open, remove } = game({ playerActorId: 'rose' })
      remove.entity(open(), 'rose')
      bringPartBack(open(), 'entity', 'rose')
      expect(data.playerActorId).toBe('rose')
      remove.entity(open(), 'rose')
      open().setPlayerActor('finn', 'cast')
      bringPartBack(open(), 'entity', 'rose')
      expect(data.playerActorId).toBe('finn')
    })

    await it('its id is given to nobody else meanwhile', async () => {
      const { open, remove } = game()
      remove.entity(open(), 'rose')
      expect(open().takenThingIds().has('rose')).toBe(true)
    })

    await it('is not offered when a friend brought it back already', async () => {
      const { open, remove } = game()
      const store = open()
      remove.item(store, 'key')
      store.upsertItem(key)
      expect(partsToBringBack(store, 'item')).toStrictEqual([])
    })

    await it('says when its picture or something it needs is gone', async () => {
      const give = { type: 'actions', actions: [{ id: 'a', type: 'give-item', itemId: 'key' }] }
      const rose = figure('rose', 'Rose')
      const { data, open, remove } = game({
        entityLibrary: [{ ...rose, components: [...rose.components, give] } as EntityDefinition],
      })
      remove.entity(open(), 'rose')
      remove.item(open(), 'key')
      data.spriteSets = []
      const missing = { ...WHOLE, hasNoPicture: true, lacksSomething: true }
      expect(bringPartBack(open(), 'entity', 'rose')?.missing).toStrictEqual(missing)
    })
  })

  await describe('something deleted whose id somebody else has by now', async () => {
    await it('comes back beside the new one', async () => {
      const { data, open, remove } = game()
      const store = open()
      remove.item(store, 'key')
      remove.routine(store, 'rest')
      store.upsertItem({ ...key, name: 'Another key' })
      store.upsertRoutine({ ...rest, name: 'Another rest' })
      expect(bringPartBack(store, 'item', 'key')).toStrictEqual({ id: 'key-2', missing: WHOLE })
      expect(bringPartBack(store, 'routine', 'rest')).toStrictEqual({ id: 'rest-2', missing: WHOLE })
      expect(data.items?.map(({ name }) => name)).toStrictEqual(['Another key', 'Key'])
      expect(data.routines?.map(({ name }) => name)).toStrictEqual(['Another rest', 'Rest'])
    })

    await it('a task has a flag of its own again', async () => {
      const { data, open, remove } = game()
      const store = open()
      remove.task(store, 'two')
      store.upsertFlag(flag(taskFlagId('two'), 'new'))
      store.upsertTask({ ...task('two'), title: 'new' })
      const back = bringPartBack(store, 'task', 'two')
      expect(back).toStrictEqual({ id: 'two-2', missing: WHOLE })
      expect(data.tasks?.map(({ id }) => id)).toStrictEqual(['one', 'two-2', 'three', 'two'])
      expect(data.tasks?.[1].doneWhen).toStrictEqual(task('two-2').doneWhen)
      expect(data.flags?.some(({ id }) => id === taskFlagId('two-2'))).toBe(true)
    })

    await it('what the game remembers is told apart by its name', async () => {
      const { data, open, remove } = game()
      const store = open()
      remove.flag(store, 'lit')
      store.upsertFlag(flag('other', 'Lit'))
      bringPartBack(store, 'flag', 'lit')
      expect(data.flags?.filter(({ name }) => name.startsWith('Lit')).map(({ name }) => name)).toStrictEqual([
        'Lit',
        'Lit 2',
      ])
    })
  })

  await describe('a person comes back to the maps', async () => {
    if (!DOM_AVAILABLE) return
    const ROSE = figure('npc', 'Rose')
    const at = (id: string, tileX: number, defId = 'npc') =>
      ({ id, layerId: 'ground', tileX, tileY: 0, defId }) as ObjectPlacement
    const placesOf = (side: Side, id: string, defId = 'npc') =>
      side.map(id).objectPlacements?.flatMap((one) => (one.defId === defId ? [one.tileX] : []))

    /** Rose stands twice in the room and once in the cave; the host deletes her. */
    async function roseDeleted() {
      const rig = await twoGames()
      const { host, guest } = rig
      host.resource?.data.entityLibrary?.push(structuredClone(ROSE))
      host.map('room').objectPlacements?.push(at('one', 4), at('two', 3))
      host.map('cave').objectPlacements?.push(at('three', 4))
      await rig.join()
      const [hers, his] = [host, guest].map((side) => {
        const store = new ProjectStore(IO)
        store.liveEngine = () => side.engine
        store.setProject({ resource: side.resource } as unknown as LoadedProject)
        store.setCollabSession(side.session)
        return store
      })
      deleteEntity(hers, hostOf().host, 'cast', 'npc', () => {})
      await wait(20)
      return { rig, hers, his }
    }

    await it('everywhere, for the friend, too, who has nothing to bring back', async () => {
      const { rig, hers, his } = await roseDeleted()
      expect(partsToBringBack(his, 'entity')).toStrictEqual([])
      expect(bringPartBack(hers, 'entity', 'npc')?.missing.placesTaken).toStrictEqual([])
      await wait(20)
      for (const side of [rig.host, rig.guest]) {
        expect([placesOf(side, 'room'), placesOf(side, 'cave')]).toStrictEqual([[4, 3], [4]])
      }
      expect(his.findEntity('npc')).toStrictEqual(ROSE)
      await rig.close()
    })

    await it('but not on a map the friend deleted, nor where something else stands now', async () => {
      const { rig, hers, his } = await roseDeleted()
      const [cave, room] = ['cave', 'room'].map((id) => rig.host.map(id).name || id)
      his.removeMap('cave')
      his.putOnMaps([{ mapId: 'room', placement: at('chair', 3, 'h1') }])
      await wait(20)
      const missing = bringPartBack(hers, 'entity', 'npc')?.missing
      expect([missing?.mapsGone, missing?.placesTaken]).toStrictEqual([[cave], [room]])
      await wait(20)
      for (const side of [rig.host, rig.guest]) expect(placesOf(side, 'room')).toStrictEqual([4])
      await rig.close()
    })

    await it('beside a new one with her id, and both stand where they belong', async () => {
      const { rig, hers, his } = await roseDeleted()
      his.upsertEntity({ ...ROSE, name: 'New' }, 'cast')
      his.putOnMaps([{ mapId: 'room', placement: at('new', 2) }])
      await wait(20)
      const id = bringPartBack(hers, 'entity', 'npc')?.id ?? ''
      await wait(20)
      expect(id === 'npc').toBe(false)
      for (const side of [rig.host, rig.guest]) {
        expect([placesOf(side, 'room'), placesOf(side, 'room', id)]).toStrictEqual([[2], [4, 3]])
      }
      expect([his.findEntity('npc')?.name, his.findEntity(id)?.name]).toStrictEqual(['New', 'Rose'])
      await rig.close()
    })
  })
}
