/**
 * Two whole engines with a game for several, each at its own frames and by its own
 * clock: one leads the run, somebody plays along at the other, over a made-up line.
 */

import type { Actor } from 'excalibur'
import { TouchInputComponent } from '../components/index.ts'
import { dice, madeUpLine, type Weather } from '../play-line/made-up-line.fixture.ts'
import { frameLength } from '../services/frame-steps.ts'
import { heroOf } from '../services/heroes.ts'
import { livingMaps } from '../services/scene-life.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { EngineEvent } from '../types/index.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import type { InputIntent } from '../utils/player-input.ts'
import type { Seat } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import type { ProjectLoader } from './project-loader.ts'
import { type Field, field, ME, showOn, tileOf } from './two-heroes-rig.ts'

/** Whatever a promise still has to do, like bringing a map. */
export const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
export const GUEST = 'player-2'
type Game = Awaited<ReturnType<typeof field>>

const SHARED: readonly Seat[] = [
  { playerId: ME, source: { kind: 'keyboard', part: 'whole' } },
  { playerId: GUEST, source: { kind: 'gamepad', place: 0 } },
]

export interface TwoDevices extends Partial<Field> {
  readonly guestFps?: number
  readonly leaderFps?: number
  readonly weather?: Weather
  /** How many the game is for. */
  readonly players?: number
  /** No frame takes much longer than the others. */
  readonly isSmooth?: boolean
  /** By which share of its length a frame of the leader is longer or shorter than the others. */
  readonly leaderUneven?: number
  /** Two sit at the device of the guest. */
  readonly isGuestShared?: boolean
  /** Both games have shops. */
  readonly hasEconomy?: boolean
  /** What there is to carry in both games. */
  readonly items?: readonly ItemDefinition[]
  /** What they said they are called: the leader, and the guest. */
  readonly names?: readonly [leader: string, guest: string]
  /** The line before anybody says something on it. */
  readonly onLine?: (line: ReturnType<typeof madeUpLine>) => void
  /** Each game before its first map. */
  readonly onOpened?: (game: Game, isLeader: boolean) => void
}

export async function playTwo({
  guestFps = 60,
  leaderFps = 60,
  weather = { delayMs: 50 },
  players = 4,
  isGuestShared = false,
  isSmooth = false,
  leaderUneven = 0.1,
  hasEconomy = false,
  items,
  names,
  onLine,
  onOpened,
  ...ground
}: TwoDevices = {}) {
  const roll = dice((weather.seed ?? 1) + 77)
  const real = { now: 0 }
  let line = madeUpLine(() => real.now, weather)
  onLine?.(line)
  const device = async (fps: number, firstMs: number) => {
    const game = await field({ start: [5, 5], ...ground })
    applyGameSystemsSet(game.data, {
      ...game.data.gameSystems,
      'game-ui': { enabled: true, config: { players } },
      ...(hasEconomy && { economy: { enabled: true }, inventory: { enabled: true } }),
    })
    if (items) game.data.items = [...items]
    game.engine.projectChanged()
    showOn(game.scene().engine, { width: 384, height: 384 })
    onOpened?.(game, firstMs > 0)
    // Whoever has one more to play with at their own device: it is nobody's in the run of another one.
    if (isGuestShared && fps === guestFps && firstMs === 0) game.engine.setSeats(SHARED)
    return { game, fps, nextMs: firstMs, lastMs: 0, wish: {} as Partial<InputIntent>, isOff: false }
  }
  const [leader, guest] = [await device(leaderFps, 3), await device(guestFps, 0)]
  await leader.game.engine.loadMap('room')
  leader.game.engine.setRuntimeMode(true)
  leader.game.frame(2)
  const leave = leader.game.engine.together.lead(line.host, names && { name: names[1] })
  const along = guest.game.engine.together.playAlong({ ...line.guest, otherName: names?.[0] ?? null })
  let heard: () => void = () => {}
  let asleep: { readonly who: typeof leader; readonly ms: number; times: number } | null = null

  const frame = (one: typeof leader) => {
    const touch = SessionState.get(one.game.scene(), TouchInputComponent)
    if (touch) Object.assign(touch, { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false }, one.wish)
    if (!one.isOff) {
      const passedMs = real.now - one.lastMs || 1
      one.game.frame(1, frameLength(passedMs), passedMs)
    }
    one.lastMs = real.now
    // No device has its frames evenly, and now and then one takes long.
    one.nextMs +=
      !isSmooth && roll() < 1 / 60
        ? 70
        : (1000 / one.fps) * (1 + (roll() - 0.5) * 2 * (one === leader ? leaderUneven : 0.1))
  }
  const rig = {
    leader,
    guest,
    get line() {
      return line
    },
    /** They meet over another one, after the first broke. */
    newLine() {
      line = madeUpLine(() => real.now, weather)
      return line
    },
    leave,
    along,
    get now() {
      return real.now
    },
    /** What to do after each frame of either. */
    eachFrame: (hook: () => void) => {
      heard = hook
    },
    /**
     * Nothing goes on at that device for so long, as where a slow one has to build something. The other one plays on.
     * With `times` so many frames in a row take that long, and it reads nothing between them.
     */
    standStill(one: typeof leader, ms: number, times = 1) {
      asleep = { who: one, ms, times }
      one.nextMs = real.now + ms
      line.sleep(one === leader ? 'host' : 'guest')
    },
    async pass(ms = 500) {
      const until = real.now + ms
      while (real.now < until) {
        const next = leader.nextMs < guest.nextMs ? leader : guest
        const before = Math.floor(real.now / 80)
        real.now = Math.max(real.now, next.nextMs)
        line.deliver()
        frame(next)
        // Its first frame comes before what has waited for it.
        if (next === asleep?.who && --asleep.times > 0) next.nextMs = real.now + asleep.ms
        else if (next === asleep?.who) {
          asleep = null
          line.sleep(null)
          line.deliver()
        }
        heard()
        if (Math.floor(real.now / 80) !== before) await settled()
      }
    },
    hero: ({ game }: { game: Game }, playerId: string) => heroOf(game.scene(), playerId) as Actor | null,
    /** On which tile the leader's and the guest's hero are, at that device. */
    tiles: ({ game }: { game: Game }) =>
      [ME, GUEST].map((playerId) => {
        const hero = heroOf(game.scene(), playerId)
        return hero && tileOf(hero)
      }),
  }
  await rig.pass(600 + 10 * (weather.delayMs ?? 0))
  return rig
}

export type TwoPlayed = Awaited<ReturnType<typeof playTwo>>

/** The guest goes through a door to `targetMapId`, from the map their hero is on at the leader. */
export async function throughDoor(rig: TwoPlayed, targetMapId: string): Promise<void> {
  const from = livingMaps(rig.leader.game.scene().engine).find((map) => heroOf(map, GUEST))
  const door = { targetMapId, targetTileX: 6, targetTileY: 6, playerId: GUEST }
  if (from) mapEventsOf(from)?.emit(EngineEvent.TELEPORT_REQUESTED, door)
  // The map comes when it comes, and the clock here is the rig's: no more than ten seconds of it.
  for (let i = 0; i < 100 && rig.guest.game.engine.currentMapId !== targetMapId; i++) await rig.pass(100)
  await rig.pass(600)
}

/** An engine of the app hears a door itself; the one of the rig is put together by hand. */
export function hearDoors({ leader }: TwoPlayed): void {
  const { engine } = leader.game
  const { loader } = engine as unknown as { loader: ProjectLoader }
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => loader.teleport(door))
}
