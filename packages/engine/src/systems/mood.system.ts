import { Actor, Color, type EventEmitter, type Scene, System, SystemType, vec, type World } from 'excalibur'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { zFor } from '../components/tilemap-plane.component.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { looksOn } from '../services/looks-on.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { MoodGraphic } from '../services/mood-graphic.ts'
import {
  MOOD_CHANGE_MS,
  MOOD_COLOURS,
  type MoodColour,
  mixMoods,
  moodAt,
  NO_MOOD,
  withHeldMood,
} from '../services/mood-plan.ts'
import { whoseEyes } from '../services/whose-eyes.ts'
import type { MapData } from '../types/data/MapData.ts'
import type { MapMood } from '../types/data/MapMood.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Over everything that stands in the world, and under everything one reads or
 * taps: the name tags of others (950), the border of a fixed picture (990), the
 * touch buttons, the HUD, the text box and the menus (995 and up).
 */
const MOOD_Z = zFor('overlay') + 90

export interface MoodSystemOptions {
  /** The map of this scene as it is now: what somebody edits during a run is seen from the hero's next step on. */
  map: () => MapData | undefined
  /** True when animations are unwanted: a change is then done at once. */
  reducedMotion?: () => boolean
  /** Whose hero the screen follows; absent = the only one there is. */
  localPlayerId?: string
}

/**
 * The mood of the place the hero stands in, as one see-through colour over the
 * map. It lies in the world and is as large as the map, so the zoom and the
 * window size take care of themselves, and what is around the map stays as it
 * is, black or its background colour: a mood belongs to the place. An arrival (`PLAYER_ARRIVED`: a run that begins, a door, a loaded
 * save) is in it at once. A step into another mood changes it over
 * {@link MOOD_CHANGE_MS}, always from the colour that is on the screen, so a
 * hero who turns around on a border turns the colour around with them.
 *
 * A `change-mood` action gives the map another mood ({@link withHeldMood}): it is
 * written into the save record here and seen at once, over the same time.
 *
 * There is nothing to draw where there is no mood, and a frame between two
 * changes only compares a number. A pause does not step this system, so it
 * holds a change where it is. The editor stays in full light.
 */
export class MoodSystem extends System {
  public readonly systemType = SystemType.Update
  /** Shows the mood; a new one is written down only where the run is led. */
  public readonly kind = 'shows'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  private view: { readonly actor: Actor; readonly graphic: MoodGraphic } | null = null
  private from: MoodColour = NO_MOOD
  private shown: MoodColour = NO_MOOD
  private wanted: MoodColour = NO_MOOD
  /** Where the hero of this scene stands; `null` before it arrived. */
  private tile: TileCoord | null = null
  /** How much of the change is still to come; 0 = none. */
  private leftMs = 0

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly options: MoodSystemOptions,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.subscriptions.add(
      this.events.on(EngineEvent.PLAYER_ARRIVED, (tile) => this.follow(tile, true)),
      this.events.on(EngineEvent.PLAYER_TILE_CHANGED, (tile) => this.follow(tile, false)),
      this.events.on(EngineEvent.MOOD_CHANGE_REQUESTED, ({ mood }) => this.holdMood(mood)),
      SessionState.subscribe(scene, RuntimeModeComponent, (running) => {
        if (running) return
        this.tile = null
        this.change(NO_MOOD, true)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.change(NO_MOOD, true)
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    if (this.leftMs <= 0) return
    this.leftMs = this.options.reducedMotion?.() ? 0 : Math.max(0, this.leftMs - elapsedMs)
    this.show(mixMoods(this.from, this.wanted, 1 - this.leftMs / MOOD_CHANGE_MS))
  }

  private follow({ playerId, ...tile }: TileCoord & { playerId: string }, atOnce: boolean): void {
    const mine = this.options.localPlayerId ?? LOCAL_PLAYER_ID
    if (this.scene && playerId === whoseEyes(this.scene, mine)) this.changeTo(tile, atOnce)
  }

  private changeTo(tile: TileCoord, atOnce: boolean): void {
    this.tile = tile
    this.change(this.colourAt(tile), atOnce)
  }

  /** From now on this map has another mood, until the next such step. */
  private holdMood(mood: MapMood | 'map'): void {
    const map = this.options.map()
    const store = this.scene && SessionState.get(this.scene, GameSaveStateComponent)
    if (!map || !this.scene || !store || !isRuntimeModeActive(this.scene)) return
    if (!looksOn(this.scene)) {
      store.commit(({ world }) => {
        const { [map.id]: _, ...others } = world.mapMood ?? {}
        world.mapMood = mood === 'map' ? others : { ...others, [map.id]: mood }
      })
      SessionState.notifyMutation(this.scene, store)
    }
    if (this.tile) this.changeTo(this.tile, false)
  }

  private colourAt(tile: TileCoord): MoodColour {
    const map = this.options.map()
    const held = map && this.scene && SessionState.get(this.scene, GameSaveStateComponent)?.world.mapMood?.[map.id]
    const mood = map && moodAt(withHeldMood(map, held), tile)
    return mood ? MOOD_COLOURS[mood] : NO_MOOD
  }

  private change(wanted: MoodColour, atOnce: boolean): void {
    if (wanted === this.wanted && !atOnce) return
    this.wanted = wanted
    if (atOnce || this.options.reducedMotion?.()) {
      this.leftMs = 0
      this.show(wanted)
    } else {
      this.from = this.shown
      this.leftMs = MOOD_CHANGE_MS
    }
  }

  private show(colour: MoodColour): void {
    this.shown = colour
    if (colour.a <= 0) {
      this.view?.actor.kill()
      this.view = null
      return
    }
    const map = this.options.map()
    this.view ??= this.scene && map ? createView(this.scene, map) : null
    if (!this.view) return
    this.view.graphic.tint = new Color(colour.r, colour.g, colour.b)
    this.view.graphic.opacity = colour.a
  }
}

function createView(scene: Scene, { pos, columns, rows, tileWidth, tileHeight }: MapData) {
  const at = vec(pos?.x ?? 0, pos?.y ?? 0)
  const actor = new Actor({ name: 'mood', pos: at, z: MOOD_Z, anchor: vec(0, 0) })
  const graphic = new MoodGraphic({ width: columns * tileWidth, height: rows * tileHeight })
  actor.graphics.use(graphic)
  scene.add(actor)
  return { actor, graphic }
}
