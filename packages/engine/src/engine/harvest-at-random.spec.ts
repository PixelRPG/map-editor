/**
 * "Runaway Harvest" with people who do whatever comes to their mind: one goes on
 * with the story, the others walk, strike, talk to anybody, answer anything, go
 * through doors, stop and come back. At some point all but the first stop for
 * good, or the first opens the save of all of them alone, and has to get to the end.
 * In `harvestLostLine` the other one plays at another device, whose line breaks
 * again and again: mostly they come back in time, and now and then nobody waits any longer.
 * No door takes them along with the first, so they come after by themselves.
 *
 * The same seeds each time, so that nobody's change is red by chance;
 * `PIXELRPG_SEEDS=100-106` takes others, and `PIXELRPG_AT_RANDOM=harvestFour`
 * only that case. `scripts/random-games.mjs` does so for hours, on CI every night.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  comeAlong,
  company,
  FIRST,
  type Meanwhile,
  readToTheEnd,
  walkNear,
} from '../../../../scripts/browser/harvest-company.mjs'
import { frames, keyboard, look, type PlayedPage, until } from '../../../../scripts/browser/player.mjs'
import { ControlLockComponent } from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { sitsOut } from '../services/heroes.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { isInPlayView } from '../services/play-camera.ts'
import { CONTINUE_ROW } from '../services/menu-build.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { ARRIVED_PAGE } from '../services/save-menu.ts'
import { SaveRefusal } from '../services/save-refusal.ts'
import { isSeatedOverLine } from '../services/seats.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import { DOORS, doorTowards, GAME, playOn, STORY_STEPS } from '../utils/harvest-game.fixture.ts'
import { EngineEvent } from '../types/index.ts'
import type { Seat } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { wholeGame } from '../utils/shipped-game.fixture.ts'
import { farPlayer } from './far-player.fixture.ts'
import { harvestPage } from './harvest-page.fixture.ts'
import { type PageTime, pageTime, sameEachTime } from './page-time.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { FOURTH, SECOND, THIRD } from './seated-rig.ts'
import { tileOf } from './two-heroes-rig.ts'

/** By the name `PIXELRPG_AT_RANDOM` and the nightly run have for them; `scripts/random-games.mjs` reads the names here. */
const CASES = {
  harvestTwo: 2,
  harvestThree: 3,
  harvestFour: 4,
  harvestLostLine: 2,
} as const
type Case = keyof typeof CASES

const OTHERS = [SECOND, THIRD, FOURTH]
const WAYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
/** A desktop, a small window and a phone held upright: the smaller, the sooner somebody is at the edge. */
const SCREENS = [
  { width: 1280, height: 720 },
  { width: 640, height: 360 },
  { width: 360, height: 640 },
] as const
/** A line is gone for this many frames at most (`followLine`), and a little more. */
const LINE_GONE_FRAMES = 630
const LINE_GONE_MS = (LINE_GONE_FRAMES + 60) * 17
const PATIENT = { timeout: 240_000 }

/** What nobody may see for longer than so many frames, of 16 ms each. */
const LIMITS = { 'is not in the picture': 250, 'stands in a wall': 400, 'waits for a list that never ends': 7_500 }
type Fault = keyof typeof LIMITS

/** Minstd: the same numbers for the same seed, on every machine. */
function dice(seed: number) {
  let now = (seed * 48_271) % 2_147_483_647 || 1
  const below = (count: number) => {
    now = (now * 48_271) % 2_147_483_647
    return now % count
  }
  return { below, one: <T>(all: readonly T[]): T => all[below(all.length)] }
}

/** One game to its end. Answers with what nobody may see, and with what happened on the way. */
async function play(seed: number, name: Case): Promise<{ faults: string[]; log: string[] }> {
  let nowMs = 0
  const chance = sameEachTime(seed, () => nowMs)
  const time = pageTime((now) => {
    nowMs = now
    chance.frame()
  })
  try {
    return await playBy(time, seed, name)
  } finally {
    chance.end()
  }
}

async function playBy(time: PageTime, seed: number, name: Case): Promise<{ faults: string[]; log: string[] }> {
  const { below, one } = dice(seed)
  const count = CASES[name]
  const log: string[] = []
  const faults: string[] = []
  const since = new Map<string, number>()
  const longest = new Map<Fault, number>()
  const note = (who: string, fault: Fault, isSo: boolean) => {
    const key = `${who} ${fault}`
    const drawn = isSo ? (since.get(key) ?? 0) + 1 : 0
    since.set(key, drawn)
    longest.set(fault, Math.max(longest.get(fault) ?? 0, drawn))
    if (drawn !== LIMITS[fault]) return
    faults.push(`${key}, on "${game.scene().mapResource.mapData.id}"`)
    throw new Error(faults[0])
  }
  const watch = () => {
    far?.frame()
    followLine()
    const scene = game.scene()
    const isHeld = SessionState.get(scene, ControlLockComponent) !== null
    const isStill = isHeld || isRunPaused(scene)
    for (const { playerId } of game.engine.seats) {
      const hero = game.find(playerId)
      if (!hero || sitsOut(hero)) continue
      const [x, y] = tileOf(hero)
      // Whoever plays at another device has a picture of their own.
      const isSeenHere = !isSeatedOverLine(scene.engine, playerId)
      note(playerId, 'is not in the picture', isSeenHere && !isStill && !isInPlayView(scene, hero.pos))
      note(playerId, 'stands in a wall', !isStill && !isTileOpen(scene.mapResource, x, y, true))
    }
    note('everybody', 'waits for a list that never ends', isHeld)
  }
  let far: ReturnType<typeof farPlayer> | null = null
  /** The frame in which the line breaks, is there again, or nobody waits any longer. */
  let nextOnLine = Number.POSITIVE_INFINITY
  const followLine = () => {
    if (!far || game.drawn() < nextOnLine) return
    if (far.isHere) {
      far.break()
      gone.add(SECOND)
      nextOnLine = game.drawn() + 30 + below(LINE_GONE_FRAMES - 30)
      log.push(`${game.drawn()}: the line breaks`)
      return
    }
    const isBack = below(4) > 0
    if (!isBack) far.giveUp()
    // Whoever is let go knocks again, and is new.
    far.come()
    gone.delete(SECOND)
    nextOnLine = game.drawn() + 600 + below(4000)
    log.push(`${game.drawn()}: ${isBack ? 'they are back' : 'nobody waited, and they come anew'}`)
  }
  const screen = SCREENS[seed % SCREENS.length]
  const game = await harvestPage(4, { time, onFrame: watch, screen })
  const { engine, page, pads, pad } = game

  /** A save of everybody who plays now, once the game lets anybody save: they read to the end and go on with the story till then. `null`: they have come to the end together. */
  const saved = async (all: { settleAll(): Promise<void> }, goOn: () => Promise<void>): Promise<SaveFile | null> => {
    engine.setSaveStore(memorySaves())
    let why = ''
    engine.events.on(EngineEvent.SAVE_FAILED, ({ reason }) => {
      why = reason
    })
    for (let tries = 0; tries < 10; tries++) {
      why = ''
      await all.settleAll()
      if ((await look(page))?.menu?.page.startsWith('ending')) return null
      engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await frames(page, 10)
      const content = await engine.saveStore?.read('1')
      if (content && 'file' in content) return structuredClone(content.file)
      // They are away in the middle of a talk of their own, and the game waits for them. So does the first.
      if (why === SaveRefusal.Away) await until(page, 'whoever is away', () => !isGone(SECOND), LINE_GONE_MS)
      await goOn()
    }
    throw new Error(`The game of all of them cannot be saved: ${why}`)
  }
  /** After a load, the page that says why the hero stands elsewhere. A save of this very game needs none, so it is told also when all goes well. */
  const readWhereOneIs = async () => {
    await frames(page, 2)
    if ((await look(page))?.menu?.page !== ARRIVED_PAGE) return
    const told = `${game.drawn()}: the game says that ${FIRST} is not where they saved`
    log.push(told)
    console.log(`${name} ${seed}: ${told}`)
    await keyboard(page).pick(CONTINUE_ROW)
  }
  const everybody: Seat[] = [
    { playerId: FIRST, source: { kind: 'keyboard', part: 'whole' } },
    ...OTHERS.slice(0, count - 1).map((playerId, place) => ({ playerId, source: { kind: 'gamepad', place } }) as const),
  ]
  const gone = new Set<string>()
  const isGone = (who: string) => gone.has(who)
  const sitDown = () => {
    if (far) {
      if (!isGone(SECOND)) return
      nextOnLine = Number.POSITIVE_INFINITY
      far.break()
      far.giveUp()
      return
    }
    const seats = everybody.filter(({ playerId }) => !gone.has(playerId))
    for (const [place, who] of OTHERS.slice(0, count - 1).entries()) {
      if (isGone(who)) pads[place] = null
      else if (!pads[place]) game.hold(place)
    }
    engine.setSeats(seats)
    log.push(`${game.drawn()}: ${seats.map(({ playerId }) => playerId).join(', ')} play`)
  }
  const comeOrGo = () => {
    if (far) return
    const who = one(OTHERS.slice(0, count - 1))
    if (!gone.delete(who)) gone.add(who)
    sitDown()
  }
  /** Off to a place of their own, away from the others, also while those begin something new. */
  const aims = new Map<string, { readonly goal: { x: number; y: number }; readonly until: number }>()
  const farFrom = async (leader: { readonly page: PlayedPage }) => {
    const { columns, rows } = game.scene().mapResource.mapData
    const { x, y } = (await look(leader.page))?.playerTile ?? { x: 0, y: 0 }
    const far = (tile: { x: number; y: number }) => Math.abs(tile.x - x) + Math.abs(tile.y - y)
    const goals = Array.from({ length: 4 }, () => ({ x: below(columns), y: below(rows) }))
    const goal = goals.reduce((one, other) => (far(other) > far(one) ? other : one))
    return { goal, until: game.drawn() + 200 + below(1000) }
  }
  /** Whatever comes to their mind, as long as somebody else goes on with the story. */
  const meanwhile: Meanwhile = async (player, leader, isOver, place) => {
    const { who, hands } = player
    const isDone = () => isOver() || isGone(who)
    while (!isDone()) {
      const aim = aims.get(who)
      if (aim && game.drawn() < aim.until) {
        await walkNear(
          player,
          async () => aim.goal,
          () => isDone() || game.drawn() > aim.until,
          place,
        )
        continue
      }
      const idea = below(100)
      if (idea < 35) {
        const way = one(WAYS)
        await hands.steer([way])
        await frames(page, 5 + below(35))
        await hands.stop([way])
      } else if (idea < 50) await hands.act()
      else if (idea < 60) {
        await hands.strike()
        await frames(page, 2)
        await hands.struck()
      } else if (idea < 62) comeOrGo()
      else if (idea < 80) aims.set(who, await farFrom(leader))
      else {
        const until = game.drawn() + 20 + below(120)
        await comeAlong(player, leader, () => isDone() || game.drawn() > until, place)
      }
      await frames(page, 1 + below(12))
    }
  }

  await frames(page, 2)
  if (name === 'harvestLostLine') {
    far = farPlayer(game, SECOND, 'Fox')
    far.come()
    nextOnLine = 200 + below(2000)
    await frames(page, 30)
  }
  sitDown()
  const hands = (who: string) =>
    far && who !== FIRST ? far.hands : who === FIRST ? keyboard(page) : pad(OTHERS.indexOf(who), () => isGone(who))
  const players = everybody.map(({ playerId: who }) => ({
    who,
    hands: hands(who),
    ...(far && who !== FIRST && { page: far.page }),
  }))
  const told = async () => (await look(page)) ?? { flags: {}, players: {} }
  const onTrouble = (what: string) => void log.push(`${game.drawn()}: ${what}`)
  const all = await company(page, async () => {}, players, { meanwhile, guess: one })
  const steps = below(STORY_STEPS)
  try {
    await playOn(all, told, { steps, onTrouble })
    const file = seed % 2 === 0 ? await saved(all, () => playOn(all, told, { steps: 1, onTrouble })) : null
    for (const { playerId } of everybody.slice(1)) gone.add(playerId)
    if (file) {
      // In one go: with nobody else there the save is the first the game hears of it.
      const loading = engine.loadSave(file)
      sitDown()
      const failure = await loading
      if (failure) throw new Error(`The save of all of them does not open: ${failure}`)
      log.push(`${game.drawn()}: ${FIRST} opens the save of ${Object.keys(file.record.players).join(', ')}`)
      await readWhereOneIs()
    } else sitDown()
    // The rest is for one alone, who knows the story.
    const alone = await company(page, async () => {}, players.slice(0, 1), { guess: one })
    // The feast is seen before Granny asks to go home: saved in between, the story has no step left.
    const { flags }: { flags: Record<string, unknown> } = await told()
    const isFeastSeen = flags['feast-seen'] === true
    await playOn(alone, told, { onTrouble })
    await readToTheEnd(page, alone).catch(async (error) => {
      if (!isFeastSeen) throw error
      // Whoever saved with somebody at another device may have been on another map than Granny.
      while (alone.mapId !== 'village') await alone.go(doorTowards(alone.mapId, 'village'))
      await alone.talk('p-feast-granny', 'home')
      await readToTheEnd(page, alone)
    })
  } catch (error) {
    if (faults.length === 0) faults.push((error as Error).message)
  }
  log.push(`${screen.width}x${screen.height}, the longest: ${JSON.stringify(Object.fromEntries(longest))}`)
  log.push(`${game.drawn()} frames, alone from step ${steps} of ${STORY_STEPS}`)
  const { players: records = {} } = engine.getRuntimeSnapshot() ?? {}
  for (const [who, { gold, bag, equipped }] of Object.entries(records))
    log.push(`${who}: ${JSON.stringify({ gold, bag, equipped })}`)
  return { faults, log }
}

declare const process: { env: Record<string, string | undefined> }
const [FROM, TO] = (process.env.PIXELRPG_SEEDS ?? '1').split('-').map(Number)
const isCase = (name: string): name is Case => Object.hasOwn(CASES, name)

export default async () => {
  await describe('"Runaway Harvest" with people who do whatever comes to their mind', async () => {
    await it('goes by doors the game has', async () => {
      for (const { id, objectPlacements = [] } of wholeGame(GAME).maps) {
        const parts = objectPlacements.flatMap(({ inline }) => inline?.components ?? [])
        const targets = new Set(parts.flatMap((part) => (part.type === 'teleport' ? [part.targetMapId] : [])))
        expect([id, ...(DOORS[id] ?? [])].sort()).toStrictEqual([id, ...targets].sort())
      }
    })
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }
    const asked = process.env.PIXELRPG_AT_RANDOM ?? 'harvestThree'
    if (!isCase(asked)) throw new RangeError(`no case "${asked}", only ${Object.keys(CASES).join(', ')}`)
    for (let seed = FROM; seed <= (TO ?? FROM); seed++) {
      await it(
        `${asked} (seed ${seed})`,
        async () => {
          const { faults, log } = await play(seed, asked)
          if (faults.length > 0 || process.env.TELL) console.log(`${asked} ${seed}:\n${log.join('\n')}`)
          expect(faults).toStrictEqual([])
        },
        PATIENT,
      )
    }
  }, 1_200_000)
}
