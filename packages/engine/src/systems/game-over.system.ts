import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { GameOverStateComponent } from '../components/game-over-state.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { GAME_OVER_PAGE, gameOverPage, TO_TITLE_ROW, TRY_AGAIN_ROW } from '../services/game-over-menu.ts'
import { closeMenu } from '../services/menu-state.ts'
import { runHome } from '../services/run-home.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { SaveOfferPage } from '../services/save-offer.ts'
import type { SaveHost } from '../services/save-store.ts'
import { NEW_GAME_ROW } from '../services/title-menu.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** So long the player sees what happened, and a press that was meant for the fight goes nowhere. */
const SHOCK_MS = 700

/**
 * The end of a run: on `GAME_OVER` the world stands still where it is, what is
 * open closes ({@link whenRunIsOver}), and after a moment a page offers the
 * ways on. Who decides that a game is over is another matter: a fight, today.
 */
export class GameOverSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private page: SaveOfferPage | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    /** Absent = this game cannot be saved. */
    private readonly host?: SaveHost,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.page = new SaveOfferPage(scene, this.events, this.host, {
      id: GAME_OVER_PAGE,
      build: (offer) => gameOverPage(offer, runHome(scene.engine)),
      begin: {
        [TO_TITLE_ROW]: () => this.events.emit(EngineEvent.TITLE_REQUESTED, {}),
        [NEW_GAME_ROW]: () => this.events.emit(EngineEvent.NEW_GAME_REQUESTED, {}),
        [TRY_AGAIN_ROW]: () => this.events.emit(EngineEvent.NEW_GAME_REQUESTED, { here: true }),
      },
    })
    this.subscriptions.add(
      this.events.on(EngineEvent.GAME_OVER, () => {
        if (!isRuntimeModeActive(scene)) return
        if (!SessionState.get(scene, GameOverStateComponent)) SessionState.set(scene, new GameOverStateComponent())
      }),
      SessionState.subscribe(scene, GameOverStateComponent, (over) => {
        if (over) this.begin(scene, over)
        else this.page?.close()
      }),
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        if (!mode) SessionState.unset(scene, GameOverStateComponent)
      }),
      ...this.page.listen(),
    )
  }

  public dispose(): void {
    this.page?.close()
    this.subscriptions.closeAll()
    this.scene = null
  }

  public onUpdate(): void {}

  private begin(scene: Scene, over: GameOverStateComponent): void {
    // Whoever paused in the same frame must not be able to go on without a hero.
    closeMenu(scene)
    SessionState.set(scene, new PausedComponent(false))
    setTimeout(() => {
      if (this.scene === scene && SessionState.get(scene, GameOverStateComponent) === over) this.page?.open(over.offer)
    }, SHOCK_MS)
  }
}
