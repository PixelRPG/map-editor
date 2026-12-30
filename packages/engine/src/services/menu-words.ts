import type { CreditRole } from '../types/data/CreditEntry.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { SavePlace } from './save-load.ts'
import type { SaveCardFailure } from './save-menu.ts'
import { type BagRefusal, BagWait } from './bag-refusal.ts'
import { PLAY_ALONG_WORDS, playerName } from './play-along-words.ts'
import { type SaveFailure, SaveImpossible, SaveRefusal, type Somebody } from './save-refusal.ts'
import { type SaveSlotId, SaveWrite } from './save-store.ts'

/**
 * Every word of the game's own menus, in the languages the game speaks. Whole
 * phrases, because the order of the words is another one in each language.
 */
export const MENU_WORDS = {
  paused: { en: 'Paused', de: 'Pause' },
  /** The menu of somebody in the run of another device, which goes on behind it. */
  menu: { en: 'Menu', de: 'Menü' },
  continue: { en: 'Continue', de: 'Weiter' },
  /** The key that begins and ends a pause (`isPauseTapped`). */
  pauseKey: { en: 'P key', de: 'Taste P' },
  /** The list of the keys, for whoever has a keyboard. */
  keys: { en: 'Keys', de: 'Tasten' },
  bag: { en: 'Bag', de: 'Beutel' },
  team: { en: 'Team', de: 'Team' },
  save: { en: 'Save', de: 'Speichern' },
  quit: { en: 'Quit', de: 'Aufhören' },
  quitQuestion: { en: 'Stop playing?', de: 'Möchtest du aufhören?' },
  keepPlaying: { en: 'Keep playing', de: 'Weiterspielen' },
  /** The same for somebody who plays along from another device, and for one who only looks on. */
  stopQuestion: { en: 'Stop playing along?', de: 'Möchtest du nicht mehr mitspielen?' },
  thingsStay: {
    en: 'Your things stay with the others. If you come back, you get what is still there.',
    de: 'Deine Sachen bleiben bei den anderen. Kommst du wieder, bekommst du zurück, was noch da ist.',
  },
  stopWatchingQuestion: { en: 'Stop watching?', de: 'Möchtest du nicht mehr zusehen?' },
  keepWatching: { en: 'Keep watching', de: 'Weiter zusehen' },
  load: { en: 'Load', de: 'Laden' },
  loadQuestion: { en: 'Go back to this save?', de: 'Zu diesem Spielstand zurück?' },
  loadLoses: {
    en: 'What you did since the last save is gone then.',
    de: 'Was du seit dem letzten Speichern getan hast, ist dann weg.',
  },
  saveFirst: { en: 'Save first', de: 'Erst speichern' },
  back: { en: 'Back', de: 'Zurück' },
  whoseBag: { en: 'Whose bag?', de: 'Wessen Beutel?' },
  yourBag: { en: 'Your bag', de: 'Dein Beutel' },
  bagEmpty: { en: 'Your bag is empty.', de: 'Dein Beutel ist leer.' },
  /** A hero whose project gives no name. */
  you: { en: 'You', de: 'Du' },
  comesAlong: { en: 'Comes along', de: 'Kommt mit' },
  aFriend: { en: 'Somebody comes along', de: 'Jemand kommt mit' },
  tasks: { en: 'Tasks', de: 'Aufgaben' },
  tasksEmpty: { en: 'Nothing to do right now.', de: 'Gerade gibt es nichts zu tun.' },
  oneMoment: { en: 'One moment…', de: 'Einen Moment…' },
  savesUnreadable: { en: 'The saves could not be read', de: 'Die Spielstände waren nicht zu lesen' },
  /** On the save page of a test run in the maker. */
  savesOfTestRun: {
    en: 'Only for trying things out. They are gone when the test run ends.',
    de: 'Nur zum Ausprobieren. Sie sind weg, wenn der Testlauf endet.',
  },
  saveEmpty: { en: 'Empty', de: 'Leer' },
  saveNewer: { en: 'From a newer version of the game', de: 'Aus einer neueren Version des Spiels' },
  saveDamaged: { en: 'This save is damaged', de: 'Dieser Spielstand ist beschädigt' },
  saveOfOtherGame: { en: 'This save is from another game', de: 'Dieser Spielstand ist aus einem anderen Spiel' },
  useOlder: { en: 'Use the older copy', de: 'Die ältere Kopie nehmen' },
  startAgain: { en: 'Start again here', de: 'Hier neu anfangen' },
  saveOver: { en: 'Save over it', de: 'Überschreiben' },
  saveOverQuestion: { en: 'Save over this one?', de: 'Diesen Spielstand überschreiben?' },
  saveOverNewerQuestion: {
    en: 'Save over one from a newer version?',
    de: 'Spielstand aus einer neueren Version überschreiben?',
  },
  keepSave: { en: 'Keep it', de: 'Behalten' },
  continueGame: { en: 'Continue', de: 'Weiterspielen' },
  newGame: { en: 'New game', de: 'Neues Spiel' },
  lookAgain: { en: 'Look for saves again', de: 'Noch einmal nach Spielständen suchen' },
  gameOver: { en: 'Out of hearts', de: 'Keine Herzen mehr' },
  gameOverTold: { en: "That was a tough one. Don't give up!", de: 'Das war ganz schön schwer. Nicht aufgeben!' },
  /** The two ways on when a game is lost: each says where one goes on. */
  fromLastSave: { en: 'Back to the last save', de: 'Zurück zum letzten Spielstand' },
  fromTheStart: { en: 'Start from the beginning', de: 'Ganz von vorn anfangen' },
  anewQuestion: { en: 'Really start all over?', de: 'Wirklich ganz von vorn?' },
  anewLoses: {
    en: 'What the game has saved by itself is gone then.',
    de: 'Was das Spiel von selbst gespeichert hat, ist dann weg.',
  },
  toTitle: { en: 'To the title screen', de: 'Zum Startbildschirm' },
  saveNotOpened: { en: 'This save could not be opened', de: 'Dieser Spielstand ließ sich nicht öffnen' },
  theEnd: { en: 'The End', de: 'Ende' },
  next: { en: 'Next', de: 'Weiter' },
  done: { en: 'Done', de: 'Fertig' },
  credits: { en: 'Credits', de: 'Mitwirkende' },
  /** Before the name of the game's font, where a host credits it. */
  font: { en: 'Font', de: 'Schrift' },
  /** Where nothing can be drawn any more, so a host says it outside the picture. */
  pictureGone: {
    en: 'The game can no longer show its picture.',
    de: 'Das Spiel kann sein Bild nicht mehr zeigen.',
  },
  reload: { en: 'Reload', de: 'Neu laden' },
  /** When the first enemy comes near. X is one of the keys of `isAttackPressed`. */
  attackKey: { en: 'Press X to hit', de: 'Drück X zum Zuschlagen' },
  /** The same for whoever has one half of the keyboard. */
  attackKeyLeft: { en: 'Press R to hit', de: 'Drück R zum Zuschlagen' },
  attackKeyRight: { en: 'Press L to hit', de: 'Drück L zum Zuschlagen' },
  /** The same with a mouse, which has no button on the screen for it. */
  attackByMouse: { en: 'Click the enemy to hit', de: 'Klick auf den Gegner zum Zuschlagen' },
  /** The same with a gamepad. By its place, because every maker gives the button another name. */
  attackByPad: { en: 'Hit with the left one of the four buttons', de: 'Schlag mit dem linken der vier Knöpfe zu' },
  /** Until the first steps, while the stick waits on the screen. */
  walkByFinger: {
    en: 'Tap where you want to go, or push the square',
    de: 'Tipp hin, wo du hinwillst, oder schieb das Viereck',
  },
  /** The same for somebody with a keyboard. */
  walkByKeys: {
    en: 'Walk with the arrow keys, or click where to go',
    de: 'Lauf mit den Pfeiltasten oder klick, wohin du willst',
  },
  walkByLeftKeys: {
    en: 'Walk with W A S D, or click where to go',
    de: 'Lauf mit W A S D oder klick, wohin du willst',
  },
  /** The same for whoever plays beside the first player: a click leads that one's hero. */
  walkByArrowKeys: { en: 'Walk with the arrow keys', de: 'Lauf mit den Pfeiltasten' },
  walkByLettersOnly: { en: 'Walk with W A S D', de: 'Lauf mit W A S D' },
  walkByPad: { en: 'Walk with the left stick', de: 'Lauf mit dem linken Stick' },
  /** What somebody reads at another device while whoever leads is asked about one more at the door. */
  oneMore: { en: 'Somebody else wants to play along.', de: 'Noch jemand möchte mitspielen.' },
  goesOnSoon: { en: 'It goes on in a moment.', de: 'Gleich geht es weiter.' },
} as const satisfies Record<string, LocalizedText>

/** What somebody reads at another device, about whoever leads the run. */
export const theyPaused = (name?: string): LocalizedText =>
  about(name, { en: 'has paused.', de: 'macht gerade Pause.' })
export const theyDecide = (name?: string): LocalizedText =>
  about(name, { en: 'decides how it goes on.', de: 'entscheidet, wie es weitergeht.' })
export const theyChoose = (name?: string): LocalizedText =>
  about(name, { en: 'is choosing a game.', de: 'sucht ein Spiel aus.' })

const about = (name: string | undefined, { en, de }: { en: string; de: string }): LocalizedText => ({
  en: `${name ?? 'The other player'} ${en}`,
  de: `${name ?? 'Die andere Person'} ${de}`,
})

/** How a task stands: under it on its page, and before its name in the line that tells of it. */
export const TASK_WORDS = {
  toDo: { en: 'To do', de: 'Zu tun' },
  done: { en: 'Done', de: 'Erledigt' },
} as const satisfies Record<string, LocalizedText>

/** Money in words. The game shows a coin beside the number, so it is called that everywhere. */
export function coins(amount: number): { en: string; de: string } {
  return { en: `${amount} ${amount === 1 ? 'coin' : 'coins'}`, de: `${amount} ${amount === 1 ? 'Münze' : 'Münzen'}` }
}

/** What the player got, in one line at the top. */
export function goldGained(amount: number): LocalizedText {
  const { en, de } = coins(amount)
  return { en: `You got ${en}`, de: `Du hast ${de} bekommen` }
}

/** A gate that opened outside the picture. */
export const WAY_OPENED: LocalizedText = { en: 'Something opened somewhere', de: 'Irgendwo ist etwas aufgegangen' }

export function itemGained(name: string, qty: number): LocalizedText {
  const count = qty > 1 ? `${qty} × ` : ''
  return { en: `You got ${count}“${name}”`, de: `Du hast ${count}„${name}“ bekommen` }
}

/** Gear that went into the hand or on by itself. */
export function nowInUse(name: string): LocalizedText {
  return { en: `Now using “${name}”`, de: `Du nutzt jetzt „${name}“` }
}

/** The heading over the people of a role. */
export const CREDIT_HEADINGS: Readonly<Record<CreditRole, LocalizedText>> = {
  art: { en: 'Pictures', de: 'Bilder' },
  sound: { en: 'Sound effects', de: 'Geräusche' },
  music: { en: 'Music', de: 'Musik' },
  story: { en: 'Story', de: 'Geschichte' },
  code: { en: 'Code', de: 'Programmierung' },
  other: { en: 'And also', de: 'Außerdem' },
}

/** With what helps: they come back, or nobody waits for them any longer. Short, for it stands whole on a card. */
function awayInATalk(who?: Somebody): LocalizedText {
  const { en, de } = who ? playerName(who.number) : { en: 'Somebody', de: 'Jemand' }
  const { waitNoLonger } = PLAY_ALONG_WORDS
  return {
    en: `${who?.name ?? en} is away in the middle of a talk. Wait, or choose “${waitNoLonger.en}”`,
    de: `${who?.name ?? de} ist mitten in einem Gespräch weg. Warte noch, oder wähl „${waitNoLonger.de}“`,
  }
}

/** {@link SAVE_REFUSED}, naming `who` is away. */
export function saveRefusedWords(refusal: SaveRefusal, who?: Somebody | null): LocalizedText {
  return refusal === SaveRefusal.Away && who ? awayInATalk(who) : SAVE_REFUSED[refusal]
}

/** Why the game cannot be saved now, under the row that would. */
export const SAVE_REFUSED: Readonly<Record<SaveRefusal, LocalizedText>> = {
  [SaveRefusal.Busy]: {
    en: 'You can save when the talking is over',
    de: 'Speichern geht, wenn das Gespräch vorbei ist',
  },
  [SaveRefusal.Elsewhere]: {
    en: 'Somebody is in the middle of a talk. You can save when it is over',
    de: 'Gerade redet noch jemand. Speichern geht, wenn das Gespräch vorbei ist',
  },
  [SaveRefusal.Away]: awayInATalk(),
  [SaveRefusal.Guest]: {
    en: 'Only the player who started the game can save',
    de: 'Nur wer das Spiel gestartet hat, kann speichern',
  },
  [SaveRefusal.Defeated]: {
    en: 'You can save when you are back on your feet',
    de: 'Speichern geht, wenn du wieder auf den Beinen bist',
  },
}

/** Why nothing in the bag can be used now. Short, because it stands under every row that would. */
export const USE_REFUSED: Readonly<Record<BagRefusal, LocalizedText>> = {
  [SaveRefusal.Busy]: { en: 'After the talking', de: 'Erst nach dem Gespräch' },
  [SaveRefusal.Defeated]: { en: 'When you are back on your feet', de: 'Wenn du wieder auf den Beinen bist' },
  [BagWait.Pause]: { en: 'When the game goes on', de: 'Wenn das Spiel weitergeht' },
}

/** A hero's hit points and level on one line, after a heart. */
export function healthAndLevel(hp: number, maxHp: number, level: number): LocalizedText {
  return { en: `${hp}/${maxHp}, Level ${level}`, de: `${hp}/${maxHp}, Stufe ${level}` }
}

export const SAVE_SLOT_NAMES: Readonly<Record<SaveSlotId, LocalizedText>> = {
  '1': { en: 'Slot 1', de: 'Platz 1' },
  '2': { en: 'Slot 2', de: 'Platz 2' },
  '3': { en: 'Slot 3', de: 'Platz 3' },
  auto: { en: 'Automatic save', de: 'Automatisch gespeichert' },
}

const NOT_SAVED: LocalizedText = { en: 'It could not be saved', de: 'Das Speichern hat nicht geklappt' }

/** What went wrong, on the card it went wrong with. */
export const SAVE_FAILED_WORDS: Readonly<Record<SaveCardFailure, LocalizedText>> = {
  ...SAVE_REFUSED,
  [SaveImpossible.NoRun]: NOT_SAVED,
  [SaveImpossible.NoStore]: NOT_SAVED,
  [SaveWrite.Failed]: NOT_SAVED,
  [SaveWrite.HoldsNewer]: {
    en: 'Not saved: this one is from a newer version',
    de: 'Nicht gespeichert: Der hier ist aus einer neueren Version',
  },
  [SaveWrite.HoldsDamaged]: {
    en: 'Not saved: this one is damaged',
    de: 'Nicht gespeichert: Der hier ist beschädigt',
  },
  older: { en: 'The older copy could not be put back', de: 'Die ältere Kopie ließ sich nicht zurückholen' },
}

/** The same for a line by itself: on no card, it cannot say "this one". */
export function saveNewsWords(news: 'saved' | SaveFailure): LocalizedText {
  if (news === 'saved') return { en: 'Your game is saved', de: 'Dein Spiel ist gespeichert' }
  return (SAVE_REFUSED as Partial<Record<SaveFailure, LocalizedText>>)[news] ?? NOT_SAVED
}

/** Where the hero stands after a load, when it is not where they were. */
export const ARRIVED_ELSEWHERE: Readonly<Record<Exclude<SavePlace, SavePlace.Saved>, LocalizedText>> = {
  [SavePlace.SpawnPoint]: {
    en: 'The spot where you saved has changed, so you start at the beginning of this map.',
    de: 'Dort, wo du gespeichert hast, ist jetzt etwas anders, darum beginnst du am Anfang dieser Karte.',
  },
  [SavePlace.StartMap]: {
    en: 'The map where you saved is gone, so you start on the first one.',
    de: 'Die Karte, auf der du gespeichert hast, gibt es nicht mehr, darum beginnst du auf der ersten.',
  },
}

const MINUTE_MS = 60_000

/** How long was played, in words. */
export function playTime(ms: number): { en: string; de: string } {
  const minutes = Math.floor(ms / MINUTE_MS)
  if (minutes < 1) return { en: 'Less than a minute', de: 'Unter einer Minute' }
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  const en = [counted(hours, 'hour', 'hours'), counted(rest, 'minute', 'minutes')]
  const de = [counted(hours, 'Stunde', 'Stunden'), counted(rest, 'Minute', 'Minuten')]
  return { en: en.filter(Boolean).join(' '), de: de.filter(Boolean).join(' ') }
}

/** How long ago the game was saved, `null` = not yet. */
export function lastSaved(sinceMs: number | null): LocalizedText {
  if (sinceMs === null) return { en: 'Not saved yet', de: 'Noch nicht gespeichert' }
  const minutes = Math.floor(sinceMs / MINUTE_MS)
  // A clock that was set back too.
  if (minutes < 1) return { en: 'Saved just now', de: 'Gerade eben gespeichert' }
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  if (days > 0) return savedAgo(counted(days, 'day', 'days'), counted(days, 'Tag', 'Tagen'))
  if (hours > 0) return savedAgo(counted(hours, 'hour', 'hours'), counted(hours, 'Stunde', 'Stunden'))
  return savedAgo(counted(minutes, 'minute', 'minutes'), counted(minutes, 'Minute', 'Minuten'))
}

function savedAgo(en: string, de: string): LocalizedText {
  return { en: `Saved ${en} ago`, de: `Vor ${de} gespeichert` }
}

function counted(count: number, one: string, more: string): string {
  return count === 0 ? '' : `${count} ${count === 1 ? one : more}`
}

/**
 * Day and time of a save, the way `locale` and the languages of the menus
 * write them. `null` for a save that does not say.
 */
export function savedTime(savedAt: string | null, locale: string): LocalizedText | null {
  const date = new Date(savedAt ?? '')
  if (Number.isNaN(date.getTime())) return null
  return Object.fromEntries(['en', 'de', locale].map((language) => [language, dayAndTime(date, language)]))
}

function dayAndTime(date: Date, locale: string): string {
  const style = { dateStyle: 'medium', timeStyle: 'short' } as const
  // The pixel font has no narrow space, which some languages put before "PM".
  const written = (languages: string | undefined) =>
    new Intl.DateTimeFormat(languages, style).format(date).replace(/[\u2009\u202f]/g, ' ')
  try {
    return written(locale)
  } catch {
    // A project may name a language in a way `Intl` does not know.
    return written('en')
  }
}
