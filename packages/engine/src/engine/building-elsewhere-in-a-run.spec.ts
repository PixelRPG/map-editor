/** Whoever builds goes on building on another map, while a friend plays on where they are. */

import { describe, expect, it } from '@gjsify/unit'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { SaveSessionComponent } from '../components/save-session.component.ts'
import { whose } from '../services/hero-arrival.ts'
import { heroesIn } from '../services/heroes.ts'
import { livingMaps } from '../services/scene-life.ts'
import { areToolsHere } from '../services/runtime-mode.ts'
import { EngineEvent } from '../types/index.ts'
import { named } from '../utils/named.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { building, contentAt, friendTiles, GUARD, hearts } from './building-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, throughDoor, type TwoDevices, type TwoPlayed } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'

const WALL = 4
const RIGHT = { moveX: 1, moveY: 0 }
/** Somebody else at the keyboard of whoever builds. */
const BESIDE = 'player-3'

/** The maps that are played, each with whoever has a hero there, one for each hero. */
const played = ({ leader: { game } }: TwoPlayed) =>
  livingMaps(game.scene().engine)
    .map((map) => [(map as ReturnType<typeof game.scene>).mapResource.mapData.id, ...heroesIn(map).map(whose).sort()])
    .sort()

/** A third map, which both devices have from the beginning. */
const withAttic: TwoDevices['onOpened'] = ({ data, engine, maps }) => {
  const cave = data.maps.find(({ id }) => id === 'cave')
  if (cave) data.maps.push({ ...cave, id: 'attic', path: 'maps/attic.json' })
  engine.gameProjectResource?.addMap({ ...structuredClone(maps.cave), id: 'attic', name: 'Attic' })
}

const shown = ({ leader, guest }: TwoPlayed) => [leader, guest].map(({ game }) => game.engine.currentMapId)

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('building on another map while a friend plays', async () => {
    await it('leaves the friend where they are, who plays on and has each edit of the other map', async () => {
      const rig = await building([3, 5])
      await rig.engine.loadMap('cave')
      await rig.pass(500)
      expect([shown(rig), rig.along.problem]).toStrictEqual([['cave', 'room'], null])
      expect([rig.engine.isWorldAlive(), rig.engine.areToolsHere()]).toStrictEqual([true, true])
      expect(played(rig)).toStrictEqual([['cave'], ['room', GUEST]])
      rig.guest.wish = RIGHT
      await rig.pass(600)
      rig.guest.wish = {}
      await rig.pass(400)
      const [here, there] = friendTiles(rig)
      expect((here?.[0] ?? 0) > 3).toBe(true)
      expect(there).toStrictEqual(here)
      const before = contentAt(rig.leader, 'cave')
      rig.engine.paintTileAt('ground', 8, 3, WALL)
      await rig.pass(300)
      const after = contentAt(rig.guest, 'cave')
      expect(after).not.toEqual(before)
      expect(after).toStrictEqual(contentAt(rig.leader, 'cave'))
      rig.engine.undo()
      await rig.pass(300)
      expect(contentAt(rig.guest, 'cave')).toStrictEqual(before)
    })

    await it('comes back to the map of the friend as it is by now', async () => {
      const rig = await building([3, 5], { things: [{ id: 'guard', at: [9, 9], components: GUARD }] })
      const room = rig.leader.game.scene()
      await rig.engine.loadMap('cave')
      await rig.pass(300)
      const guard = room.world.entities.find((one) => one.get(PlacementIdComponent)?.id === 'guard')
      if (guard) room.mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: named(guard), amount: 2 })
      await rig.pass(300)
      expect(areToolsHere(room)).toBe(false)
      await rig.engine.loadMap('room')
      await rig.pass(500)
      expect([rig.leader.game.scene() === room, areToolsHere(room), rig.along.problem]).toStrictEqual([
        true,
        true,
        null,
      ])
      expect(played(rig)).toStrictEqual([['room', GUEST]])
      expect([rig.leader, rig.guest].map((one) => hearts(one, 'guard'))).toStrictEqual([3, 3])
      rig.engine.paintTileAt('ground', 8, 3, WALL)
      await rig.pass(300)
      expect(contentAt(rig.guest)).toStrictEqual(contentAt(rig.leader))
    })

    await it('plays on there with everybody at this device, and the friend stays', async () => {
      const rig = await building([3, 5])
      const { engine } = rig
      engine.setSeats([...engine.seats, { playerId: BESIDE, source: { kind: 'gamepad', place: 0 } }])
      await rig.pass(300)
      await engine.loadMap('cave')
      await rig.pass(300)
      engine.buildInRun(false)
      await rig.pass(500)
      expect(played(rig)).toStrictEqual([
        ['cave', ME, BESIDE],
        ['room', GUEST],
      ])
      expect([shown(rig), rig.along.problem, engine.areToolsHere()]).toStrictEqual([['cave', 'room'], null, false])
    })

    await it('has one hero there, also after several maps', async () => {
      const rig = await building([3, 5], { onOpened: withAttic })
      const { engine } = rig
      for (const mapId of ['cave', 'attic', 'room', 'attic', 'cave']) {
        await engine.loadMap(mapId)
        await rig.pass(300)
      }
      engine.buildInRun(false)
      await rig.pass(300)
      expect(played(rig)).toStrictEqual([
        ['cave', ME],
        ['room', GUEST],
      ])
    })

    await it('meets a friend who comes through a door, and their map is over', async () => {
      const rig = await building([3, 5])
      await rig.engine.loadMap('cave')
      await rig.pass(300)
      await throughDoor(rig, 'cave')
      expect(played(rig)).toStrictEqual([['cave', GUEST]])
      expect([shown(rig), rig.along.problem, rig.engine.areToolsHere()]).toStrictEqual([['cave', 'cave'], null, true])
    })

    await it('stays there when a list takes everybody along', async () => {
      const rig = await building([3, 5])
      const way = { targetMapId: 'cave', targetTileX: 6, targetTileY: 6, playerId: GUEST, takesAll: true }
      rig.leader.game.scene().mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, way)
      await rig.pass(1500)
      expect([shown(rig), rig.along.problem, rig.engine.areToolsHere()]).toStrictEqual([['room', 'cave'], null, true])
      expect(played(rig)).toStrictEqual([['cave', GUEST], ['room']])
    })

    await it('is alone there when the last friend leaves', async () => {
      const rig = await building([3, 5])
      await rig.engine.loadMap('cave')
      await rig.pass(300)
      rig.leave()
      rig.engine.friendsLeft()
      await rig.pass(500)
      expect(played(rig)).toStrictEqual([['cave']])
      expect([rig.engine.isWorldAlive(), rig.engine.areToolsHere(), rig.engine.whenMapIsFree()]).toStrictEqual([
        true,
        true,
        null,
      ])
      await rig.engine.loadMap('room')
      rig.engine.buildInRun(false)
      await rig.pass(300)
      expect(played(rig)).toStrictEqual([['room', ME]])
    })

    await it('has a friend back where they were whose device said nothing for a while', async () => {
      const rig = await building([3, 5])
      rig.guest.isOff = true
      await rig.pass(5000)
      await rig.engine.loadMap('cave')
      await rig.pass(500)
      rig.guest.isOff = false
      await rig.pass(1500)
      expect([played(rig), friendTiles(rig)]).toStrictEqual([
        [['cave'], ['room', GUEST]],
        [
          [3, 5],
          [3, 5],
        ],
      ])
    })

    await it('writes the saves of the run from the map on the screen', async () => {
      const rig = await building([3, 5])
      const room = rig.leader.game.scene()
      const savingOf = (map: typeof room) => SessionState.get(map, SaveSessionComponent)
      const before = savingOf(room)
      const { playTimeMs = 0 } = before ?? {}
      await rig.engine.loadMap('cave')
      const now = savingOf(rig.leader.game.scene())
      // What is known of the slots, or the next save would not dare to take the place of the last.
      expect(before !== null && now?.saves === before.saves).toBe(true)
      expect(playTimeMs > 0 && (now?.playTimeMs ?? 0) >= playTimeMs).toBe(true)
    })

    await it('does nothing where the map is open already', async () => {
      const rig = await building([3, 5])
      const room = rig.leader.game.scene()
      await rig.engine.loadMap('room')
      await rig.pass(300)
      expect([rig.leader.game.scene() === room, played(rig)]).toStrictEqual([true, [['room', GUEST]]])
    })

    await it('shows whoever only looks on the map where somebody plays', async () => {
      const rig = await building([3, 5])
      rig.leave()
      rig.engine.setSeats([
        { playerId: ME, source: { kind: 'keyboard', part: 'whole' } },
        { playerId: BESIDE, source: { kind: 'line' } },
      ])
      await rig.pass(300)
      await rig.engine.loadMap('cave')
      await rig.pass(300)
      expect(played(rig)).toStrictEqual([['cave'], ['room', BESIDE]])
      const line = rig.newLine()
      rig.engine.together.lead(line.host)
      const looking = rig.guest.game.engine.together.lookOn(line.guest)
      await rig.pass(1500)
      expect([looking.problem, shown(rig)]).toStrictEqual([null, ['cave', 'room']])
    })

    for (const mapId of ['room', 'cave'])
      await it(`lets a friend in who comes meanwhile, in the ${mapId}`, async () => {
        const rig = await building([3, 5])
        rig.leave()
        rig.engine.friendsLeft()
        await rig.pass(300)
        await rig.engine.loadMap(mapId)
        await rig.pass(300)
        const line = rig.newLine()
        rig.engine.together.lead(line.host, { name: 'Fox', place: 1 })
        const along = rig.guest.game.engine.together.playAlong(line.guest)
        await rig.pass(1500)
        expect([along.problem, shown(rig), played(rig)]).toStrictEqual([null, [mapId, mapId], [[mapId, GUEST]]])
      })
  })
}
