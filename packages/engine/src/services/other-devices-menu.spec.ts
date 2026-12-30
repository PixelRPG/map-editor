import { describe, expect, it } from '@gjsify/unit'
import { resolveText } from '../types/data/LocalizedText.ts'
import type { DoorOpen } from './other-devices.ts'
import { doorPage, knockPage } from './other-devices-menu.ts'
import { comeInPage } from './play-along-menu.ts'

const words = ({ rows }: ReturnType<typeof doorPage>, language = 'en') =>
  rows.map(({ label }) => resolveText(label, language, language))
/** What stands under the label of a row. */
const below = ({ rows }: ReturnType<typeof doorPage>, id: string, language = 'de') =>
  rows.find((row) => row.id === id)?.details?.map(({ text }) => resolveText(text, language, language))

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
      expect(shown({ browser: { address } }).slice(1)).toStrictEqual([
        'Öffnet im Browser:',
        'Mit dem Maker? Dann steht das Spiel dort auf der Startseite.',
        'Wir warten auf jemanden …',
      ])
      const page = doorPage({ ...open, browser: { address } })
      expect(below(page, 'browser')).toStrictEqual([address, 'Code: k7m2 p9qr', '', 'Ihr braucht dasselbe WLAN.'])
      expect(shown({ browser: { address }, isListed: false })[2]).toBe('Mit dem Maker? Dann tippt dort den Code ein.')
      expect(shown({ browser: { address }, isListed: null }).length).toBe(3)
      expect(shown({ browser: { lacks: 'no-home' } })[3]).toContain('sobald dieses Gerät im WLAN ist')
      expect(shown({ browser: { lacks: 'failed' } })[3]).toBe('Mit einem Browser geht es gerade nicht.')
    })

    await it('show a square for the camera, and what to do where it does not fit', async () => {
      const browser = { address: '192.168.178.61:4280', square: ['# #', ' # ', '# #'] }
      const page = doorPage({ at: 'open', code: 'k7m2p9qr', isListed: true, browser })
      const row = page.rows[1]
      expect(words(page, 'de')[1]).toBe('Haltet die Kamera vom Handy auf dieses Bild.')
      expect(row.square?.fields).toBe(browser.square)
      expect(resolveText(row.square?.instead, 'de', 'de')).toContain('Macht das Fenster größer')
      expect(below(page, 'browser')?.slice(1, 4)).toStrictEqual([
        'Oder öffnet im Browser:',
        browser.address,
        'Code: k7m2 p9qr',
      ])
    })

    await it('say what may be in the way once nobody has come for a while', async () => {
      const now = { at: 'open', code: 'k7m2p9qr', isListed: true } as const
      expect(below(doorPage(now), 'waiting')).toBe(undefined)
      expect(below(doorPage(now, true), 'waiting')?.join(' ')).toContain('Gäste-WLAN')
      // Beside the address, where the square loses no room to it.
      const page = doorPage({ ...now, browser: { address: '192.168.178.61:4280' } }, true)
      expect(below(page, 'waiting')).toBe(undefined)
      expect(below(page, 'browser')?.slice(3).join(' ')).toContain('Gäste-WLAN')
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
