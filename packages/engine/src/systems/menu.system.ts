import {
  type EventEmitter,
  type Graphic,
  type PointerEvent,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { LooksOnComponent } from '../components/looks-on.component.ts'
import { PlayerNumberComponent } from '../components/player-number.component.ts'
import { heroOf, isHeroOf } from '../services/heroes.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import {
  type GameSaveRecord,
  GameSaveStateComponent,
  LOCAL_PLAYER_ID,
} from '../components/game-save-state.component.ts'
import { MenuIntentComponent } from '../components/menu-intent.component.ts'
import { MenuInputComponent } from '../components/menu-input.component.ts'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { SaveSessionComponent } from '../components/save-session.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { TouchControlsComponent } from '../components/touch-controls.component.ts'
import type { PausePage } from '../game-systems/game-system-spec.ts'
import { type BagProject, bagRows, wornNames } from '../services/bag-menu.ts'
import { bagRefusal } from '../services/bag-refusal.ts'
import { getCoveredAreas } from '../services/covered-areas.ts'
import { fingerStrays } from '../services/finger-strays.ts'
import { friendLine } from '../services/friend-line.ts'
import { fullScreenOf } from '../services/host-full-screen.ts'
import { looksOn } from '../services/looks-on.ts'
import { canOpenOver, holdPageId, MENU_ROW } from '../services/onlooker-menu.ts'
import {
  BACK_ROW,
  BAG_PAGE,
  BAG_ROW,
  bagPage,
  CONTINUE_ROW,
  FULL_SCREEN_ROW,
  KEYS_PAGE,
  KEYS_ROW,
  KEEP_PLAYING_ROW,
  OPTIONS_ROW,
  PAUSE_PAGE,
  pauseMenu,
  QUIT_PAGE,
  QUIT_ROW,
  quitMenu,
  stopMenu,
  TASKS_PAGE,
  TASKS_ROW,
  tasksPage,
  TEAM_PAGE,
  TEAM_ROW,
  type TeamHero,
  teamPage,
} from '../services/menu-build.ts'
import { keysPage } from '../services/key-words.ts'
import { keysAreNamed } from '../services/keyboard-seen.ts'
import { menuFirstDragged, menuFirstFor, menuRowsShown, menuStep } from '../services/menu-layout.ts'
import { menuPresses } from '../services/menu-press.ts'
import {
  closeMenu,
  isMenuOverRun,
  openMenu,
  openMenuOverRun,
  popMenuPage,
  pushMenuPage,
  rebuildMenuPages,
  replaceMenuPage,
  topMenuPage,
} from '../services/menu-state.ts'
import {
  canPickRow,
  type MenuDrawnFor,
  type DrawnMenu,
  drawMenu,
  eraseMenu,
  isMenuStop,
  menuPoint,
  menuRowAt,
  menuStepAt,
  sameMenuDrawing,
  scrollMenu,
  showMenuRows,
} from '../services/menu-view.ts'
import {
  LANGUAGE_PAGE,
  LANGUAGE_ROW,
  languageOfRow,
  languagePage,
  OPTIONS_PAGE,
  type OptionsInput,
  optionsPage,
  steppedOption,
} from '../services/options-menu.ts'
import { loadPixelFont, pixelFontReady } from '../services/pixel-font.ts'
import { playerOptions } from '../services/player-options.ts'
import { playerOfRow, WHOSE_BAG_PAGE, whoseBagPage } from '../services/play-along-menu.ts'
import { playersAtMenu } from '../services/players-at-menu.ts'
import { canLeaveRun, leaveRun } from '../services/run-home.ts'
import { resumeRun } from '../services/run-pause.ts'
import { runRefusal, saveRefusal, whoHoldsUp } from '../services/save-refusal.ts'
import type { SaveHost } from '../services/save-store.ts'
import { sceneOptions } from '../services/scene-options.ts'
import { isForSeveral } from '../services/play-along.ts'
import { keyboardParts, seatsOf } from '../services/seats.ts'
import { sceneSkin } from '../services/scene-skin.ts'
import { occupiedUi, sceneSurface } from '../services/scene-ui.ts'
import { shownTasks, taskStatuses } from '../services/task-list.ts'
import { TITLE_PAGE } from '../services/title-menu.ts'
import { onRect } from '../services/touch-layout.ts'
import type { UiRect } from '../services/ui-anchor.ts'
import { whoPlaysHere } from '../services/whose-eyes.ts'
import { getUiInset } from '../services/ui-inset.ts'
import { whenPlayTurns } from '../services/runtime-mode.ts'
import { effectiveLanguages, type LocalizedText, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import type { TaskData } from '../types/data/TaskData.ts'
import { EngineEvent, type EngineEventMap, type MenuPage, type SpriteRef } from '../types/index.ts'
import { playerNumbers } from '../utils/players.ts'
import { isShared } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** What the pages tell of a game. */
export interface MenuGame extends BagProject {
  /** The pages its game systems fill, as it is now. */
  readonly pages?: () => readonly PausePage[] | undefined
  readonly sounds?: readonly SoundEntry[]
  readonly localPlayerId?: string
  /** A picture of the project's sheets, new for each caller. */
  readonly sprite?: (ref: SpriteRef) => Graphic | undefined
  readonly heroName?: () => LocalizedText | undefined
  readonly tasks?: readonly TaskData[]
  /** Absent = it cannot be saved. */
  readonly saves?: SaveHost
}

/** What a row can do its work with. */
interface MenuContext {
  readonly scene: Scene
  readonly events: EventEmitter<EngineEventMap>
  readonly game: MenuGame
  readonly playerId: string
}

/** Back to the game: whoever paused it lets it go on, and a menu over a run that went on all the time just closes. */
function goOn({ scene }: MenuContext): void {
  if (isMenuOverRun(scene)) closeMenu(scene)
  else resumeRun(scene)
}

/** What a row does, by page and row, or by page for all the rows it does not name. Whoever can do more hears `MENU_ROW_PICKED`. */
const EFFECTS: Readonly<Record<string, (context: MenuContext, row: string) => void>> = {
  [`${PAUSE_PAGE}/${CONTINUE_ROW}`]: goOn,
  [`${PAUSE_PAGE}/${BAG_ROW}`]: openBag,
  [`${WHOSE_BAG_PAGE}/${BACK_ROW}`]: ({ scene }) => popMenuPage(scene),
  [WHOSE_BAG_PAGE]: (context, row) =>
    pushMenuPage(context.scene, bagOf({ ...context, playerId: playerOfRow(row) ?? context.playerId })),
  [`${PAUSE_PAGE}/${TEAM_ROW}`]: (context) =>
    pushMenuPage(context.scene, teamPage(heroesOf(context), friendNamesOf(context))),
  [`${PAUSE_PAGE}/${TASKS_ROW}`]: (context) => pushMenuPage(context.scene, tasksOf(context)),
  [`${PAUSE_PAGE}/${OPTIONS_ROW}`]: (context) => pushMenuPage(context.scene, optionsPage(optionsOf(context))),
  [`${PAUSE_PAGE}/${KEYS_ROW}`]: ({ scene }) =>
    pushMenuPage(
      scene,
      keysPage(SessionState.get(scene, TouchControlsComponent)?.verbs ?? [], keyboardParts(scene.engine)),
    ),
  [`${KEYS_PAGE}/${BACK_ROW}`]: ({ scene }) => popMenuPage(scene),
  [`${PAUSE_PAGE}/${QUIT_ROW}`]: (context) => pushMenuPage(context.scene, quitOf(context)),
  [`${BAG_PAGE}/${BACK_ROW}`]: ({ scene }) => popMenuPage(scene),
  [BAG_PAGE]: pickFromBag,
  [`${TEAM_PAGE}/${BACK_ROW}`]: ({ scene }) => popMenuPage(scene),
  [`${TASKS_PAGE}/${BACK_ROW}`]: ({ scene }) => popMenuPage(scene),
  [`${OPTIONS_PAGE}/${BACK_ROW}`]: ({ scene }) => popMenuPage(scene),
  [`${OPTIONS_PAGE}/${LANGUAGE_ROW}`]: (context) => pushMenuPage(context.scene, languagesOf(context)),
  [`${LANGUAGE_PAGE}/${BACK_ROW}`]: ({ scene }) => popMenuPage(scene),
  [LANGUAGE_PAGE]: ({ scene }, row) => playerOptions(scene.engine).set(languageOfRow(row) ?? {}),
  [`${QUIT_PAGE}/${QUIT_ROW}`]: ({ scene, events }) => leaveRun(scene, events),
  [`${QUIT_PAGE}/${KEEP_PLAYING_ROW}`]: goOn,
  [`${holdPageId('pause')}/${MENU_ROW}`]: askForMenu,
  [`${holdPageId('question')}/${MENU_ROW}`]: askForMenu,
  [`${holdPageId('moment')}/${MENU_ROW}`]: askForMenu,
  [`${TITLE_PAGE}/${OPTIONS_ROW}`]: (context) => pushMenuPage(context.scene, optionsPage(optionsOf(context))),
  // Nobody plays yet, so there is nothing to ask about.
  [`${TITLE_PAGE}/${QUIT_ROW}`]: ({ events }) => events.emit(EngineEvent.QUIT_REQUESTED, {}),
}

function askForMenu({ events }: MenuContext): void {
  events.emit(EngineEvent.MENU_REQUESTED, {})
}

/** How long a new page hears no pointer: the second tap of a quick two was meant for the page before. */
export const PAGE_SETTLE_MS = 350
/** The same, and for keys as well, on a page nobody asked for: long enough to see it and stop hammering. */
export const UNASKED_SETTLE_MS = 800

/** What a press to the left (-1) or right (1) does on a row with a `value`, by page. */
const STEPS: Readonly<Record<string, (context: MenuContext, row: string, by: -1 | 1) => void>> = {
  [OPTIONS_PAGE]: ({ scene }, row, by) => {
    const options = playerOptions(scene.engine)
    options.set(steppedOption(options, row, by) ?? {})
  },
  // The row changes once the host has said what came of it.
  [PAUSE_PAGE]: ({ scene, events }, row) => {
    if (row === FULL_SCREEN_ROW) events.emit(EngineEvent.FULL_SCREEN_REQUESTED, { on: !fullScreenOf(scene.engine) })
  },
}

/** The pages that show the player's options, and so are built again with every change of them. */
const OPTION_PAGES: Readonly<Record<string, (context: MenuContext) => MenuPage>> = {
  [OPTIONS_PAGE]: (context) => optionsPage(optionsOf(context)),
  [LANGUAGE_PAGE]: languagesOf,
}

/** The pages of a menu over a run that say how it stands, and so are built again when it stands otherwise. */
const LIVE_PAGES: Readonly<Record<string, (context: MenuContext) => MenuPage>> = {
  [BAG_PAGE]: bagOf,
  [TEAM_PAGE]: (context) => teamPage(heroesOf(context), friendNamesOf(context)),
  [TASKS_PAGE]: tasksOf,
}

interface OpenMenu {
  readonly state: MenuStateComponent
  readonly input: MenuInputComponent
  /** The stack the player's press belongs to. */
  revision: number
  /** The page on top, by id. One built again in its place is not a new page. */
  page: string
  drawn: DrawnMenu | null
  /** What {@link LIVE_PAGES} were built from last. */
  builtFrom: string
  /** What the pause page says of the screen. */
  fullScreen: boolean | undefined
}

const NOTHING: readonly UiRect[] = []

const menus = new WeakMap<Scene, OpenMenu>()

/**
 * Draws the top page of the open menu and turns the player's hands into a
 * picked row, for every menu a game has. With no menu open it does nothing.
 *
 * Up and down move the cursor around the ends, past the words that are there
 * to be read, and move the rows where words are out of sight (`menuStep`).
 * Confirm picks the row of the cursor, cancel
 * does what the page says, left and right change the value of a row that has
 * one, and a row is picked by a press and release on it, by a finger that did not stray meanwhile.
 * A page that has just appeared hears no finger or mouse button for
 * {@link PAGE_SETTLE_MS}; keys and controller go on, except on a page that came
 * by itself, which hears nothing for {@link UNASKED_SETTLE_MS}. A page to be read
 * ({@link MenuPage.onward}) is turned by a confirm or a tap anywhere. On a page longer than the
 * screen a finger, the wheel or the cursor moves the
 * rows. It hears the pointers itself: a tap of `PointerGestureSystem` would
 * reach the game, and there is none during a pause.
 *
 * It shows the page of a pause as long as the player pauses, whoever asked for that. In a run
 * another device leads, the same page opens over the game, which goes on: what it says of
 * hearts, bag and tasks is what they are now, and the hearts on the picture stay in sight.
 */
export class MenuSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
    private readonly game: MenuGame = {},
    private readonly clock: () => number = () => performance.now(),
  ) {
    super()
  }

  /** Switch the language of the words; `undefined` = the project default. The next update draws them. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    void loadPixelFont()
    const pointers = scene.engine.input.pointers
    this.subscriptions.add(
      SessionState.subscribe(scene, MenuStateComponent, (state) => this.follow(scene, state)),
      SessionState.subscribe(scene, PausedComponent, (paused) => {
        if (paused?.byPlayer) openMenu(scene, this.pausePage(scene))
        else if (!paused && !isMenuOverRun(scene)) closeMenu(scene, PAUSE_PAGE)
      }),
      whenPlayTurns(scene, (isPlayed) => {
        if (!isPlayed) closeMenu(scene)
      }),
      this.events.on(EngineEvent.SAVE_WRITTEN, () => replaceMenuPage(scene, quitOf(this.context(scene)))),
      this.events.on(EngineEvent.MENU_REQUESTED, () => {
        const open = SessionState.get(scene, MenuStateComponent)
        if (open?.isOverRun) closeMenu(scene)
        else if (looksOn(scene) && canOpenOver(open && topMenuPage(open))) openMenuOverRun(scene, this.pausePage(scene))
      }),
      this.events.on(EngineEvent.MENU_LEAVE_REQUESTED, () => {
        const menu = menus.get(scene)
        if (menu) this.cancel(scene, topMenuPage(menu.state))
      }),
      this.events.on(EngineEvent.PLAYER_OPTIONS_CHANGED, () =>
        rebuildMenuPages(scene, ({ id }) => OPTION_PAGES[id]?.(this.context(scene)) ?? null),
      ),
      pointers.on('down', (event) => press(scene, event, this.clock())),
      pointers.on('move', (event) => drag(scene, event)),
      pointers.on('up', (event) => this.lift(scene, event)),
      pointers.on('cancel', ({ pointerId }) => {
        const input = menus.get(scene)?.input
        if (input?.press?.pointerId === pointerId) input.press = null
      }),
      pointers.on('wheel', ({ deltaY }) => {
        const menu = menus.get(scene)
        if (menu?.drawn) scroll(scene, menu, menu.drawn.first + Math.sign(deltaY))
      }),
    )
  }

  public dispose(): void {
    if (this.scene) closeMenu(this.scene)
    this.subscriptions.closeAll()
    this.scene = null
  }

  public onUpdate(): void {
    const scene = this.scene
    const menu = scene && menus.get(scene)
    if (!scene || !menu) return
    if (menu.state.isOverRun) this.keepLive(scene, menu)
    this.followScreen(scene, menu)
    this.refit(scene, menu)

    const source = SessionState.get(scene, MenuIntentComponent)
    const { move, confirm, cancel } = menuPresses(menu.input, {
      menuY: source?.menuY ?? 0,
      confirmHeld: source?.confirmHeld ?? false,
      cancelHeld: source?.cancelHeld ?? false,
    })
    const page = topMenuPage(menu.state)
    if (this.clock() < menu.input.hearsKeysFrom) {
      menu.input.sideWas = Math.sign(source?.menuX ?? 0)
      showRows(menu)
      return
    }
    if (move !== 0) walkRows(scene, menu, move < 0 ? -1 : 1)
    showRows(menu)
    const side = Math.sign(source?.menuX ?? 0)
    const by = side === menu.input.sideWas ? 0 : side
    menu.input.sideWas = side
    if ((by !== 0 || confirm) && move === 0 && !cancel && bringBack(scene, menu)) return
    if (by !== 0 && move === 0) this.step(scene, page.cursor, by < 0 ? -1 : 1)
    else if (confirm) this.confirm(scene, menu, page.cursor)
    else if (cancel) this.cancel(scene, page)
  }

  private context(scene: Scene): MenuContext {
    const { events, languages, game } = this
    const menu = SessionState.get(scene, MenuStateComponent)
    const mine = whoPlaysHere(scene, game.localPlayerId ?? LOCAL_PLAYER_ID)
    const playerId = (menu && topMenuPage(menu).of?.playerId) ?? mine ?? ''
    return { scene, events, game: { ...game, languages }, playerId }
  }

  /** The run goes on behind the menu: say how it stands now. */
  private keepLive(scene: Scene, menu: OpenMenu): void {
    const context = this.context(scene)
    const stats = heroOf(scene, context.playerId)?.get(StatsRuntimeComponent)
    const revision = SessionState.get(scene, GameSaveStateComponent)?.revision
    const from = [
      revision,
      stats?.hp,
      stats?.maxHp,
      stats?.level,
      friendNamesOf(context).length,
      bagRefusal(scene, context.playerId),
    ].join()
    if (from === menu.builtFrom) return
    menu.builtFrom = from
    rebuildMenuPages(scene, ({ id }) => LIVE_PAGES[id]?.(context) ?? null)
  }

  /** The game fills the screen by now, or not any more: also when the browser did that by itself. */
  private followScreen(scene: Scene, menu: OpenMenu): void {
    const fullScreen = fullScreenOf(scene.engine)
    if (fullScreen === menu.fullScreen) return
    menu.fullScreen = fullScreen
    rebuildMenuPages(scene, ({ id }) => (id === PAUSE_PAGE ? this.pausePage(scene) : null))
  }

  private pausePage(scene: Scene): MenuPage {
    const { items = [], saves, localPlayerId } = this.game
    const pages = this.game.pages?.() ?? []
    const heroes = heroesOf(this.context(scene))
    const hasFriend = friendNamesOf(this.context(scene)).length > 0
    const isOverRun = looksOn(scene)
    const isPlaying = !isOverRun || SessionState.get(scene, LooksOnComponent)?.plays !== null
    return pauseMenu({
      bag: isPlaying && pages.includes('bag') && items.length > 0,
      team: isPlaying && pages.includes('team') && (hasFriend || heroes.some(({ stats }) => stats)),
      alone: !hasFriend && heroes.length < 2,
      tasks: isPlaying && pages.includes('tasks'),
      save:
        saves?.store() && !isOverRun
          ? {
              refusal: saveRefusal(scene, { isGuest: saves.isGuest(), localPlayerId }),
              who: whoHoldsUp(scene, localPlayerId),
            }
          : undefined,
      load: !isOverRun && saves !== undefined && saves.store() !== null && !saves.isGuest(),
      players:
        isForSeveral(scene.engine) && !isOverRun ? (seatsOf(scene.engine).length > 1 ? 'several' : 'one') : undefined,
      options: true,
      fullScreen: fullScreenOf(scene.engine),
      quit: canLeaveRun(scene),
      keys: keysAreNamed(scene.engine),
      isOverRun,
    })
  }

  /** The menu opened, closed or got another page. */
  private follow(scene: Scene, state: MenuStateComponent | null): void {
    const last = menus.get(scene)
    if (last && last.state !== state) {
      if (last.drawn) eraseMenu(last.drawn)
      menus.delete(scene)
      SessionState.unset(scene, MenuInputComponent)
      this.events.emit(EngineEvent.MENU_CLOSED, { page: last.state.stack[0].id })
    }
    if (!state) return
    if (last?.state === state) {
      if (last.revision === state.revision) return
      last.revision = state.revision
      last.input.press = null
      const top = topMenuPage(state).id
      if (top !== last.page) {
        last.page = top
        last.input.hearsFrom = this.clock() + PAGE_SETTLE_MS
      }
      this.refit(scene, last)
      return
    }
    const input = new MenuInputComponent()
    const source = SessionState.get(scene, MenuIntentComponent)
    input.menuWas = Math.sign(source?.menuY ?? 0)
    input.sideWas = Math.sign(source?.menuX ?? 0)
    const top = topMenuPage(state)
    const now = this.clock()
    input.hearsFrom = now + (top.comesByItself ? UNASKED_SETTLE_MS : PAGE_SETTLE_MS)
    if (top.comesByItself) input.hearsKeysFrom = now + UNASKED_SETTLE_MS
    const menu: OpenMenu = {
      state,
      input,
      revision: state.revision,
      page: top.id,
      drawn: null,
      builtFrom: '',
      fullScreen: fullScreenOf(scene.engine),
    }
    menus.set(scene, menu)
    SessionState.set(scene, input)
    this.refit(scene, menu)
    this.events.emit(EngineEvent.MENU_OPENED, { page: state.stack[0].id })
  }

  private lift(scene: Scene, event: PointerEvent): void {
    const menu = menus.get(scene)
    const held = menu?.input.press
    if (!menu?.drawn || held?.pointerId !== event.pointerId) return
    // Excalibur hands out every "up" of a frame before every "move": a quick swipe would be a press on the row.
    drag(scene, event)
    menu.input.press = null
    if (held.strayed) return
    const page = topMenuPage(menu.state)
    if (page.onward !== undefined && (held.row === null || !canPickRow(page.rows[held.row]))) {
      this.turn(scene, menu, page.onward)
      return
    }
    if (held.row === null || menuRowAt(menu.drawn, event) !== held.row) return
    const { value, kind } = page.rows[held.row]
    // Words to be read do not light up like a button under a finger.
    if (kind !== 'text') moveCursor(scene, menu, held.row)
    if (value) this.step(scene, held.row, menuStepAt(menu.drawn, value, menuPoint(menu.drawn, event).x))
    else this.pick(scene, held.row)
  }

  private confirm(scene: Scene, menu: OpenMenu, index: number): void {
    const { rows, onward } = topMenuPage(menu.state)
    if (onward !== undefined && !canPickRow(rows[index])) this.turn(scene, menu, onward)
    else this.pick(scene, index)
  }

  /** On through a page that is there to be read: to its next rows, and after the last one to where it leads. */
  private turn(scene: Scene, menu: OpenMenu, onward: string): void {
    const { drawn, state } = menu
    const index = topMenuPage(state).rows.findIndex(({ id }) => id === onward)
    if (!drawn || drawn.first >= drawn.layout.lastFirst) {
      this.pick(scene, index)
      return
    }
    scroll(scene, menu, drawn.first + menuRowsShown(drawn.layout, drawn.first))
    if (drawn.first >= drawn.layout.lastFirst) moveCursor(scene, menu, index)
  }

  /** Change the value of a row by one, to the left or right. */
  private step(scene: Scene, index: number, by: -1 | 1): void {
    const menu = menus.get(scene)
    const page = menu && topMenuPage(menu.state)
    const row = page?.rows[index]
    if (page && row?.value && canPickRow(row)) STEPS[page.id]?.(this.context(scene), row.id, by)
  }

  /** A row that is disabled has said why, under its label, and one to be read has said everything. */
  private pick(scene: Scene, index: number): void {
    const menu = menus.get(scene)
    const page = menu && topMenuPage(menu.state)
    const row = page?.rows[index]
    if (!page || !row || !canPickRow(row)) return
    if (row.value) {
      // A word goes on to the next one; for a level a confirm says neither more nor less.
      if ('text' in row.value) this.step(scene, index, 1)
      return
    }
    this.events.emit(EngineEvent.MENU_ROW_PICKED, { page: page.id, row: row.id })
    const effect = EFFECTS[`${page.id}/${row.id}`] ?? EFFECTS[page.id]
    effect?.(this.context(scene), row.id)
  }

  private cancel(scene: Scene, page: MenuPage): void {
    if (page.cancel === undefined) popMenuPage(scene)
    else
      this.pick(
        scene,
        page.rows.findIndex((row) => row.id === page.cancel),
      )
  }

  /** Draw the page, or draw it again when anything its picture depends on is another one. */
  private refit(scene: Scene, menu: OpenMenu): void {
    if (!pixelFontReady()) return
    const surface = sceneSurface(scene)
    if (!surface) return
    const { default: fallback } = effectiveLanguages(this.languages)
    const wanted: MenuDrawnFor = {
      page: topMenuPage(menu.state),
      surface,
      inset: getUiInset(scene.engine),
      covered: getCoveredAreas(scene.engine),
      // The hearts stay in sight: they may be lost meanwhile.
      keptFree: menu.state.isOverRun ? occupiedUi(scene) : NOTHING,
      skin: sceneSkin(scene),
      locale: this.locale ?? fallback,
      fallback,
      sprite: this.game.sprite,
    }
    const last = menu.drawn
    if (last && sameMenuDrawing(last.drawnFor, wanted)) return
    if (last) eraseMenu(last)
    menu.drawn = drawMenu(scene, wanted)
    const first = last?.drawnFor.page.id === wanted.page.id ? last.first : 0
    if (wanted.page.onward !== undefined) settleOnward(menu.drawn, first)
    else settleOnStop(wanted.page)
    menu.drawn.first = menuFirstFor(menu.drawn.layout, first, wanted.page.cursor)
    showRows(menu)
  }
}

function recordOf(scene: Scene): Pick<GameSaveRecord, 'players'> {
  return SessionState.get(scene, GameSaveStateComponent)?.record ?? { players: {} }
}

function bagOf({ scene, game, playerId }: MenuContext): MenuPage {
  const number = numberOf(scene, playerId)
  const of = number === undefined ? undefined : { playerId, number }
  const record = recordOf(scene)
  // On the picture is the purse of one, and a window over the run may lie on it.
  const hasPurse = game.pages?.()?.includes('purse') && (of || looksOn(scene))
  const gold = hasPurse ? (record.players[playerId]?.gold ?? 0) : undefined
  return bagPage(bagRows(game, record, playerId), bagRefusal(scene, playerId), of, gold)
}

/** Which of several players that is; `undefined` where there is one. */
function numberOf(scene: Scene, playerId: string): number | undefined {
  // The seats of this device say nothing of a run another one leads.
  if (looksOn(scene)) return heroOf(scene, playerId)?.get(PlayerNumberComponent)?.number
  const seats = seatsOf(scene.engine)
  return isShared(seats) ? playerNumbers(seats).get(playerId) : undefined
}

/** The bag of whoever opened the menu. Where that can be several, it asks. */
function openBag(context: MenuContext): void {
  const { scene } = context
  const players = looksOn(scene) ? [] : playersAtMenu(scene)
  if (players.length > 1) pushMenuPage(scene, whoseBagPage(players))
  else pushMenuPage(scene, bagOf({ ...context, playerId: players[0]?.playerId ?? context.playerId }))
}

function tasksOf({ scene, game: { tasks = [] }, playerId }: MenuContext): MenuPage {
  return tasksPage(shownTasks(tasks, taskStatuses(tasks, SessionState.get(scene, GameSaveStateComponent))))
}

function quitOf({ scene, game: { saves }, playerId }: MenuContext): MenuPage {
  if (looksOn(scene)) return stopMenu(whoPlaysHere(scene, playerId) !== null)
  if (!saves?.store() || saves.isGuest()) return quitMenu()
  const last = SessionState.get(scene, SaveSessionComponent)?.saves.lastSavedAt
  return quitMenu({
    refusal: runRefusal(scene, playerId),
    who: whoHoldsUp(scene, playerId),
    sinceSaveMs: last === undefined ? null : Date.now() - last,
  })
}

/**
 * What an item does is to be seen and heard, so the game goes on first and
 * plays it. Gear changes at once and takes no time: the player stays in the
 * bag, which has the new words, and can put on the next thing.
 */
function pickFromBag(context: MenuContext, row: string): void {
  const { scene, events, game, playerId } = context
  const plays = bagRows(game, recordOf(scene), playerId).some(({ id, kind }) => id === row && kind === 'use')
  if (plays) goOn(context)
  events.emit(EngineEvent.BAG_ROW_PICKED, { row, playerId })
  // Where another device leads, the new words come with what it answers.
  if (!plays) replaceMenuPage(scene, bagOf(context))
}

function optionsOf({ scene, game }: MenuContext): OptionsInput {
  return sceneOptions(scene, game)
}

function languagesOf({ scene, game: { languages } }: MenuContext): MenuPage {
  return languagePage(playerOptions(scene.engine), languages)
}

/** The heroes this device plays. */
function heroesOf({ scene, game, playerId }: MenuContext): TeamHero[] {
  const worn = wornNames(game, recordOf(scene), playerId)
  return scene.world.entities
    .filter((entity) => isHeroOf(entity, playerId))
    .map((hero) => ({ name: game.heroName?.(), stats: hero.get(StatsRuntimeComponent), worn }))
}

/** The names of everybody who comes along, in the order they walk. */
function friendNamesOf({ scene }: MenuContext): LocalizedText[] {
  return friendLine(scene.world.entities).map((friend) => friend.get(CompanionComponent)?.name ?? '')
}

function press(scene: Scene, event: PointerEvent, now: number): void {
  const menu = menus.get(scene)
  if (!menu?.drawn || menu.input.press || now < menu.input.hearsFrom) return
  const { layout, first } = menu.drawn
  const row = menuRowAt(menu.drawn, event)
  const { x, y } = menuPoint(menu.drawn, event)
  const { screenPos } = event
  // Beside a row only what can be moved is worth a finger.
  const isIdle = layout.lastFirst === 0 || !onRect(layout.window, x, y)
  if (row === null && isIdle && topMenuPage(menu.state).onward === undefined) return
  menu.input.press = {
    pointerId: event.pointerId,
    row,
    on: row !== null,
    from: { x: screenPos.x, y: screenPos.y },
    fromFirst: first,
    strayed: false,
  }
}

function drag(scene: Scene, event: PointerEvent): void {
  const menu = menus.get(scene)
  const held = menu?.input.press
  if (!menu?.drawn || held?.pointerId !== event.pointerId) return
  const { first, layout } = menu.drawn
  const movedBy = (event.screenPos.y - held.from.y) * menu.drawn.drawnFor.surface.ratio
  scroll(scene, menu, menuFirstDragged(layout, held.fromFirst, movedBy))
  held.strayed ||= menu.drawn.first !== first || fingerStrays(event, held.from)
  held.on = !held.strayed && held.row !== null && menuRowAt(menu.drawn, event) === held.row
}

/** Move the rows; the cursor goes along to a button on screen, if there is one. */
function scroll(scene: Scene, menu: OpenMenu, to: number): void {
  if (!menu.drawn) return
  scrollMenu(menu.drawn, to)
  const page = topMenuPage(menu.state)
  const seen = page.rows.flatMap((row, i) => (isMenuStop(row) && isInSight(menu.drawn, i) ? [i] : []))
  const near = seen.sort((a, b) => Math.abs(a - page.cursor) - Math.abs(b - page.cursor))[0]
  putCursor(scene, menu, near ?? page.cursor)
}

/** One press up or down. */
function walkRows(scene: Scene, menu: OpenMenu, by: -1 | 1): void {
  const { drawn, state } = menu
  if (!drawn) return
  const { rows, cursor } = topMenuPage(state)
  const next = menuStep(drawn.layout, { cursor, first: drawn.first }, by, (row) => isMenuStop(rows[row]))
  scrollMenu(drawn, next.first)
  putCursor(scene, menu, next.cursor)
}

/** Show the row of the cursor again where words have pushed it out of sight, so nothing is picked unseen. */
function bringBack(scene: Scene, menu: OpenMenu): boolean {
  const { cursor, onward } = topMenuPage(menu.state)
  if (onward !== undefined || isInSight(menu.drawn, cursor)) return false
  moveCursor(scene, menu, cursor)
  return true
}

function isInSight(drawn: DrawnMenu | null, row: number): boolean {
  return !drawn || (row >= drawn.first && row < drawn.first + menuRowsShown(drawn.layout, drawn.first))
}

function moveCursor(scene: Scene, menu: OpenMenu, index: number): void {
  const { drawn } = menu
  if (drawn) drawn.first = menuFirstFor(drawn.layout, drawn.first, index)
  putCursor(scene, menu, index)
}

/** The cursor on `index`, with the rows where they are. */
function putCursor(scene: Scene, { state, drawn }: OpenMenu, index: number): void {
  const page = topMenuPage(state)
  const before = page.cursor
  page.cursor = index
  if (drawn && page.onward !== undefined && !(isMenuStop(page.rows[index]) && isInSight(drawn, index))) {
    settleOnward(drawn, drawn.first)
  }
  if (page.cursor !== before) SessionState.notifyMutation(scene, state)
}

/** A page may be opened, or built again, with the cursor on words: it goes on to the next button. */
function settleOnStop(page: MenuPage): void {
  if (isMenuStop(page.rows[page.cursor])) return
  const after = page.rows.findIndex((row, i) => i > page.cursor && isMenuStop(row))
  const next = after >= 0 ? after : page.rows.findLastIndex(isMenuStop)
  if (next >= 0) page.cursor = next
}

/** A page to be read begins at its first row, and with the cursor on the way on only where all of it is in sight. */
function settleOnward({ drawnFor: { page }, layout }: DrawnMenu, first: number): void {
  if (page.onward === undefined) return
  const at = Math.min(first, layout.lastFirst)
  page.cursor = at < layout.lastFirst ? at : page.rows.findIndex(({ id }) => id === page.onward)
}

function showRows({ input: { press }, drawn }: OpenMenu): void {
  if (drawn) showMenuRows(drawn, press?.on ? press.row : null)
}
