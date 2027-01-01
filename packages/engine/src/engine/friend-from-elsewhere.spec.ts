/** Somebody comes along who lives on a map the guest was never on. Really played on two engines, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { CompanionComponent, MovementComponent, PlacementIdComponent } from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { livingMaps } from '../services/scene-life.ts'
import { heroOf } from '../services/heroes.ts'
import { EngineEvent } from '../types/index.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import { DOM_AVAILABLE, place } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'

type Rig = Awaited<ReturnType<typeof playTwo>>
type Device = Rig['leader']

/** The next map that device is asked to read is there when the answer is called. */
function holdReading(loader: ProjectLoader): () => void {
  const read = loader.prepareMaps.bind(loader)
  let isRead = () => {}
  const gate = new Promise<void>((resolve) => {
    isRead = resolve
  })
  loader.prepareMaps = async (...asked) => {
    loader.prepareMaps = read
    await gate
    return read(...asked)
  }
  return isRead
}

/** Ann lives in the attic, a third map that neither of the two has seen. By the copy of the guest it is `theirs` who lives there under her name. */
async function annInTheAttic(theirs: 'ann' | 'slow-ann' = 'ann') {
  const rig = await playTwo({
    figures: { ann: [{ type: 'movement', tilesPerSec: 6 }], 'slow-ann': [{ type: 'movement', tilesPerSec: 3 }] },
    onOpened: ({ data, maps, engine }, isLeader) => {
      const ann = { ...place('ann', 8, isLeader ? 'ann' : theirs), tileY: 8 }
      maps.attic = { ...structuredClone(maps.cave), id: 'attic', name: 'attic', objectPlacements: [ann] }
      data.maps.push({ id: 'attic', name: 'Attic', path: 'maps/attic.json', type: 'map' } as never)
      engine.projectChanged()
    },
  })
  const { engine } = rig.leader.game
  const { loader } = engine as unknown as { loader: ProjectLoader }
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => loader.teleport(door))
  const whereIs = (playerId: string) => livingMaps(rig.leader.game.scene().engine).find((map) => heroOf(map, playerId))
  /** `playerId` goes alone through a door to that map. */
  const set = async (playerId: string, targetMapId: string) => {
    const from = whereIs(playerId)
    const door = { targetMapId, targetTileX: 6, targetTileY: 6, playerId }
    if (from) mapEventsOf(from)?.emit(EngineEvent.TELEPORT_REQUESTED, door)
    await rig.pass(900)
  }
  return {
    ...rig,
    set,
    /** The same, and their device shows it. */
    async go(playerId: string, targetMapId: string) {
      await set(playerId, targetMapId)
      const at = playerId === ME ? rig.leader : rig.guest
      expect(at.game.engine.currentMapId).toBe(targetMapId)
    },
    annJoins() {
      const scene = rig.leader.game.scene()
      const ann = scene.world.entities.find((one) => one.get(PlacementIdComponent)?.id === 'ann')
      if (!ann) throw new Error('ann is not at home')
      scene.mapEvents.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId: ann.id, playerId: ME })
    },
    /** How fast those are who go along on the screen of that device. */
    speeds: ({ game }: Device) =>
      game
        .entities()
        .filter((one) => one.isActive && one.has(CompanionComponent))
        .map((one) => one.get(MovementComponent)?.tilesPerSec),
    /** How many of Ann go along on the screen of that device. */
    anns: ({ game }: Device) => game.entities().filter((one) => one.isActive && one.has(CompanionComponent)).length,
    hasAttic: () =>
      (
        rig.guest.game.engine as unknown as { loader: { resource: { maps: Map<string, MapResource> } } }
      ).loader.resource.maps.has('attic'),
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a friend from a map the guest was never on', async () => {
    await it('is there for a guest who was there when they came', async () => {
      const { go, annJoins, anns, leader, guest, along, hasAttic, pass } = await annInTheAttic()
      await go(GUEST, 'cave')
      await go(ME, 'attic')
      expect(hasAttic()).toBe(false)
      annJoins()
      await pass(300)
      await go(ME, 'cave')
      expect([anns(leader), anns(guest), along.problem]).toStrictEqual([1, 1, null])
    })

    await it('is the one the leader has, where the guest has another one in that place', async () => {
      const { go, annJoins, speeds, leader, guest, along, pass, eachFrame } = await annInTheAttic('slow-ann')
      const seen = new Set<unknown>()
      await go(GUEST, 'cave')
      // At hand, as where the game begins there.
      await guest.game.engine.gameProjectResource?.loadMap('attic')
      await go(ME, 'attic')
      const { loader } = guest.game.engine as unknown as { loader: ProjectLoader }
      const isRead = holdReading(loader)
      annJoins()
      await pass(300)
      eachFrame(() => {
        for (const speed of speeds(guest)) seen.add(speed)
      })
      await go(ME, 'cave')
      // Only now they look, and have to ask for the right one while Ann is there already.
      isRead()
      await pass(800)
      expect([speeds(leader), speeds(guest), [...seen], along.problem]).toStrictEqual([[6], [6], [6], null])
    })

    await it('stays away when they went on before their home was read', async () => {
      const { go, set, annJoins, anns, leader, guest, along, hasAttic, pass } = await annInTheAttic()
      const { loader } = guest.game.engine as unknown as { loader: ProjectLoader }
      await go(GUEST, 'cave')
      await go(ME, 'attic')
      const isRead = holdReading(loader)
      annJoins()
      await pass(300)
      await go(ME, 'cave')
      // Ann goes along, so nobody is left to be built here.
      await set(ME, 'attic')
      expect(hasAttic()).toBe(false)
      isRead()
      await pass(800)
      expect([leader.game.engine.currentMapId, hasAttic(), anns(guest), along.problem]).toStrictEqual([
        'attic',
        true,
        0,
        null,
      ])
    })

    await it('is there at once for a guest whose page is loaded anew on a map that was played all the time', async () => {
      const { go, annJoins, anns, leader, guest, leave, newLine, hasAttic, pass } = await annInTheAttic()
      // With a place at the door, which is kept for them.
      const join = (isBack: boolean) => {
        const line = newLine()
        leader.game.engine.together.lead(line.host, { name: 'Fox', place: 1, isBack })
        return { line, along: guest.game.engine.together.playAlong(line.guest) }
      }
      leave()
      const { line } = join(false)
      await pass(800)
      await go(GUEST, 'cave')
      await go(ME, 'attic')
      line.hangUp()
      annJoins()
      await pass(300)
      await go(ME, 'cave')
      expect(hasAttic()).toBe(false)
      const { along } = join(true)
      for (let i = 0; i < 100 && !along.isLooking; i++) await pass(16)
      expect([anns(leader), anns(guest), along.problem]).toStrictEqual([1, 1, null])
    })

    await it('is there for a guest who was still reading the map when they came', async () => {
      const { go, set, annJoins, anns, leader, guest, along, pass } = await annInTheAttic()
      const { loader } = guest.game.engine as unknown as { loader: ProjectLoader }
      await go(ME, 'attic')
      const isRead = holdReading(loader)
      await set(GUEST, 'cave')
      annJoins()
      await pass(300)
      await go(ME, 'cave')
      isRead()
      await pass(800)
      expect([anns(leader), anns(guest), along.problem, along.isLooking]).toStrictEqual([1, 1, null, true])
    })
  })
}
