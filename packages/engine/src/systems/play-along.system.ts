import { type EventEmitter, type Scene, System, SystemType, type World } from 'excalibur'
import { MenuHandComponent } from '../components/menu-hand.component.ts'
import { MenuIntentComponent } from '../components/menu-intent.component.ts'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { TouchControlsComponent } from '../components/touch-controls.component.ts'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import { gamepadsNow } from '../services/gamepads.ts'
import { heroOf } from '../services/heroes.ts'
import { learnedIn } from '../services/hinted-players.ts'
import { hasKeyboard, noteSeats } from '../services/keyboard-seen.ts'
import { BACK_ROW, PAUSE_PAGE, PLAYERS_ROW } from '../services/menu-build.ts'
import {
  closeMenu,
  openMenu,
  popMenuPage,
  pushMenuPage,
  rebuildMenuPages,
  topMenuPage,
} from '../services/menu-state.ts'
import { otherDevicesOf } from '../services/other-devices.ts'
import {
  COME_IN_PAGE,
  COME_IN_ROW,
  comeInPage,
  HALVES_ROW,
  NEW_PLAYER_ROW,
  playerOfRow,
  PLAYERS_PAGE,
  playersPage,
  SAME_PLAYER_ROW,
  STAY_ROW,
  STOP_PAGE,
  stopPage,
  WHOSE_PAD_PAGE,
  whosePadPage,
} from '../services/play-along-menu.ts'
import { allowPlayers, handOfOne, hasRoom, noteCompany, noteOwnPad, noteQuietPad } from '../services/play-along.ts'
import { isRunPaused, resumeRun } from '../services/run-pause.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { mapsOfPlayers, playsElsewhere } from '../services/who-is-elsewhere.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { keptPlayers, sendLineAway } from '../services/line-seats.ts'
import { isSeatedOverLine, seatPlayers, seatsOf } from '../services/seats.ts'
import { EngineEvent, type EngineEventMap, type MenuPage } from '../types/index.ts'
import {
  type Hand,
  isKeyboardFree,
  seatsNow,
  whoCanShare,
  withNewPlayer,
  withOtherPad,
  withoutPlayer,
} from '../utils/coming-in.ts'
import type { GamepadNow } from '../utils/gamepad.ts'
import { newPlayerId, playerNumbers, seatNumber } from '../utils/players.ts'
import { isAway } from '../utils/away.ts'
import { isShared, padOf, type Seat } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Lets people come and go in a game for several, at any time of a run: from the
 * pause menu, or by using a gamepad nobody plays with. It asks that pad whose it is,
 * for the same person may only have taken another one. It also says whose hand
 * works a menu ({@link MenuHandComponent}).
 *
 * It changes the seats and nothing else. `SeatedHeroesSystem` brings and takes
 * the heroes, `PlayerNewsSystem` tells of it. A game for one has neither.
 *
 * After `InputSystem`, which says what was used, and before `MenuSystem`, which hears the same press.
 */
export class PlayAlongSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'decides'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  /** The seats the open page tells of. */
  private shown: readonly Seat[] = []
  /** Whom the page before somebody goes is about. */
  private asked: string | null = null
  /** Whether the page the run began with names the keys to hit with; the buttons of a game are known after its first step. */
  private beginsWithHit: boolean | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    /** How many can play together, 2 to 4. */
    private readonly most: number,
    private readonly localPlayerId: string = LOCAL_PLAYER_ID,
    /** What the game calls a map; `undefined` when it does not say. */
    private readonly mapTitle: (mapId: string) => LocalizedText | undefined = () => undefined,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    allowPlayers(scene.engine, this.most)
    this.subscriptions.add(
      SessionState.subscribe(scene, PausedComponent, (paused) => {
        if (!paused) SessionState.unset(scene, MenuHandComponent)
        else if (paused.byPlayer) this.giveMenuTo(scene, this.pausedBy(scene))
      }),
      this.events.on(EngineEvent.COMPANY_WANTED, () => this.beginWithCompany(scene)),
      this.events.on(EngineEvent.MENU_ROW_PICKED, ({ page, row }) => this.pick(scene, page, row)),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    this.scene = null
  }

  public onUpdate(): void {
    const { scene } = this
    const used = scene && SessionState.get(scene, MenuIntentComponent)
    if (!scene || !used || !isRuntimeModeActive(scene)) return
    const menu = SessionState.get(scene, MenuStateComponent)
    const page = menu ? topMenuPage(menu).id : null
    if (page === COME_IN_PAGE) this.hearNewcomer(scene, used)
    else if (page === WHOSE_PAD_PAGE) this.closeWithoutPad(scene)
    else if (page === null && used.strangePads.length > 0) this.askWhose(scene, used.strangePads[0])
    // One alone went back and may pick up another of their devices again.
    else if (!isShared(seatsOf(scene.engine))) this.giveMenuTo(scene, null)
    if (menu && seatsOf(scene.engine) !== this.shown) {
      const before = this.shown
      this.shown = seatsOf(scene.engine)
      if (page === STOP_PAGE) this.withdrawStop(scene, before)
      rebuildMenuPages(scene, ({ id }) => (id === PLAYERS_PAGE ? this.playersPage(scene) : null))
    }
    if (page === COME_IN_PAGE && this.beginsWithHit !== null && this.beginsWithHit !== canHit(scene)) {
      this.beginsWithHit = canHit(scene)
      rebuildMenuPages(scene, ({ id }) => (id === COME_IN_PAGE ? this.comeInPage(scene, true) : null))
    }
  }

  private pick(scene: Scene, page: string, row: string): void {
    if (page === PAUSE_PAGE && row === PLAYERS_ROW) {
      if (seatsOf(scene.engine).length > 1) pushMenuPage(scene, this.playersPage(scene))
      else this.openComeIn(scene)
    } else if (page === PLAYERS_PAGE) this.pickPlayer(scene, row)
    else if (page === COME_IN_PAGE) {
      if (row === HALVES_ROW) this.comeIn(scene, 'half')
      else if (row === BACK_ROW && !popMenuPage(scene)) this.goOn(scene)
    } else if (page === STOP_PAGE) {
      const playerId = playerOfRow(row)
      if (playerId !== null) this.stop(scene, playerId)
      else if (row === STAY_ROW) popMenuPage(scene)
    } else if (page === WHOSE_PAD_PAGE) this.pickWhose(scene, row)
  }

  private pickPlayer(scene: Scene, row: string): void {
    const playerId = playerOfRow(row)
    if (row === BACK_ROW) popMenuPage(scene)
    else if (row === COME_IN_ROW) this.openComeIn(scene)
    else if (playerId !== null) this.askToStop(scene, playerId)
  }

  private askToStop(scene: Scene, playerId: string): void {
    const seat = seatsOf(scene.engine).find((one) => one.playerId === playerId)
    if (!seat) return
    this.asked = playerId
    pushMenuPage(scene, stopPage({ playerId, number: this.numberOf(scene, playerId), source: seat.source }))
  }

  /** Whoever comes back, gets lost or goes meanwhile is not the one that was asked about: a press meant for one who is away must not end a game that goes on. */
  private withdrawStop(scene: Scene, before: readonly Seat[]): void {
    const how = (seats: readonly Seat[]) => {
      const seat = seats.find(({ playerId }) => playerId === this.asked)
      return seat && isAway(seat)
    }
    if (how(before) !== how(seatsOf(scene.engine))) popMenuPage(scene)
  }

  /** The way in. It is worked by the hand that opened it alone, so that any other device used now is somebody new. */
  private openComeIn(scene: Scene): void {
    this.beginsWithHit = null
    learnedIn(scene).company = true
    if (!SessionState.get(scene, MenuHandComponent)) this.giveMenuTo(scene, this.firstHand(scene))
    pushMenuPage(scene, this.comeInPage(scene))
  }

  /** The same page, first thing in a run and with nothing below it: whoever leaves it goes on with those who are there. */
  private beginWithCompany(scene: Scene): void {
    if (!isRuntimeModeActive(scene) || !hasRoom(scene.engine)) return
    this.beginsWithHit = canHit(scene)
    learnedIn(scene).company = true
    this.giveMenuTo(scene, this.firstHand(scene))
    openMenu(scene, this.comeInPage(scene, true))
  }

  private comeInPage(scene: Scene, isBeginning = false): MenuPage {
    const { engine } = scene
    const seats = this.seats(scene)
    const isKeyboardThere = hasKeyboard(engine)
    const sharing = whoCanShare(seats)
    const next = newPlayerId(seats, keptPlayers(engine))
    const right =
      next === null ? undefined : playerNumbers([...seats, { playerId: next, source: { kind: 'touch' } }]).get(next)
    return comeInPage({
      halves: sharing && isKeyboardThere && right ? { left: seatNumber(seats, sharing.playerId), right } : undefined,
      canHit: canHit(scene),
      keyboard: isKeyboardThere && isKeyboardFree(seats),
      otherDevice: otherDevicesOf(engine) !== null,
      hasNothing: !isKeyboardThere && !gamepadsNow(engine).some((pad) => pad !== null),
      isBeginning,
    })
  }

  /** On the page that says how to come in, whoever uses a device that plays nobody is in. */
  private hearNewcomer(scene: Scene, { usedPads, usedKeyboard }: MenuIntentComponent): void {
    const opened = SessionState.get(scene, MenuHandComponent)?.hand
    const seats = this.seats(scene)
    const pads = gamepadsNow(scene.engine)
    const isFree = (place: number) =>
      !(opened?.kind === 'gamepad' && opened.place === place) &&
      !seats.some(({ source }) => padOf(source, pads) !== null && source.kind === 'gamepad' && source.place === place)
    const place = usedPads.find(isFree)
    if (place !== undefined) this.comeIn(scene, { kind: 'gamepad', place })
    else if (usedKeyboard && opened?.kind !== 'keyboard' && isKeyboardFree(seats))
      this.comeIn(scene, { kind: 'keyboard' })
  }

  private comeIn(scene: Scene, device: Hand | 'half'): void {
    const next = hasRoom(scene.engine) ? withNewPlayer(this.seats(scene), device, keptPlayers(scene.engine)) : null
    if (next) this.seat(scene, next)
    this.goOn(scene)
  }

  private stop(scene: Scene, playerId: string): void {
    if (isSeatedOverLine(scene.engine, playerId)) {
      sendLineAway(scene.engine, playerId)
      this.goOn(scene)
      return
    }
    const [first] = seatsOf(scene.engine)
    const next = withoutPlayer(seatsOf(scene.engine), playerId)
    const ownPad = !isShared(next) && first?.source.kind === 'gamepad' && !first.source.isMissing
    this.seat(scene, next, ownPad ? first.source.place : null)
    this.goOn(scene)
  }

  /** A pad nobody plays with was used. A text or a scene waits below the question; a run that is over is paused and has no room for it. */
  private askWhose(scene: Scene, place: number): void {
    if (isRunPaused(scene)) return
    const seats = seatsOf(scene.engine)
    const waits = ({ source }: Seat) => source.kind === 'gamepad' && source.isMissing === true
    // Nobody at another device has a use for it.
    const here = seats.filter(isHere)
    const players = [...here.filter(waits), ...here.filter((seat) => !waits(seat))]
    const input = {
      isAlone: !isShared(seats),
      hasRoom: hasRoom(scene.engine),
      players: players.map(({ playerId }) => ({ playerId, number: seatNumber(seats, playerId) })),
    }
    openMenu(scene, whosePadPage(input, seats.filter(waits).length))
    SessionState.set(scene, new MenuHandComponent({ kind: 'gamepad', place }, true))
  }

  private pickWhose(scene: Scene, row: string): void {
    const place = this.askedPlace(scene)
    if (place === null) return
    const { engine } = scene
    const name = gamepadsNow(engine)[place]?.name ?? ''
    const playerId = playerOfRow(row)
    if (row === NEW_PLAYER_ROW) this.comeIn(scene, { kind: 'gamepad', place })
    else if (playerId !== null) this.seat(scene, withOtherPad(seatsOf(engine), playerId, place))
    else if (row === SAME_PLAYER_ROW && isShared(seatsOf(engine))) noteQuietPad(engine, place, name)
    else if (row === SAME_PLAYER_ROW) noteOwnPad(engine, place, name)
    this.goOn(scene)
  }

  /** The pad that was asked is gone: there is nobody left to answer. */
  private closeWithoutPad(scene: Scene): void {
    const place = this.askedPlace(scene)
    if (place === null || !gamepadsNow(scene.engine)[place]) this.goOn(scene)
  }

  private askedPlace(scene: Scene): number | null {
    const hand = SessionState.get(scene, MenuHandComponent)?.hand
    return hand?.kind === 'gamepad' ? hand.place : null
  }

  private goOn(scene: Scene): void {
    if (!resumeRun(scene)) closeMenu(scene)
  }

  private playersPage(scene: Scene): MenuPage {
    const seats = seatsOf(scene.engine)
    const maps = mapsOfPlayers(
      scene,
      seats.map(({ playerId }) => playerId),
    )
    const elsewhere = playsElsewhere(scene)
    const players = seats.map(({ playerId, source }) => {
      const stats = heroOf(scene, playerId)?.get(StatsRuntimeComponent)
      const hearts = stats
        ? { hp: stats.hp, maxHp: stats.maxHp }
        : elsewhere.find((one) => one.playerId === playerId)?.hearts
      const mapId = maps.get(playerId)
      const place = mapId === undefined ? undefined : this.mapTitle(mapId)
      return { playerId, number: seatNumber(seats, playerId), source, hearts, place }
    })
    return playersPage(players, hasRoom(scene.engine))
  }

  /** Who sits here, with the one who plays alone in the seat they would have. */
  private seats(scene: Scene): readonly Seat[] {
    return seatsNow(seatsOf(scene.engine), this.localPlayerId, this.firstHand(scene))
  }

  private seat(scene: Scene, seats: readonly Seat[], ownPad: number | null = null): void {
    const { engine } = scene
    seatPlayers(engine, seats, this.localPlayerId)
    noteSeats(engine)
    noteCompany(engine, gamepadsNow(engine), ownPad)
  }

  private numberOf(scene: Scene, playerId: string): number {
    return seatNumber(seatsOf(scene.engine), playerId)
  }

  private giveMenuTo(scene: Scene, hand: Hand | null): void {
    if (hand) SessionState.set(scene, new MenuHandComponent(hand))
    else if (SessionState.get(scene, MenuHandComponent)) SessionState.unset(scene, MenuHandComponent)
  }

  /** Whose hand paused; `null` while one plays alone, whose hands are all the same person's, and when it was none. */
  private pausedBy(scene: Scene): Hand | null {
    if (!isShared(seatsOf(scene.engine))) return null
    const hand = SessionState.get(scene, MenuIntentComponent)?.pauseHand ?? null
    // The button on the screen belongs to the first player, whatever else they have.
    return hand?.kind === 'touch' ? this.firstHand(scene) : hand
  }

  private firstHand(scene: Scene): Hand {
    const { engine } = scene
    const pads: readonly (GamepadNow | null)[] = gamepadsNow(engine)
    const seats = seatsOf(engine)
    const opened = SessionState.get(scene, MenuHandComponent)?.hand
    if (!isShared(seats)) {
      const asked = SessionState.get(scene, MenuHandComponent)?.isLeftByAll
      return opened && !asked ? opened : handOfOne(engine, pads)
    }
    const [{ source }] = seats
    if (source.kind === 'gamepad') return { kind: 'gamepad', place: source.place }
    return { kind: source.kind === 'touch' ? 'touch' : 'keyboard' }
  }
}

const canHit = (scene: Scene): boolean =>
  SessionState.get(scene, TouchControlsComponent)?.verbs.includes('attack') ?? false

/** Whether they sit at this device. */
const isHere = ({ source }: Seat): boolean => source.kind !== 'line'
