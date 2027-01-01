import { describe, expect, it } from '@gjsify/unit'
import { type HouseWay, type ObjectPlacement, PlaceObjectCommand, type RoutineDefinition } from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'
import { until } from '@pixelrpg/engine/until'

import { type HouseFollower, followersOf, letFollow } from './house-followers.ts'
import { MadeWithSteps } from './made-with-steps.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore, type ProjectStoreIo } from './project-store.ts'
import { type Side, twoGames } from './two-games.test-data.ts'

const IO = {
  writeText: () => true,
  pathInFolder: (folder: string, path: string) => folder + path,
  exists: () => false,
  readInFolder: () => null,
} as unknown as ProjectStoreIo

function storeOf(side: Side): ProjectStore {
  const store = new ProjectStore(IO)
  store.liveEngine = () => side.engine
  store.setProject({ resource: side.resource, editHistories: side.histories } as unknown as LoadedProject)
  store.setCollabSession(side.session)
  return store
}

const to = (x: number, y: number) => ({
  id: 't',
  type: 'teleport',
  targetMapId: 'room',
  targetTileX: x,
  targetTileY: y,
})
const look = (x: number, y: number) => ({ id: 'l', type: 'camera-look-at', target: 'tile', tileX: x, tileY: y })
const thing = (id: string, tileX: number, components: object[]): ObjectPlacement => ({
  ...{ id, layerId: 'ground', tileX, tileY: 5 },
  inline: { id, name: id, components } as unknown as ObjectPlacement['inline'],
})

/** A house of 2x2 went from 0,0 to 3,1 on the open map; its door led into the cave. */
const way: HouseWay = {
  mapId: 'room',
  from: { area: { x: 0, y: 0, columns: 2, rows: 2 }, above: 0 },
  to: { mapId: 'room', x: 3, y: 1 },
  things: [
    { ...thing('door', 0, [{ type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 1 }]), tileY: 1 },
  ],
}

async function moved() {
  const rig = await twoGames()
  const { host, guest } = rig
  const { resource } = host
  if (!resource) throw new Error('no project')
  host.map('cave').objectPlacements?.push(thing('exit', 2, [to(0, 2)]), thing('sign', 3, [to(5, 5)]))
  host.map('room').objectPlacements?.push(thing('mat', 4, [to(1, 1)]))
  const { data } = resource
  const scene = { id: 'scene', name: 'Scene', actions: [look(1, 0)] } as unknown as RoutineDefinition
  data.routines = [...(data.routines ?? []), scene]
  host
    .map('room')
    .objectPlacements?.push(
      thing('teller', 5, [{ type: 'actions', actions: [{ id: 'c', type: 'call-routine', routineId: 'scene' }] }]),
    )
  await rig.join()
  await host.openMap('room')
  const [mine, theirs] = [host, guest].map(storeOf)
  const { engine } = host
  if (!engine) throw new Error('no engine')

  // Stands for the walls that were moved.
  const wall = thing('wall', 0, [])
  const step = new PlaceObjectCommand({ placement: wall })
  engine.executeCommand(step)
  const made = new MadeWithSteps()
  const found = followersOf(way, mine, engine.gameProjectResource?.getMapResource('room') ?? undefined)
  const join = (command: PlaceObjectCommand) => void engine.executeCommand(command, undefined, step)
  const open = { mapId: 'room', join: join as Parameters<typeof letFollow>[2]['join'] }
  made.add(step, letFollow(found, mine, open))

  const leadsOf = (side: Side, mapId: string, id: string) => {
    const placement = side.map(mapId).objectPlacements?.find((one) => one.id === id)
    const { targetTileX, targetTileY } = (placement?.inline?.components[0] ?? {}) as Record<string, unknown>
    return `${targetTileX},${targetTileY}`
  }
  const looksAt = (store: ProjectStore) => {
    const [first] = (store.routines().find(({ id }) => id === 'scene')?.actions ?? []) as unknown as ReturnType<
      typeof look
    >[]
    return `${first?.tileX},${first?.tileY}`
  }
  const all = (side: Side, store: ProjectStore) =>
    [leadsOf(side, 'cave', 'exit'), leadsOf(side, 'room', 'mat'), looksAt(store)].join(' ')
  const go = (which: 'undo' | 'redo') => {
    const next = engine.nextStep(which)
    if (which === 'redo') made.beforeRedo(next)
    engine[which]()
    if (which === 'undo') made.undone(next)
  }
  return { rig, mine, theirs, found, go, mineNow: () => all(host, mine), theirsNow: () => all(guest, theirs), leadsOf }
}

const names = (found: readonly HouseFollower[]) => found.map(({ owner }) => owner.name).sort()

export default async () => {
  if (!DOM_AVAILABLE) return
  await describe('what follows a house that was moved by hand', async () => {
    await it('is every way and every look that meant it, on all maps, for the friend as well', async () => {
      const t = await moved()
      expect(names(t.found)).toStrictEqual(['Scene', 'exit', 'mat'])
      const now = '3,3 4,2 4,1'
      expect(t.mineNow()).toBe(now)
      await until(() => t.theirsNow() === now)
      expect(t.leadsOf(t.rig.host, 'cave', 'sign')).toBe('5,5')
      await t.rig.close()
    })

    await it('goes back with the one undo and comes again with redo', async () => {
      const t = await moved()
      const [before, after] = ['0,2 1,1 1,0', t.mineNow()]
      t.go('undo')
      expect(t.mineNow()).toBe(before)
      await until(() => t.theirsNow() === before)
      t.go('redo')
      expect(t.mineNow()).toBe(after)
      await until(() => t.theirsNow() === after)
      await t.rig.close()
    })

    await it('stays where somebody led it since', async () => {
      const t = await moved()
      t.mine.changePlacement('cave', 'exit', (one) => ({
        ...one,
        inline: thing('exit', 2, [to(5, 0)]).inline,
      }))
      t.go('undo')
      expect(t.mineNow()).toBe('5,0 1,1 1,0')
      await t.rig.close()
    })
  })
}
