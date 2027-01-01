/** What is done to several things of the Library at once, alone and with a friend. GJS only: it reads the packs. */

import { describe, expect, it, on } from '@gjsify/unit'
import type { ComponentData, EntityDefinition, ObjectPlacement } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { quiet } from '@pixelrpg/gjs/at-rest'

import { type ManyActions, manyActions, sharedValue } from './many-at-once.ts'
import type { LoadedProject } from './project-loader.ts'
import { noFiles } from './no-files.test-data.ts'
import { ProjectStore } from './project-store.ts'
import { type Side, twoGames } from './two-games.test-data.ts'
import type { UndoOffer } from './undo-toasts.ts'

const COUNT = 20
const IDS = Array.from({ length: COUNT }, (_none, i) => `guard-${i}`)
const guard = (id: string, i: number): EntityDefinition => ({
  id,
  name: `Guard ${i}`,
  components: [
    { type: 'visual', spriteSetId: 'people', spriteId: i } as ComponentData,
    { type: 'movement', tilesPerSec: i % 2 ? 2 : 3 } as ComponentData,
  ],
})

/** Twenty guards on both sides, each on two maps. */
async function guards() {
  let writes = 0
  const ioOf = (wrote: () => void) =>
    noFiles({
      writeText: () => {
        wrote()
        return true
      },
    })
  const rig = await twoGames()
  const { host, guest } = rig
  host.resource?.data.entityLibrary?.push(...IDS.map(guard))
  for (const map of ['room', 'cave']) {
    const places = IDS.map((defId, i) => ({ id: `${map}-${i}`, defId, layerId: 'ground', tileX: 1, tileY: 0 }))
    host.map(map).objectPlacements?.push(...(places as ObjectPlacement[]))
  }
  await rig.join()
  const storeOf = (side: Side, wrote = () => {}) => {
    const store = new ProjectStore(ioOf(wrote))
    store.liveEngine = () => side.engine
    store.setProject({ resource: side.resource, editHistories: side.histories } as unknown as LoadedProject)
    store.setCollabSession(side.session)
    return store
  }
  const stores = { mine: storeOf(host, () => void writes++), theirs: storeOf(guest) }
  const said: { message: string; offer: UndoOffer }[] = []
  const actions: ManyActions = manyActions(
    stores.mine,
    {
      confirmEntityDelete: (_names, _uses, onConfirmed) => onConfirmed(),
      reportEntitiesDeleted: (gone, offer) => void said.push({ message: `Deleted ${gone.length}`, offer }),
      reportManyChanged: (message, offer) => void said.push({ message, offer }),
    },
    'objects',
    () => {},
  )
  const speeds = (store: ProjectStore) =>
    IDS.map((id) => store.findEntity(id)?.components.find(({ type }) => type === 'movement')?.tilesPerSec)
  /** How many operations, and how many writes of the project, `run` takes. */
  const count = async (run: () => void) => {
    const { session } = host
    if (!session) throw new Error('nobody is here')
    const sent = { project: 0, map: 0, writes }
    const [toProject, toMap] = [session.sendProjectOp.bind(session), session.sendMapEdit.bind(session)]
    session.sendProjectOp = (...op) => (sent.project++, toProject(...op))
    session.sendMapEdit = (...op) => (sent.map++, toMap(...op))
    run()
    session.sendProjectOp = toProject
    session.sendMapEdit = toMap
    // All of it has arrived and is written.
    await quiet()
    return { ...sent, writes: writes - sent.writes }
  }
  const faster = (speed: number) => actions.change(IDS, 'movement', (now) => ({ ...now, tilesPerSec: speed }))
  return { rig, stores, actions, said, speeds, faster, count }
}

export default async () => {
  await describe('the value several have together', async () => {
    await it('is there only where all have the same', async () => {
      expect([sharedValue([2, 2]), sharedValue([2, 3]), sharedValue([])]).toStrictEqual([2, null, null])
      expect(sharedValue([{ a: 1 }, { a: 1 }])).toStrictEqual({ a: 1 })
    })
  })

  await on('Gjs', async () => {
    await describe('twenty guards at once', async () => {
      const before: number[] = IDS.map((_id, i) => (i % 2 ? 2 : 3))

      await it('get one speed with one operation each, one message and one Undo, here and at the friend', async () => {
        const { rig, stores, said, speeds, faster, count } = await guards()
        expect(await count(() => faster(5))).toStrictEqual({ project: COUNT, map: 0, writes: 1 })
        for (const store of Object.values(stores)) expect(sharedValue(speeds(store))).toBe(5)
        expect(said.map(({ message }) => message)).toStrictEqual([`Changed ${COUNT}`])
        expect(await count(() => said[0].offer.undo())).toStrictEqual({ project: COUNT, map: 0, writes: 1 })
        for (const store of Object.values(stores)) expect(speeds(store)).toStrictEqual(before)
        await rig.close()
      })

      await it('keep what the friend did in between when it is undone', async () => {
        const { rig, stores, said, speeds, faster } = await guards()
        faster(5)
        await until(() => sharedValue(speeds(stores.theirs)) === 5)
        const [first, second] = IDS.map((id) => stores.theirs.findEntity(id) as EntityDefinition)
        stores.theirs.upsertEntity({ ...first, name: 'Mia' }, 'cast')
        const components = second.components.map((c) => (c.type === 'movement' ? { ...c, tilesPerSec: 9 } : c))
        stores.theirs.upsertEntity({ ...second, components }, 'cast')
        await until(() => speeds(stores.mine)[1] === 9)
        expect(said[0].offer.left()).toBe(true)
        said[0].offer.undo()
        await until(() => speeds(stores.theirs)[0] === before[0])
        await quiet()
        for (const store of Object.values(stores)) {
          expect(speeds(store)).toStrictEqual(before.with(1, 9))
          expect(store.findEntity(IDS[0])?.name).toBe('Mia')
        }
        await rig.close()
      })

      await it('get a speed where a figure had none of its own, and lose it again', async () => {
        const { rig, stores, said, speeds, faster } = await guards()
        const plain = { id: IDS[0], name: 'Child', components: [], editorData: { template: 'character' } }
        stores.mine.upsertEntity(plain, 'cast')
        faster(5)
        expect(speeds(stores.mine)[0]).toBe(5)
        said[0].offer.undo()
        expect(stores.mine.findEntity(IDS[0])?.components).toStrictEqual([])
        await rig.close()
      })

      await it('leave alone the one that has the value already, and say nothing when all have it', async () => {
        const { rig, said, faster } = await guards()
        faster(3)
        faster(3)
        expect(said.map(({ message }) => message)).toStrictEqual(['Changed 10'])
        await rig.close()
      })

      await it('are deleted with one operation for each and for each place, but never the hero', async () => {
        const { rig, stores, actions, said, count } = await guards()
        stores.mine.setPlayerActor(IDS[0], 'cast')
        const sent = await count(() => actions.delete(IDS))
        expect(sent).toStrictEqual({ project: COUNT - 1, map: 2 * (COUNT - 1), writes: 1 })
        for (const store of Object.values(stores)) {
          expect(IDS.filter((id) => store.findEntity(id))).toStrictEqual([IDS[0]])
        }
        expect(said.map(({ message }) => message)).toStrictEqual([`Deleted ${COUNT - 1}`])
        said[0].offer.undo()
        await until(() => IDS.every((id) => stores.theirs.findEntity(id)))
        for (const store of Object.values(stores)) expect(IDS.every((id) => store.findEntity(id))).toBe(true)
        await rig.close()
      })
    })
  })
}
