/** Somebody plays along from another device: two whole engines, each at its own frames. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, CollisionType } from 'excalibur'
import {
  ControlLockComponent,
  HeroMarkComponent,
  HudStateComponent,
  LedBodyComponent,
  LooksOnComponent,
  MenuHandComponent,
  MenuIntentComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  SitsOutComponent,
  StatsRuntimeComponent,
  TileTransformComponent,
  TouchInputComponent,
} from '../components/index.ts'
import { dice } from '../play-line/made-up-line.fixture.ts'
import { HANDS_KIND } from '../play-line/hands.ts'
import { PAST_TOLD_MS } from '../play-line/hands-in.ts'
import { NO_NEWS_MS, type OwnHero } from '../play-line/own-hero.ts'
import { AWAY_MS } from '../play-line/run-leader.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { heroesPlayedHere } from '../services/whose-eyes.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { SITS_OUT_MS } from '../services/sitting-out.ts'
import { HEALTH_SLOT } from '../systems/stats.system.ts'
import { EngineEvent } from '../types/index.ts'
import { isShared } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { ME, tileOf } from './two-heroes-rig.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'

type Rig = Awaited<ReturnType<typeof playTwo>>
const RIGHT = { moveX: 1, moveY: 0 }
const DOWN = { moveX: 0, moveY: 1 }

const hero = (rig: Rig, at: 'leader' | 'guest', playerId = GUEST): Actor => {
  const found = rig.hero(rig[at], playerId)
  if (!found) throw new Error(`${playerId} has no hero at the ${at}`)
  return found
}
/** How far the guest's hero is at one device from where the other has them. */
const apart = (rig: Rig) => {
  const [here, there] = [hero(rig, 'guest').pos, hero(rig, 'leader').pos]
  return Math.hypot(here.x - there.x, here.y - there.y)
}
/** How far a frame moves the guest's hero at their own device from now on, more than anybody walks in that time. */
function longestJump(rig: Rig) {
  let most = 0
  let last = { ...pos(rig), at: rig.now }
  rig.eachFrame(() => {
    if (!rig.hero(rig.guest, GUEST)) return
    const now = { ...pos(rig), at: rig.now }
    if (now.x === last.x && now.y === last.y) return
    most = Math.max(most, Math.hypot(now.x - last.x, now.y - last.y) - (now.at - last.at) * 0.096)
    last = now
  })
  return () => most
}
const pos = (rig: Rig) => {
  const { x, y } = hero(rig, 'guest').pos
  return { x, y }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('somebody who plays along from another device', async () => {
    await it('has a hero of their own on both, with their number', async () => {
      const rig = await playTwo()
      expect([rig.along.plays, rig.along.problem]).toStrictEqual([GUEST, null])
      expect(rig.tiles(rig.guest)).toStrictEqual(rig.tiles(rig.leader))
      for (const at of ['leader', 'guest'] as const) {
        expect([ME, GUEST].map((id) => hero(rig, at, id).get(HeroMarkComponent)?.number)).toStrictEqual([1, 2])
      }
      expect(SessionState.get(rig.guest.game.scene(), LooksOnComponent)?.plays).toBe(GUEST)
    })

    await it('sees their hero go at once, however long the line takes, and the leader has them there a little later', async () => {
      const rig = await playTwo({ weather: { delayMs: 150 } })
      const [from, there] = [pos(rig).x, hero(rig, 'leader').pos.x]
      rig.guest.wish = RIGHT
      await rig.pass(50)
      expect(pos(rig).x).toBeGreaterThan(from + 1)
      expect(hero(rig, 'leader').pos.x).toBe(there)
      await rig.pass(450)
      rig.guest.wish = {}
      await rig.pass(800)
      expect(pos(rig).x).toBeGreaterThan(from + 40)
      expect(apart(rig)).toBeLessThan(0.3)
      // Nobody else's hero has moved by it.
      expect(rig.tiles(rig.leader)[0]).toStrictEqual([5, 5])
    })

    for (const [guestFps, leaderFps] of [
      [60, 60],
      [30, 144],
      [144, 30],
    ]) {
      await it(`is where the leader has them, among walls too, with ${guestFps} frames there and ${leaderFps} here`, async () => {
        const roll = dice(11)
        const walls: [number, number][] = []
        for (let i = 0; i < 24 * 24; i++) {
          const [x, y] = [i % 24, Math.floor(i / 24)]
          if (roll() < 0.12 && Math.hypot(x - 12, y - 12) > 2) walls.push([x, y])
        }
        const weather = { delayMs: 75, jitterMs: 12, loss: 0.02, seed: 4 }
        const rig = await playTwo({ size: [24, 24], start: [12, 12], walls, guestFps, leaderFps, weather })
        const offs: number[] = []
        const { own } = rig.along as unknown as { own: OwnHero }
        Object.assign(own, { onOff: (px: number) => offs.push(px) })
        for (let i = 0; i < 25; i++) {
          const angle = (Math.floor(roll() * 8) * Math.PI) / 4
          rig.guest.wish = { moveX: Math.cos(angle), moveY: Math.sin(angle) }
          await rig.pass(150 + roll() * 500)
        }
        // A step of the walk is 1.6 px, and to be off by one now and then nobody sees.
        expect(Math.max(0, ...offs)).toBeLessThan(5)
        rig.guest.wish = {}
        await rig.pass(800)
        expect(apart(rig)).toBeLessThan(0.3)
      })
    }

    for (const [guestFps, leaderFps] of [
      [60, 60],
      [30, 144],
      [144, 30],
    ]) {
      await it(`agrees with the leader to a part of a pixel in the open and at the edge of the map, ${guestFps} and ${leaderFps}`, async () => {
        const rig = await playTwo({
          guestFps,
          leaderFps,
          isSmooth: true,
          leaderUneven: 0.6,
          weather: { delayMs: 25, seed: 3 },
        })
        const offs: number[] = []
        const { own } = rig.along as unknown as { own: OwnHero }
        Object.assign(own, { onOff: (px: number) => offs.push(px) })
        const roll = dice(2)
        for (let i = 0; i < 30; i++) {
          const angle = (Math.floor(roll() * 8) * Math.PI) / 4
          rig.guest.wish = { moveX: Math.cos(angle), moveY: Math.sin(angle) }
          await rig.pass(150 + roll() * 700)
        }
        expect(Math.max(0, ...offs)).toBeLessThan(0.8)
      })
    }

    await it('comes past a wall that is between them and where the leader has them', async () => {
      const rig = await playTwo({ walls: [[7, 5]], weather: { delayMs: 150 } })
      const there = hero(rig, 'leader')
      arriveAt(
        {
          scene: rig.leader.game.scene(),
          mapResource: rig.leader.game.scene().mapResource,
          events: rig.leader.game.scene().mapEvents,
        },
        there,
        { tileX: 7, tileY: 4 },
      )
      await rig.pass(800)
      expect(apart(rig)).toBeLessThan(0.3)
      // Little by little, so no word of the leader is far from the one before.
      there.body.collisionType = CollisionType.PreventCollision
      const to = there.pos.y + 28
      rig.eachFrame(() => {
        there.pos.y = Math.min(to, there.pos.y + 1)
      })
      await rig.pass(2000)
      expect(there.pos.y).toBe(to)
      expect(apart(rig)).toBeLessThan(0.3)
    })

    await it('stops at the wall that stops them where the run is led, though they were past it here', async () => {
      const wall: [number, number] = [6, 5]
      const rig = await playTwo({ size: [24, 12], start: [9, 5], walls: [wall], weather: { delayMs: 150 } })
      rig.guest.wish = { moveX: -1, moveY: 0 }
      await rig.pass(1500)
      const stopped = pos(rig).x
      expect([tileOf(hero(rig, 'leader'))[0], apart(rig) < 0.3]).toStrictEqual([wall[0] + 1, true])
      hero(rig, 'guest').pos.x -= 40
      // The button stays down the whole time.
      await rig.pass(1500)
      expect(Math.abs(hero(rig, 'leader').pos.x - stopped)).toBeLessThan(0.3)
      expect(apart(rig)).toBeLessThan(0.3)
    })

    await it('looks the way they turned last, however short they held it', async () => {
      const rig = await playTwo({ guestFps: 144, leaderFps: 30 })
      const seen: string[] = []
      const roll = dice(6)
      for (let i = 0; i < 40; i++) {
        const [x, y] = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ][i % 4]
        rig.guest.wish = { moveX: -x, moveY: -y }
        await rig.pass(30 + roll() * 16)
        rig.guest.wish = { moveX: x, moveY: y }
        await rig.pass(7)
        rig.guest.wish = {}
        await rig.pass(300)
        const [here, there] = (['guest', 'leader'] as const).map(
          (at) => hero(rig, at).get(PlayerActorComponent)?.facing,
        )
        if (here !== there) seen.push(`${x},${y}: ${here} here, ${there} there`)
      }
      expect(seen).toStrictEqual([])
    })

    await it('looks the way the leader has them, when a scene took the hero there while they turned here', async () => {
      const rig = await playTwo({ weather: { delayMs: 150 } })
      const looks = () => (['guest', 'leader'] as const).map((at) => hero(rig, at).get(PlayerActorComponent)?.facing)
      rig.guest.wish = DOWN
      await rig.pass(100)
      rig.guest.wish = {}
      await rig.pass(800)
      expect(looks()).toStrictEqual(['down', 'down'])
      const scene = rig.leader.game.scene()
      SessionState.set(scene, new ControlLockComponent())
      rig.guest.wish = RIGHT
      await rig.pass(100)
      rig.guest.wish = {}
      expect(looks()).toStrictEqual(['right', 'down'])
      await rig.pass(300)
      SessionState.unset(scene, ControlLockComponent)
      await rig.pass(1000)
      expect(looks()).toStrictEqual(['down', 'down'])
      // What they do from now on counts again.
      rig.guest.wish = RIGHT
      await rig.pass(100)
      rig.guest.wish = {}
      await rig.pass(800)
      expect(looks()).toStrictEqual(['right', 'right'])
    })

    await it('plays their hero with all they have, whoever else sits at their device', async () => {
      const rig = await playTwo({ isGuestShared: true })
      const from = pos(rig).x
      rig.guest.wish = RIGHT
      await rig.pass(500)
      expect(pos(rig).x).toBeGreaterThan(from + 30)
      expect(hero(rig, 'leader').pos.x).toBeGreaterThan(from + 20)
    })

    await it('goes through a door with the others and plays on there', async () => {
      const rig = await playTwo()
      const { engine } = rig.leader.game
      let first: Actor | null = null
      let cameTo = ''
      rig.eachFrame(() => {
        if (first || rig.guest.game.engine.currentMapId !== 'cave') return
        first = rig.hero(rig.guest, GUEST)
        if (first) cameTo = `${tileOf(first)}`
      })
      await engine.loadMap('cave', { keepRuntimeMode: true, spawnOverride: { tileX: 9, tileY: 9, facing: 'right' } })
      await rig.pass(800)
      // Where they stood from the first frame on, and not where a run would begin.
      expect(cameTo).toBe(`${rig.tiles(rig.leader)[1]}`)
      expect(rig.guest.game.engine.currentMapId).toBe('cave')
      expect(rig.tiles(rig.guest)).toStrictEqual(rig.tiles(rig.leader))
      const from = pos(rig).y
      rig.guest.wish = DOWN
      await rig.pass(400)
      rig.guest.wish = {}
      await rig.pass(500)
      expect(pos(rig).y).toBeGreaterThan(from + 25)
      expect(apart(rig)).toBeLessThan(0.3)
    })

    await it('only looks on where the game has no room for one more, or is for one', async () => {
      for (const players of [1, 2]) {
        const rig = await playTwo({ players })
        const second = await playTwo({ players })
        expect(rig.along.plays).toBe(players === 1 ? null : GUEST)
        expect(rig.along.isLooking).toBe(true)
        second.leave()
        if (players === 1) expect(rig.hero(rig.leader, GUEST)).toBe(null)
      }
      // Two seats, and one of them has somebody at the leader's own device.
      const rig = await playTwo({ players: 2 })
      rig.leave()
      await rig.pass(100)
      rig.leader.game.engine.setSeats([
        { playerId: ME, source: { kind: 'keyboard', part: 'whole' } },
        { playerId: GUEST, source: { kind: 'gamepad', place: 0 } },
      ])
      rig.leader.game.engine.together.lead(rig.line.host)
      const again = rig.guest.game.engine.together.playAlong(rig.line.guest)
      await rig.pass(800)
      expect([again.plays, again.isLooking]).toStrictEqual([null, true])
    })
  })

  await describe('the device that leads', async () => {
    await it('does not count them among those who play at it', async () => {
      const rig = await playTwo({ size: [40, 12] })
      const scene = rig.leader.game.scene()
      expect(heroesPlayedHere(scene).map((one) => one === hero(rig, 'leader', ME))).toStrictEqual([true])
      expect(isShared(rig.leader.game.engine.seats)).toBe(false)
      expect(heroesPlayedHere(rig.guest.game.scene()).map((one) => one === hero(rig, 'guest'))).toStrictEqual([true])
      // Out of the picture of the leader, which holds nobody but its own, and nobody brings them back.
      rig.guest.wish = RIGHT
      await rig.pass(5500)
      rig.guest.wish = {}
      await rig.pass(9000)
      expect(tileOf(hero(rig, 'leader'))[0]).toBeGreaterThan(33)
      expect(rig.tiles(rig.leader)[0]).toStrictEqual([5, 5])
    })

    await it('leaves every device to the one who plays there, and its menus too', async () => {
      const rig = await playTwo()
      const scene = rig.leader.game.scene()
      rig.leader.wish = RIGHT
      rig.guest.wish = { ...DOWN, actionHeld: true, attackHeld: true }
      let heard = false
      rig.eachFrame(() => {
        const menus = SessionState.get(scene, MenuIntentComponent)
        heard ||= menus?.confirmHeld === true || menus?.menuY !== 0
      })
      await rig.pass(400)
      expect(heard).toBe(false)
      expect(hero(rig, 'leader', ME).pos.x).toBeGreaterThan(5.5 * 16 + 20)
      rig.leader.wish = {}
      // Whoever pauses there works the menu with all they have, not with one hand of several.
      rig.leader.game.engine.pauseRun()
      await rig.pass(300)
      expect(SessionState.get(scene, MenuHandComponent)).toBe(null)
      expect(heard).toBe(false)
      expect(SessionState.get(scene, TouchInputComponent)).not.toBe(null)
    })

    await it('lets a hero stand it hears nothing of, takes them off the map, and has them back with what is theirs', async () => {
      const rig = await playTwo({ size: [40, 12] })
      const { engine } = rig.leader.game
      engine.setBagItem(GUEST, 'apple', 1)
      rig.guest.wish = RIGHT
      await rig.pass(400)
      rig.line.cut(true)
      const [there, here] = [hero(rig, 'leader').pos.x, pos(rig).x]
      await rig.pass(NO_NEWS_MS + 100)
      const [stoodThere, stoodHere] = [hero(rig, 'leader').pos.x, pos(rig).x]
      // Six tiles a second: 0.3 s and what was on the way, and 0.5 s.
      expect(stoodThere - there).toBeLessThan(96 * 0.42)
      expect(stoodHere - here).toBeLessThan(96 * 0.6)
      await rig.pass(500)
      expect([hero(rig, 'leader').pos.x, pos(rig).x]).toStrictEqual([stoodThere, stoodHere])
      await rig.pass(AWAY_MS)
      expect(rig.hero(rig.leader, GUEST)).toBe(null)
      expect(engine.seats).toHaveLength(2)
      rig.guest.wish = {}
      rig.line.cut(false)
      await rig.pass(1000)
      expect(rig.tiles(rig.guest)).toStrictEqual(rig.tiles(rig.leader))
      expect(engine.getRuntimeSnapshot()?.players[GUEST]?.bag).toStrictEqual({ apple: 1 })
      rig.guest.wish = DOWN
      const from = hero(rig, 'leader').pos.y
      await rig.pass(500)
      expect(hero(rig, 'leader').pos.y).toBeGreaterThan(from + 10)
    })

    await it('walks on at a device that stutters, for the words of the leader only wait to be read', async () => {
      const rig = await playTwo({ size: [40, 12] })
      rig.guest.wish = RIGHT
      await rig.pass(300)
      const [from, most] = [pos(rig).x, longestJump(rig)]
      rig.standStill(rig.guest, 240, 4)
      await rig.pass(4 * 240 + 10)
      // Six tiles a second, and they stood for none of the four frames.
      expect(pos(rig).x - from).toBeGreaterThan(96 * 0.95)
      await rig.pass(1000)
      expect(most()).toBeLessThan(4)
      rig.guest.wish = {}
      await rig.pass(1500)
      expect(apart(rig)).toBeLessThan(1)
    })

    await it('stands on a silent line at four frames a second, too, after 1.25 s', async () => {
      const rig = await playTwo({ size: [40, 12], guestFps: 4, isSmooth: true })
      rig.guest.wish = RIGHT
      await rig.pass(1000)
      rig.line.cut(true)
      const from = pos(rig).x
      await rig.pass(1800)
      const stood = pos(rig).x
      expect(stood - from).toBeGreaterThan(96 * 0.9)
      // Five frames of a quarter of a second at most, and the one they were in.
      expect(stood - from).toBeLessThan(96 * 1.55)
      await rig.pass(1500)
      expect(pos(rig).x).toBe(stood)
    })

    await it('walks them on while it stutters, so they are not put back', async () => {
      const rig = await playTwo({ size: [60, 12] })
      rig.guest.wish = RIGHT
      await rig.pass(300)
      const most = longestJump(rig)
      for (let i = 0; i < 10; i++) {
        rig.standStill(rig.leader, 160, 2)
        await rig.pass(480)
      }
      expect(most()).toBeLessThan(4)
      rig.guest.wish = {}
      await rig.pass(1500)
      expect(apart(rig)).toBeLessThan(1)
    })

    await it('has them stand on a dead line while it stutters, where their last word led', async () => {
      const rig = await playTwo({ size: [60, 12] })
      rig.guest.wish = RIGHT
      await rig.pass(1000)
      rig.line.cut(true)
      const told = pos(rig).x
      for (let i = 0; i < 5; i++) {
        rig.standStill(rig.leader, 240, 2)
        await rig.pass(500)
      }
      const stood = hero(rig, 'leader').pos.x
      expect(stood).toBeLessThan(told + 96 * (PAST_TOLD_MS / 1000) + 2)
      await rig.pass(300)
      expect(hero(rig, 'leader').pos.x).toBe(stood)
    })

    await it('walks nobody by old words when it slept', async () => {
      const rig = await playTwo({ size: [40, 12] })
      rig.guest.wish = RIGHT
      await rig.pass(1000)
      const from = hero(rig, 'leader').pos.x
      rig.line.cut(true)
      rig.standStill(rig.leader, 10_000)
      await rig.pass(10_000 + 600)
      // The step that was asked for before the sleep is still gone.
      expect(hero(rig, 'leader').pos.x - from).toBeLessThan(2)
    })

    await it('goes no step with the old button when the device slept, until it hears of the run', async () => {
      const rig = await playTwo({ size: [40, 12] })
      rig.guest.wish = RIGHT
      await rig.pass(300)
      rig.line.cut(true)
      const from = pos(rig).x
      rig.standStill(rig.guest, 10_000)
      await rig.pass(10_000 + 400)
      // The step that was asked for before the sleep is still gone.
      expect(pos(rig).x - from).toBeLessThan(2)
    })

    await it('has their seat for the next one once they are gone for good', async () => {
      const rig = await playTwo()
      rig.line.hangUp()
      await rig.pass(100)
      expect(rig.hero(rig.leader, GUEST)).toBe(null)
      expect(rig.leader.game.engine.seats).toStrictEqual([])
    })

    await it('walks nobody by keys that belong to another scene, or to somebody who only looks on', async () => {
      const rig = await playTwo()
      const from = hero(rig, 'leader').pos.x
      const ways = [{ atMs: 0, turn: 0, strength: 8 }]
      const never = { count: 0, atMs: 0 }
      for (let i = 0; i < 20; i++) {
        const payload = { scene: 7, atMs: 1e6 + i * 50, ways, action: never, attack: never }
        rig.line.guest.sendFast({ kind: HANDS_KIND, payload })
        await rig.pass(50)
      }
      expect(hero(rig, 'leader').pos.x).toBe(from)
      rig.guest.game.engine.together.lookOn(rig.line.guest)
      await rig.pass(500)
      expect(rig.hero(rig.leader, GUEST)).toBe(null)
      expect(rig.hero(rig.guest, ME)).not.toBe(null)
    })
  })

  await describe('a hero who is played at another device', async () => {
    await it('stands with the word that a scene has begun, and goes on when it is over', async () => {
      const rig = await playTwo()
      const scene = rig.leader.game.scene()
      rig.guest.wish = RIGHT
      await rig.pass(400)
      SessionState.set(scene, new ControlLockComponent())
      const most = longestJump(rig)
      const at = pos(rig).x
      await rig.pass(200)
      const stood = pos(rig).x
      // 50 ms on the way, and not the 100 ms more the picture takes.
      expect(stood - at).toBeLessThan(96 * 0.1)
      await rig.pass(400)
      expect(apart(rig)).toBeLessThan(0.3)
      SessionState.unset(scene, ControlLockComponent)
      await rig.pass(500)
      expect(pos(rig).x).toBeGreaterThan(stood + 10)
      expect(most()).toBeLessThan(4)
    })

    await it('goes on when the scene was over before their map stood here', async () => {
      const rig = await playTwo()
      const { engine } = rig.leader.game
      const { loader } = rig.guest.game.engine as unknown as { loader: ProjectLoader }
      const show = loader.lookOn.bind(loader)
      let stands = () => {}
      let isBuilding = false
      // A slow device: the leader goes on while it builds the map.
      loader.lookOn = async (start) => {
        isBuilding = true
        await new Promise<void>((resolve) => {
          stands = resolve
        })
        await show(start)
      }
      await engine.loadMap('cave', { keepRuntimeMode: true, spawnOverride: { tileX: 5, tileY: 5, facing: 'right' } })
      SessionState.set(rig.leader.game.scene(), new ControlLockComponent())
      await rig.pass(400)
      expect(isBuilding).toBe(true)
      SessionState.unset(rig.leader.game.scene(), ControlLockComponent)
      await rig.pass(300)
      stands()
      await rig.pass(400)
      const from = pos(rig).x
      rig.guest.wish = RIGHT
      await rig.pass(400)
      expect(pos(rig).x).toBeGreaterThan(from + 25)
      expect(hero(rig, 'leader').pos.x).toBeGreaterThan(from + 10)
    })

    await it('goes where a scene walks them, without a jump, and is their own again after it', async () => {
      const rig = await playTwo()
      const { game } = rig.leader
      rig.guest.wish = RIGHT
      await rig.pass(300)
      const most = longestJump(rig)
      const steps = [{ kind: 'walk', dir: 'down', tiles: 3 }] as const
      const route = startMoveRoute(game.scene(), hero(rig, 'leader'), steps)
      expect(route).not.toBe(null)
      await rig.pass(400)
      expect(hero(rig, 'guest').has(LedBodyComponent)).toBe(true)
      rig.guest.wish = {}
      await rig.pass(1600)
      expect(hero(rig, 'guest').has(LedBodyComponent)).toBe(false)
      expect(apart(rig)).toBeLessThan(0.3)
      expect(most()).toBeLessThan(4)
      rig.guest.wish = RIGHT
      const from = pos(rig).x
      await rig.pass(100)
      expect(pos(rig).x).toBeGreaterThan(from + 3)
    })

    await it('runs into people where they are, and not where the late picture still has them', async () => {
      const granny = [
        { type: 'movement', tilesPerSec: 3 },
        { type: 'npc-route', waypoints: [], behavior: 'wander' },
        { type: 'collision' },
      ]
      const rig = await playTwo({ things: [{ id: 'granny', at: [9, 9], components: granny }] })
      const holds = (at: 'leader' | 'guest') => {
        const body = rig[at].game
          .entities()
          .find((one) => one.isActive && one.get(PlacementIdComponent)?.id === 'granny')
        const { tileX, tileY } = body?.get(TileTransformComponent) ?? {}
        return `${tileX},${tileY}`
      }
      const changes = { leader: [] as [string, number][], guest: [] as [string, number][] }
      rig.eachFrame(() => {
        for (const at of ['leader', 'guest'] as const) {
          if (changes[at].at(-1)?.[0] !== holds(at)) changes[at].push([holds(at), rig.now])
        }
      })
      await rig.pass(8000)
      const late = changes.guest.slice(1).map(([tile, atMs]) => {
        const there = changes.leader.findLast(([held, since]) => held === tile && since <= atMs)
        return atMs - (there?.[1] ?? Number.NEGATIVE_INFINITY)
      })
      expect(late.length).toBeGreaterThan(2)
      // 50 ms on the way and 50 between two states; the picture is 150 behind at least.
      expect(Math.max(...late)).toBeLessThan(140)
    })

    await it('waits in a pause however long it is, and goes on after it', async () => {
      const rig = await playTwo()
      const { engine } = rig.leader.game
      engine.pauseRun()
      const at = pos(rig).x
      rig.guest.wish = RIGHT
      await rig.pass(AWAY_MS + 1500)
      expect(pos(rig).x).toBeLessThan(at + 12)
      expect(rig.hero(rig.leader, GUEST)).not.toBe(null)
      engine.resumeRun()
      await rig.pass(600)
      rig.guest.wish = {}
      await rig.pass(600)
      expect(pos(rig).x).toBeGreaterThan(at + 20)
      expect(apart(rig)).toBeLessThan(0.3)
    })

    await it('goes on with the word that the pause is over, and not with the one after it', async () => {
      const rig = await playTwo({ leaderFps: 2 })
      rig.leader.game.engine.pauseRun()
      await rig.pass(2500)
      const at = pos(rig).x
      rig.guest.wish = RIGHT
      rig.leader.game.engine.resumeRun()
      const toldAt = rig.leader.nextMs
      while (pos(rig).x < at + 1 && rig.now < toldAt + 2000) await rig.pass(10)
      // The way, and a picture that is 100 ms late. The next word comes half a second after this one.
      expect(rig.now - toldAt).toBeLessThan(300)
    })

    await it('sees somebody who stands in a wall where they stand', async () => {
      const rig = await playTwo({
        walls: [
          [9, 9],
          [9, 10],
          [10, 9],
        ],
      })
      const { scene } = rig.leader.game
      const world = { scene: scene(), mapResource: scene().mapResource, events: scene().mapEvents }
      const theirs = hero(rig, 'leader', ME)
      arriveAt(world, theirs, { tileX: 9, tileY: 9 })
      // Walls are there only where somebody walks.
      rig.guest.wish = { moveX: 1, moveY: 1 }
      await rig.pass(900)
      const shown = hero(rig, 'guest', ME)
      expect([shown.pos.x, shown.pos.y]).toStrictEqual([theirs.pos.x, theirs.pos.y])
    })

    await it('is there at once when the leader puts them elsewhere', async () => {
      const rig = await playTwo()
      const { scene } = rig.leader.game
      const world = { scene: scene(), mapResource: scene().mapResource, events: scene().mapEvents }
      arriveAt(world, hero(rig, 'leader'), { tileX: 9, tileY: 9 })
      await rig.pass(300)
      expect(tileOf(hero(rig, 'guest'))).toStrictEqual([9, 9])
      expect(apart(rig)).toBeLessThan(0.3)
    })

    for (const [who, playerId] of [
      ['their own hero', GUEST],
      ['the hero of the leader', ME],
    ]) {
      await it(`does not see ${who} sit out, and sees them back at once where the leader has them`, async () => {
        const rig = await playTwo({ getsUp: false, weather: { delayMs: 75 } })
        const { scene, engine } = rig.leader.game
        const [there, here] = [hero(rig, 'leader', playerId), hero(rig, 'guest', playerId)]
        const isMarked = () => here.has(HeroMarkComponent)
        const row = () => {
          const value = SessionState.get(rig.guest.game.scene(), HudStateComponent)?.values.get(HEALTH_SLOT)
          return typeof value === 'object' && 'rows' in value
            ? value.rows.find(({ number }) => number === (playerId === ME ? 1 : 2))
            : null
        }
        expect([here.graphics.isVisible, isMarked()]).toStrictEqual([true, true])
        engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId }, amount: 9 })
        await rig.pass(400)
        expect([here.has(SitsOutComponent), here.graphics.isVisible, isMarked()]).toStrictEqual([true, false, false])
        expect(row()?.rests).toBe(3)
        const left = here.get(SitsOutComponent)?.leftMs ?? 0
        expect([left > 7000, left <= SITS_OUT_MS]).toStrictEqual([true, true])

        // Whatever the guest presses, nobody walks who is not there.
        const from = pos(rig)
        if (playerId === GUEST) rig.guest.wish = RIGHT
        await rig.pass(500)
        rig.guest.wish = {}
        expect(pos(rig)).toStrictEqual(from)

        // Unseen they may be anywhere; they come back beside the other one.
        const world = { scene: scene(), mapResource: scene().mapResource, events: scene().mapEvents }
        arriveAt(world, there, { tileX: 9, tileY: 9 })
        await rig.pass(500)
        expect(tileOf(here)).toStrictEqual([9, 9])
        const offs: number[] = []
        rig.eachFrame(() => {
          if (!here.graphics.isVisible || !there.graphics.isVisible) return
          offs.push(Math.hypot(here.pos.x - there.pos.x, here.pos.y - there.pos.y))
        })
        const rest = there.get(SitsOutComponent)
        if (rest) rest.leftMs = 1
        await rig.pass(500)
        expect([here.has(SitsOutComponent), here.graphics.isVisible, isMarked()]).toStrictEqual([false, true, true])
        expect(offs.length).toBeGreaterThan(5)
        expect(Math.max(...offs)).toBeLessThan(0.3)
        expect(row()).toStrictEqual({ number: playerId === ME ? 1 : 2, filled: 3, total: 5 })

        // And their player has them in the hand again.
        const back = pos(rig).y
        rig.guest.wish = DOWN
        await rig.pass(500)
        expect(pos(rig).y).toBeGreaterThan(back + 20)
      })
    }

    await it('falls where they are and is gone from there, though the leader has them beside the others by then', async () => {
      const rig = await playTwo({ getsUp: false, weather: { delayMs: 75 } })
      rig.guest.wish = RIGHT
      await rig.pass(700)
      const mine = hero(rig, 'guest')
      let [last, most] = [pos(rig), 0]
      rig.eachFrame(() => {
        const now = pos(rig)
        if (mine.graphics.isVisible) most = Math.max(most, Math.hypot(now.x - last.x, now.y - last.y))
        last = now
      })
      rig.leader.game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId: GUEST }, amount: 9 })
      await rig.pass(500)
      rig.guest.wish = {}
      expect(mine.graphics.isVisible).toBe(false)
      expect(tileOf(mine)[0]).toBeLessThan(7)
      // Three tiles it is to there; the longest frame of a walk is 7 px.
      expect(most).toBeLessThan(10)
    })

    await it('sees and hears their own swing at once and once, and whom it hits is what the leader says', async () => {
      const enemy = [
        { type: 'visual', spriteSetId: 'none', spriteId: 0 },
        { type: 'stats', maxHp: 9 },
        { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 0 },
        { type: 'hurtbox' },
        { type: 'collision' },
      ]
      // Their hero comes in one tile right of the leader's.
      const things = [{ id: 'pea', at: [7, 5] as const, components: enemy }]
      const rig = await playTwo({ things, weather: { delayMs: 150 } })
      const said: Record<string, number[]> = {}
      for (const at of ['leader', 'guest'] as const) {
        const { events } = rig[at].game.engine
        const note = (what: string) => {
          const name = `${what} at the ${at}`
          said[name] = [...(said[name] ?? []), rig.now]
        }
        events.on(EngineEvent.ATTACK_SWUNG, ({ playerId }) => note(`swing of ${playerId}`))
        events.on(EngineEvent.DAMAGE_DEALT, () => note('hit'))
      }
      const hearts = (at: 'leader' | 'guest') =>
        rig[at].game
          .scene()
          .world.entities.find((body) => body.get(PlacementIdComponent)?.id === 'pea')
          ?.get(StatsRuntimeComponent)?.hp
      const pressedAt = rig.now
      rig.guest.wish = { attackHeld: true }
      await rig.pass(100)
      expect(Object.keys(said)).toStrictEqual([`swing of ${GUEST} at the guest`])
      expect(said[`swing of ${GUEST} at the guest`][0] - pressedAt).toBeLessThan(80)
      expect(hearts('guest')).toBe(9)
      rig.guest.wish = {}
      await rig.pass(900)
      expect(Object.entries(said).map(([what, times]) => [what, times.length])).toStrictEqual([
        [`swing of ${GUEST} at the guest`, 1],
        [`swing of ${GUEST} at the leader`, 1],
        ['hit at the leader', 1],
        ['hit at the guest', 1],
      ])
      expect([hearts('leader'), hearts('guest')]).toStrictEqual([8, 8])

      // What the leader does is still seen there.
      rig.leader.wish = { attackHeld: true }
      await rig.pass(100)
      rig.leader.wish = {}
      await rig.pass(900)
      expect([said[`swing of ${ME} at the leader`].length, said[`swing of ${ME} at the guest`].length]).toStrictEqual([
        1, 1,
      ])
    })
  })
}
