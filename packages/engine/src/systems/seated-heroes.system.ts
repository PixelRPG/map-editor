import { type Actor, type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { PlayerSessionComponent } from '../components/player-session.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { buildHero } from '../services/build-hero.ts'
import { arriveAt, letGoOfTiles, rememberStanding, whose } from '../services/hero-arrival.ts'
import { placesBeside } from '../services/hero-places.ts'
import type { HeroStart } from '../services/hero-start.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import type { HeroFigure } from '../services/player-character.ts'
import { captureSnapshot, restoreHero } from '../services/save-snapshot.ts'
import { seatsOf } from '../services/seats.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import type { EngineEventMap } from '../types/index.ts'
import { playerNumbers } from '../utils/players.ts'
import { MAX_SEATS, seatsOnMap } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'

/** What this system needs of the game. */
export interface SeatedHeroesWorld {
  readonly mapResource: MapResource
  readonly events: EventEmitter<EngineEventMap>
  readonly entityLibrary: readonly EntityDefinition[]
  readonly componentRegistry: ComponentSpecRegistry
  readonly localPlayerId: string
  /** The figure of the first player, and of every other the game names none for. */
  readonly figure: HeroFigure
  /** The figures the game names for the second player and those after them. */
  readonly moreFigures?: readonly HeroFigure[]
}

/**
 * Whoever has a seat has a hero (`Engine.setSeats`): brings the hero of
 * each player beside the first onto the map, and takes them off with the seat.
 * The first player's own is `PlayerSystem`'s.
 *
 * Before a run they only wait there, hidden; `PlayerSystem` puts everybody
 * where the run begins. Who comes while it is on stands beside the first hero, with
 * what the save record knows of them: bag, gold and gear were always there, their
 * hearts and the like were written into it when they left.
 *
 * After `PlayerSystem`, which has to bring the first hero before it.
 */
export class SeatedHeroesSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private scene: Scene | null = null

  constructor(private readonly game: SeatedHeroesWorld) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.seatAll(scene)
  }

  public dispose(): void {
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    if (this.scene) this.seatAll(this.scene)
  }

  private seatAll(scene: Scene): void {
    const heroes = heroesIn(scene)
    const seats = seatsOnMap(seatsOf(scene.engine))
    if (seats.length < 2 && heroes.length < 2) return
    const { localPlayerId } = this.game
    for (const hero of [...heroes]) {
      const playerId = whose(hero)
      if (playerId !== localPlayerId && !seats.some((seat) => seat.playerId === playerId)) this.takeOff(scene, hero)
    }
    for (const { playerId } of seats) {
      if (playerId !== localPlayerId && !heroOf(scene, playerId)) this.bring(scene, playerId)
    }
  }

  private bring(scene: Scene, playerId: string): void {
    const first = heroOf(scene, this.game.localPlayerId)
    if (!first) return
    const { mapResource, events, entityLibrary: library, componentRegistry: registry } = this.game
    const at = standingOf(first)
    const hero = buildHero(playerId, at, { mapResource, library, registry, ...this.figureOf(scene, playerId) })
    scene.add(hero)
    // Until `PlayerSystem` has begun the run it is the one who puts them down.
    if (!SessionState.get(scene, PlayerSessionComponent)?.wasInRuntime) return
    const record = SessionState.get(scene, GameSaveStateComponent)?.record
    if (record) restoreHero(hero, record, registry)
    const others = heroesIn(scene).filter((one) => one !== hero && one !== first)
    const [place] = placesBeside(scene, mapResource, at, 1, others.map(standingOf))
    arriveAt({ scene, mapResource, events }, hero, place)
  }

  private takeOff(scene: Scene, hero: Actor): void {
    const { mapResource, events, componentRegistry } = this.game
    // Before what is theirs is written down, which it may still change.
    letGoOfTiles({ scene, events }, [hero])
    if (SessionState.get(scene, PlayerSessionComponent)?.wasInRuntime) {
      rememberStanding({ scene, mapResource }, hero)
      remember(scene, whose(hero), componentRegistry)
    }
    hero.kill()
    scene.world.remove(hero, false)
  }

  /** Of the figures the game names the second player has the first, and so on. */
  private figureOf(scene: Scene, playerId: string): HeroFigure {
    const number = playerNumbers(seatsOf(scene.engine)).get(playerId) ?? MAX_SEATS
    return this.game.moreFigures?.[number - 2] ?? this.game.figure
  }
}

/** Write what `playerId`'s hero is like now into their half of the record. */
function remember(scene: Scene, playerId: string, registry: ComponentSpecRegistry): void {
  const store = SessionState.get(scene, GameSaveStateComponent)
  const now = captureSnapshot(scene, registry, playerId).players[playerId]
  if (!store || !now) return
  const changed = store.commit(({ players }) => {
    players[playerId] = now
  })
  if (changed) SessionState.notifyMutation(scene, store)
}

/** The tile a hero is known to be on, and the way they look. */
function standingOf(hero: Actor): HeroStart {
  const pc = hero.get(PlayerActorComponent)
  return { tileX: pc?.lastTileX ?? 0, tileY: pc?.lastTileY ?? 0, facing: pc?.facing }
}
