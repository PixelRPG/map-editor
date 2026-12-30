import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { SeatSource } from '../utils/seats.ts'

/**
 * The words about who plays along. German says "Nummer 2", because that is
 * what stands in the ring under the hero and it is right for everybody.
 */
export const PLAY_ALONG_WORDS = {
  somebodyComes: { en: 'Somebody plays along', de: 'Jemand spielt mit' },
  somebodyElse: { en: 'Somebody else plays along', de: 'Noch jemand spielt mit' },
  /** To whoever plays alone, once in a run, with the way to the page by what they hold. */
  roomByKey: { en: 'Somebody wants to play along? Press P', de: 'Will jemand mitspielen? Drück P' },
  roomByPad: {
    en: 'Somebody wants to play along? Press the small button on the right',
    de: 'Will jemand mitspielen? Drück den kleinen Knopf rechts',
  },
  roomByFinger: {
    en: 'Somebody wants to play along? Tap on pause at the top',
    de: 'Will jemand mitspielen? Tipp oben auf Pause',
  },
  whoPlays: { en: 'Who plays', de: 'Wer spielt mit' },
  halves: { en: 'Together at this keyboard', de: 'Zu zweit an dieser Tastatur' },
  withKeyboard: { en: 'With the keyboard', de: 'Mit der Tastatur' },
  pressKey: { en: 'Press an arrow key', de: 'Drück eine Pfeiltaste' },
  withGamepad: { en: 'With a gamepad', de: 'Mit einem Gamepad' },
  pressButton: { en: 'Press a button on it', de: 'Drück einen Knopf darauf' },
  needsSomething: {
    en: 'It takes a gamepad or a keyboard. Connect it and press a button on it.',
    de: 'Dafür braucht ihr ein Gamepad oder eine Tastatur. Verbinde sie und drück einen Knopf.',
  },
  keptForThem: {
    en: 'Player 1 gets their things. What is still there comes back with them.',
    de: 'Nummer 1 bekommt die Sachen. Was noch da ist, gibt es später zurück.',
  },
  stopForNow: { en: 'Stop for now', de: 'Erst mal aufhören' },
  stay: { en: 'Keep playing', de: 'Weiterspielen' },
  whosePad: { en: 'Who plays with this gamepad?', de: 'Wer spielt mit diesem Gamepad?' },
  somebodyNew: { en: 'Somebody new', de: 'Jemand Neues' },
  stillMe: { en: "It's still me", de: 'Ich bin es nur' },
  nobody: { en: 'Nobody', de: 'Niemand' },
} as const satisfies Record<string, LocalizedText>

/** Stay on one line, also in large letters. */
const WAY_KEYS = 'W\u00a0A\u00a0S\u00a0D'

export function playerName(number: number): LocalizedText {
  return { en: `Player ${number}`, de: `Nummer ${number}` }
}

/** The keys of one half, for whoever is about to have it. */
export function keysOfHalf(number: number, half: 'left' | 'right', canHit: boolean): LocalizedText {
  const [en, de] =
    half === 'left'
      ? [`Player ${number}, left: walk ${WAY_KEYS}, talk F`, `Nummer ${number}, links: gehen ${WAY_KEYS}, reden F`]
      : [
          `Player ${number}, right: walk arrow keys, talk Enter`,
          `Nummer ${number}, rechts: gehen Pfeiltasten, reden Eingabetaste`,
        ]
  const key = half === 'left' ? 'R' : 'L'
  return canHit ? { en: `${en}, hit ${key}`, de: `${de}, schlagen ${key}` } : { en, de }
}

/** What a player plays with. */
export function handWords(source: SeatSource): LocalizedText {
  if (source.kind === 'line') return { en: 'On another device', de: 'An einem anderen Gerät' }
  if (source.kind === 'touch') return { en: 'On the screen', de: 'Auf dem Bildschirm' }
  if (source.kind === 'gamepad') {
    return source.isMissing
      ? { en: 'The gamepad is gone', de: 'Das Gamepad ist weg' }
      : { en: 'Gamepad', de: 'Gamepad' }
  }
  if (source.part === 'left') return { en: `Keyboard, left: ${WAY_KEYS}`, de: `Tastatur, links: ${WAY_KEYS}` }
  if (source.part === 'right') return { en: 'Keyboard, right: arrow keys', de: 'Tastatur, rechts: Pfeiltasten' }
  return { en: 'Keyboard', de: 'Tastatur' }
}

export function stopQuestion(number: number): LocalizedText {
  return { en: `Player ${number} stops for now?`, de: `Hört Nummer ${number} erst mal auf?` }
}

export function playsOnWithIt(number: number): LocalizedText {
  return { en: `Player ${number} plays on with it`, de: `Nummer ${number} spielt damit weiter` }
}

export function playsAlong(number: number): LocalizedText {
  return { en: `Player ${number} plays along`, de: `Nummer ${number} spielt mit` }
}

export function hasStopped(number: number): LocalizedText {
  return { en: `Player ${number} has stopped`, de: `Nummer ${number} hat aufgehört` }
}

export function andAllKeysAgain(number: number, keysOf: number): LocalizedText {
  return {
    en: `Player ${number} has stopped. Player ${keysOf} has all keys again`,
    de: `Nummer ${number} hat aufgehört. Nummer ${keysOf} hat wieder alle Tasten`,
  }
}

export function padIsGone(number: number): LocalizedText {
  return { en: `Player ${number}'s gamepad is gone`, de: `Das Gamepad von Nummer ${number} ist weg` }
}

export function hasComeBack(number: number): LocalizedText {
  return { en: `Player ${number} is back`, de: `Nummer ${number} ist wieder da` }
}

export function takesARest(number: number): LocalizedText {
  return {
    en: `Player ${number} takes a rest and is back soon`,
    de: `Nummer ${number} ruht sich aus und ist gleich wieder da`,
  }
}
