import { describe, expect, it } from '@gjsify/unit'

import type { DeviceLineEvents, LineMessage } from './device-line.ts'
import { askWhereGameIs, giveGameThere } from './game-address.ts'
import { LineEvents } from './line-events.ts'

/** Both ends of a line, without a line. */
function twoEnds() {
  const [host, guest] = [new LineEvents<DeviceLineEvents>(), new LineEvents<DeviceLineEvents>()]
  const to = (events: typeof host) => (message: LineMessage) => events.emit('message', message)
  return {
    host: { events: host, send: to(guest) },
    guest: { events: guest, send: to(host) },
    end() {
      for (const events of [host, guest]) events.emit('ended', { by: 'peer' })
    },
  }
}

export default async () => {
  await describe('where a game is that somebody plays along in', async () => {
    await it('is said to whoever asks, and is the same place when they ask again', async () => {
      const { host, guest } = twoEnds()
      let count = 0
      giveGameThere(host, async () => `/game/${++count}/game.json`)
      expect(count).toBe(0)
      expect(await askWhereGameIs(guest)).toBe('/game/1/game.json')
      expect(await askWhereGameIs(guest)).toBe('/game/1/game.json')
    })

    await it('is not waited for when the line is over', async () => {
      const { host, guest, end } = twoEnds()
      giveGameThere(host, () => new Promise(() => {}))
      const asked = askWhereGameIs(guest)
      end()
      expect(await asked).toBe(null)
    })

    await it('is nowhere when the game cannot be had, or the word for it is no place on this server', async () => {
      const { host, guest } = twoEnds()
      let isGone = true
      giveGameThere(host, async () => {
        if (isGone) throw new Error('gone')
        return '/game/1/game.json'
      })
      expect(await askWhereGameIs(guest)).toBe(null)
      isGone = false
      expect(await askWhereGameIs(guest)).toBe('/game/1/game.json')
      for (const at of ['//games.example/a', 'http://games.example/a', '', 7]) {
        const asked = askWhereGameIs({ ...guest, send: () => host.send({ kind: 'game/there', payload: { at } }) })
        expect(await asked).toBe(null)
      }
    })
  })
}
