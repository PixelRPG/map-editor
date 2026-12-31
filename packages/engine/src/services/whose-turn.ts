import type { Actor, Entity, Scene } from 'excalibur'
import { LooksOnComponent } from '../components/looks-on.component.ts'
import { PlayerNumberComponent } from '../components/player-number.component.ts'
import { TurnComponent } from '../components/turn.component.ts'
import { playerNumbers } from '../utils/players.ts'
import { canPlay, isShared } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { whose } from './hero-arrival.ts'
import { heroesIn, heroOf, sitsOut } from './heroes.ts'
import { hasKeyboard } from './keyboard-seen.ts'
import { looksOn } from './looks-on.ts'
import { isBuiltInRun } from './runtime-mode.ts'
import { isSeatedOverLine, nameOfPlayer, seatsOf } from './seats.ts'

/**
 * The player who reads on, answers and skips now; `null` = anybody may. While
 * the one whose turn it is has stopped playing, sits out or their gamepad is gone,
 * it is the first who can play. So it is with somebody at another device nothing comes from,
 * and with everybody at this one while it builds in the run (`isBuiltInRun`): their keys
 * are tools then, and a friend on this map must not wait for them. With no friend on it
 * the turn stays theirs, for nobody else sees the box.
 */
export function whoseTurn(scene: Scene): string | null {
  const playerId = SessionState.get(scene, TurnComponent)?.playerId ?? null
  if (playerId === null) return null
  const { engine } = scene
  // Where the run is only shown the seats are those of another one.
  const seats = looksOn(scene) ? [] : seatsOf(engine)
  const theirs = seats.find((seat) => seat.playerId === playerId)
  const isResting = (who: string) => heroesIn(scene).some((hero) => whose(hero) === who && sitsOut(hero))
  const isBuilt = isBuiltInRun(scene)
  const canGoOn = (seat: (typeof seats)[number]) =>
    !isResting(seat.playerId) && !(isBuilt && seat.source.kind !== 'line') && canPlay(seats, seat, hasKeyboard(engine))
  // Without a seat here they are alone, or play at a device of their own, as long as they have a hero.
  if (theirs ? canGoOn(theirs) : heroOf(scene, playerId)?.isActive) return playerId
  const isElsewhere = theirs?.source.kind === 'line'
  if (isBuilt && theirs && !isElsewhere) {
    return seats.find((seat) => canGoOn(seat) && heroOf(scene, seat.playerId)?.isActive)?.playerId ?? playerId
  }
  return isElsewhere || isShared(seats) ? (seats.find(canGoOn)?.playerId ?? null) : null
}

/**
 * Whether `said` is about the text or question that is open, and from somebody
 * whose turn it is. Keys at this device and the word of another one are
 * asked the same: a word may come late, or from the wrong player.
 */
export function isTheirTurn(scene: Scene, open: { readonly number: number }, said: Reply): boolean {
  const turn = whoseTurn(scene)
  return open.number === said.number && (turn === null || turn === said.playerId)
}

/** An answer to what a list shows or asks. */
export interface Reply {
  /** The running number of the text or question it is meant for. */
  readonly number: number
  /** Who replies; absent = somebody at this device, where it is nobody's turn. */
  readonly playerId?: string
}

/**
 * The reply of this device to `open`: its hands are those of whoever has the turn.
 * `null` = they are at another device, so nobody here has a say in it; each still
 * turns the pages for themselves.
 */
export function replyTo(scene: Scene, { number }: { readonly number: number }): Reply | null {
  if (!isTurnHere(scene)) return null
  const playerId = looksOn(scene) ? SessionState.get(scene, LooksOnComponent)?.plays : whoseTurn(scene)
  return playerId ? { number, playerId } : { number }
}

/** Whether it is up to somebody at this device how the list goes on: they have the turn, or nobody has. */
export function isTurnHere(scene: Scene): boolean {
  const playerId = whoseTurn(scene)
  if (!looksOn(scene)) return playerId === null || !isSeatedOverLine(scene.engine, playerId)
  const plays = SessionState.get(scene, LooksOnComponent)?.plays ?? null
  return plays !== null && (playerId ?? plays) === plays
}

/** The number to show beside what only one player can go on with; `undefined` while there is one hero, or anybody may. */
export function turnNumber(scene: Scene): number | undefined {
  if (!SessionState.get(scene, TurnComponent) || heroesIn(scene).length < 2) return undefined
  const hero = heroOf(scene, whoseTurn(scene))
  return hero ? numberOfHero(hero, playerNumbers(seatsOf(scene.engine))) : undefined
}

/** What the one is called whose {@link turnNumber} it is; `undefined` = nobody here knows. */
export function nameOfTurn(scene: Scene): string | undefined {
  const hero = heroOf(scene, whoseTurn(scene))
  return hero ? nameOfHero(scene, hero) : undefined
}

/** What the player of `hero` is called, as they said it at their own device. */
export function nameOfHero(scene: Scene, hero: Entity): string | undefined {
  const led = hero.get(PlayerNumberComponent)
  if (!led) return nameOfPlayer(scene.engine, whose(hero))
  // Whoever leads is the first player, and says their name over the line itself.
  return led.name ?? (led.number === 1 ? (SessionState.get(scene, LooksOnComponent)?.leader ?? undefined) : undefined)
}

/** The number `hero` goes by: that of a seat at this device, or what the device that leads the run says. */
export function numberOfHero(hero: Entity, numbers: ReadonlyMap<string, number>): number | undefined {
  return hero.get(PlayerNumberComponent)?.number ?? numbers.get(whose(hero))
}

/** The heroes of all who play in this run, by their numbers. One nobody has given a number yet is left out. */
export function heroesByNumber(scene: Scene): readonly { readonly hero: Actor; readonly number: number }[] {
  const numbers = playerNumbers(seatsOf(scene.engine))
  return heroesIn(scene)
    .flatMap((hero) => {
      const number = numberOfHero(hero, numbers)
      return number === undefined ? [] : [{ hero, number }]
    })
    .sort((a, b) => a.number - b.number)
}
