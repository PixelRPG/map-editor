import type { MenuDetail, MenuPage, MenuRow } from '../types/MenuPage.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { LocalizedText, ProjectLanguages } from '../types/data/LocalizedText.ts'
import type { LeftThingsNews } from '../types/left-things.ts'
import { isAway } from '../utils/away.ts'
import type { SeatSource } from '../utils/seats.ts'
import type { PlayingHand } from './keyboard-seen.ts'
import { leftThingsWords } from './left-things-words.ts'
import { BACK_ROW, withWayBack } from './menu-build.ts'
import { MENU_WORDS } from './menu-words.ts'
import { OTHER_DEVICE_WORDS } from './other-devices-menu.ts'
import {
  andAllKeysAgain,
  handWords,
  hasComeBack,
  hasStopped,
  isElsewhere,
  keysOfHalf,
  lineIsGone,
  padIsGone,
  PLAY_ALONG_WORDS as WORDS,
  playerName,
  playsAlong,
  playsOnWithIt,
  stopQuestion,
  takesARest,
  waitNoLongerQuestion,
} from './play-along-words.ts'

/*
 * The pages for coming and going while others play, from plain values to plain
 * data. What their rows do is in `PlayAlongSystem`.
 */

/** Who plays, for the first of them to come and go. */
export const PLAYERS_PAGE = 'players'
/** How somebody more comes in. While it is open every device that plays nobody is asked to use it. */
export const COME_IN_PAGE = 'come-in'
/** Before somebody goes. */
export const STOP_PAGE = 'player-stops'
/** Whose a gamepad is that turned up in the middle of a run. */
export const WHOSE_PAD_PAGE = 'whose-pad'
/** Whose bag is to be opened. */
export const WHOSE_BAG_PAGE = 'whose-bag'

export const COME_IN_ROW = 'come-in'
export const HALVES_ROW = 'halves'
/** The way to a device of their own: `OtherDevicesSystem` does the rest. */
export const OTHER_DEVICE_ROW = 'other-device'
export const STAY_ROW = 'stay'
export const NEW_PLAYER_ROW = 'new-player'
export const SAME_PLAYER_ROW = 'same-player'
const PLAYER_ROW = 'player:'

/** The row of a player, by the id of their seat. */
export const rowOfPlayer = (playerId: string): string => `${PLAYER_ROW}${playerId}`
/** The player a row is about; `null` for any other row. */
export const playerOfRow = (row: string): string | null =>
  row.startsWith(PLAYER_ROW) ? row.slice(PLAYER_ROW.length) : null

export interface ComeInInput {
  /** The numbers of the two at one keyboard; absent = it cannot be shared. */
  readonly halves?: { readonly left: number; readonly right: number }
  /** Whether the game has something to hit with. */
  readonly canHit?: boolean
  /** A keyboard is there, and nobody plays with it. */
  readonly keyboard?: boolean
  /** Nothing is known of a gamepad, and the device is one that often has none, nor a keyboard. */
  readonly hasNothing?: boolean
  /** The host can let another device in. */
  readonly otherDevice?: boolean
  /** The run begins with this page. What is held down is still from the button of the host, so it listens a moment later. */
  readonly isBeginning?: boolean
}

/** The ways to come in. A gamepad is no row to pick: a browser tells of none before a button on it was pressed. */
export function comeInPage(input: ComeInInput): MenuPage {
  const { halves, canHit = false, keyboard, hasNothing, otherDevice, isBeginning } = input
  const rows: MenuRow[] = []
  if (halves) {
    const details = [keysOfHalf(halves.left, 'left', canHit), keysOfHalf(halves.right, 'right', canHit)]
    rows.push({ id: HALVES_ROW, label: WORDS.halves, details: details.map((text) => ({ text })) })
  }
  if (otherDevice) rows.push({ id: OTHER_DEVICE_ROW, label: OTHER_DEVICE_WORDS.onAnotherDevice })
  const canPick = rows.length > 0
  if (keyboard) rows.push(toRead('keyboard', WORDS.withKeyboard, WORDS.pressKey))
  if (!hasNothing) rows.push(toRead('gamepad', WORDS.withGamepad, WORDS.pressButton))
  else if (rows.length === 0) rows.push({ id: 'nothing', label: WORDS.needsSomething, kind: 'text' })
  const page = withWayBack(COME_IN_PAGE, WORDS.somebodyComes, rows)
  // Nobody has to press Down here to do what the page is for. There is no page below to go back to.
  return isBeginning ? { ...page, cancel: BACK_ROW, cursor: canPick ? 1 : 0, comesByItself: true } : page
}

/** A player as the page tells of them. */
export interface PlayerOnPage {
  readonly playerId: string
  readonly number: number
  readonly source: SeatSource
  readonly hearts?: { readonly hp: number; readonly maxHp: number }
  /** The name of the map they are on, while not all are on one. */
  readonly place?: LocalizedText
}

/** Everybody who plays. Each but the first can go; `hasRoom` = somebody more can come. */
export function playersPage(players: readonly PlayerOnPage[], hasRoom: boolean): MenuPage {
  const rows = players.map(({ playerId, number, source, hearts, place }, i): MenuRow => {
    const isNamed = source.kind === 'line' && source.name !== undefined
    const isWaitedFor = isAway({ source })
    const details: MenuDetail[] = [...(isNamed ? [{ text: source.name }] : []), { text: handWords(source) }]
    if (hearts) details.push({ icon: 'heart', text: `${hearts.hp}/${hearts.maxHp}` })
    if (place !== undefined) details.push({ text: place })
    // The first player is who the device belongs to. For the others the row says what a press on it is for.
    if (i > 0 && isWaitedFor) details.push({ text: WORDS.seatWaits }, { text: WORDS.waitNoLonger })
    else if (i > 0) details.push({ text: WORDS.stopForNow })
    return {
      id: rowOfPlayer(playerId),
      label: playerName(number),
      player: number,
      details,
      ...(i === 0 && { kind: 'text' }),
    }
  })
  if (hasRoom) rows.push({ id: COME_IN_ROW, label: WORDS.somebodyElse })
  return withWayBack(PLAYERS_PAGE, WORDS.whoPlays, rows)
}

/** Asks before somebody goes, or nobody waits for them any more, and says what becomes of their things. The harmless answer has the cursor. */
export function stopPage({ playerId, number, source }: Omit<PlayerOnPage, 'hearts' | 'place'>): MenuPage {
  const isWaitedFor = isAway({ source })
  const name = source.kind === 'line' ? source.name : undefined
  return {
    id: STOP_PAGE,
    title: isWaitedFor ? waitNoLongerQuestion(number, name) : stopQuestion(number, name),
    rows: [
      { id: 'kept', label: WORDS.keptForThem, kind: 'text' },
      { id: rowOfPlayer(playerId), label: isWaitedFor ? WORDS.waitNoLonger : WORDS.stopForNow },
      { id: STAY_ROW, label: isWaitedFor ? WORDS.waitOn : WORDS.stay },
    ],
    cancel: STAY_ROW,
    cursor: 2,
  }
}

export interface WhosePadInput {
  /** Nobody else plays yet, so it may be the same person with another pad. */
  readonly isAlone: boolean
  readonly hasRoom: boolean
  /** The numbers of those who play, by id; whose pad is gone comes first. */
  readonly players: readonly { readonly playerId: string; readonly number: number }[]
}

/**
 * The question about a gamepad nobody knows, answered on that very pad. No answer
 * loses anything. Where everybody has something to play with and nobody
 * else finds room, the cursor begins at "Nobody": whoever hammers on takes no hero from anybody.
 */
export function whosePadPage({ isAlone, hasRoom, players }: WhosePadInput, waiting: number): MenuPage {
  const newcomer: MenuRow[] = hasRoom ? [{ id: NEW_PLAYER_ROW, label: WORDS.somebodyNew }] : []
  const goesOn = players.map(
    ({ playerId, number }): MenuRow => ({ id: rowOfPlayer(playerId), label: playsOnWithIt(number), player: number }),
  )
  const same: MenuRow = { id: SAME_PLAYER_ROW, label: isAlone ? WORDS.stillMe : WORDS.nobody }
  const rows = isAlone
    ? [...newcomer, same]
    : [...goesOn.slice(0, waiting), ...newcomer, ...goesOn.slice(waiting), same]
  return {
    id: WHOSE_PAD_PAGE,
    title: WORDS.whosePad,
    rows,
    cancel: SAME_PLAYER_ROW,
    comesByItself: true,
    cursor: hasRoom || waiting > 0 ? 0 : rows.length - 1,
  }
}

/** Asks before the bag where the hand that opened the menu can be that of several players. */
export function whoseBagPage(players: readonly Required<MenuPage>['of'][]): MenuPage {
  const rows = players.map(
    ({ playerId, number }): MenuRow => ({ id: rowOfPlayer(playerId), label: playerName(number), player: number }),
  )
  return withWayBack(WHOSE_BAG_PAGE, MENU_WORDS.whoseBag, rows)
}

const toRead = (id: string, label: LocalizedText, text: LocalizedText): MenuRow => ({
  id,
  label,
  kind: 'text',
  details: [{ text }],
})

/** What happened to a player, for one line at the top. */
export type PlayerNews =
  /** Nothing happened yet: there is room for somebody, and this is the hand of whoever plays alone. */
  | { readonly what: 'room'; readonly hand: PlayingHand; readonly number?: undefined }
  | { readonly what: 'pad-gone' | 'pad-back'; readonly number: number }
  /** `name`: of whoever plays from another device, where it is known. */
  | { readonly what: 'came' | 'left' | 'rests'; readonly number: number; readonly name?: string }
  /** Nothing comes from their device, or something does again. */
  | { readonly what: 'line-gone' | 'line-back'; readonly number: number; readonly name?: string }
  /** They went to another map, and somebody here stayed. */
  | { readonly what: 'went'; readonly number: number; readonly name?: string; readonly to?: LocalizedText }
  /** Things went to another player, or back. */
  | ({ readonly what: 'things' } & LeftThingsNews)
  /** Somebody went, and this player has the whole keyboard again. */
  | { readonly what: 'left-keys'; readonly number: number; readonly keysOf: number }

const ROOM_WORDS: Readonly<Record<PlayingHand, LocalizedText>> = {
  keys: WORDS.roomByKey,
  mouse: WORDS.roomByKey,
  pad: WORDS.roomByPad,
  finger: WORDS.roomByFinger,
}

/** What the names of things need, which stand in the middle of a sentence. */
export interface NewsNames {
  readonly items: readonly ItemDefinition[]
  readonly languages?: ProjectLanguages
}

export function playerNewsWords(news: PlayerNews, { items, languages }: NewsNames = { items: [] }): LocalizedText {
  switch (news.what) {
    case 'things':
      return leftThingsWords(news, items, languages)
    case 'room':
      return ROOM_WORDS[news.hand]
    case 'came':
      return playsAlong(news.number, news.name)
    case 'left':
      return hasStopped(news.number, news.name)
    case 'left-keys':
      return andAllKeysAgain(news.number, news.keysOf)
    case 'pad-gone':
      return padIsGone(news.number)
    case 'pad-back':
      return hasComeBack(news.number)
    case 'line-gone':
      return lineIsGone(news.number, news.name)
    case 'line-back':
      return hasComeBack(news.number, news.name)
    case 'went':
      return isElsewhere(news, languages)
    case 'rests':
      return takesARest(news.number, news.name)
  }
}
