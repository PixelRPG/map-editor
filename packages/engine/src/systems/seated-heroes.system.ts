import { type Actor, type Scene, System, SystemType, type World } from 'excalibur'
import { BuilderAwayComponent } from '../components/builder-away.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { PlayerSessionComponent } from '../components/player-session.component.ts'
import { SpawnOverrideComponent } from '../components/spawn-override.component.ts'
import { isBuiltAlone } from '../services/building-alone.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { addHero, type HeroWorld } from '../services/come-in.ts'
import { arriveAt, whose } from '../services/hero-arrival.ts'
import { takeAcross, takeHeroOff } from '../services/hero-leaves.ts'
import { placeBesideHero, placesWithFirst } from '../services/hero-places.ts'
import { type HeroStart, heroStart } from '../services/hero-start.ts'
import { hasHeroInRun, heroesIn, heroOf, isHeroOf, isHeroOn, standingOf } from '../services/heroes.ts'
import { mapWaitingFor, waitedForOn, waitFor } from '../services/map-waits.ts'
import { isBuiltInRun } from '../services/runtime-mode.ts'
import { placeOf } from '../services/save-load.ts'
import { restoreHero } from '../services/save-snapshot.ts'
import { isHeld } from '../services/scene-life.ts'
import { isSeatedOverLine, seatsOf } from '../services/seats.ts'
import { countWhoPlays } from '../services/who-plays.ts'
import { EngineEvent } from '../types/index.ts'
import { seatsOnMap } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'

/** What this system needs of the game. */
export interface SeatedHeroesWorld extends HeroWorld {
  /** Who comes in with this map, see `MapSceneOptions.brings`. */
  readonly brings?: readonly string[]
  /** Whether the map this player goes on on is still being opened, see `ProjectLoader.waitWhereTheyWere`. */
  isOnTheirWay?(playerId: string): boolean
  /** Where one comes in through a door, the likeliest first (`waysInto`). */
  readonly doorsHere?: () => readonly TileCoord[]
}

/**
 * Whoever has a seat has a hero, on one map of the run (`Engine.setSeats`): brings the hero of
 * each player beside the first onto the map, and takes them off with the seat.
 * The first player's own is `PlayerSystem`'s.
 *
 * Before a run they only wait there, hidden; `PlayerSystem` puts everybody
 * where the run begins. Who comes while it is on stands beside the first hero, with
 * what the save record knows of them: bag, gold and gear were always there, their
 * hearts and the like were written into it when they left. While the first player builds
 * they stand on the map that is built, where a game would begin there.
 *
 * Whoever is away for a moment (`isAway`) comes back to the map they were on, if it is
 * still played: beside the first player, or where they were if that one is elsewhere.
 *
 * Whoever builds at this device while the run goes on (`isBuiltInRun`) is away
 * in the same way, alone as with friends: their hero is off the map with whoever goes along with
 * them, and back when they play again, in the middle of what they see by then or where they were
 * (`RunControl.build`). So is everybody else who sits at this device, whose keys are tools then:
 * back beside the first, as after any time away.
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
    for (const playerId of this.game.brings ?? []) addHero(scene, this.game, playerId, whereItBegins(scene))
    this.seatAll(scene)
  }

  public dispose(): void {
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    // On a map that is held everybody is away, and their heroes stay.
    if (!this.scene || isHeld(this.scene)) return
    this.takeOffWhoIsAway(this.scene)
    this.seatAll(this.scene)
  }

  /** Not as the map begins: whoever it brings is not as the save record knows them yet, and what they are like is written into it here. */
  private takeOffWhoIsAway(scene: Scene): void {
    const seats = seatsOnMap(seatsOf(scene.engine))
    const { localPlayerId } = this.game
    for (const hero of [...heroesIn(scene)]) {
      const playerId = whose(hero)
      const isMine = playerId === localPlayerId
      const sits = isMine || seats.some((seat) => seat.playerId === playerId)
      if (sits && !this.buildsHere(scene, playerId)) continue
      if (this.buildsHere(scene, playerId)) this.leaveToBuild(scene, hero)
      else takeHeroOff({ ...this.game, scene }, hero)
      if (isMine || hasSeat(scene, playerId)) waitFor(scene, playerId, true)
    }
  }

  /**
   * They are gone as through a door. But where nobody else is in the run the tiles they stood on hear
   * nothing of it, or a plate would come up because somebody builds: it does when they are back elsewhere.
   */
  private leaveToBuild(scene: Scene, hero: Actor): void {
    const away = SessionState.get(scene, BuilderAwayComponent)
    if (away && isBuiltAlone(scene)) away.stoodOn.set(whose(hero), standingOf(hero))
    takeAcross({ ...this.game, scene }, hero, { isSilent: isBuiltAlone(scene) })
  }

  /** Whether `playerId` sits at this device while it has the tools in the run: nobody plays for them then. */
  private buildsHere(scene: Scene, playerId: string): boolean {
    return isBuiltInRun(scene) && !isSeatedOverLine(scene.engine, playerId)
  }

  /** Whoever built here plays again, or the run is over: their hero is back. */
  private seatFirst(scene: Scene): void {
    const { localPlayerId } = this.game
    if (waitedForOn(scene).includes(localPlayerId) && !isBuiltInRun(scene)) this.bring(scene, localPlayerId)
  }

  private seatAll(scene: Scene): void {
    countWhoPlays(scene)
    this.seatFirst(scene)
    const seats = seatsOnMap(seatsOf(scene.engine))
    const { localPlayerId } = this.game
    if (seats.length < 2 && heroesIn(scene).every((hero) => isHeroOf(hero, localPlayerId))) return
    for (const playerId of waitedForOn(scene)) {
      if (playerId !== localPlayerId && !hasSeat(scene, playerId)) waitFor(scene, playerId, false)
    }
    for (const { playerId } of seats) {
      if (playerId === localPlayerId || hasHeroInRun(scene, playerId) || this.game.isOnTheirWay?.(playerId)) continue
      if (this.buildsHere(scene, playerId)) continue
      if ((mapWaitingFor(scene, playerId) ?? scene) === scene) this.bring(scene, playerId)
    }
  }

  private bring(scene: Scene, playerId: string): void {
    const first = heroOf(scene, this.game.localPlayerId)
    const { mapResource, events, componentRegistry: registry } = this.game
    const away = SessionState.get(scene, BuilderAwayComponent)
    const at = first ? standingOf(first) : this.whereWithoutFirst(scene, away, playerId)
    if (!at) return
    waitFor(scene, playerId, false)
    const hero = addHero(scene, this.game, playerId, at)
    // Until `PlayerSystem` has begun the run it is the one who puts them down.
    if (!SessionState.get(scene, PlayerSessionComponent)?.wasInRuntime) return
    const record = SessionState.get(scene, GameSaveStateComponent)?.record
    if (record) restoreHero(hero, record, registry)
    const place = first ? placeBesideHero(scene, mapResource, first, hero) : this.placeAgain(scene, hero, at)
    const stood = away?.stoodOn.get(playerId)
    away?.stoodOn.delete(playerId)
    if (stood && !isSameTile(stood, place) && !isHeroOn(scene, stood, [playerId]))
      events.emit(EngineEvent.TILE_LET_GO, { playerId, tileX: stood.tileX, tileY: stood.tileY })
    arriveAt({ scene, mapResource, events }, hero, place)
    // The others may be in the middle of a fight there.
    if (!first) events.emit(EngineEvent.PLAYER_BACK, { playerId })
  }

  private whereWithoutFirst(scene: Scene, away: BuilderAwayComponent | null, playerId: string): HeroStart | null {
    const before = this.whereTheyLooked(away, playerId) ?? this.whereTheyWere(scene, playerId)
    if (before || !isBuiltInRun(scene)) return before
    // Somebody new while the first player builds here: as a game begins.
    return heroStart(scene, this.game.mapResource, this.game.doorsHere ?? (() => []))
  }

  /** For whoever built, and once: the map goes on without them when they take a door, and a friend who was away is back where they were. */
  private whereTheyLooked(away: BuilderAwayComponent | null, playerId: string): HeroStart | null {
    if (!away || playerId !== this.game.localPlayerId) return null
    const { comesTo } = away
    away.comesTo = null
    return comesTo
  }

  /** Where they were, or beside it when that is not free any more. */
  private placeAgain(scene: Scene, hero: Actor, at: HeroStart): HeroStart {
    const playerId = whose(hero)
    const taken = heroesIn(scene)
      .filter((one) => one !== hero)
      .map(standingOf)
    const saved = new Map([[playerId, at]])
    const [place] = placesWithFirst(scene, this.game.mapResource, at, [playerId], saved, taken)
    return place
  }

  /** On a map without the first player whoever comes back does so where they were. */
  private whereTheyWere(scene: Scene, playerId: string): HeroStart | null {
    if (!waitedForOn(scene).includes(playerId)) return null
    const record = SessionState.get(scene, GameSaveStateComponent)?.players[playerId]
    return record ? placeOf(record) : null
  }
}

function hasSeat({ engine }: Scene, playerId: string): boolean {
  return seatsOf(engine).some((seat) => seat.playerId === playerId)
}

const isSameTile = (a: HeroStart, b: HeroStart): boolean => a.tileX === b.tileX && a.tileY === b.tileY

/** The tile somebody comes in on; `PlayerSystem` puts them down there. */
function whereItBegins(scene: Scene): HeroStart {
  const { tileX = 0, tileY = 0, facing } = SessionState.get(scene, SpawnOverrideComponent) ?? {}
  return { tileX, tileY, facing }
}
