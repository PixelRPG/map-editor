import {
  type Entity,
  type EventEmitter,
  type Query,
  type Scene,
  System,
  SystemPriority,
  SystemType,
  type World,
} from 'excalibur'
import { SitsOutComponent } from '../components/sits-out.component.ts'
import { heroOf, sitsOut } from '../services/heroes.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { actionTargets, followsHero, isBusy } from '../services/action-target.ts'
import { actionWord } from '../services/action-word.ts'
import { KEYS_BY_PART } from '../services/key-words.ts'
import { keyboardInUse } from '../services/keyboard-seen.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { touchInUse } from '../services/scene-touch.ts'
import { namedPart } from '../services/seats.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { adjacentTile, triggerAt } from '../services/trigger-at.ts'
import { whoseEyes } from '../services/whose-eyes.ts'
import {
  effectiveLanguages,
  type LocalizedText,
  type ProjectLanguages,
  resolveText,
} from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The HUD slot this system writes the action in reach to. */
export const ACTION_PROMPT_SLOT = 'prompt'

/**
 * Names what the action button would do now, in the `prompt` HUD slot: the
 * word of the thing `TriggerSystem` would fire (`actionTargets`). Nothing in
 * reach, a run that holds the controls or a hero walked by a route leaves the
 * slot empty, and so does somebody who follows, unless the hero faces them:
 * they are always beside the hero.
 *
 * Somebody at a keyboard who has no button on the screen reads the key with it.
 *
 * It looks when something it depends on has happened, not every frame: the
 * hero stepped or turned, a thing came, went, moved, was used or changed its
 * list, the controls were taken or given back, a run began, the language
 * changed. Several of these in one frame are one look, at the end of it.
 */
export class ActionPromptSystem extends System {
  /** After whatever moves the hero and the things, and before `HudSystem`, which is registered after it. */
  public static priority = SystemPriority.Lower
  public readonly systemType = SystemType.Update
  public readonly kind = 'shows'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private things: Query<typeof TriggerComponent | typeof TileTransformComponent> | null = null
  private walkedHeroes: Query<typeof PlayerComponent | typeof MoveRouteComponent> | null = null
  private stale = true
  /** The friends who are busy with an enemy. One who begins from where they stand changes no tile. */
  private busy: readonly Entity[] = []

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
    /** The project's maps: a door to any other has nothing to enter. */
    private readonly mapIds?: readonly string[],
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
  }

  /** Switch the language of the word; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
    this.stale = true
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    const { queryManager } = world
    this.things = queryManager.createQuery([TriggerComponent, TileTransformComponent])
    this.walkedHeroes = queryManager.createQuery([PlayerComponent, MoveRouteComponent])
    const resting = queryManager.createQuery([PlayerComponent, SitsOutComponent])
    // A state that swaps a thing's list takes the old one off and puts the new one on.
    const lists = queryManager.createQuery([TriggerComponent, EventActionsComponent])

    const look = () => {
      this.stale = true
    }
    const lookForMine = ({ playerId }: { playerId: string }) => {
      if (playerId === whoseEyes(scene, this.localPlayerId)) this.stale = true
    }
    for (const { entityAdded$, entityRemoved$ } of [this.things, this.walkedHeroes, resting, lists]) {
      entityAdded$.subscribe(look)
      entityRemoved$.subscribe(look)
      this.subscriptions.add(
        () => entityAdded$.unsubscribe(look),
        () => entityRemoved$.unsubscribe(look),
      )
    }
    this.subscriptions.add(
      SessionState.subscribe(scene, RuntimeModeComponent, look),
      SessionState.subscribe(scene, ControlLockComponent, look),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, lookForMine),
      this.events.on(EngineEvent.PLAYER_FACING_CHANGED, lookForMine),
      this.events.on(EngineEvent.NPC_TILE_CHANGED, look),
      this.events.on(EngineEvent.TRIGGER_FIRED, look),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) setHudSlot(this.scene, ACTION_PROMPT_SLOT, null)
    this.scene = null
    this.things = null
    this.walkedHeroes = null
  }

  public onUpdate(_elapsedMs: number): void {
    if (!this.scene) return
    this.lookForBusy()
    if (!this.stale) return
    this.stale = false
    const found = this.wordInReach(this.scene)
    setHudSlot(this.scene, ACTION_PROMPT_SLOT, found?.word ?? null, found?.about)
  }

  private lookForBusy(): void {
    let count = 0
    for (const thing of this.things?.entities ?? [])
      if (isBusy(thing) && this.busy[count++] !== thing) this.stale = true
    if (count !== this.busy.length) this.stale = true
    if (this.stale) this.busy = this.things?.entities.filter(isBusy) ?? []
  }

  private wordInReach(scene: Scene): { word: string; about: readonly Entity[] } | null {
    if (!isRuntimeModeActive(scene) || SessionState.get(scene, ControlLockComponent)) return null
    const hero = heroOf(scene, whoseEyes(scene, this.localPlayerId))
    if (hero && (hero.has(MoveRouteComponent) || sitsOut(hero))) return null
    const at = hero?.get(PlayerActorComponent)
    if (!hero || !at || at.lastTileX === null || at.lastTileY === null) return null
    const { facing, lastTileX: tileX, lastTileY: tileY } = at
    const ahead = adjacentTile(tileX, tileY, facing)
    for (const thing of actionTargets(this.things?.entities ?? [], { tileX, tileY, facing })) {
      if (followsHero(thing) && !triggerAt(thing, ahead.tileX, ahead.tileY, 'action-button')) continue
      const word = this.wordOf(thing)
      if (word) return { word, about: [thing, hero] }
    }
    return null
  }

  private wordOf(thing: Entity): string | null {
    const word = actionWord(thing, this.languages, this.locale, this.mapIds)
    const fallback = effectiveLanguages(this.languages).default
    if (!word || !this.scene) return null
    const say = (text: LocalizedText): string => resolveText(text, this.locale ?? fallback, fallback)
    const { engine } = this.scene
    // With a finger in play the button on the screen carries the name of its key.
    return keyboardInUse(engine) && !touchInUse(engine)
      ? `${say(KEYS_BY_PART[namedPart(engine)].action)}: ${say(word)}`
      : say(word)
  }
}
