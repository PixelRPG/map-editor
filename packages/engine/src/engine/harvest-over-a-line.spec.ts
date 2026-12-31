/**
 * "Runaway Harvest" on two and three devices with a line between them that is
 * late, uneven, loses messages and is gone now and then. Everybody presses keys
 * at their own device and knows only what that one shows. Everybody goes through doors alone, so
 * they are on different maps much of the time. Time and again the
 * world stands still at the device that leads, and every other one has to show the map of its own hero as it is there.
 *
 * The same seeds each time; `PIXELRPG_SEEDS=100-106` takes others, and
 * `PIXELRPG_AT_RANDOM=overALineThree` only that case, up to the end of the game.
 * `scripts/random-games.mjs` does so for hours, on CI every night. A seed is the
 * same game each time and on every machine, to the frame (`sameEachTime`).
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Scene } from 'excalibur'
import { child, type HarvestChild } from '../../../../scripts/browser/harvest-child.mjs'
import { comeAlong, walkNear } from '../../../../scripts/browser/harvest-company.mjs'
import { frames, type KeyboardHands, keyboard, look } from '../../../../scripts/browser/player.mjs'
import { LedBodyComponent, MenuStateComponent, PlacementIdComponent } from '../components/index.ts'
import { dice, madeUpLine, type Weather } from '../play-line/made-up-line.fixture.ts'
import { sceneInWords } from '../play-line/two-devices.fixture.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { heroOf, sitsOut } from '../services/heroes.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { hasStoryEnded } from '../services/run-over.ts'
import { livingMaps } from '../services/scene-life.ts'
import { doorTowards, playOn, type Walker } from '../utils/harvest-game.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { harvestPage } from './harvest-page.fixture.ts'
import { pageTime, sameEachTime } from './page-time.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND, THIRD } from './seated-rig.ts'
import { ME } from './two-heroes-rig.ts'

/** How many play, by the name `PIXELRPG_AT_RANDOM` and the nightly run have for it; `scripts/random-games.mjs` reads the names here. */
const CASES = {
  overALineTwo: 2,
  overALineThree: 3,
} as const
type Case = keyof typeof CASES

/** One way, in ms. */
const DELAYS = [50, 150, 300]
const LOSSES = [0, 0.02, 0.1]
const JITTERS = [12, 60, 150]
/** How long a line is gone, in ms: below and above what makes a hero wait off the map. */
const CUTS_MS = [400, 2000, 5000, 9000]
/** So long at most until everybody shows the same once nothing moves, and until somebody sees the run again whose line is back. */
const CATCH_UP_MS = 5000
/** Beside the way there and back: for the last steps to be walked at the device that leads. */
const LAST_STEPS_MS = 500
/** As long as they do not show the same the world goes on for a moment each time it has stood so long, and is compared again. */
const STANDS_FOR_MS = 1500
const BREATH_MS = 100
const SCENE_MS = 120_000
/** So long at most to wait until nobody moves. */
const STANDS_MS = 20_000
/** So long at most for the whole story on the clock of the game; about 14 minutes are the longest that was needed. */
const STORY_MS = 1_800_000
/** How far the own hero may be from where the leader has them, in pixels. */
const OWN_PX = 1
const WAYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
const PATIENT = { timeout: 600_000 }
declare const process: { env: Record<string, string | undefined> }
const nothing = async () => {}

type Page = Awaited<ReturnType<typeof harvestPage>>

interface Device {
  readonly who: string
  readonly game: Page
  readonly hands: KeyboardHands
  readonly place: { mapId: string | null; readonly met: Set<string> }
  readonly hero: HarvestChild
}

/** The map the hero of `who` is on, where the run is led; the one on its screen while they have none. */
const sceneOf = (leader: Page, who: string): Scene => {
  const shown = leader.scene()
  return livingMaps(shown.engine).find((scene) => heroOf(scene, who)) ?? shown
}
const heroAt = (leader: Page, who: string) => heroOf(sceneOf(leader, who), who)
const mapOn = (scene: Scene) => (scene as Partial<MapScene>).mapResource?.mapData?.id ?? null

/** Whether `game` shows the closing words to somebody who plays along. */
function showsEnd(game: Page): boolean {
  const menu = SessionState.get(game.scene(), MenuStateComponent)
  return menu !== null && topMenuPage(menu).id === 'looks-on-over'
}

/** What `device` shows otherwise than the one that leads. With `isMoving` their own hero is ahead of the leader and does not count. */
function differences(leader: Page, { who, game }: Pick<Device, 'who' | 'game'>, isMoving: boolean): string[] {
  // Behind the closing words nothing goes on, so nobody who was away just then is brought back
  // or put right any more. What everybody has to see from then on is that the story is over.
  if (hasStoryEnded(leader.scene())) return showsEnd(game) ? [] : [`${who} does not see that the story is over`]
  // On a map nobody at the leader sees, nobody has a mark there.
  const hasMarks = sceneOf(leader, who) === leader.scene()
  const inWords = (scene: Scene) => {
    const said = sceneInWords(scene).map((line) => (hasMarks ? line : line.replace(/ marked \S+/, '')))
    const words = said.flatMap((line) => {
      if (!line.startsWith(`${who} `)) return [line]
      return isMoving ? [] : [line.replace(/ (at|on) \S+/g, '')]
    })
    return [`map ${mapOn(scene)}`, ...words]
  }
  const [here, there] = [inWords(sceneOf(leader, who)), inWords(game.scene())]
  const [mine, theirs] = [game.find(who)?.pos, heroAt(leader, who)?.pos]
  const px = mine && theirs ? Math.hypot(mine.x - theirs.x, mine.y - theirs.y) : 0
  return [
    ...here.filter((words) => !there.includes(words)).map((words) => `${who} does not show: ${words}`),
    ...there.filter((words) => !here.includes(words)).map((words) => `${who} shows: ${words}`),
    ...(!isMoving && px > OWN_PX
      ? [`${who} has their own hero ${px.toFixed(1)} px from where the leader has them`]
      : []),
  ]
}

/** One game. `steps`: so far into the story, else to its last word. */
async function play(seed: number, count: number, steps?: number) {
  const clock = { now: 0 }
  const chance = sameEachTime(seed, () => clock.now)
  const beforeFrame = (nowMs: number) => {
    clock.now = nowMs
    chance.frame()
  }
  try {
    return await playWith(beforeFrame, seed, count, steps)
  } finally {
    chance.end()
  }
}

async function playWith(
  beforeFrame: (nowMs: number) => void,
  seed: number,
  count: number,
  steps = Number.POSITIVE_INFINITY,
) {
  const roll = dice(seed)
  const below = (most: number) => Math.floor(roll() * most)
  const one = <T>(all: readonly T[]): T => all[below(all.length)]
  const log: string[] = []
  const faults: string[] = []
  const longest = { quiet: 0, away: 0 }

  // ─── the lines
  const lines = [SECOND, THIRD].slice(0, count - 1).map((who, i) => {
    // Neighbouring seeds have every late line with every loss.
    const at = seed + i * 4
    const weather: Weather = {
      delayMs: DELAYS[at % 3],
      loss: LOSSES[Math.floor(at / 3) % 3],
      jitterMs: one(JITTERS),
      losesSure: true,
      seed: seed * 10 + i,
    }
    const line = madeUpLine(() => time.now(), weather)
    return { who, weather, line, cutAt: 8000 + below(50_000), backAt: 0, missingMs: 0 }
  })
  const all: Device[] = []
  const time = pageTime((nowMs) => {
    beforeFrame(nowMs)
    for (const own of lines) {
      if (own.line.isCut && nowMs >= own.backAt) {
        own.line.cut(false)
        own.cutAt = nowMs + 20_000 + below(90_000)
      } else if (!own.line.isCut && nowMs >= own.cutAt && !rest) {
        own.backAt = nowMs + one(CUTS_MS)
        own.line.cut(true)
        log.push(`${Math.round(nowMs)}: the line of ${own.who} is gone for ${Math.round(own.backAt - nowMs)} ms`)
      }
      own.line.deliver()
    }
  })
  const fail = (what: string) => {
    faults.push(what)
    throw new Error(what)
  }

  // ─── the world stands still, and everybody has to catch up
  let rest: { what: string; isMoving: boolean; sinceMs: number; triedMs: number; stoodMs: number } | null = null
  /** Till then the world goes on for a moment, though it is held still. */
  let breathesUntil = 0
  const standStill = async (what: string, isMoving = false) => {
    const mine = { what, isMoving, sinceMs: time.now(), triedMs: 0, stoodMs: time.now() }
    rest = mine
    // The time only goes on while somebody waits for a frame.
    while (rest === mine) await frames(leader.page, 3)
  }
  /** While a line is gone the leader does not hear what that guest did, so the world must not stand still then. */
  const isSomebodyAway = () => lines.some(({ line }) => line.isCut)
  const compare = () => {
    if (!rest || time.now() - rest.triedMs < 100) return
    rest.triedMs = time.now()
    const { what, isMoving, sinceMs } = rest
    const found = guests.flatMap((guest) => differences(leader, guest, isMoving))
    const ms = time.now() - sinceMs
    if (found.length === 0) {
      longest.quiet = Math.max(longest.quiet, ms)
      rest = null
    } else if (ms > CATCH_UP_MS)
      fail(`${what}, ${CATCH_UP_MS} ms after everything stood still:\n  ${found.join('\n  ').slice(0, 4000)}`)
    else if (time.now() - rest.stoodMs > STANDS_FOR_MS && ms < CATCH_UP_MS - STANDS_FOR_MS) {
      // The hero of a guest may have been pushed there since, and only a leader whose world goes on puts them right.
      rest.stoodMs = time.now()
      breathesUntil = time.now() + BREATH_MS
    }
  }
  let glanceAt = 5000 + below(20_000)
  let lastScenes: readonly Scene[] = []
  /** A map that has not had its first steps yet has no marks over the heroes. */
  let beginsUntil = 0
  const afterLeader = () => {
    const scenes = livingMaps(leader.scene().engine)
    if (scenes.some((scene) => !lastScenes.includes(scene))) beginsUntil = time.now() + 100
    lastScenes = scenes
    if (rest && time.now() < beginsUntil) rest.sinceMs = time.now()
    else compare()
    if (time.now() > STORY_MS && faults.length === 0) fail('The story does not come to its end')
    if (rest || isSomebodyAway() || guests.length < lines.length || time.now() < glanceAt || isCalming || isOver) return
    glanceAt = time.now() + 5000 + below(20_000)
    standStill('in the middle of it', true).catch(() => {})
  }
  const sees = (who: string) => {
    let lastMs = 0
    return () => {
      const passed = time.now() - lastMs
      lastMs = time.now()
      const guest = guests.find((one) => one.who === who)
      const own = lines.find((one) => one.who === who)
      if (!guest || !own) return
      const isLooking = guest.along.isLooking && (guest.game.find(who) !== undefined || showsEnd(guest.game))
      if (isLooking || own.line.isCut || isOver) {
        if (isLooking) longest.away = Math.max(longest.away, own.missingMs)
        own.missingMs = 0
        return
      }
      // The leader brings nobody back into a world that stands still.
      if (!rest) own.missingMs += passed
      if (own.missingMs > CATCH_UP_MS)
        fail(`${who} has not seen the run for ${CATCH_UP_MS} ms, though the line is there`)
    }
  }

  // ─── the devices
  let isOver = false
  let isCalming = false
  const leader = await harvestPage(4, {
    time,
    onFrame: afterLeader,
    isAtRest: () => rest !== null && time.now() >= Math.max(beginsUntil, breathesUntil),
  })
  const guests: (Device & { readonly along: ReturnType<Page['engine']['together']['playAlong']> })[] = []
  const deviceOf = async (who: string, game: Page): Promise<Device> => {
    const hands = keyboard(game.page)
    const place = { mapId: null, met: new Set<string>() }
    return { who, game, hands, place, hero: await child(game.page, nothing, hands, { place, guess: one }) }
  }
  all.push(await deviceOf(ME, leader))
  /** While the line is gone the button opens the menu of the guest, and nothing else gets through until it is shut. */
  const keepTheMenuShut = async ({ game, hands }: Device) => {
    while (!isOver) {
      if ((await look(game.page))?.menu?.page === 'pause') await hands.pause()
      await frames(game.page, 20)
    }
  }
  for (const { who, line } of lines) {
    const game = await harvestPage(4, { time, me: who, onFrame: sees(who) })
    leader.engine.together.lead(line.host)
    const along = game.engine.together.playAlong(line.guest)
    const end = time.now() + SCENE_MS
    while (!along.isLooking || !game.find(who)) {
      if (along.problem || time.now() > end) throw new Error(`${who} does not come in: ${along.problem}`)
      await leader.page.clock?.wait(100)
    }
    if (along.plays !== who) throw new Error(`${who} plays ${along.plays}`)
    const device = { ...(await deviceOf(who, game)), along }
    keepTheMenuShut(device).catch(() => {})
    guests.push(device)
    all.push(device)
  }

  /** Until no scene goes on anywhere: it may say something more after a while, to whoever's turn it is. */
  const settle = async () => {
    const end = time.now() + SCENE_MS
    for (;;) {
      await Promise.all(all.map(({ hero }) => hero.settle({ waits: false })))
      const runs = await Promise.all(all.map(({ game }) => look(game.page)))
      if (runs.every((run) => run && !run.dialogueOpen && !run.ask && !run.skipOffered)) return
      if (time.now() > end) throw new Error('The scene never comes to an end')
      await frames(leader.page, 3)
    }
  }
  /** Until nobody was moved for as long as a way there and back takes, however that came: they are where they are on all devices then. */
  const everybodyStands = async () => {
    const slowest = Math.max(...lines.map(({ weather }) => (weather.delayMs ?? 0) + (weather.jitterMs ?? 0)))
    const spots = () =>
      all.flatMap(({ game }) =>
        all.map(({ who }) => {
          const hero = game === leader ? heroAt(leader, who) : game.find(who)
          return hero && [hero.pos.x, hero.pos.y].map(Math.round).concat(hero.has(LedBodyComponent) ? 1 : 0)
        }),
      )
    let end = time.now() + STANDS_MS
    let last = ''
    for (let since = time.now(); time.now() - since < 2 * slowest + LAST_STEPS_MS && time.now() < end; ) {
      const isAway = isSomebodyAway()
      // What a guest did meanwhile is only heard once they are back, and not by a world that stands still.
      if (isAway) end = time.now() + STANDS_MS
      const now = JSON.stringify([spots(), isAway ? time.now() : 0])
      if (now !== last) since = time.now()
      last = now
      await frames(leader.page, 3)
    }
    return time.now() < end
  }
  const calm = async (what: string) => {
    // Whatever they pressed last while the world stood still has to be walked first.
    isCalming = true
    while (rest) await frames(leader.page, 3)
    await settle()
    let isQuiet = false
    do {
      isQuiet = await everybodyStands()
      await settle()
    } while (isSomebodyAway())
    // Among enemies somebody is pushed about all the time.
    await standStill(what, !isQuiet)
    if (!isQuiet) log.push(`${Math.round(time.now())}: nobody stood still`)
    isCalming = false
  }

  // ─── what they do
  const lookAround = ({ game, place }: Device) => {
    const mapId = mapOn(game.scene())
    if (place.mapId === mapId) return
    place.mapId = mapId
    place.met.clear()
  }
  const goTo = ({ hero }: Device, mapId: string) => (hero.go as (mapId: string) => Promise<void>)(mapId)
  /** `device` goes to `mapId`, by all the doors there are on the way. */
  const goThere = async (device: Device, mapId: string) => {
    lookAround(device)
    while (device.place.mapId !== mapId) {
      await goTo(device, doorTowards(device.place.mapId ?? '', mapId))
      lookAround(device)
    }
  }
  /** Whatever comes to their mind while somebody else goes on with the story. */
  const meanwhile = async (me: Device, doer: Device, isDone: () => boolean) => {
    const player = { who: me.who, hands: me.hands, page: me.game.page }
    while (!isDone()) {
      const run = await look(player.page)
      if (run?.dialogueOpen || run?.ask) {
        await me.hero.settle({ waits: false })
        await frames(player.page, 3)
        continue
      }
      lookAround(me)
      const until = time.now() + 400 + below(3000)
      const isEnough = () => isDone() || time.now() > until
      const idea = below(100)
      const theirMap = mapOn(sceneOf(leader, doer.who))
      if (me.place.mapId && theirMap && me.place.mapId !== theirMap && idea < 60) {
        // They are elsewhere. After them, or on with something of one's own.
        await goTo(me, doorTowards(me.place.mapId, theirMap)).catch(() => {})
      } else if (idea < 25) {
        const way = [one(WAYS)] as const
        await me.hands.steer(way)
        await frames(player.page, 5 + below(35))
        await me.hands.stop(way)
      } else if (idea < 35) await me.hands.act()
      else if (idea < 45) {
        await me.hands.strike()
        await frames(player.page, 2)
        await me.hands.struck()
      } else if (idea < 60 && me.place.mapId) {
        const { columns, rows } = me.game.scene().mapResource.mapData
        const goal = { x: below(columns), y: below(rows) }
        await walkNear(player, async () => goal, isEnough, { mapId: me.place.mapId })
      } else if (me.place.mapId) {
        const near = { who: doer.who, hands: doer.hands, page: doer.game.page }
        await comeAlong(player, near, isEnough, { mapId: me.place.mapId })
      }
      await frames(player.page, 1 + below(12))
    }
  }
  /** Who can do it at all: only some have something to strike with, and the coins. */
  const whoCan = async (deed: string, words: readonly unknown[]) => {
    const players = (await look(leader.page))?.players ?? {}
    const awake = all.filter(({ who }) => {
      const hero = heroAt(leader, who)
      return hero && !sitsOut(hero)
    })
    if (deed === 'beat') return awake.filter(({ who }) => players[who]?.equipped.hand)
    if (!words.some((word) => String(word).startsWith('shop-buy'))) return awake
    const most = Math.max(...awake.map(({ who }) => players[who]?.gold ?? 0))
    return awake.filter(({ who }) => (players[who]?.gold ?? 0) === most)
  }
  const deeds = ['talk', 'take', 'go', 'beat', 'walkOnto'] as const
  const byAnybody = Object.fromEntries(
    deeds.map((deed) => [
      deed,
      async (...words: never[]) => {
        const able = await whoCan(deed, words)
        if (able.length === 0) throw new Error(`Nobody can ${deed} now`)
        const doer = one(able)
        const what = `${doer.who}: ${deed} ${words.join(' ')}`
        log.push(`${Math.round(time.now())}: ${what}`)
        let isDone = false
        // Whoever leads may go elsewhere meanwhile, also after the one who comes: the two would miss each other at every door.
        const where = String(everybody.mapId)
        let onTheirWay = all.length - 1
        // Whoever is still on their way may come into a talk, and wait until the one whose turn it is goes on with it.
        const readOn = async ({ hero, game }: Device) => {
          while (onTheirWay > 0) {
            await hero.settle({ waits: false })
            await frames(game.page, 3)
          }
        }
        const others = all
          .filter((other) => other !== doer)
          .map(async (other) => {
            await meanwhile(other, doer, () => isDone).finally(() => onTheirWay--)
            await readOn(other)
          })
        try {
          await goThere(doer, where)
          doer.place.met.clear()
          await (doer.hero[deed] as (...words: never[]) => unknown)(...words)
          // The story goes on where the one is who leads.
          if (deed === 'go' && doer.who !== ME) await goThere(all[0], String(words[0]))
        } catch (error) {
          // Nobody appears where somebody stands and waits for them.
          const way = [one(WAYS)] as const
          await doer.hands.steer(way)
          await frames(doer.game.page, 30)
          await doer.hands.stop(way)
          throw new Error(`${doer.who}: ${(error as Error).message}`)
        } finally {
          isDone = true
          await Promise.all([...others, readOn(doer)])
          await calm(`after "${what}"`)
        }
      },
    ]),
  ) as unknown as Pick<Walker, (typeof deeds)[number]>
  const told = async () => (await look(leader.page)) ?? { flags: {}, players: {} }
  const everybody: Walker = {
    ...byAnybody,
    get mapId() {
      return leader.scene().mapResource.mapData.id
    },
    has: async (item) => Object.values((await told()).players).some(({ bag }) => bag[item] > 0),
    flag: async (id) => (await told()).flags[id as never],
  }

  const onTrouble = (what: string) => {
    if (faults.length > 0) throw new Error(faults[0])
    log.push(`${Math.round(time.now())}: ${what}`)
  }
  try {
    await calm('in the garden')
    await playOn(everybody, told, { steps, onTrouble })
    if (steps === Number.POSITIVE_INFINITY) {
      const end = time.now() + SCENE_MS
      while (!(await look(leader.page))?.menu?.page.startsWith('ending')) {
        if (time.now() > end) throw new Error('The game never says its closing words')
        const isThere = ({ id }: PlacementIdComponent) => id === 'p-feast-granny'
        const isHere = leader
          .entities()
          .some((one) => one.has(PlacementIdComponent) && isThere(one.get(PlacementIdComponent)))
        // Whoever does as they like may take everybody out of the village again.
        const door = everybody.mapId === 'village' ? null : doorTowards(everybody.mapId ?? '', 'village')
        const deed = async () => {
          if (door) await everybody.go(door)
          else if (isHere) await everybody.talk('p-feast-granny', 'home')
        }
        await deed().catch((error: Error) => onTrouble(error.message))
        await settle()
        await frames(leader.page, 30)
      }
      while (rest || isSomebodyAway()) await frames(leader.page, 3)
      await standStill('after the closing words')
    }
  } catch (error) {
    if (faults.length === 0) faults.push((error as Error).message)
  }
  isOver = true
  const weathers = lines.map(
    ({ who, weather: { delayMs, jitterMs, loss } }) => `${who} ${delayMs}+${jitterMs} ms, ${(loss ?? 0) * 100} % lost`,
  )
  log.push(`${Math.round(time.now() / 1000)} s played, the longest in ms: ${JSON.stringify(longest)}`)
  return { faults, log, weathers }
}

const isCase = (name: string): name is Case => Object.hasOwn(CASES, name)

/**
 * What every run of the suites plays, up to that step. All were red while a guest was not put right.
 * Any change of the game makes another game of a seed, so four of them, and each fault has a test of its own.
 */
const SHORT: readonly (readonly [Case, number])[] = [
  ['overALineTwo', 4],
  ['overALineTwo', 17],
  ['overALineThree', 5],
  ['overALineThree', 6],
]
const SHORT_STEPS = 5

export default async () => {
  await describe('"Runaway Harvest" over a slow line', async () => {
    if (!DOM_AVAILABLE) {
      await it.skip('needs a document for a whole engine')
      return
    }
    const goes = async (name: Case, seed: number, steps?: number) => {
      const { faults, log, weathers } = await play(seed, CASES[name], steps)
      const which = `${name} (seed ${seed}, ${weathers.join('; ')})`
      if (faults.length > 0 || process.env.TELL) console.log(`${which}:\n${log.join('\n')}`)
      expect(faults.map((fault) => `${which}: ${fault}`)).toStrictEqual([])
    }
    const asked = process.env.PIXELRPG_AT_RANDOM
    if (asked === undefined) {
      for (const [name, seed] of SHORT)
        await it(
          `goes on for ${CASES[name]}, the first steps (seed ${seed})`,
          () => goes(name, seed, SHORT_STEPS),
          PATIENT,
        )
      return
    }
    if (!isCase(asked)) throw new RangeError(`no case "${asked}", only ${Object.keys(CASES).join(', ')}`)
    const [from, to] = (process.env.PIXELRPG_SEEDS ?? '1').split('-').map(Number)
    for (let seed = from; seed <= (to ?? from); seed++)
      await it(`${asked} (seed ${seed})`, () => goes(asked, seed), PATIENT)
  }, 1_300_000)
}
