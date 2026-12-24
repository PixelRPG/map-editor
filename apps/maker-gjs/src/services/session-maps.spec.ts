import { describe, expect, it } from '@gjsify/unit'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'

import { MAX_WAITING_EDITS } from './collab-map-ops.ts'
import { type Rig, stroke, twoGames, wait } from './two-games.test-data.ts'

const settle = () => wait(20)
const same = ({ host, guest }: Rig) =>
  expect(['room', 'cave'].map((id) => guest.digest(id))).toStrictEqual(['room', 'cave'].map((id) => host.digest(id)))

export default async () => {
  await describe('a shared session while maps are opened and left', async () => {
    if (!DOM_AVAILABLE) return

    await it('can be joined while the host has no map open', async () => {
      const rig = await twoGames()
      await rig.join()
      expect(rig.guest.resource?.data.name).toBe('P')
      same(rig)
      await rig.close()
    })

    await it('goes on in the next engine, on either side', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('room')
      await rig.join()
      await guest.openMap('room')
      for (const [round, side, other] of [
        [1, host, guest],
        [2, guest, host],
        [3, host, guest],
      ] as const) {
        side.closeMap()
        other.paint(round, round)
        await settle()
        expect(side.savedMaps).toStrictEqual(Array(side.savedMaps.length).fill('room'))
        await side.openMap('room')
        side.paint(round, round + 10, round)
        await settle()
        expect(other.row('room')[round]).toBe(round + 10)
        same(rig)
      }
      await rig.close()
    })

    await it('keeps what arrives for a map while it is being opened', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('room')
      await rig.join()
      await guest.openMap('room', async () => {
        host.paint(1, 1)
        await settle()
        host.paint(2, 2)
      })
      await settle()
      expect(guest.row('room')).toStrictEqual({ 1: 1, 2: 2 })
      same(rig)
      await rig.close()
    })

    await it('keeps what arrives while the engine goes from one map to the other', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('cave')
      await rig.join()
      await guest.openMap('room')
      let going = true
      const gone = guest.switchMap('cave').then(() => {
        going = false
      })
      // At every step of the change, so also while the scene is half built.
      let sprite = 0
      for (; going && sprite < 500; sprite++) {
        host.paint(sprite % 6, sprite + 1, 0)
        await Promise.resolve()
      }
      await gone
      expect(sprite).toBeGreaterThan(5)
      await settle()
      same(rig)
      // What is on screen, not only what is in the data.
      const { currentMapId } = guest.engine ?? {}
      expect(currentMapId).toBe('cave')
      const shown = [...(guest.engine?.gameProjectResource?.getMapResource('cave')?.tileMaps() ?? [])]
      expect(shown.length).toBeGreaterThan(0)
      expect(shown.every((map) => guest.engine?.excalibur.currentScene.world.entities.includes(map))).toBe(true)
      await rig.close()
    })

    await it('lets each work on a map of their own, and shows both when they come back', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('room')
      await rig.join()
      await guest.openMap('room')
      host.paint(0, 1)
      await settle()
      await guest.switchMap('cave')
      host.paint(1, 1)
      guest.paint(2, 2)
      await settle()
      same(rig)
      await guest.switchMap('room')
      await host.switchMap('cave')
      expect(guest.row('room')).toStrictEqual({ 0: 1, 1: 1 })
      expect(host.row('cave')).toStrictEqual({ 2: 2 })
      same(rig)
      await rig.close()
    })

    await it('takes back a stroke on a map the other one has left', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('room')
      await rig.join()
      await guest.openMap('room')
      host.paint(1, 1)
      host.paint(2, 1)
      await settle()
      guest.closeMap()
      host.engine?.undo()
      await settle()
      expect(guest.row('room')).toStrictEqual({ 1: 1 })
      // A map that was left has nothing to undo, as when working alone.
      await guest.openMap('room')
      expect(guest.engine?.undo()).toBe(false)
      same(rig)
      await rig.close()
    })

    await it('does not lose or repeat what is painted while the guest gets the copy', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('room')
      host.paint(0, 1)
      await rig.startJoin()
      rig.connect()
      host.paint(1, 1)
      for (let i = 2; i < 6; i++) {
        await wait(1)
        host.paint(i, i)
      }
      for (let i = 0; i < 100 && !guest.session; i++) await wait(5)
      await settle()
      expect(Object.keys(guest.row('room'))).toStrictEqual(['0', '1', '2', '3', '4', '5'])
      same(rig)
      await rig.close()
    })

    await it('ends with one winner when both paint the same place at once', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('room')
      await rig.join()
      await guest.openMap('room')
      host.paint(1, 5)
      guest.paint(1, 6)
      guest.paint(2, 6)
      host.paint(2, 5)
      await settle()
      expect(guest.row('room')).toStrictEqual(host.row('room'))
      same(rig)
      await rig.close()
    })

    await it('ignores an edit of a map that is gone', async () => {
      const rig = await twoGames()
      const { host } = rig
      await rig.join()
      host.resource?.data.maps.pop()
      rig.smuggle({ kind: 'tile.cells', payload: stroke(1, 1).payload, peerId: 'peer-Tom', seq: 0, mapId: 'cave' })
      rig.smuggle({ kind: 'tile.cells', payload: stroke(1, 1).payload, peerId: 'peer-Tom', seq: 1, mapId: 'room' })
      await settle()
      expect(host.row('room')).toStrictEqual({ 1: 1 })
      expect(host.differs).toBe(0)
      await rig.close()
    })

    await it('says it on both sides when the two maps are not the same', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('room')
      await rig.join()
      await guest.openMap('room')
      guest.map('cave').layers[0].name = 'Something else'
      host.paint(1, 1)
      await host.switchMap('cave')
      host.paint(1, 1)
      await wait(3_200)
      expect([host.differs, guest.differs]).toStrictEqual([1, 1])
      await rig.close()
    })

    await it('says it on both sides when more edits wait than it can hold', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await rig.join()
      host.session?.setEngine(null, true)
      const send = (seq: number, sprite: number) =>
        rig.smuggle({ kind: 'tile.cells', payload: stroke(1, sprite).payload, peerId: 'peer-Tom', seq, mapId: 'room' })
      for (let seq = 0; seq < MAX_WAITING_EDITS; seq++) send(seq, seq === MAX_WAITING_EDITS - 1 ? 7 : 1)
      await settle()
      expect([host.differs, guest.differs]).toStrictEqual([0, 0])
      for (let more = 0; more < 3; more++) send(MAX_WAITING_EDITS + more, 9)
      await settle()
      expect([host.differs, guest.differs]).toStrictEqual([1, 1])
      // What did wait is not lost with it.
      host.session?.setEngine(null)
      await settle()
      expect(host.row('room')).toStrictEqual({ 1: 7 })
      await rig.close()
    })

    await it('says it on both sides when more changes of the project wait than it can hold', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await rig.join()
      if (host.session) host.session.onProjectOpReceived = null
      const payload = { initialMapId: 'room' }
      for (let seq = 0; seq <= MAX_WAITING_EDITS; seq++) {
        expect(host.differs).toBe(0)
        rig.smuggle({ kind: '__project/startup.set', payload, peerId: 'peer-Tom', seq })
      }
      await settle()
      expect([host.differs, guest.differs]).toStrictEqual([1, 1])
      await rig.close()
    })

    await it('hides a pointer that is on no map any more', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('room')
      await rig.join()
      const seen = () => guest.session?.awareness.getPeer('peer-Mia')?.cursor?.sceneId
      host.session?.awareness.sendCursor({ sceneId: 'room', x: 1, y: 1 })
      await settle()
      expect(seen()).toBe('room')
      host.closeMap()
      await settle()
      expect(seen()).toBe('')
      await rig.close()
    })
  })
}
