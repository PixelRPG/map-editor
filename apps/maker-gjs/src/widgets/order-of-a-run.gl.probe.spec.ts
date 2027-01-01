/**
 * Who hears of a run in the real window, and in which order. Needs GTK and a display with GL.
 * A name that stands there twice is heard twice: once of the run, once of a part that heard of it before.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }
const PREPARED = ['edits saved', 'place saved', 'place saved', 'end prepared']
const BEGUN = [
  'page plays true',
  'recorder off',
  'messages gone',
  'first steps',
  'bridges',
  'state shown',
  'door: run began',
  'state read',
  'place told',
]
/** The same after Stop, which ends nothing, and after the end of a run. */
const TOOLS_BACK = [
  'door: run ended',
  'door closes',
  'held messages',
  'who waits',
  'end settled',
  'name of the game',
  'place told',
]
const ENDED = ['engine plays false false', 'page plays false', 'state hidden', ...TOOLS_BACK]

export default async () => {
  await describe('the order of a run', async () => {
    const probe = isGjs ? await import('./order-of-a-run.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: the order of a run')
      return
    }
    let orders: Awaited<ReturnType<typeof probe.ordersOfARun>> | null = null

    await it(
      'begins with what is saved, then the engine, then all who hear of it',
      async () => {
        orders = await probe.ordersOfARun()
        const order = [...PREPARED, 'new door dropped', 'engine plays true false', ...BEGUN]
        // The state may be read once more before the wait is over.
        expect(orders.play.slice(0, order.length)).toStrictEqual(order)
      },
      PATIENT,
    )

    await it('begins anew without an end, so the held messages and the bridges are told before', async () => {
      const order = [...PREPARED, 'held messages', 'bridges', 'engine begins anew false', ...BEGUN]
      expect(orders?.restart.slice(0, order.length)).toStrictEqual(order)
    })

    await it('brings the tools with Stop: for the door before it is said who waits, and for the friends last', async () => {
      const [heard, last] = [orders?.stop ?? [], 'friends caught up']
      const order = ['building true', 'page plays false', ...TOOLS_BACK]
      expect(heard.slice(0, order.length)).toStrictEqual(order)
      expect(heard.at(-1)).toBe(last)
      // The world goes on, and so does what is shown of it.
      expect(heard.filter((word) => word === 'state hidden' || word.startsWith('engine'))).toStrictEqual([])
    })

    await it('goes on with Play as a run begins, but for the engine', async () => {
      const order = [...PREPARED, 'new door dropped', 'building false', ...BEGUN]
      expect(orders?.playOn.slice(0, order.length)).toStrictEqual(order)
    })

    await it('goes on without the player when they leave the map, as with Stop', async () => {
      const heard = orders?.leaveMap ?? []
      const order = ['new door dropped', 'building true', 'page plays false', ...TOOLS_BACK, 'edits saved']
      expect(heard.slice(0, order.length)).toStrictEqual(order)
      expect(heard.filter((word) => word === 'state hidden' || word.startsWith('engine'))).toStrictEqual([])
    })

    await it('ends with its game, and the next game knows nobody who played', async () => {
      const heard = orders?.otherGame ?? []
      const start = heard.indexOf(ENDED[0])
      // Its door is closed since the tools came back.
      const order = ENDED.filter((word) => word !== 'door closes')
      expect(heard.slice(start, start + order.length)).toStrictEqual(order)
      const ofOldGame = heard.slice(start + order.length).filter((word) => /company|door/.test(word))
      expect(ofOldGame).toStrictEqual(['company forgotten', 'door closes'])
    })
  })
}
