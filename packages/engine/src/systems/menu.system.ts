import { type EventEmitter, type PointerEvent, type Scene, System, SystemType, type World } from 'excalibur'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { MenuInputComponent } from '../components/menu-input.component.ts'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { getCoveredAreas } from '../services/covered-areas.ts'
import { canQuit } from '../services/host-quit.ts'
import {
  CONTINUE_ROW,
  KEEP_PLAYING_ROW,
  PAUSE_PAGE,
  pauseMenu,
  QUIT_PAGE,
  QUIT_ROW,
  quitMenu,
} from '../services/menu-build.ts'
import { menuFirstDragged, menuFirstFor, menuRowsShown } from '../services/menu-layout.ts'
import { menuPresses, wrapRow } from '../services/menu-press.ts'
import { closeMenu, openMenu, popMenuPage, pushMenuPage, topMenuPage } from '../services/menu-state.ts'
import {
  type MenuDrawnFor,
  type DrawnMenu,
  drawMenu,
  eraseMenu,
  menuPoint,
  menuRowAt,
  sameMenuDrawing,
  scrollMenu,
  showMenuRows,
} from '../services/menu-view.ts'
import { loadPixelFont, pixelFontReady } from '../services/pixel-font.ts'
import { resumeRun } from '../services/run-pause.ts'
import { sceneSkin } from '../services/scene-skin.ts'
import { sceneSurface } from '../services/scene-ui.ts'
import { onRect } from '../services/touch-layout.ts'
import { getUiInset } from '../services/ui-inset.ts'
import { effectiveLanguages, type ProjectLanguages } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap, type MenuPage } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** What a row does, by page and row. Whoever can do more hears `MENU_ROW_PICKED`. */
const EFFECTS: Readonly<Record<string, (scene: Scene, events: EventEmitter<EngineEventMap>) => void>> = {
  [`${PAUSE_PAGE}/${CONTINUE_ROW}`]: (scene) => resumeRun(scene),
  [`${PAUSE_PAGE}/${QUIT_ROW}`]: (scene) => pushMenuPage(scene, quitMenu()),
  [`${QUIT_PAGE}/${QUIT_ROW}`]: (_scene, events) => events.emit(EngineEvent.QUIT_REQUESTED, {}),
  [`${QUIT_PAGE}/${KEEP_PLAYING_ROW}`]: (scene) => resumeRun(scene),
}

interface OpenMenu {
  readonly state: MenuStateComponent
  readonly input: MenuInputComponent
  /** The stack the player's press belongs to. */
  revision: number
  drawn: DrawnMenu | null
}

const menus = new WeakMap<Scene, OpenMenu>()

/**
 * Draws the top page of the open menu and turns the player's hands into a
 * picked row, for every menu a game has. With no menu open it does nothing.
 *
 * Up and down move the cursor around the ends, confirm picks its row, cancel
 * does what the page says, and a row is picked by a press and release on it.
 * On a page longer than the screen a finger, the wheel or the cursor moves the
 * rows. It hears the pointers itself: a tap of `PointerGestureSystem` would
 * reach the game, and there is none during a pause.
 *
 * It shows the page of a pause while `PausedComponent` is there, whoever set it.
 */
export class MenuSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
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
        if (paused) openMenu(scene, pauseMenu({ quit: canQuit(scene.engine) }))
        else closeMenu(scene, PAUSE_PAGE)
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        if (!mode) closeMenu(scene)
      }),
      pointers.on('down', (event) => press(scene, event)),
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
    this.refit(scene, menu)

    const source = SessionState.get(scene, InputSourceComponent)
    const { move, confirm, cancel } = menuPresses(menu.input, {
      menuY: source?.menuY ?? 0,
      confirmHeld: source?.confirmHeld ?? false,
      cancelHeld: source?.cancelHeld ?? false,
    })
    const page = topMenuPage(menu.state)
    if (move !== 0) moveCursor(scene, menu, wrapRow(page.cursor, move, page.rows.length))
    showRows(menu)
    if (confirm) this.pick(scene, page.cursor)
    else if (cancel) this.cancel(scene, page)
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
      this.refit(scene, last)
      return
    }
    const input = new MenuInputComponent()
    input.menuWas = Math.sign(SessionState.get(scene, InputSourceComponent)?.menuY ?? 0)
    const menu: OpenMenu = { state, input, revision: state.revision, drawn: null }
    menus.set(scene, menu)
    SessionState.set(scene, input)
    this.refit(scene, menu)
    this.events.emit(EngineEvent.MENU_OPENED, { page: state.stack[0].id })
  }

  private lift(scene: Scene, event: PointerEvent): void {
    const menu = menus.get(scene)
    const held = menu?.input.press
    if (!menu?.drawn || held?.pointerId !== event.pointerId) return
    menu.input.press = null
    if (held.row === null || held.scrolled || menuRowAt(menu.drawn, event) !== held.row) return
    moveCursor(scene, menu, held.row)
    this.pick(scene, held.row)
  }

  /** A row that is disabled has said why, under its label. */
  private pick(scene: Scene, index: number): void {
    const menu = menus.get(scene)
    const page = menu && topMenuPage(menu.state)
    const row = page?.rows[index]
    if (!page || !row || row.disabled !== undefined) return
    this.events.emit(EngineEvent.MENU_ROW_PICKED, { page: page.id, row: row.id })
    EFFECTS[`${page.id}/${row.id}`]?.(scene, this.events)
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
      skin: sceneSkin(scene),
      locale: this.locale ?? fallback,
      fallback,
    }
    const last = menu.drawn
    if (last && sameMenuDrawing(last.drawnFor, wanted)) return
    if (last) eraseMenu(last)
    menu.drawn = drawMenu(scene, wanted)
    const first = last?.drawnFor.page === wanted.page ? last.first : 0
    menu.drawn.first = menuFirstFor(menu.drawn.layout, first, wanted.page.cursor)
    showRows(menu)
  }
}

function press(scene: Scene, event: PointerEvent): void {
  const menu = menus.get(scene)
  if (!menu?.drawn || menu.input.press) return
  const { layout, first } = menu.drawn
  const row = menuRowAt(menu.drawn, event)
  const { x, y } = menuPoint(menu.drawn, event)
  // Beside a row only what can be moved is worth a finger.
  if (row === null && (layout.lastFirst === 0 || !onRect(layout.window, x, y))) return
  menu.input.press = {
    pointerId: event.pointerId,
    row,
    on: row !== null,
    fromY: y,
    fromFirst: first,
    scrolled: false,
  }
}

function drag(scene: Scene, event: PointerEvent): void {
  const menu = menus.get(scene)
  const held = menu?.input.press
  if (!menu?.drawn || held?.pointerId !== event.pointerId) return
  const { first, layout } = menu.drawn
  scroll(scene, menu, menuFirstDragged(layout, held.fromFirst, menuPoint(menu.drawn, event).y - held.fromY))
  held.scrolled ||= menu.drawn.first !== first
  held.on = !held.scrolled && held.row !== null && menuRowAt(menu.drawn, event) === held.row
}

/** Move the rows; the cursor stays on one that is on screen, so confirm never picks an unseen one. */
function scroll(scene: Scene, menu: OpenMenu, to: number): void {
  if (!menu.drawn) return
  scrollMenu(menu.drawn, to)
  const { first, layout } = menu.drawn
  const { cursor } = topMenuPage(menu.state)
  moveCursor(scene, menu, Math.max(first, Math.min(cursor, first + menuRowsShown(layout, first) - 1)))
}

function moveCursor(scene: Scene, { state, drawn }: OpenMenu, index: number): void {
  const page = topMenuPage(state)
  if (drawn) drawn.first = menuFirstFor(drawn.layout, drawn.first, index)
  if (page.cursor === index) return
  page.cursor = index
  SessionState.notifyMutation(scene, state)
}

function showRows({ input: { press }, drawn }: OpenMenu): void {
  if (drawn) showMenuRows(drawn, press?.on ? press.row : null)
}
