import { describe, expect, it } from '@gjsify/unit'
import { resolveText } from '../types/data/LocalizedText.ts'
import type { DoorOpen } from './other-devices.ts'
import { doorPage, knockPage } from './other-devices-menu.ts'
import { comeInPage } from './play-along-menu.ts'

const words = ({ rows }: ReturnType<typeof doorPage>, language = 'en') =>
  rows.map(({ label }) => resolveText(label, language, language))

export default async () => {
  await describe('the pages for another device', async () => {
    await it('are offered only where the host knows a way, before what is only to read', async () => {
      const ids = (input: Parameters<typeof comeInPage>[0]) => comeInPage(input).rows.map(({ id }) => id)
      expect(ids({ keyboard: true })).toStrictEqual(['back', 'keyboard', 'gamepad'])
      expect(ids({ keyboard: true, otherDevice: true })).toStrictEqual(['back', 'other-device', 'keyboard', 'gamepad'])
      // A phone: it says no more that a gamepad is needed.
      expect(ids({ hasNothing: true, otherDevice: true })).toStrictEqual(['back', 'other-device'])
      expect(comeInPage({ hasNothing: true, otherDevice: true, isBeginning: true }).cursor).toBe(1)
    })

    await it('say how the door stands, and the code in two halves', async () => {
      expect(words(doorPage(null))).toStrictEqual(['Back', 'One moment …'])
      expect(words(doorPage({ at: 'failed', why: 'No network.' }))).toStrictEqual(['Back', 'No network.'])
      const open = doorPage({ at: 'open', code: 'k7m2p9qr', isListed: true })
      expect(words(open)[2]).toBe('Code: k7m2 p9qr')
      expect(words(open, 'de')[1]).toBe(
        'Dein Spiel steht dort jetzt auf der Startseite vom Maker. Ihr braucht dasselbe WLAN.',
      )
      expect(words(doorPage({ at: 'open', code: 'k7m2p9qr', isListed: false }))[1]).toBe(
        'Type this code into the Maker there. You need the same Wi-Fi.',
      )
    })

    await it('say what to open in a browser, or why nobody can come in with one', async () => {
      const open = { at: 'open', code: 'k7m2p9qr', isListed: true } as const
      const shown = (more: Partial<DoorOpen>) => words(doorPage({ ...open, ...more }), 'de')
      const address = '192.168.178.61:4280'
      expect(shown({}).length).toBe(4)
      expect(shown({ browser: { address } }).slice(2)).toStrictEqual([
        'Ohne den Maker öffnet ihr dort im Browser diese Adresse:',
        address,
        'Code: k7m2 p9qr',
        'Wir warten auf jemanden …',
      ])
      expect(shown({ browser: { address }, isListed: null })[1]).toBe(
        'Öffnet dort im Browser diese Adresse. Ihr braucht dasselbe WLAN.',
      )
      expect(shown({ browser: { lacks: 'no-home' } })[2]).toBe(
        'Für einen Browser muss dieses Gerät im WLAN zu Hause sein.',
      )
      expect(shown({ browser: { lacks: 'failed' } })[2]).toBe('Mit einem Browser geht es gerade nicht.')
    })

    await it('ask about somebody by name or without, and begin at the harmless answer', async () => {
      const page = knockPage('Fox')
      expect(resolveText(page.title, 'de', 'de')).toBe('Fox möchte mitspielen.')
      expect(page.rows[page.cursor].id).toBe('not-now')
      expect(page.cancel).toBe('not-now')
      expect(resolveText(knockPage(null).title, 'en', 'en')).toBe('Somebody wants to play along.')
    })
  })
}
