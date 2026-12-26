import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

import { MapCheck } from './collab-map-check.ts'

/** Four times what {@link pair} lets the two be quiet: whoever wants to ask or answer has done it. */
const quiet = () => new Promise<void>((resolve) => setTimeout(resolve, 20))

/** A host and a guest that ask each other directly. */
function pair() {
  const host = { map: 'same', own: 0, peer: 0, idle: true }
  const guest = { map: 'same', own: 0, peer: 0, idle: true }
  const differences: string[] = []
  const same: true[] = []
  const side = (me: typeof host, ask: (check: Parameters<MapCheck['receive']>[0]) => void) =>
    new MapCheck(
      {
        isIdle: () => me.idle,
        digest: () => me.map,
        counts: () => ({ own: me.own, peer: me.peer }),
        ask,
        differs: (mapId) => differences.push(mapId),
        same: () => same.push(true),
      },
      5,
      5,
    )
  const guestCheck = side(guest, () => {})
  const hostCheck = side(host, (check) => guestCheck.receive(check))
  const close = () => {
    hostCheck.close()
    guestCheck.close()
  }
  return { host, guest, hostCheck, guestCheck, differences, same, close }
}

export default async () => {
  await describe('MapCheck', async () => {
    await it('is silent while both maps are the same', async () => {
      const { hostCheck, differences, same, close } = pair()
      hostCheck.touch('room')
      await quiet()
      expect(differences).toStrictEqual([])
      // The guest knows it now.
      expect(same).toStrictEqual([true])
      close()
    })

    await it('notices a difference', async () => {
      const { guest, hostCheck, differences, close } = pair()
      guest.map = 'other'
      hostCheck.touch('room')
      await until(() => differences.length > 0)
      expect(differences).toStrictEqual(['room'])
      close()
    })

    await it('does not take an edit on its way for a difference', async () => {
      const { host, guest, hostCheck, differences, same, close } = pair()
      guest.map = 'other'
      host.own = 1
      hostCheck.touch('room')
      await quiet()
      guest.peer = 1
      guest.own = 1
      hostCheck.touch('room')
      await quiet()
      expect([differences, same]).toStrictEqual([[], []])
      close()
    })

    await it('forgets a question from before a deed that no count holds', async () => {
      for (const own of [true, false]) {
        const { guest, hostCheck, guestCheck, differences, close } = pair()
        const question = { mapId: 'room', digest: 'without the sheet', nextSeq: 0, seen: 0 }
        guest.idle = false
        guestCheck.receive(question)
        guestCheck.outdate(own)
        // One that was on its way as well, when the deed was ours.
        if (own) guestCheck.receive(question)
        guest.idle = true
        await quiet()
        expect(differences).toStrictEqual([])
        guest.map = 'other'
        hostCheck.touch('room')
        await until(() => differences.length > 0)
        expect(differences).toStrictEqual(['room'])
        close()
      }
    })

    await it('waits until both have put everything in', async () => {
      const { host, guest, hostCheck, differences, close } = pair()
      guest.map = 'other'
      host.idle = false
      guest.idle = false
      hostCheck.touch('room')
      await quiet()
      expect(differences).toStrictEqual([])
      host.idle = true
      await quiet()
      expect(differences).toStrictEqual([])
      guest.idle = true
      await until(() => differences.length > 0)
      expect(differences).toStrictEqual(['room'])
      close()
    })
  })
}
