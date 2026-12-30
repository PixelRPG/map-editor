import { type Actor, type EventEmitter, type Query, type Scene, System, SystemType, type World } from 'excalibur'
import { sitsOut } from '../services/heroes.ts'
import { type HintedPlayer, hintedPlayers, learnedIn, toldTo, whomToTell } from '../services/hinted-players.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorFoot, type FootPoint } from '../services/actor-tile.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { MENU_WORDS } from '../services/menu-words.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { whoPlaysHere } from '../services/whose-eyes.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { weaponAtHand } from '../utils/combat.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** The HUD slot that says which key or button hits. */
export const ATTACK_HINT_SLOT = 'attack-hint'

/** `finger`: never said, it has the button. */
const WORDS = {
  mouse: MENU_WORDS.attackByMouse,
  pad: MENU_WORDS.attackByPad,
  finger: MENU_WORDS.attackKey,
}

const BY_KEY = { whole: MENU_WORDS.attackKey, left: MENU_WORDS.attackKeyLeft, right: MENU_WORDS.attackKeyRight }

/** How close an enemy has to come, in tiles: as far as one notices the hero by itself. */
const NEAR_TILES = 4
/** How far it has to go again. Further, so the line does not blink at the edge. */
const GONE_TILES = 6

/**
 * Says what hits, for what is in the hand, while an enemy is near, until the hero has swung once.
 * After that it is quiet for the whole run, also behind a door
 * (`LearnedComponent.swung`).
 *
 * Where several play here each is told by their number and with their own device,
 * one after the other. Somebody who plays with fingers alone has the button on the
 * screen instead, and a hero with nothing to swing has nothing to be told.
 */
export class AttackHintSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private hostiles: Query<typeof HostileComponent> | null = null
  /** Who is being told. */
  private told: string | null = null
  /** Scratch, so measuring allocates nothing. */
  private readonly heroFeet: FootPoint = { x: 0, y: 0 }
  private readonly feet: FootPoint = { x: 0, y: 0 }

  constructor(
    private readonly mapResource: MapResource,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly languages?: ProjectLanguages,
    private locale?: string,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
  ) {
    super()
  }

  /** Switch the language of the line; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.hostiles = world.queryManager.createQuery([HostileComponent])
    this.subscriptions.add(
      this.events.on(EngineEvent.ATTACK_SWUNG, ({ playerId }) => {
        learnedIn(scene).swung.add(playerId)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (this.scene) setHudSlot(this.scene, ATTACK_HINT_SLOT, null)
    this.scene = null
    this.hostiles = null
  }

  public onUpdate(_elapsedMs: number): void {
    if (!this.scene) return
    const player = this.whomToTell(this.scene)
    this.told = player?.playerId ?? null
    setHudSlot(this.scene, ATTACK_HINT_SLOT, player && toldTo(player, this.line(player)))
  }

  private whomToTell(scene: Scene): HintedPlayer | null {
    // Somebody talks, or a scene plays: nobody can swing now.
    if (!isRuntimeModeActive(scene) || SessionState.get(scene, ControlLockComponent)) return null
    const { swung } = learnedIn(scene)
    const wanting = hintedPlayers(scene, whoPlaysHere(scene, this.localPlayerId)).filter(
      ({ playerId, hero, hand }) =>
        !swung.has(playerId) &&
        hand !== 'finger' &&
        !sitsOut(hero) &&
        weaponAtHand(hero) !== null &&
        this.isEnemyNear(hero, playerId === this.told),
    )
    return whomToTell(wanting, this.told)
  }

  private isEnemyNear(hero: Actor, isTold: boolean): boolean {
    const tileWidth = this.mapResource.mapData?.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const reach = (isTold ? GONE_TILES : NEAR_TILES) * tileWidth
    const from = actorFoot(hero, this.heroFeet)
    return (this.hostiles?.entities ?? []).some((entity) => {
      if (entity.has(CompanionComponent)) return false
      const at = actorFoot(entity as Actor, this.feet)
      return Math.hypot(at.x - from.x, at.y - from.y) <= reach
    })
  }

  private line({ hand, part }: HintedPlayer): string {
    const fallback = effectiveLanguages(this.languages).default
    return resolveText(hand === 'keys' ? BY_KEY[part] : WORDS[hand], this.locale ?? fallback, fallback)
  }
}
