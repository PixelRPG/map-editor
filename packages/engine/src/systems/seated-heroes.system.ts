import { type Actor, type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { PlayerSessionComponent } from '../components/player-session.component.ts'
import { SpawnOverrideComponent } from '../components/spawn-override.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { buildHero } from '../services/build-hero.ts'
import { arriveAt, whose } from '../services/hero-arrival.ts'
import { takeHeroOff } from '../services/hero-leaves.ts'
import { placesBeside } from '../services/hero-places.ts'
import type { HeroStart } from '../services/hero-start.ts'
import { hasHeroInRun, heroesIn, heroOf, isHeroOf, standingOf } from '../services/heroes.ts'
import type { HeroFigure } from '../services/player-character.ts'
import { restoreHero } from '../services/save-snapshot.ts'
import { seatsOf } from '../services/seats.ts'
import { countWhoPlays } from '../services/who-plays.ts'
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
  /** Who comes in with this map, see `MapSceneOptions.brings`. */
  readonly brings?: readonly string[]
  /** The figure of the first player, and of every other the game names none for. */
  readonly figure: HeroFigure
  /** The figures the game names for the second player and those after them. */
  readonly moreFigures?: readonly (HeroFigure | null)[]
}

/**
 * Whoever has a seat has a hero, on one map of the run (`Engine.setSeats`): brings the hero of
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
    for (const playerId of this.game.brings ?? []) this.build(scene, playerId, whereItBegins(scene))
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
    countWhoPlays(scene)
    const seats = seatsOnMap(seatsOf(scene.engine))
    const { localPlayerId } = this.game
    if (seats.length < 2 && heroes.every((hero) => isHeroOf(hero, localPlayerId))) return
    for (const hero of [...heroes]) {
      const playerId = whose(hero)
      if (playerId !== localPlayerId && !seats.some((seat) => seat.playerId === playerId))
        takeHeroOff({ ...this.game, scene }, hero)
    }
    for (const { playerId } of seats) {
      if (playerId !== localPlayerId && !hasHeroInRun(scene, playerId)) this.bring(scene, playerId)
    }
  }

  private bring(scene: Scene, playerId: string): void {
    const first = heroOf(scene, this.game.localPlayerId)
    if (!first) return
    const { mapResource, events, componentRegistry: registry } = this.game
    const at = standingOf(first)
    const hero = this.build(scene, playerId, at)
    // Until `PlayerSystem` has begun the run it is the one who puts them down.
    if (!SessionState.get(scene, PlayerSessionComponent)?.wasInRuntime) return
    const record = SessionState.get(scene, GameSaveStateComponent)?.record
    if (record) restoreHero(hero, record, registry)
    const others = heroesIn(scene).filter((one) => one !== hero && one !== first)
    const [place] = placesBeside(scene, mapResource, at, 1, others.map(standingOf))
    arriveAt({ scene, mapResource, events }, hero, place)
  }

  private build(scene: Scene, playerId: string, at: HeroStart): Actor {
    const { mapResource, entityLibrary: library, componentRegistry: registry } = this.game
    const hero = buildHero(playerId, at, { mapResource, library, registry, ...this.figureOf(scene, playerId) })
    scene.add(hero)
    return hero
  }

  /** Of the figures the game names the second player has the first, and so on. */
  private figureOf(scene: Scene, playerId: string): HeroFigure {
    const number = playerNumbers(seatsOf(scene.engine)).get(playerId) ?? MAX_SEATS
    return this.game.moreFigures?.[number - 2] ?? this.game.figure
  }
}

/** The tile somebody comes in on; `PlayerSystem` puts them down there. */
function whereItBegins(scene: Scene): HeroStart {
  const { tileX = 0, tileY = 0, facing } = SessionState.get(scene, SpawnOverrideComponent) ?? {}
  return { tileX, tileY, facing }
}
