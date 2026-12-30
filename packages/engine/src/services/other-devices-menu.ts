import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { MenuPage, MenuRow } from '../types/MenuPage.ts'
import { withWayBack } from './menu-build.ts'
import type { DoorNow, DoorOpen } from './other-devices.ts'

/*
 * The pages for whoever plays along from a device of their own, from plain
 * values to plain data. What their rows do is in `OtherDevicesSystem`.
 */

/** Waiting for somebody with another device. */
export const DOOR_PAGE = 'other-device'
/** Whether the one at the door comes in. */
export const KNOCK_PAGE = 'knock'

export const YES_ROW = 'yes'
export const NOT_NOW_ROW = 'not-now'

export const OTHER_DEVICE_WORDS = {
  onAnotherDevice: { en: 'On another device', de: 'An einem anderen Gerät' },
  oneMoment: { en: 'One moment …', de: 'Einen Moment …' },
  listed: {
    en: 'Your game is now on the start page of the Maker there. You need the same Wi-Fi.',
    de: 'Dein Spiel steht dort jetzt auf der Startseite vom Maker. Ihr braucht dasselbe WLAN.',
  },
  byCode: {
    en: 'Type this code into the Maker there. You need the same Wi-Fi.',
    de: 'Tippt dort im Maker diesen Code ein. Ihr braucht dasselbe WLAN.',
  },
  byBrowser: {
    en: 'Without the Maker, open this address in a browser there:',
    de: 'Ohne den Maker öffnet ihr dort im Browser diese Adresse:',
  },
  onlyByBrowser: {
    en: 'Open this address in a browser there. You need the same Wi-Fi.',
    de: 'Öffnet dort im Browser diese Adresse. Ihr braucht dasselbe WLAN.',
  },
  noHome: {
    en: 'For a browser, this device has to be in the Wi-Fi at home.',
    de: 'Für einen Browser muss dieses Gerät im WLAN zu Hause sein.',
  },
  noBrowser: { en: 'It does not work with a browser right now.', de: 'Mit einem Browser geht es gerade nicht.' },
  waiting: { en: 'We are waiting for somebody …', de: 'Wir warten auf jemanden …' },
  somebodyKnocks: { en: 'Somebody wants to play along.', de: 'Jemand möchte mitspielen.' },
  yes: { en: 'Yes', de: 'Ja' },
  notNow: { en: 'Not now', de: 'Gerade nicht' },
} as const satisfies Record<string, LocalizedText>

const WORDS = OTHER_DEVICE_WORDS

/** Two groups of four are easier to read out and to type. */
const spoken = (code: string): string => code.replace(/^(.{4})(?=.)/, '$1 ')

export function doorPage(now: DoorNow | null): MenuPage {
  return withWayBack(DOOR_PAGE, WORDS.onAnotherDevice, doorRows(now))
}

function doorRows(now: DoorNow | null): MenuRow[] {
  if (now === null || now.at === 'opening') return [toRead('door', WORDS.oneMoment)]
  if (now.at === 'failed') return [toRead('door', now.why)]
  const code = spoken(now.code)
  return [
    ...(now.isListed === null ? [] : [toRead('door', now.isListed ? WORDS.listed : WORDS.byCode)]),
    ...browserRows(now),
    toRead('code', { en: `Code: ${code}`, de: `Code: ${code}` }),
    toRead('waiting', WORDS.waiting),
  ]
}

function browserRows({ browser, isListed }: DoorOpen): MenuRow[] {
  if (!browser) return []
  if ('lacks' in browser) return [toRead('browser', browser.lacks === 'no-home' ? WORDS.noHome : WORDS.noBrowser)]
  const { address } = browser
  return [
    toRead('browser', isListed === null ? WORDS.onlyByBrowser : WORDS.byBrowser),
    toRead('address', { en: address, de: address }),
  ]
}

/** Asks about somebody at the door. The harmless answer has the cursor, and nobody asked for this page. */
export function knockPage(name: string | null): MenuPage {
  return {
    id: KNOCK_PAGE,
    title: name === null ? WORDS.somebodyKnocks : wantsToPlay(name),
    rows: [
      { id: YES_ROW, label: WORDS.yes },
      { id: NOT_NOW_ROW, label: WORDS.notNow },
    ],
    cancel: NOT_NOW_ROW,
    comesByItself: true,
    cursor: 1,
  }
}

const wantsToPlay = (name: string): LocalizedText => ({
  en: `${name} wants to play along.`,
  de: `${name} möchte mitspielen.`,
})

const toRead = (id: string, label: LocalizedText): MenuRow => ({ id, label, kind: 'text' })
