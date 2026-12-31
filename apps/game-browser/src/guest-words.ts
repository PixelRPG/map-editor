import type { VisitEnd, VisitStage } from './guest-visit.ts'

/*
 * What the page of somebody who plays along says before and after the game. It
 * has no catalogue of the maker to ask, and says it in the two languages the
 * engine speaks.
 */

const EN = {
  title: 'Will you play along?',
  titleWith: 'Will you play with %s?',
  back: 'Your place is still kept for you.',
  goOn: 'Keep playing',
  name: 'What is your name?',
  knock: 'Knock',
  code: 'Which code is on the other device?',
  wrongCode: 'This code is not there right now. Have another close look.',
  mixedUp: 'No code has a 0 or a 1 in it, and no O and no L.',
  next: 'Next',
  knocking: 'We are knocking …',
  asked: '%s still has to say Yes.',
  askedUnnamed: 'Somebody there still has to say Yes.',
  coming: 'The game is coming …',
  cancel: 'Cancel',
  stop: 'Stop playing',
  // Between two runs, as in the app (`run-guest-sentences.ts`). `%s` is what they are called there.
  building: '%s is building some more.',
  buildingUnnamed: 'Your friend is building some more.',
  soon: 'It goes on in a moment.',
  broken: 'The game does not start here yet.',
  brokenMore: 'When %s has changed something and plays again, it is tried once more.',
  brokenMoreUnnamed: 'When your friend has changed something and plays again, it is tried once more.',
  buildingNow: '%s is building right now.',
  looksOn: 'Every place is taken. You are watching.',
  // They are out of reach. As in the app, too. The dots never stand alone in a line.
  searching: 'One moment, we are looking for %s\u00a0…',
  searchingUnnamed: 'One moment, we are looking for the others\u00a0…',
  searchingMore: 'Your place is kept for you. Is the other device still on?',
  looking: 'One moment …',
  nobody: 'There is no game there right now.',
  nobodyMore: 'Ask whether they start once more.',
  nobodyWasLost: 'Are you still in the same Wi-Fi?',
  again: 'Try again',
  knockAgain: 'Knock again',
  here: 'Play here',
  font: 'Font',
}

export type GuestWords = typeof EN

const DE: GuestWords = {
  title: 'Spielst du mit?',
  titleWith: 'Spielst du mit %s?',
  back: 'Dein Platz wartet noch.',
  goOn: 'Weiterspielen',
  name: 'Wie heißt du?',
  knock: 'Anklopfen',
  code: 'Welcher Code steht am anderen Gerät?',
  wrongCode: 'Diesen Code gibt es gerade nicht. Schau noch einmal genau hin.',
  mixedUp: 'Im Code gibt es keine 0 und keine 1, auch kein O und kein L.',
  next: 'Weiter',
  knocking: 'Wir klopfen an …',
  asked: '%s muss noch Ja sagen.',
  askedUnnamed: 'Dort muss noch jemand Ja sagen.',
  coming: 'Das Spiel kommt …',
  cancel: 'Abbrechen',
  stop: 'Aufhören',
  building: '%s baut gerade weiter.',
  buildingUnnamed: 'Dort wird gerade weitergebaut.',
  soon: 'Gleich geht es wieder los.',
  broken: 'Das Spiel startet hier noch nicht.',
  brokenMore: 'Wenn %s etwas geändert hat und wieder spielt, probieren wir es noch mal.',
  brokenMoreUnnamed: 'Wenn dort etwas geändert wurde und wieder gespielt wird, probieren wir es noch mal.',
  buildingNow: '%s baut gerade.',
  looksOn: 'Alle Plätze sind besetzt. Du schaust zu.',
  searching: 'Einen Moment, wir suchen %s\u00a0…',
  searchingUnnamed: 'Einen Moment, wir suchen die anderen\u00a0…',
  searchingMore: 'Dein Platz wartet auf dich. Ist das andere Gerät noch an?',
  looking: 'Einen Moment …',
  nobody: 'Gerade ist dort kein Spiel.',
  nobodyMore: 'Fragt, ob ihr noch einmal anfangt.',
  nobodyWasLost: 'Seid ihr noch im selben WLAN?',
  again: 'Noch einmal versuchen',
  knockAgain: 'Noch einmal anklopfen',
  here: 'Hier spielen',
  font: 'Schrift',
}

type EndWords = readonly [title: string, more?: string]
type StageAt<At extends VisitStage['at']> = Extract<VisitStage, { at: At }>

const KNOCK_EN = 'You can knock again if you like.'
const KNOCK_DE = 'Wenn du magst, klopf einfach noch mal an.'
const SILENT_EN: EndWords = ['The other device does not answer.', 'Are you in the same Wi-Fi?']
const SILENT_DE: EndWords = ['Das andere Gerät antwortet nicht.', 'Seid ihr im selben WLAN?']

const ENDS_EN: Record<VisitEnd, EndWords> = {
  left: ['You have stopped.', 'It was nice that you were there!'],
  'they-left': ['The game is over there.', 'It was nice that you were there!'],
  'sent-away': ['You are not in the game any more.', KNOCK_EN],
  elsewhere: ['You are playing in another window now.'],
  'too-late': ['That took too long.', KNOCK_EN],
  'turned-away': ['Not right now.', KNOCK_EN],
  'not-answered': ['Nobody has answered yet.', KNOCK_EN],
  'is-building': ['Somebody is building there right now.', 'Try again in a moment.'],
  full: ['Nobody else fits in right now.'],
  'other-kind': ['Nobody is playing there.'],
  'other-version': ['This page is from another time.', 'Load it once more, then it fits.'],
  'no-game': ['The game did not arrive in one piece.'],
  'too-many-tries': ['Those were many wrong codes.', 'Wait a minute, then try again.'],
  unsupported: SILENT_EN,
  busy: SILENT_EN,
  'no-relay': SILENT_EN,
  'no-answer': SILENT_EN,
  failed: SILENT_EN,
}

const ENDS_DE: Record<VisitEnd, EndWords> = {
  left: ['Du hast aufgehört.', 'Schön, dass du dabei warst!'],
  'they-left': ['Dort ist das Spiel zu Ende.', 'Schön, dass du dabei warst!'],
  'sent-away': ['Du bist gerade nicht mehr dabei.', KNOCK_DE],
  elsewhere: ['Du spielst jetzt in einem anderen Fenster.'],
  'too-late': ['Das hat zu lange gedauert.', KNOCK_DE],
  'turned-away': ['Gerade nicht.', KNOCK_DE],
  'not-answered': ['Noch hat niemand geantwortet.', KNOCK_DE],
  'is-building': ['Dort wird gerade gebaut.', 'Versuch es gleich noch mal.'],
  full: ['Gerade ist kein Platz mehr frei.'],
  'other-kind': ['Dort spielt gerade niemand.'],
  'other-version': ['Diese Seite ist noch von früher.', 'Lade sie noch einmal, dann passt sie.'],
  'no-game': ['Das Spiel ist nicht ganz angekommen.'],
  'too-many-tries': ['Das waren viele falsche Codes.', 'Warte eine Minute und versuch es dann noch mal.'],
  unsupported: SILENT_DE,
  busy: SILENT_DE,
  'no-relay': SILENT_DE,
  'no-answer': SILENT_DE,
  failed: SILENT_DE,
}

export interface GuestSpeech {
  readonly language: 'en' | 'de'
  readonly words: GuestWords
  readonly ends: Record<VisitEnd, EndWords>
}

/** In the first language of the browser that is one of ours. */
export function guestSpeech(wishes: readonly string[]): GuestSpeech {
  const language = wishes.map((wish) => wish.split('-')[0]).find((wish) => wish === 'de' || wish === 'en')
  return language === 'de' ? { language, words: DE, ends: ENDS_DE } : { language: 'en', words: EN, ends: ENDS_EN }
}

const about = (who: string | null, named: string, unnamed: string): string =>
  who === null ? unnamed : named.replace('%s', () => who)

/** With the name of the game, in the marks of the language. */
export function nameWords({ language, words }: GuestSpeech, { sign }: StageAt<'name'>): EndWords {
  if (!sign) return [words.title]
  const game = sign.game && (language === 'de' ? `„${sign.game}“` : `“${sign.game}”`)
  return [about(sign.who, words.titleWith, words.title), game]
}

export function askedWords({ words }: GuestSpeech, { who }: StageAt<'asked'>): EndWords {
  return [about(who, words.asked, words.askedUnnamed)]
}

export function waitingWords({ words }: GuestSpeech, { who, isBroken }: StageAt<'waiting'>): EndWords {
  if (isBroken) return [words.broken, about(who, words.brokenMore, words.brokenMoreUnnamed)]
  return [about(who, words.building, words.buildingUnnamed), words.soon]
}

export function searchingWords({ words }: GuestSpeech, { who, isLong }: StageAt<'searching'>): EndWords {
  return [about(who, words.searching, words.searchingUnnamed), isLong ? words.searchingMore : undefined]
}

/** The page goes on by itself then, so nothing has to be pressed. */
export function nobodyWords({ words }: GuestSpeech, { wasLost }: StageAt<'nobody'>): EndWords {
  return [words.nobody, wasLost ? words.nobodyWasLost : words.nobodyMore]
}

export function endWords({ words, ends }: GuestSpeech, { why, who = null }: StageAt<'over'>): EndWords {
  const [title, more] = ends[why]
  return why === 'is-building' ? [about(who, words.buildingNow, title), more] : [title, more]
}
