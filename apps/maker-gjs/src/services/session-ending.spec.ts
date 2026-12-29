import { describe, expect, it } from '@gjsify/unit'
import {
  createFileWantedOp,
  FakeRTCPeerConnection,
  InMemoryTransport,
  JoinError,
  LINE_BUSY_CODE,
  PeerSession,
  rtcFactoryFor,
} from '@pixelrpg/engine'
import { DOM_AVAILABLE } from '@pixelrpg/engine/played-project'
import { until } from '@pixelrpg/engine/until'

import { SessionService } from './session-service.ts'
import { stroke, twoGames, wait } from './two-games.test-data.ts'

/** The message a guest's stroke travels as. */
const edit = (seq: number, tileX: number, mapId = 'room') => ({
  kind: 'tile.cells',
  payload: stroke(tileX, 9).payload,
  peerId: 'peer-Tom',
  seq,
  mapId,
})
const projectOp = { kind: '__project/entity.remove', payload: { entityId: 'counter' }, peerId: 'peer-Tom', seq: 0 }

export default async () => {
  await describe('"Stop sharing" ends it', async () => {
    if (!DOM_AVAILABLE) return

    await it('takes nothing a guest sends after that, on the map that is open, on others and in the project', async () => {
      const rig = await twoGames()
      const { host } = rig
      await host.openMap('room')
      await rig.join()
      rig.smuggle(edit(0, 0))
      expect(host.row('room')).toStrictEqual({ 0: 9 })

      void host.service.leaveSession()
      // In the very same moment, before the guest can know.
      rig.smuggle(edit(1, 1))
      rig.smuggle(edit(2, 2, 'cave'))
      rig.smuggle(projectOp)
      await wait(20)
      rig.smuggle(edit(3, 3))
      host.closeMap()
      await host.openMap('cave')
      await wait(20)
      expect([host.row('room'), host.row('cave')]).toStrictEqual([{ 0: 9 }, {}])
      expect(host.projectOps).toHaveLength(0)
      expect(host.savedMaps).toHaveLength(0)
      await rig.close()
    })

    await it('takes nothing that was here already and waited for a map to open', async () => {
      const rig = await twoGames()
      const { host } = rig
      await rig.join()
      await host.openMap('room', async () => {
        rig.smuggle(edit(0, 1))
        void host.service.leaveSession()
        await wait()
      })
      await wait(10)
      expect(host.row('room')).toStrictEqual({})
      await rig.close()
    })

    await it('tells the guest who it was, and leaves them a copy with everything up to then', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('room')
      await rig.join()
      await guest.openMap('room')
      host.paint(4, 2)
      void host.service.leaveSession()
      await wait(30)
      expect(guest.ends).toStrictEqual([{ role: 'joiner', by: 'peer', peerName: 'Mia' }])
      expect(host.ends).toStrictEqual([{ role: 'host', by: 'me', peerName: 'Tom' }])
      expect([host.service.getState().kind, guest.service.getState().kind]).toStrictEqual(['idle', 'idle'])
      expect(guest.row('room')).toStrictEqual({ 4: 2 })
      // Theirs from now on: it can be edited, and nobody hears of it.
      guest.paint(5, 3)
      expect(guest.row('room')).toStrictEqual({ 4: 2, 5: 3 })
      expect(host.row('room')).toStrictEqual({ 4: 2 })
      await rig.close()
    })

    await it('is done at once, however long the room takes to close', async () => {
      const rig = await twoGames({ hangingRoom: true })
      await rig.join()
      void rig.host.service.leaveSession()
      expect(rig.host.service.getState().kind).toBe('idle')
      expect(rig.roomClosed()).toBe(1)
      await rig.close()
    })

    await it('has room for one guest, so there is nobody it could forget', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('room')
      await rig.startJoin()
      expect(await rig.knock()).toBe(false)
      rig.connect()
      await until(() => !!guest.session)
      const { session } = host
      expect(await rig.knock()).toBe(false)
      expect(host.session === session).toBe(true)
      void host.service.leaveSession()
      rig.smuggle({ kind: 'tile.cells', payload: stroke(1, 1).payload, peerId: 'peer-Tom', seq: 0, mapId: 'room' })
      await wait(20)
      expect(host.row('room')).toStrictEqual({})
      expect(await rig.knock()).toBe(false)
      await rig.close()
    })

    await it('lets nobody in who was just about to connect', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await rig.startJoin()
      void host.service.leaveSession()
      rig.connect()
      await wait(50)
      expect(host.service.getState().kind).toBe('idle')
      expect(guest.service.getState().kind).toBe('idle')
      expect(host.guestsFailed).toBe(0)
      await rig.close()
    })

    await it('goes on for the host when the guest leaves, who comes back with the same code', async () => {
      const rig = await twoGames()
      const { host, guest } = rig
      await host.openMap('room')
      await rig.join()
      void guest.service.leaveSession()
      await wait(30)
      expect(host.ends).toStrictEqual([{ role: 'host', by: 'peer', peerName: 'Tom', goesOn: true }])
      expect(guest.ends).toStrictEqual([{ role: 'joiner', by: 'me', peerName: 'Mia' }])
      expect(host.service.getState()).toStrictEqual({ kind: 'hosting', roomId: rig.roomId, port: 1 })
      expect(rig.roomClosed()).toBe(0)

      host.paint(4, 2)
      await rig.join()
      expect(guest.row('room')).toStrictEqual({ 4: 2 })
      host.paint(5, 3)
      await wait(20)
      expect(guest.row('room')).toStrictEqual({ 4: 2, 5: 3 })

      await host.service.leaveSession()
      expect(host.service.getState().kind).toBe('idle')
      expect(rig.roomClosed()).toBe(1)
      await rig.close()
    })

    await it('tells the guest when the host may lack an edit of theirs', async () => {
      for (const change of ['nothing', 'a question', 'a tile', 'the project']) {
        const rig = await twoGames()
        await rig.host.openMap('room')
        await rig.join()
        await rig.guest.openMap('room')
        for (const line of [...rig.host.pc.channels]) line.send = () => {}
        if (change === 'a question') {
          rig.guest.session?.sendProjectOp((by) => createFileWantedOp({ ...by, path: 'a.txt', from: 0 }))
        }
        if (change === 'a tile') rig.guest.paint(4, 2)
        if (change === 'the project') rig.guest.session?.sendSkinPicture({ path: 'ui/skin-1.png', imageBase64: 'AA==' })
        for (const line of [...rig.host.pc.channels]) line.close()
        await wait(30)
        expect(rig.guest.ends.map(({ undelivered }) => undelivered)).toStrictEqual([
          ['nothing', 'a question'].includes(change) ? undefined : true,
        ])
        await rig.close()
      }
    })

    await it('goes on for the host when the connection to the guest breaks', async () => {
      const rig = await twoGames()
      await rig.join()
      for (const line of [...rig.host.pc.channels]) line.close()
      await wait(30)
      expect(rig.host.ends).toStrictEqual([{ role: 'host', by: 'lost', peerName: 'Tom', goesOn: true }])
      await rig.join()
      expect(rig.host.service.getState().kind).toBe('connected')
      await rig.close()
    })

    await it('knows a broken connection from a goodbye', async () => {
      const rig = await twoGames()
      await rig.join()
      for (const { close } of rig.host.pc.channels.map((channel) => ({ close: () => channel.close() }))) close()
      await wait(30)
      expect(rig.guest.ends.map(({ by }) => by)).toStrictEqual(['lost'])
      expect(rig.host.ends.map(({ by }) => by)).toStrictEqual(['lost'])
      await rig.close()
    })

    await it('is noticed within seconds when the host’s app is killed', async () => {
      const rig = await twoGames()
      await rig.join()
      rig.killHost()
      const since = Date.now()
      await until(() => rig.guest.ends.length > 0)
      expect(rig.guest.ends).toStrictEqual([{ role: 'joiner', by: 'lost', peerName: 'Mia' }])
      expect(Date.now() - since < 5_000).toBe(true)
      await rig.close()
    })

    await it('says goodbye before the app closes, and does not wait longer than for that', async () => {
      const rig = await twoGames()
      await rig.join()
      // A race and no stopwatch: on a busy machine both are late together.
      const late = wait(400).then(() => 'late')
      expect(await Promise.race([rig.host.service.goodbye().then(() => 'said'), late])).toBe('said')
      await wait(10)
      expect(rig.guest.ends).toStrictEqual([{ role: 'joiner', by: 'peer', peerName: 'Mia' }])
      await rig.close()
    })

    await it('gives the goodbye time to get out when the other side does not answer', async () => {
      const rig = await twoGames()
      await rig.join()
      for (const line of rig.host.pc.channels) line.send = () => {}
      const since = Date.now()
      await rig.host.service.goodbye()
      const took = Date.now() - since
      // Longer than for an answer, and less than for the last edits (3 s).
      expect(took > 300 && took < 2_500).toBe(true)
      await rig.close()
    })

    await it('knows why a join did not work, and does not wait for a timeout', async () => {
      const rig = await twoGames()
      await rig.startJoin()
      rig.hangUp(LINE_BUSY_CODE)
      await wait(20)
      expect(rig.joinProblem()).toBe('full')
      expect(rig.guest.service.getState().kind).toBe('idle')
      await rig.close()

      const nowhere = await twoGames()
      await nowhere.guest.service.joinByRoomId('nobody').catch((error) => {
        expect(error instanceof JoinError && error.problem).toBe('not-found')
      })
      await nowhere.close()
    })

    await it('does not build along in a game that somebody plays, and knows that this is why', async () => {
      const line = new InMemoryTransport()
      const hosted = new InMemoryTransport()
      line.other = hosted
      hosted.other = line
      const plays = new PeerSession({
        role: 'host',
        session: 'play',
        signalling: hosted,
        rtcFactory: rtcFactoryFor(new FakeRTCPeerConnection()),
      })
      const nobody = async () => {
        throw new Error('not in this spec')
      }
      const backend = { startBrowsing() {}, stopBrowsing() {}, startHosting: nobody, connectRelay: nobody }
      const service = new SessionService(
        () => null,
        {
          ...backend,
          connectLan: async () => {
            void plays.connect()
            return line
          },
        },
        'peer-Tom',
        undefined,
        undefined,
        rtcFactoryFor(new FakeRTCPeerConnection()),
      )
      const joining = service.joinLan({ name: 'P', host: '', address: '', port: 1, txt: { room: 'abcd2345' } })
      const problem = await joining.then(
        () => null,
        (error: unknown) => (error instanceof JoinError ? error.problem : error),
      )
      expect(problem).toBe('other-kind')
      expect([service.getState().kind, plays.getState()]).toStrictEqual(['idle', 'closed'])
    })

    await it('calls a join off without a complaint', async () => {
      const rig = await twoGames()
      const { guest } = rig
      await rig.startJoin()
      expect(guest.service.getState().kind).toBe('connecting')
      await guest.service.leaveSession()
      rig.connect()
      await wait(50)
      expect(guest.service.getState().kind).toBe('idle')
      expect([guest.ends.length, rig.joinProblem()]).toStrictEqual([0, null])
      await rig.close()
    })
  })
}
