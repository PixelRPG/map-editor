import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { TaskData } from '../types/data/TaskData.ts'
import type { MenuDetail, MenuPage, MenuRow } from '../types/MenuPage.ts'
import type { BagRow } from './bag-menu.ts'
import {
  coins,
  healthAndLevel,
  lastSaved,
  MENU_WORDS,
  saveRefusedWords,
  TASK_WORDS,
  USE_REFUSED,
} from './menu-words.ts'
import { OPTION_WORDS } from './options-words.ts'
import { PLAY_ALONG_WORDS } from './play-along-words.ts'
import type { BagRefusal } from './bag-refusal.ts'
import type { RunRefusal, SaveRefusal, Somebody } from './save-refusal.ts'

/*
 * One function per page of the game's own menus, from plain values to plain
 * data. The words are in `menu-words.ts`.
 */

export const PAUSE_PAGE = 'pause'
export const CONTINUE_ROW = 'continue'
export const BAG_ROW = 'bag'
export const TEAM_ROW = 'team'
export const TASKS_ROW = 'tasks'
export const SAVE_ROW = 'save'
export const LOAD_ROW = 'load'
/** Who plays along: `PlayAlongSystem` does the rest. */
export const PLAYERS_ROW = 'players'
export const OPTIONS_ROW = 'options'
export const FULL_SCREEN_ROW = 'full-screen'
export const KEYS_ROW = 'keys'
export const QUIT_ROW = 'quit'

export const QUIT_PAGE = 'quit'
export const KEEP_PLAYING_ROW = 'keep-playing'
export const SAVE_FIRST_ROW = 'save-first'

export const BAG_PAGE = 'bag'
export const TEAM_PAGE = 'team'
export const TASKS_PAGE = 'tasks'
/** The keys and what they do (`key-words.ts`). */
export const KEYS_PAGE = 'keys'
export const BACK_ROW = 'back'

/** What the player can do from a pause. A row is there only where it does something. */
export interface PauseMenuInput {
  /** The project has things to carry. */
  readonly bag?: boolean
  /** There is a hero with something to tell. */
  readonly team?: boolean
  /** There is only that one hero, who is no team. */
  readonly alone?: boolean
  /** The project keeps a list of what there is to do. The page says so when it is empty. */
  readonly tasks?: boolean
  /** Saving works here; `refusal` says why not at this moment. */
  readonly save?: { readonly refusal: SaveRefusal | null; readonly who?: Somebody | null }
  /** A save can be gone back to from here. */
  readonly load?: boolean
  /** Several can play this game: whether somebody does already. */
  readonly players?: 'one' | 'several'
  /** There is something to choose. */
  readonly options?: boolean
  /** Whether the game fills the whole screen. Absent = the player cannot change that here. */
  readonly fullScreen?: boolean
  /** The host has somewhere to go to when the run ends. */
  readonly quit?: boolean
  /** The player has a keyboard, as far as anybody can tell: name the key, and offer the list of the others. */
  readonly keys?: boolean
  /** The run goes on behind it: another device leads it. */
  readonly isOverRun?: boolean
}

/**
 * What a paused run shows. Built once per pause: what it depends on stands
 * still with the game.
 */
export function pauseMenu({
  bag,
  team,
  alone,
  tasks,
  save,
  load,
  players,
  options,
  fullScreen,
  quit,
  keys,
  isOverRun,
}: PauseMenuInput = {}): MenuPage {
  const rows: MenuRow[] = [
    { id: CONTINUE_ROW, label: MENU_WORDS.continue, ...(keys && { details: [{ text: MENU_WORDS.pauseKey }] }) },
  ]
  if (bag) rows.push({ id: BAG_ROW, label: MENU_WORDS.bag })
  if (team) rows.push({ id: TEAM_ROW, label: alone ? MENU_WORDS.you : MENU_WORDS.team })
  if (tasks) rows.push({ id: TASKS_ROW, label: MENU_WORDS.tasks })
  if (save) {
    const disabled = save.refusal ? saveRefusedWords(save.refusal, save.who) : undefined
    rows.push({ id: SAVE_ROW, label: MENU_WORDS.save, ...(disabled && { disabled }) })
  }
  if (load) rows.push({ id: LOAD_ROW, label: MENU_WORDS.load })
  if (players) {
    const label = players === 'one' ? PLAY_ALONG_WORDS.somebodyComes : PLAY_ALONG_WORDS.whoPlays
    rows.push({ id: PLAYERS_ROW, label })
  }
  if (options) rows.push({ id: OPTIONS_ROW, label: OPTION_WORDS.options })
  if (fullScreen !== undefined) {
    const { fullScreen: label, on, off } = OPTION_WORDS
    rows.push({ id: FULL_SCREEN_ROW, label, value: { text: fullScreen ? on : off } })
  }
  if (keys) rows.push({ id: KEYS_ROW, label: MENU_WORDS.keys })
  if (quit) rows.push({ id: QUIT_ROW, label: MENU_WORDS.quit })
  const title = isOverRun ? MENU_WORDS.menu : MENU_WORDS.paused
  return { id: PAUSE_PAGE, title, rows, cancel: CONTINUE_ROW, cursor: 0 }
}

/** What the question before quitting tells about saving. */
export interface QuitSaving {
  /** Why it cannot be saved now. */
  readonly refusal: RunRefusal | null
  /** Who is away, when that is why. */
  readonly who?: Somebody | null
  /** Since the last save of this run; `null` = there is none. */
  readonly sinceSaveMs: number | null
}

/**
 * Asks before the run ends. The way back is the lowest row, where "Quit" was
 * on the page below, and "Quit" is above "Save first", so a second tap in the
 * same place ends nothing. Without `saving` the player cannot save here.
 */
export function quitMenu(saving?: QuitSaving): MenuPage {
  const rows: MenuRow[] = [
    { id: QUIT_ROW, label: MENU_WORDS.quit },
    { id: KEEP_PLAYING_ROW, label: MENU_WORDS.keepPlaying },
  ]
  if (saving?.refusal) rows.unshift({ id: 'saving', label: saveRefusedWords(saving.refusal, saving.who), kind: 'text' })
  else if (saving) {
    rows.unshift({ id: 'saving', label: lastSaved(saving.sinceSaveMs), kind: 'text' })
    rows.splice(2, 0, { id: SAVE_FIRST_ROW, label: MENU_WORDS.saveFirst })
  }
  return { id: QUIT_PAGE, title: MENU_WORDS.quitQuestion, rows, cancel: KEEP_PLAYING_ROW, cursor: rows.length - 1 }
}

/**
 * Asks before somebody leaves the run of another device, which goes on without them. In the
 * order of {@link quitMenu}. Whoever only looks on leaves nothing behind.
 */
export function stopMenu(isPlaying: boolean): MenuPage {
  const { thingsStay, stopQuestion, stopWatchingQuestion, keepPlaying, keepWatching, quit } = MENU_WORDS
  const rows: MenuRow[] = [
    { id: QUIT_ROW, label: quit },
    { id: KEEP_PLAYING_ROW, label: isPlaying ? keepPlaying : keepWatching },
  ]
  if (isPlaying) rows.unshift({ id: 'things', label: thingsStay, kind: 'text' })
  const title = isPlaying ? stopQuestion : stopWatchingQuestion
  return { id: QUIT_PAGE, title, rows, cancel: KEEP_PLAYING_ROW, cursor: rows.length - 1 }
}

/**
 * What the player carries. `refusal` is why nothing can be used now: looking
 * is always possible. A row for each thing, so an empty bag says so in one.
 * `of` where several play, and `gold` for their purse, which is on no picture then.
 */
export function bagPage(
  things: readonly BagRow[],
  refusal: BagRefusal | null,
  of?: MenuPage['of'],
  gold?: number,
): MenuPage {
  const purse: MenuRow[] = gold === undefined ? [] : [{ id: 'purse', label: coins(gold), kind: 'text' }]
  const rows = things.map(({ kind, ...row }): MenuRow => {
    if (kind === 'keep') return { ...row, kind: 'text' }
    return refusal ? { ...row, disabled: USE_REFUSED[refusal] } : row
  })
  // Not beside coins: it would read as a contradiction.
  if (rows.length === 0 && !gold) rows.push({ id: 'empty', label: MENU_WORDS.bagEmpty, kind: 'text' })
  return { ...withWayBack(BAG_PAGE, MENU_WORDS.yourBag, [...purse, ...rows]), ...(of && { of }) }
}

/** A hero as the team page tells of them. */
export interface TeamHero {
  readonly name?: LocalizedText
  /** Absent for a hero without hit points. */
  readonly stats?: { readonly hp: number; readonly maxHp: number; readonly level: number }
  /** What they wear and hold, as one line; `null` for nothing. */
  readonly worn: LocalizedText | null
}

/** Each hero this device plays and everybody who comes along with them (by name, `''` for somebody without one), to be read. */
export function teamPage(heroes: readonly TeamHero[], friends: readonly LocalizedText[] = []): MenuPage {
  const rows = heroes.map(({ name, stats, worn }, i): MenuRow => {
    const details: MenuDetail[] = []
    if (stats) details.push({ icon: 'heart', text: healthAndLevel(stats.hp, stats.maxHp, stats.level) })
    if (worn) details.push({ text: worn })
    return { id: `hero-${i}`, label: name || MENU_WORDS.you, kind: 'text', details }
  })
  friends.forEach((friend, i) => {
    const details = friend ? [{ text: MENU_WORDS.comesAlong }] : []
    rows.push({ id: `friend-${i}`, label: friend || MENU_WORDS.aFriend, kind: 'text', details })
  })
  return withWayBack(TEAM_PAGE, rows.length > 1 ? MENU_WORDS.team : MENU_WORDS.you, rows)
}

/** What there is to do, and below it what is done, in the order given. Nothing here can be picked. */
export function tasksPage(tasks: readonly { readonly task: TaskData; readonly isDone: boolean }[]): MenuPage {
  const rows = tasks.map(({ task: { id, title, note }, isDone }): MenuRow => {
    const details: MenuDetail[] = isDone ? [{ icon: 'done', text: TASK_WORDS.done }] : note ? [{ text: note }] : []
    return { id: `task-${id}`, label: title, kind: 'text', details }
  })
  if (rows.length === 0) rows.push({ id: 'empty', label: MENU_WORDS.tasksEmpty, kind: 'text' })
  return withWayBack(TASKS_PAGE, MENU_WORDS.tasks, rows)
}

/**
 * A page above another one. The way back is its first row and has the cursor:
 * it is in sight however long the page is, and a second press of the key that
 * opened the page uses nothing.
 */
export function withWayBack(id: string, title: LocalizedText, rows: readonly MenuRow[]): MenuPage {
  return { id, title, rows: [{ id: BACK_ROW, label: MENU_WORDS.back }, ...rows], cursor: 0 }
}
