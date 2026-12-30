/** "Runaway Harvest" with people who come and go all the time, in every way there is, while everybody walks about and presses what they like. */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons, Keys, Logger } from 'excalibur'
import { PlayerComponent } from '../components/index.ts'
import { isPlayerBusy } from '../services/player-busy.ts'
import { EngineEvent } from '../types/index.ts'
import { wholeGame } from '../utils/shipped-game.fixture.ts'
import { sourceOf, worked } from './play-along-rig.ts'
import { DOM_AVAILABLE, openProject } from './played-project.ts'

/** So often somebody comes or goes. */
const TIMES = 200
const PAGES = new Set(['come-in', 'whose-pad', 'players', 'player-stops', 'pause'])

/** Numbers that look like chance and are the same every time. */
function chance(seed: number) {
  let now = seed
  return (below: number): number => {
    now = (now * 48271) % 2147483647
    return now % below
  }
}

async function harvest(seed: number) {
  Logger.getInstance().clearAppenders()
  const { project, maps } = wholeGame('harvest')
  const game = await worked(
    await openProject(project, Object.fromEntries(maps.map((map) => [map.id, map]))),
    project.startup.initialMapId ?? maps[0].id,
    4,
  )
  // Each of another make: one that wakes is known by it.
  for (let place = 0; place < 5; place++) game.hold(place, [], [0, 0], `make ${place}`)
  const roll = chance(seed)
  const kept = new Map<string, string>()
  /** What is theirs: with what they left the last time, when they were not back for long enough to get it. */
  const bagOf = (playerId: string) => {
    const { bag = {}, gold = 0, equipped, leftThings } = game.engine.getRuntimeSnapshot()?.players[playerId] ?? {}
    const all = { ...bag }
    for (const [itemId, qty] of Object.entries(leftThings?.bag ?? {})) all[itemId] = (all[itemId] ?? 0) + qty
    const worn = { ...equipped, ...leftThings?.equipped }
    return JSON.stringify([Object.entries(all).sort(), gold + (leftThings?.gold ?? 0), worn])
  }
  /** What there is in all bags and purses together, also of those who are away. */
  const everything = () => {
    const sum: Record<string, number> = { gold: 0 }
    for (const { bag, gold } of Object.values(game.engine.getRuntimeSnapshot()?.players ?? {})) {
      sum.gold += gold
      for (const [itemId, qty] of Object.entries(bag)) sum[itemId] = (sum[itemId] ?? 0) + qty
    }
    return JSON.stringify(Object.entries(sum).sort())
  }
  const heroes = () =>
    game
      .heroes()
      .filter((one) => one.isActive)
      .map((one) => one.get(PlayerComponent)?.playerId ?? '')
      .sort()
  const people = () =>
    game.engine.seats.length > 1 ? game.engine.seats.map(({ playerId }) => playerId).sort() : ['local']
  /** Everybody goes somewhere and presses something for a while. */
  const wander = async () => {
    game.held.clear()
    for (const key of [Keys.W, Keys.A, Keys.S, Keys.D, Keys.Up, Keys.Down, Keys.Left, Keys.Right, Keys.F, Keys.Enter]) {
      if (roll(3) === 0) game.held.add(key)
    }
    game.pads.forEach((pad, place) => {
      const isTheirs = game.engine.seats.some(({ source }) => sourceOf(source) === `pad ${place}`)
      if (pad)
        game.hold(
          place,
          isTheirs && roll(3) === 0 ? [Buttons.Face1] : [],
          isTheirs ? [roll(3) - 1, roll(3) - 1] : [0, 0],
        )
    })
    game.frame(6 + roll(20))
    await game.arrived()
    game.held.clear()
    game.pads.forEach((pad, place) => void (pad && game.hold(place)))
    game.frame(2)
  }
  const doors = JSON.stringify(maps).match(/"targetMapId":"[^"]+","targetTileX":\d+,"targetTileY":\d+/g) ?? []
  /** Through one of the doors of the game, whoever opened it. */
  const go = async () => {
    const playerId = people()[roll(people().length)]
    const to = JSON.parse(`{${doors[roll(doors.length)]}}`)
    game.engine.mapEvents?.emit(EngineEvent.TELEPORT_REQUESTED, { ...to, playerId })
    await game.arrived()
    game.frame(2)
  }
  /** Out of whatever menu the wandering opened, so that somebody can pause. */
  const out = () => {
    for (let i = 0; i < 6 && game.pageId() !== null; i++)
      game.press('keys', PAGES.has(game.pageId() ?? '') ? 'pause' : 'back')
  }
  const openPlayers = (): boolean => {
    out()
    game.press('keys', 'pause')
    if (game.pageId() !== 'pause') return false
    game.pick('keys', 'players')
    return true
  }
  const freePlace = () =>
    [0, 1, 2, 3, 4].find(
      (place) => !game.engine.seats.some(({ source }) => source.kind === 'gamepad' && source.place === place),
    ) ?? 5
  const comeIn = (): boolean => {
    const place = freePlace()
    if (roll(3) === 0) {
      out()
      game.hold(place, [Buttons.Face1])
      game.frame()
      game.hold(place)
      if (game.pageId() !== 'whose-pad') return false
      game.look()
      game.pick(place, 'new-player')
      return true
    }
    if (!openPlayers()) return false
    if (game.pageId() === 'players') game.pick('keys', 'come-in')
    if (game.rows().includes('halves') && roll(2) === 0) game.pick('keys', 'halves')
    else game.press(place, (['ok', 'down', 'pause'] as const)[roll(3)])
    return true
  }
  const goAway = (): boolean => {
    const others = people().filter((id) => id !== 'local')
    if (!openPlayers()) return false
    const who = others[roll(others.length)]
    kept.set(who, bagOf(who))
    game.pick('keys', `player:${who}`)
    game.press('keys', 'up')
    game.press('keys', 'ok')
    return true
  }
  /** Of the pads that play one falls asleep, or wakes. */
  const sleep = () => {
    for (const { source } of game.engine.seats) {
      if (source.kind !== 'gamepad' || roll(4) > 0) continue
      if (source.isMissing) game.hold(source.place)
      else game.pads[source.place] = null
    }
    game.frame(2)
  }
  return { ...game, roll, kept, bagOf, everything, heroes, people, wander, go, comeIn, goAway, sleep }
}

export default async () => {
  await describe('people who come and go all the time', async () => {
    if (!DOM_AVAILABLE) return

    await it(
      'lose nothing for good, and nobody plays without a hero nor stands there without a player',
      async () => {
        const game = await harvest(4711)
        const wrong: string[] = []
        const seen = { came: 0, went: 0, back: 0, maps: new Set<string>(), sources: new Set<string>() }
        for (let round = 0; seen.came + seen.went < TIMES && round < 3 * TIMES; round++) {
          await game.wander()
          if (game.roll(4) === 0) game.sleep()
          if (game.roll(8) === 0) await game.go()
          const before = game.people()
          const things = game.everything()
          const isFull = before.length === 4
          const comes = before.length === 1 || (!isFull && game.roll(2) === 0)
          if (!(comes ? game.comeIn() : game.goAway())) continue
          game.frame(3)
          const now = game.people()
          if (now.length !== before.length + (comes ? 1 : -1)) wrong.push(`${round}: ${before} became ${now}`)
          if (String(game.heroes()) !== String(now)) wrong.push(`${round}: ${now} play, ${game.heroes()} are there`)
          if (game.everything() !== things) wrong.push(`${round}: ${things} became ${game.everything()}`)
          const newcomer = comes ? now.find((id) => !before.includes(id)) : undefined
          if (newcomer) {
            const had = game.kept.get(newcomer)
            // In the middle of a text what they left comes back only after it.
            const isBack = had !== undefined && !isPlayerBusy(game.scene())
            if (isBack) seen.back++
            const isOwed = game.engine.getRuntimeSnapshot()?.players[newcomer]?.leftThings !== undefined
            if (isBack && isOwed) wrong.push(`${round}: ${newcomer} is still owed something`)
            if (isBack && had !== game.bagOf(newcomer))
              wrong.push(`${round}: ${newcomer} had ${had}, not ${game.bagOf(newcomer)}`)
            // Something to lose the next time.
            game.engine.mapEvents?.emit(EngineEvent.GOLD_CHANGE_REQUESTED, {
              amount: 1 + game.roll(5),
              playerId: newcomer,
            })
            game.frame()
          }
          seen[comes ? 'came' : 'went']++
          seen.maps.add(game.engine.currentMapId ?? '')
          for (const { source } of game.engine.seats)
            seen.sources.add(source.kind === 'gamepad' ? 'pad' : sourceOf(source))
        }
        expect(wrong).toStrictEqual([])
        expect(seen.came + seen.went).toBe(TIMES)
        expect(seen.back).toBeGreaterThan(TIMES / 5)
        expect([...seen.sources].sort()).toStrictEqual(['left', 'pad', 'right', 'whole'])
        expect(seen.maps.size > 4).toBe(true)
      },
      { timeout: 60000 },
    )
  })
}
