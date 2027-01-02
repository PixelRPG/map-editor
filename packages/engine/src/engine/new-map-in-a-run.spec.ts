/** Two who build make a map and a door to it while a friend plays, who has no such map. */

import { describe, expect, it } from '@gjsify/unit'
import { SaveSessionComponent } from '../components/save-session.component.ts'
import { isLeaving } from '../services/door-taken.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, hearDoors, playTwo, throughDoor } from './two-devices-rig.ts'

/** A copy of the cave, which only the device that leads has. */
function makeAttic({ leader: { game } }: Awaited<ReturnType<typeof playTwo>>): void {
  const { data, engine, maps } = game
  const cave = data.maps.find(({ id }) => id === 'cave')
  if (!cave) throw new Error('No cave to copy')
  data.maps = [...data.maps, { ...cave, id: 'attic', path: 'maps/attic.json' }]
  engine.gameProjectResource?.addMap({ ...structuredClone(maps.cave), id: 'attic', name: 'Attic' })
  engine.projectChanged()
}

export default async () => {
  await describe('a map that is made while friends play', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a canvas: a map that is made while friends play')
      return
    }

    await it('is behind a door that stays shut for a friend, who plays on', async () => {
      const rig = await playTwo()
      hearDoors(rig)
      const late: string[] = []
      rig.leader.game.engine.events.on(EngineEvent.WAITS_FOR_NEXT_RUN, ({ what }) => void late.push(what))
      makeAttic(rig)
      await throughDoor(rig, 'attic')
      expect(late).toStrictEqual(['map'])
      // Said once, however often somebody tries.
      await throughDoor(rig, 'attic')
      expect(late).toStrictEqual(['map'])
      expect([rig.along.problem, rig.guest.game.engine.currentMapId]).toStrictEqual([null, 'room'])
      expect(rig.hero(rig.leader, GUEST) !== null).toBe(true)
      expect(isLeaving(rig.leader.game.scene(), GUEST)).toBe(false)
      // All other doors lead on.
      await throughDoor(rig, 'cave')
      expect([rig.along.problem, rig.guest.game.engine.currentMapId]).toStrictEqual([null, 'cave'])
    })

    await it('keeps everybody where they are when a list leads all of them there', async () => {
      const rig = await playTwo()
      hearDoors(rig)
      makeAttic(rig)
      const scene = rig.leader.game.scene()
      const way = { targetMapId: 'attic', targetTileX: 6, targetTileY: 6, playerId: GUEST, takesAll: true }
      scene.mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, way)
      await rig.pass(1000)
      const shown = [rig.leader, rig.guest].map(({ game }) => game.engine.currentMapId)
      expect([...shown, rig.along.problem]).toStrictEqual(['room', 'room', null])
      // Else nothing would be saved on this map any more.
      expect([isLeaving(scene), SessionState.get(scene, SaveSessionComponent)?.leaving]).toStrictEqual([false, false])
    })

    await it('does not lock it for somebody who plays alone', async () => {
      const rig = await playTwo()
      hearDoors(rig)
      rig.leave()
      makeAttic(rig)
      const { engine } = rig.leader.game
      rig.leader.game
        .scene()
        .mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, { targetMapId: 'attic', targetTileX: 6, targetTileY: 6 })
      await rig.pass(1000)
      expect(engine.currentMapId).toBe('attic')
    })
  })
}
