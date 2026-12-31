import { describe, expect, it } from '@gjsify/unit'
import { type ObjectPlacement, PlaceObjectCommand } from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { noFiles } from './no-files.test-data.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import { takeGoneOff } from './take-gone-off.ts'
import { type Rig, type Side, twoGames, wait } from './two-games.test-data.ts'

const MAPS = ['room', 'cave']
const place = (id: string, over: Partial<ObjectPlacement>) =>
  ({ id, layerId: 'ground', tileX: 1, tileY: 0, ...over }) as ObjectPlacement

/** A store as the window has it, on the game of `side`. */
function storeOf(side: Side): ProjectStore {
  const store = new ProjectStore(noFiles())
  store.liveEngine = () => side.engine
  store.setProject({ resource: side.resource, editHistories: side.histories } as unknown as LoadedProject)
  store.setCollabSession(side.session)
  return store
}

/** Two lamps in the room and one in the cave, one of them beyond the edge. No Library knows a lamp. */
async function withLamps() {
  const rig = await twoGames()
  const lamp = (id: string, tileX: number) => place(id, { defId: 'lamp', tileX })
  const own = place('own', { inline: { id: 'own', name: 'Own', components: [] } })
  rig.host.map('room').objectPlacements?.push(lamp('one', 1), lamp('two', 99), own)
  rig.host.map('cave').objectPlacements?.push(lamp('three', 2))
  await rig.join()
  return { rig, store: storeOf(rig.host), guest: storeOf(rig.guest) }
}

const lamps = (side: Side) =>
  MAPS.flatMap((id) => side.map(id).objectPlacements?.filter(({ defId }) => defId === 'lamp') ?? [])
    .map(({ id, tileX }) => `${id} ${tileX}`)
    .sort()
const both = ({ host, guest }: Rig) => [lamps(host), lamps(guest)]
const same = ({ host, guest }: Rig) =>
  expect(MAPS.map((id) => guest.digest(id))).toStrictEqual(MAPS.map((id) => host.digest(id)))

export default async () => {
  if (!DOM_AVAILABLE) {
    await describe.skip('taking off what the Library has no more — needs GJS', async () => {})
    return
  }

  await describe('taking off what the Library has no more', async () => {
    // Whatever is put on a map stands inside it.
    const ALL = ['one 1', 'three 2', 'two 5']

    await it('goes over every map, here and at the friend, and says how many and from where', async () => {
      const { rig, store } = await withLamps()
      const taken = takeGoneOff(store)
      await wait(20)
      expect([taken?.count, taken?.mapNames]).toStrictEqual([3, MAPS.map((id) => rig.host.map(id).name || id)])
      expect(both(rig)).toStrictEqual([[], []])
      expect(rig.host.map('room').objectPlacements?.some(({ id }) => id === 'own')).toBe(true)
      same(rig)
      expect(takeGoneOff(store)).toBe(null)
      await rig.close()
    })

    await it('comes back everywhere with one Undo, whichever map is open, and also what lay beyond the edge', async () => {
      const { rig, store } = await withLamps()
      await rig.host.openMap('room')
      await rig.guest.openMap('cave')
      const taken = takeGoneOff(store)
      await wait(20)
      expect(both(rig)).toStrictEqual([[], []])
      expect(taken?.offer.left()).toBe(true)
      taken?.offer.undo()
      await wait(20)
      expect(both(rig)).toStrictEqual([ALL, ALL])
      expect(taken?.offer.left()).toBe(false)
      same(rig)
      await rig.close()
    })

    await it('leaves the arrow of a map with what somebody did there', async () => {
      const { rig, store } = await withLamps()
      await rig.host.openMap('room')
      const chair = new PlaceObjectCommand({ placement: place('chair', { defId: 'h1', tileX: 2 }) })
      rig.host.engine?.executeCommand(chair)
      const newest = () => MAPS.map((id) => rig.host.histories.newest(id))
      const taken = takeGoneOff(store)
      expect(newest()).toStrictEqual([chair, null])
      taken?.offer.undo()
      expect(newest()).toStrictEqual([chair, null])
      await rig.close()
    })

    await it('gives the id to nothing new, which would stand where the Undo puts them', async () => {
      const { rig, store } = await withLamps()
      takeGoneOff(store)
      expect(store.takenThingIds().has('lamp')).toBe(true)
      await rig.close()
    })

    await it('offers nothing for a map that is gone', async () => {
      const { rig, store } = await withLamps()
      const taken = takeGoneOff(store)
      for (const id of MAPS) rig.host.resource?.maps.delete(id)
      expect(taken?.offer.left()).toBe(false)
      await rig.close()
    })
  })
}
