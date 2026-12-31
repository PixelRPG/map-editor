import { inEveryLanguage, type LocalizedText, playedText, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import type { SeatSource } from '../utils/seats.ts'

/**
 * The words about who plays along. German says "Nummer 2", because that is
 * what stands over the hero and it is right for everybody.
 */
export const PLAY_ALONG_WORDS = {
  /** Over the hero of whoever reads it, on a device of their own. */
  you: { en: 'You', de: 'Du' },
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
  seatWaits: { en: 'The place is kept for now', de: 'Der Platz bleibt noch frei' },
  waitNoLonger: { en: 'Stop waiting', de: 'Nicht länger warten' },
  waitOn: { en: 'Keep waiting', de: 'Weiter warten' },
  stay: { en: 'Keep playing', de: 'Weiterspielen' },
  whosePad: { en: 'Who plays with this gamepad?', de: 'Wer spielt mit diesem Gamepad?' },
  somebodyNew: { en: 'Somebody new', de: 'Jemand Neues' },
  stillMe: { en: "It's still me", de: 'Ich bin es nur' },
  nobody: { en: 'Nobody', de: 'Niemand' },
} as const satisfies Record<string, LocalizedText>

/** Stay on one line, also in large letters. */
const WAY_KEYS = 'W\u00a0A\u00a0S\u00a0D'

export function playerName(number: number): { en: string; de: string } {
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
  if (source.kind === 'line') {
    return source.awayMs === undefined
      ? { en: 'On another device', de: 'An einem anderen Gerät' }
      : awayWords(source.awayMs)
  }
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

/** That somebody is away, and since when: by the clock, for whoever has to say how long it is worth waiting. */
function awayWords(ms: number): LocalizedText {
  const [seconds, minutes] = [Math.floor(ms / 1000), Math.floor(ms / 60_000)]
  if (seconds === 0) return { en: 'Just gone', de: 'Gerade weg' }
  if (minutes === 0) return { en: `Away for ${seconds} seconds`, de: `Gerade weg, seit ${seconds} Sekunden` }
  if (minutes === 1) return { en: 'Away for a minute', de: 'Gerade weg, seit einer Minute' }
  return { en: `Away for ${minutes} minutes`, de: `Gerade weg, seit ${minutes} Minuten` }
}

export function waitNoLongerQuestion(number: number, name?: string): LocalizedText {
  return {
    en: `Stop waiting for ${name ?? `player ${number}`}?`,
    de: `Nicht länger auf ${name ?? `Nummer ${number}`} warten?`,
  }
}

/** With the way to where one reads how long, and ends the waiting: what is in their bag may be needed. */
export function lineIsGone(number: number, name?: string): LocalizedText {
  const { en, de } = PLAY_ALONG_WORDS.whoPlays
  return {
    en: `${name ?? `Player ${number}`} is away. Pause and look at “${en}”`,
    de: `${name ?? `Nummer ${number}`} ist gerade weg. Schau in der Pause bei „${de}“`,
  }
}

export function stopQuestion(number: number, name?: string): LocalizedText {
  return {
    en: `${name ?? `Player ${number}`} stops for now?`,
    de: `Hört ${name ?? `Nummer ${number}`} erst mal auf?`,
  }
}

export function playsOnWithIt(number: number): LocalizedText {
  return { en: `Player ${number} plays on with it`, de: `Nummer ${number} spielt damit weiter` }
}

export function playsAlong(number: number, name?: string): LocalizedText {
  return { en: `${name ?? `Player ${number}`} plays along`, de: `${name ?? `Nummer ${number}`} spielt mit` }
}

export function hasStopped(number: number, name?: string): LocalizedText {
  return { en: `${name ?? `Player ${number}`} has stopped`, de: `${name ?? `Nummer ${number}`} hat aufgehört` }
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

export function hasComeBack(number: number, name?: string): LocalizedText {
  return { en: `${name ?? `Player ${number}`} is back`, de: `${name ?? `Nummer ${number}`} ist wieder da` }
}

export function takesARest(number: number, name?: string): LocalizedText {
  return {
    en: `${name ?? `Player ${number}`} takes a rest and is back soon`,
    de: `${name ?? `Nummer ${number}`} ruht sich aus und ist gleich wieder da`,
  }
}

/** Somebody has gone through a door, and nobody here with them. The name of a map fits into no sentence, so it stands behind it. */
export function isElsewhere(
  { number, name, to }: { readonly number: number; readonly name?: string; readonly to?: LocalizedText },
  languages?: ProjectLanguages,
): LocalizedText {
  const words = {
    en: `${name ?? `Player ${number}`} is somewhere else now`,
    de: `${name ?? `Nummer ${number}`} ist jetzt woanders`,
  }
  if (to === undefined) return words
  const say = (text: LocalizedText, locale: string) => playedText(text, languages, locale)
  return inEveryLanguage((locale) => `${say(words, locale)}: ${say(to, locale)}`, languages, [words, to])
}
