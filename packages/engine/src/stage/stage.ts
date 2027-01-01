import { HudStateComponent } from '../components/hud-state.component.ts'
import type { SaveFile } from '../format/save-file.ts'
import { Engine } from '../engine.ts'
import { playersOf } from '../game-systems/how-many-players.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { captureSnapshot } from '../services/save-snapshot.ts'
import { newPlayerId, type Seat, type SeatSource } from '../services/seats.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import { EngineEvent, type ProjectLoadOptions } from '../types/index.ts'
import { playerNumbers } from '../utils/players.ts'
import { SessionState } from '../utils/session-state.ts'
import { FRAME_MS, HandClock } from './hand-clock.ts'
import { keyOn, type StageKey, StagePads } from './hand-keys.ts'
import { knownIn, type Moment, momentAsSave, savedElsewhere } from './moment.ts'
import { lettersOf, type PlaceHero, type PlaceLetters } from './scene-letters.ts'
import { drawOnRequest, pictureOfArea, pictureOfScreen, type HeldPicture } from './scene-picture.ts'
import { StageError } from './stage.error.ts'
import { type PictureSize, StageCanvas, type StagePicture } from './stage-canvas.ts'
import type { TileArea } from './tile-area.ts'

export interface StageOptions extends Pick<ProjectLoadOptions, 'projectData' | 'mapData'> {
  /** How large the screen of whoever plays is, in pixels of the game. */
  readonly screen?: PictureSize
  /** The language of the texts; absent = the one the game was written in. */
  readonly language?: string
}

/** Half a small laptop: a hero with ten tiles on each side. */
const SCREEN: PictureSize = { width: 640, height: 480 }

/** What each player beside the first plays with. */
const OTHER_SOURCES: readonly SeatSource[] = [
  { kind: 'keyboard', part: 'right' },
  { kind: 'gamepad', place: 0 },
  { kind: 'gamepad', place: 1 },
]

/**
 * A game played without a window, for whoever wants to know how it looks and
 * what happens in it: the engine as it is, on a canvas nobody sees, with a
 * clock that goes on when it is told to.
 *
 * ```ts
 * const stage = await openStage('games/harvest/game-project.json')
 * await stage.begin({ map: 'forest', flags: { 'feast-on': true } })
 * await stage.pass(1000)
 * const { pixels } = stage.look()
 * const { rows } = stage.tell()
 * stage.close()
 * ```
 */
export class Stage {
  private readonly clock: HandClock
  private readonly pads = new StagePads()
  private passed = 0

  /** Use {@link openStage}. */
  constructor(
    /** For what the stage has no word for. */
    readonly engine: Engine,
    private readonly canvas: StageCanvas,
  ) {
    this.clock = new HandClock(engine.excalibur)
    drawOnRequest(engine.excalibur)
    watchGamepads(engine.excalibur, () => this.pads.now())
  }

  /**
   * Begin a run: a new game, from a {@link Moment}, or from what {@link save}
   * gave. One that is on is left. One frame has gone by when this answers: things
   * and heroes come onto a map with it.
   *
   * @param players how many play, at one device.
   * @param place for a save: another place to be at, with all else as it was saved.
   * @throws StageError when it cannot begin like that; what is on the stage then is no moment anybody asked for.
   */
  async begin(from: Moment | SaveFile = {}, players = 1, place: Pick<Moment, 'map' | 'at'> = {}): Promise<void> {
    this.seat(players)
    if ('record' in from) await (place.map || place.at ? this.goOnElsewhere(from, place) : this.goOnFrom(from))
    else if (Object.keys(from).some((key) => key !== 'map')) await this.beginAt(from)
    else await this.beginAnew(from.map)
  }

  private async beginAt(moment: Moment): Promise<void> {
    const { project, engine } = this
    // Refuses a wrong name before anything is begun.
    momentAsSave(project, moment, engine.localPlayerId)
    const at = moment.at ?? (await this.wayIn(moment.map))
    await this.goOnFrom(momentAsSave(project, { ...moment, at }, engine.localPlayerId))
    this.expectHeroAt(at)
  }

  private async goOnElsewhere(file: SaveFile, place: Pick<Moment, 'map' | 'at'>): Promise<void> {
    const { startup, maps } = this.project
    const here = file.record.players[file.playerId ?? this.engine.localPlayerId]?.mapId ?? startup.initialMapId
    const mapId = place.map ?? here
    knownIn('map', maps, mapId)
    if (mapId === here && !place.at) return this.goOnFrom(file)
    const at = place.at ?? (await this.wayIn(mapId))
    await this.goOnFrom(savedElsewhere(file, mapId, at))
    this.expectHeroAt(at)
  }

  private expectHeroAt(at: NonNullable<Moment['at']>): void {
    const hero = this.ownHero()
    if (hero?.x === at.x && hero.y === at.y) return
    const instead = hero ? `; they came in at ${hero.x},${hero.y} instead` : ''
    throw new StageError(`The hero cannot stand on ${at.x},${at.y} at this moment${instead}`)
  }

  /** Where the hero of a new game on that map stands. */
  private async wayIn(map: string | undefined): Promise<Required<Moment>['at']> {
    await this.beginAnew(map)
    const hero = this.ownHero()
    if (!hero) throw new StageError('Nobody has a hero on this map')
    return { x: hero.x, y: hero.y, facing: hero.facing }
  }

  private ownHero(): PlaceHero | undefined {
    return this.tell().heroes.find(({ playerId }) => playerId === this.engine.localPlayerId)
  }

  private async beginAnew(mapId: string | undefined): Promise<void> {
    if (mapId !== undefined) knownIn('map', this.project.maps, mapId)
    await this.engine.newGame(mapId)
    await this.pass(FRAME_MS)
  }

  private async goOnFrom(file: SaveFile): Promise<void> {
    const failure = await this.engine.loadSave(file)
    if (failure) throw new StageError(`The run could not begin from there: ${failure}`)
    await this.pass(FRAME_MS)
  }

  /** Let `ms` of the game go by. A door that was gone through is through when this answers. */
  async pass(ms: number): Promise<void> {
    for (let left = ms; left > 0; left -= FRAME_MS) {
      this.clock.step()
      this.passed += FRAME_MS
      await this.engine.whenSettled()
    }
  }

  /** Who plays, by the number each goes by: 1 is the first, and 3 is still 3 when 2 has stopped. */
  get players(): ReadonlyMap<number, string> {
    const { seats, localPlayerId } = this.engine
    if (seats.length === 0) return new Map([[1, localPlayerId]])
    return new Map([...playerNumbers(seats)].map(([playerId, number]) => [number, playerId]))
  }

  /** A key of what that player has in the hands goes down, or comes up. */
  hold(playerId: string, key: StageKey, isDown: boolean): void {
    const { seats, excalibur } = this.engine
    const source = seats.find((seat) => seat.playerId === playerId)?.source
    if (source?.kind === 'gamepad') this.pads.hold(source.place, key, isDown)
    else {
      const part = source?.kind === 'keyboard' ? source.part : 'whole'
      excalibur.input.keyboard.triggerEvent(isDown ? 'down' : 'up', keyOn(part, key))
    }
  }

  /** How much of the game has gone by on this stage. */
  get passedMs(): number {
    return this.passed
  }

  /**
   * What the player sees, or some tiles of the map without hearts, buttons and
   * text box, and there with pictures `held` onto it that are not in the game.
   */
  look(area?: TileArea, held: readonly HeldPicture[] = []): StagePicture {
    const { excalibur } = this.engine
    return area
      ? pictureOfArea(excalibur, this.canvas, area, this.scene.mapResource.mapData, held)
      : pictureOfScreen(excalibur, this.canvas)
  }

  /**
   * Show a sheet with another picture from now on, on this stage alone: how the
   * game would look with it. `address` is one of a file or a `data:` one.
   */
  async putPicture(spriteSetId: string, address: string): Promise<void> {
    const sheet = this.engine.gameProjectResource?.spriteSets.get(spriteSetId)
    const image = sheet?.data?.image
    if (!sheet || !image) throw new StageError(`There is no sheet "${spriteSetId}" with a picture`)
    sheet.data = { ...sheet.data, image: { ...image, path: address } }
    await this.engine.pictureChanged(spriteSetId)
  }

  /** The map the hero is on in letters, or some tiles of it. */
  tell(area?: TileArea): PlaceLetters {
    return lettersOf(this.scene, this.project, area)
  }

  /** What stands in words on the screen beside the text box: what a button does now, news, a hint. */
  words(): string[] {
    const values = [...(SessionState.get(this.scene, HudStateComponent)?.values.values() ?? [])]
    return values.flatMap((value) => {
      if (typeof value === 'string') return [value]
      if (typeof value !== 'object') return []
      return 'text' in value ? [value.text] : 'lines' in value ? value.lines.map(({ text }) => text) : []
    })
  }

  /** This moment, to {@link begin} from it again. */
  save(): SaveFile {
    const { scene, project, engine } = this
    return {
      ...momentAsSave(project, { map: scene.mapResource.mapData.id }, engine.localPlayerId),
      record: captureSnapshot(scene, scene.componentRegistry),
    }
  }

  /** The game is over, and what it was made from can go. */
  close(): void {
    this.engine.dispose()
  }

  private get project(): GameProjectData {
    const data = this.engine.gameProjectResource?.data
    if (!data) throw new StageError('No game is open')
    return data
  }

  /** The map the run is on. */
  get scene(): MapScene {
    const scene = this.engine.excalibur.currentScene
    if (!(scene instanceof MapScene)) throw new StageError('No map is on the stage')
    return scene
  }

  private seat(players: number): void {
    const most = playersOf(this.project)
    if (!Number.isInteger(players) || players < 1 || players > most) {
      throw new StageError(`This game is for ${most === 1 ? 'one player' : `1 to ${most} players`}, not for ${players}`)
    }
    const first: SeatSource = { kind: 'keyboard', part: 'left' }
    const seats: Seat[] = players === 1 ? [] : [{ playerId: this.engine.localPlayerId, source: first }]
    for (const source of OTHER_SOURCES.slice(0, players - 1)) {
      const playerId = newPlayerId(seats)
      if (playerId) seats.push({ playerId, source })
    }
    this.pads.layOut(seats.map(({ source }) => source))
    this.engine.setSeats(seats)
  }
}

/**
 * Open the game whose project file is at `path`, or `projectData` and
 * `mapData` with the pictures that lie beside that path. No run is on yet.
 *
 * @param path from the root of the disk, or an address.
 * @throws when the game or the map it begins on cannot be read.
 */
export async function openStage(path: string, options: StageOptions = {}): Promise<Stage> {
  const { screen = SCREEN, language, ...project } = options
  const canvas = new StageCanvas(screen)
  const engine = new Engine(canvas.element)
  const stage = new Stage(engine, canvas)
  // The engine tells its host and goes on, for an editor has more to show than this game.
  const troubles: Error[] = []
  const hearing = engine.events.on(EngineEvent.ERROR, ({ message, cause }) =>
    troubles.push(cause ?? new Error(message)),
  )
  try {
    engine.setPlayLocale(language)
    await engine.initialize()
    await engine.loadProject(path, project)
    if (engine.currentMapId === null)
      throw troubles[0] ?? new StageError(`No map of the game at ${path} could be opened`)
  } catch (error) {
    stage.close()
    throw error
  } finally {
    hearing.close()
  }
  return stage
}
