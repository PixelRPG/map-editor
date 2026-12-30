import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { MenuDetail, MenuPage, MenuRow } from '../types/MenuPage.ts'
import { withWayBack } from './menu-build.ts'
import type { BrowserWay, DoorNow, DoorOpen } from './other-devices.ts'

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
  alsoListed: {
    en: 'With the Maker? Then the game is on its start page there.',
    de: 'Mit dem Maker? Dann steht das Spiel dort auf der Startseite.',
  },
  alsoByCode: {
    en: 'With the Maker? Then type the code there.',
    de: 'Mit dem Maker? Dann tippt dort den Code ein.',
  },
  byCode: {
    en: 'Type this code into the Maker there. You need the same Wi-Fi.',
    de: 'Tippt dort im Maker diesen Code ein. Ihr braucht dasselbe WLAN.',
  },
  byCamera: {
    en: 'Point the camera of a phone at this picture.',
    de: 'Haltet die Kamera vom Handy auf dieses Bild.',
  },
  tooSmall: {
    en: 'Make the window larger, and there is a picture for the camera of a phone.',
    de: 'Macht das Fenster größer, dann ist hier ein Bild für die Kamera vom Handy.',
  },
  onlyByBrowser: { en: 'Open in a browser:', de: 'Öffnet im Browser:' },
  byBrowser: { en: 'Or open in a browser:', de: 'Oder öffnet im Browser:' },
  sameWifi: { en: 'You need the same Wi-Fi.', de: 'Ihr braucht dasselbe WLAN.' },
  noHome: {
    en: 'Others can also come in with a browser once this device is in the Wi-Fi. Then go back and come here again.',
    de: 'Mit einem Browser geht es auch, sobald dieses Gerät im WLAN ist. Geht dann zurück und kommt noch einmal her.',
  },
  noBrowser: { en: 'It does not work with a browser right now.', de: 'Mit einem Browser geht es gerade nicht.' },
  waiting: { en: 'We are waiting for somebody …', de: 'Wir warten auf jemanden …' },
  sameWifiToo: {
    en: 'Does it not work? Look whether both are in the same Wi-Fi. In a guest Wi-Fi devices do not find each other.',
    de: 'Klappt es nicht? Schaut, ob beide im selben WLAN sind. In einem Gäste-WLAN finden sich Geräte nicht.',
  },
  firewall: {
    en: 'A firewall on this device can be in the way, too.',
    de: 'Auch eine Firewall auf diesem Gerät kann im Weg sein.',
  },
  somebodyKnocks: { en: 'Somebody wants to play along.', de: 'Jemand möchte mitspielen.' },
  yes: { en: 'Yes', de: 'Ja' },
  notNow: { en: 'Not now', de: 'Gerade nicht' },
} as const satisfies Record<string, LocalizedText>

const WORDS = OTHER_DEVICE_WORDS
const NOTHING = { en: '', de: '' }
const MAY_BE_IN_THE_WAY = [WORDS.sameWifiToo, WORDS.firewall]

/** Two groups of four are easier to read out and to type. */
const spoken = (code: string): string => code.replace(/^(.{4})(?=.)/, '$1 ')

/** `isLong`: nobody has come for a while. */
export function doorPage(now: DoorNow | null, isLong = false): MenuPage {
  return withWayBack(DOOR_PAGE, WORDS.onAnotherDevice, doorRows(now, isLong))
}

function doorRows(now: DoorNow | null, isLong: boolean): MenuRow[] {
  if (now === null || now.at === 'opening') return [toRead('door', WORDS.oneMoment)]
  if (now.at === 'failed') return [toRead('door', now.why)]
  const code = spoken(now.code)
  return [
    ...waysIn(now, { en: `Code: ${code}`, de: `Code: ${code}` }, isLong ? MAY_BE_IN_THE_WAY : [WORDS.sameWifi]),
    // Where a browser can come in, the page says it beside the address.
    isLong && !hasAddress(now)
      ? { ...toRead('waiting', WORDS.waiting), details: linesOf(MAY_BE_IN_THE_WAY) }
      : toRead('waiting', WORDS.waiting),
  ]
}

const hasAddress = ({ browser }: DoorOpen): boolean => browser !== undefined && 'address' in browser

/** `network`: what has to be so in the network for a browser to find the address. */
function waysIn({ browser, isListed }: DoorOpen, code: LocalizedText, network: readonly LocalizedText[]): MenuRow[] {
  const maker = (listed: LocalizedText, byCode: LocalizedText): MenuRow[] =>
    isListed === null ? [] : [toRead('door', isListed ? listed : byCode)]
  const onlyMaker = [...maker(WORDS.listed, WORDS.byCode), toRead('code', code)]
  if (!browser) return onlyMaker
  if ('lacks' in browser)
    return [...onlyMaker, toRead('browser', browser.lacks === 'no-home' ? WORDS.noHome : WORDS.noBrowser)]
  return [browserRow(browser, [code, NOTHING, ...network]), ...maker(WORDS.alsoListed, WORDS.alsoByCode)]
}

/** One row, so that the words stand beside the square where there is room. */
function browserRow({ address, square }: BrowserWay, more: readonly LocalizedText[]): MenuRow {
  const typed = [{ en: address, de: address }, ...more]
  if (!square) return { ...toRead('browser', WORDS.onlyByBrowser), details: linesOf(typed) }
  return {
    ...toRead('browser', WORDS.byCamera),
    details: linesOf([NOTHING, WORDS.byBrowser, ...typed]),
    square: { fields: square, instead: WORDS.tooSmall },
  }
}

const linesOf = (texts: readonly LocalizedText[]): MenuDetail[] => texts.map((text) => ({ text }))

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
