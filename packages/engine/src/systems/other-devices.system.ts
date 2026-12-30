import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { BACK_ROW } from '../services/menu-build.ts'
import {
  closeMenu,
  openMenu,
  popMenuPage,
  pushMenuPage,
  rebuildMenuPages,
  topMenuPage,
} from '../services/menu-state.ts'
import { DOOR_PAGE, doorPage, KNOCK_PAGE, knockPage, NOT_NOW_ROW, YES_ROW } from '../services/other-devices-menu.ts'
import { type DoorNow, otherDevicesOf } from '../services/other-devices.ts'
import { COME_IN_PAGE, OTHER_DEVICE_ROW } from '../services/play-along-menu.ts'
import { isRunPaused, resumeRun } from '../services/run-pause.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { Knock } from '../sync/door-questions.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** Nobody has come for so long: then something may be in the way. Finding the app or typing the address takes a while. */
const LONG_MS = 45_000

/**
 * Lets the people here wait for somebody with another device, and asks them
 * about everybody at the door. The host says which way there is
 * (`services/other-devices.ts`); without one no row leads here.
 *
 * Whoever is let in gets their seat from `PlayTogether`, not from here.
 *
 * After `PlayAlongSystem`, whose page has the row, and before `MenuSystem`.
 */
export class OtherDevicesSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  /** How the door stands on the open page. */
  private shown: DoorNow | null = null
  /** Since when the page has been waiting for somebody: a paused run hands out no time, so by the clock. */
  private waitsSince = 0
  private isLong = false
  /** Whom the open question is about. */
  private asked: Knock | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly clock: () => number = () => performance.now(),
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      this.events.on(EngineEvent.MENU_ROW_PICKED, ({ page, row }) => {
        // While a door swaps the maps, both of them hear this.
        if (SessionState.get(scene, MenuStateComponent)) this.pick(scene, page, row)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
  }

  public onUpdate(): void {
    const { scene } = this
    const way = scene && otherDevicesOf(scene.engine)
    if (!scene || !way || !isRuntimeModeActive(scene)) return
    if (way.now !== this.shown) {
      this.shown = way.now
      this.waitAnew()
      this.showDoor(scene)
    }
    if (!this.isLong && this.shown?.at === 'open' && this.clock() - this.waitsSince >= LONG_MS) {
      this.isLong = true
      this.showDoor(scene)
    }
    if (way.knock !== this.asked) this.ask(scene, way.knock)
  }

  private waitAnew(): void {
    this.waitsSince = this.clock()
    this.isLong = false
  }

  private showDoor(scene: Scene): void {
    const page = doorPage(this.shown, this.isLong)
    rebuildMenuPages(scene, ({ id }) => (id === DOOR_PAGE ? page : null))
  }

  /** The question goes above whatever is open. One that is over goes, whoever answered it or nobody. */
  private ask(scene: Scene, knock: Knock | null): void {
    if (this.asked) this.leaveQuestion(scene)
    this.asked = null
    // A run that is over is paused and has no room for a page.
    const menu = SessionState.get(scene, MenuStateComponent)
    if (!knock || (!menu && isRunPaused(scene))) return
    if (!pushMenuPage(scene, knockPage(knock.name))) openMenu(scene, knockPage(knock.name))
    this.asked = knock
  }

  private leaveQuestion(scene: Scene): void {
    const menu = SessionState.get(scene, MenuStateComponent)
    if (menu && topMenuPage(menu).id === KNOCK_PAGE && !popMenuPage(scene)) closeMenu(scene)
  }

  private pick(scene: Scene, page: string, row: string): void {
    if (page === COME_IN_PAGE && row === OTHER_DEVICE_ROW) this.openDoor(scene)
    else if (page === DOOR_PAGE && row === BACK_ROW) popMenuPage(scene)
    else if (page === KNOCK_PAGE && (row === YES_ROW || row === NOT_NOW_ROW)) this.answer(scene, row === YES_ROW)
  }

  private openDoor(scene: Scene): void {
    const way = otherDevicesOf(scene.engine)
    if (!way) return
    if (canTryAgain(way.now)) way.open()
    this.waitAnew()
    this.shown = otherDevicesOf(scene.engine)?.now ?? null
    pushMenuPage(scene, doorPage(this.shown))
  }

  private answer(scene: Scene, mayComeIn: boolean): void {
    const { asked } = this
    this.leaveQuestion(scene)
    this.asked = null
    asked?.answer(mayComeIn)
    // They are on their way in, and that is what the pages below waited for.
    if (mayComeIn && SessionState.get(scene, MenuStateComponent) && !resumeRun(scene)) closeMenu(scene)
  }
}

/** Also when only the way for browsers is missing: this device may be in the Wi-Fi by now. */
function canTryAgain(now: DoorNow | null): boolean {
  return (
    now === null || now.at === 'failed' || (now.at === 'open' && now.browser !== undefined && 'lacks' in now.browser)
  )
}
