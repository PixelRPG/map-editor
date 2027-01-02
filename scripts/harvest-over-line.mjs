#!/usr/bin/env node
/**
 * The whole of `games/harvest` for two apps in one home network, over a real
 * line: `node scripts/harvest-over-line.mjs [--seed <n>] [--steps <n>] [--browser] [--pictures <folder>] [--window <file>]`.
 * With `--browser` somebody without the app plays along, too: Firefox, in a third network.
 * `--window` names a window that is bundled already, which takes half a minute.
 *
 * Two GTK windows, each a process of its own in a network of its own, with a
 * cable between them. One leads, the other knocks, gets the game over the line and
 * plays along, with the maker's own code at both ends (`run-window.mjs`). They do
 * the deeds of the story by turns, by keys, go through each door one by one, and
 * after each deed both show the same.
 * On the way
 *
 * - the network of the guest is gone for 8 s while they do something,
 * - and for 45 s while the leader goes through a door and plays on. Both times
 *   the guest comes back by themselves, to the map they were on and with the same things.
 * - The leader goes back to building and plays on with the changed game. The guest
 *   waits meanwhile, and is in the next run without a question.
 * - The guest puts their window away for 20 s: nothing is drawn, the line stays.
 * - Whoever plays in the browser loses the network for 8 s, and loads the page anew. Both
 *   times they are back in their place, and nobody is asked about them again.
 *
 * The clock is a real one, so a red game cannot be played again; the seed says
 * only who does what. So it tells its story: `story.log`, what both apps said,
 * what each of them showed and the last pictures. Whether the machine was too
 * slow for it is measured along and said first.
 *
 * Gets a screen of its own (`screen.mjs`); needs GStreamer's WebRTC, libnice, and Linux (`home-network.mjs`); for
 * `--browser` Firefox and a build of game-browser.
 */
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { doorTowards, playOn } from '../packages/engine/src/utils/harvest-game.fixture.ts'
import { allSee, SHOWN, SIZE } from './browser/devices.mjs'
import { openGjs } from './browser/gjs.mjs'
import { child, GAME, groundOf } from './browser/harvest-child.mjs'
import { comeAlong, FIRST, SECOND, walkNear, whoCan } from './browser/harvest-company.mjs'
import { HOME, moveOut, openHome } from './browser/home-network.mjs'
import { keyboard, look, mapOf, sees, until } from './browser/player.mjs'
import { bundle } from './browser/relay.mjs'
import { limitOf, middle, rateOf, tooLateInWords } from './browser/pace.mjs'
import { openRunPage } from './browser/run-page.mjs'
import { wait } from './browser/wire.mjs'
import { ON_DESKTOP, moveToScreen } from './screen.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const { values } = parseArgs({
  options: {
    seed: { type: 'string', default: '1' },
    steps: { type: 'string' },
    browser: { type: 'boolean', default: false },
    pictures: { type: 'string' },
    window: { type: 'string' },
    [ON_DESKTOP]: { type: 'boolean', default: false },
  },
})
await moveToScreen(values[ON_DESKTOP])
moveOut()
const steps = values.steps === undefined ? Number.POSITIVE_INFINITY : Number(values.steps)
const isWhole = steps === Number.POSITIVE_INFINITY
const folder = values.pictures ? resolve(values.pictures) : join(ROOT, 'apps/maker-gjs/dist/harvest-over-line')

const SHORT_CUT_MS = 8000
const LONG_CUT_MS = 45_000
const PUT_AWAY_MS = 20_000
const BUILDING_MS = 5000
/** What the game is called after some building. */
const CHANGED = 'Harvest at night'
/** Into a step, so that the network goes while somebody is on their way. */
const INTO_IT_MS = 700
/** For the app to notice that the network is gone, and to be back once it is there again. */
const NOTICED_MS = 20_000
const ASKED_MS = 1000
const BACK_MS = 30_000
const SCENE_MS = 60_000
const GOOD_NIGHT_MS = 180_000
const QUIET_MS = 600
/** A device that draws less often than that is too slow for the deeds: a hero goes a whole tile in one frame. */
const SLOWEST_FPS = 6
/** One frame that takes so long, and the other device believes that this one is gone. */
const LONGEST_FRAME_MS = 3000
const PACE_EVERY_MS = 5000
const MAKES_ROOM_AFTER_MS = 3000
const ELSEWHERE_MS = 2000
const THIRD = 'player-3'
const GUEST_PAGE = join(ROOT, 'apps/game-browser/dist/guest-page')
const seatOf = (who) => `(pixelrpg.seats.find(({ playerId }) => playerId === '${who}')?.source ?? { awayMs: 0 })`
/** Of so many deeds that did not work the first time both screens are kept. */
const KEPT_TROUBLES = 10
/** Of what an app said last, when it broke down. */
const HEARD_LINES = 15
const HEARD_LENGTH = 300

/** All of them, the leader first. */
const devices = []

mkdirSync(folder, { recursive: true })
const began = Date.now()
const seconds = () => ((Date.now() - began) / 1000).toFixed(1).padStart(6)
const logOf = (name) => {
  const file = join(folder, `${name}.log`)
  rmSync(file, { force: true })
  return (text) => appendFileSync(file, `${seconds()} s  ${text}\n`)
}
const story = logOf('story')
const say = (text) => {
  story(text)
  console.log(`${seconds()} s  ${text}`)
}

/** The same device, with every key and who pressed it in a log: where somebody went wrong the pictures say, and not why. */
const noted = (device) => {
  const note = logOf(`keys-${device.who.replace('the ', '')}`)
  const noting = (name) => async (code) => {
    const from = [...new Error().stack.matchAll(/at (?:async )?(\w[\w.]*) \(.*?([\w-]+\.mjs:\d+)/g)].map(
      (at) => `${at[1]} ${at[2]}`,
    )
    note(`${name} ${code}  ${from.slice(1, 6).join(' < ')}`)
    await device[name](code)
    note(`${name} ${code}  done`)
  }
  return Object.assign(Object.create(device), { keyDown: noting('keyDown'), keyUp: noting('keyUp') })
}

/** The same choices for the same seed. */
function dice(seed) {
  let state = seed >>> 0
  return (below) => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below
  }
}
const below = dice(Number(values.seed))
/** How often somebody makes room goes by the clock, and must not change who does what. */
const belowAside = dice(Number(values.seed) + 1)

/** How a guest is opened in their network: each can come in, be put away or loaded anew, and says what it shows beside the game. */
const GUESTS = {
  async app({ peer, through }) {
    const window = await deviceOf(peer, 'the guest', 'guest', through)
    await window.evaluate(`show(${SIZE.width}, ${SIZE.height})`)
    return Object.assign(window, {
      comeIn: (door) => window.evaluate(`comeIn(${JSON.stringify(door)})`),
      stages: () => window.evaluate('stages'),
      putAway: () => window.evaluate('putAway()'),
      takeOut: () => window.evaluate('takeOut()'),
    })
  },
  async browser({ through }) {
    const { hear, heard } = earOf('browser')
    return Object.assign(await openRunPage({ through, hear }), { who: 'the browser', heard })
  },
}

/** Writes what a device says into `<log>.log`, and keeps the last of it. */
function earOf(log) {
  const write = logOf(log)
  const last = []
  const hear = (text) => {
    write(text)
    if (text.trim()) last.push(text.slice(0, HEARD_LENGTH))
    if (last.length > HEARD_LINES) last.shift()
  }
  return { hear, heard: () => last }
}

/** What the drivers of a page want, for a window whose words are in `<log>.log`. */
async function deviceOf(peer, who, log, through) {
  const { hear, heard } = earOf(log)
  const window = await openGjs(peer, {}, { through, hear })
  const word =
    (what) =>
    (...words) =>
      window.evaluate(`${what}(${words.map((one) => JSON.stringify(one)).join(', ')})`)
  return Object.assign(window, {
    who,
    heard,
    keyDown: word('keyDown'),
    keyUp: word('keyUp'),
    pace: word('pace'),
    shot: async () => Buffer.from(await window.evaluate('picture()'), 'base64'),
  })
}

// ─── how fast they were
const paces = []
let limit = null
/** Who has no game, or is not meant to draw it: that is not slow. With the time since when it is not so any more. */
const apart = new Map()
const setApart = (device, is) => apart.set(device, is ? Number.POSITIVE_INFINITY : Date.now())
/** What was measured reaches back to before they were together again. */
const isApart = (device, at) => at - (apart.get(device) ?? 0) < PACE_EVERY_MS
async function watchPace() {
  if (devices.some(({ hasEnded }) => hasEnded)) return
  const now = await Promise.all(devices.map((device) => device.pace(PACE_EVERY_MS).catch(() => null)))
  const at = Date.now()
  for (const [i, pace] of now.entries()) paces.push({ at, device: devices[i], pace, isApart: isApart(devices[i], at) })
  const words = now.map((pace, i) =>
    pace ? `${devices[i].who} ${pace.perSecond.toFixed(0)} frames/s, longest ${pace.longestMs} ms` : 'no answer',
  )
  story(`pace: ${words.join('; ')}; load ${loadavg()[0].toFixed(1)}`)
}
const pacesOf = (device) => paces.filter((one) => one.device === device && !one.isApart)
/** A device whose process has ended, or that has a game and never drew a frame: a fault, and not a slow machine. */
const isBroken = (device) => {
  if (device.hasEnded) return 'has ended'
  const all = pacesOf(device)
  return all.length > 0 && !all.some(({ pace }) => pace?.perSecond > 0) ? 'never drew a picture' : null
}
/** Whether the machine was too slow for what went wrong just now, in words, `null` when it was not. */
function tooSlow() {
  for (const device of devices) {
    const all = pacesOf(device).filter(({ at }) => at > Date.now() - 45_000)
    if (all.some(({ pace }) => pace === null)) return `${device.who} did not answer`
    const slowest = Math.min(...all.map(({ pace }) => pace.perSecond))
    if (slowest < SLOWEST_FPS) return `${device.who} drew only ${slowest.toFixed(1)} frames a second`
    const longest = Math.max(...all.map(({ pace }) => pace.longestMs))
    if (longest > LONGEST_FRAME_MS) return `${device.who} drew nothing for ${longest} ms`
  }
  return null
}
const ratesOf = (device) => pacesOf(device).flatMap(({ pace }) => (pace ? [pace.perSecond] : []))
/** Frames a second of all of them in the whole play. */
const wholeRate = () => rateOf(devices.map(ratesOf))
/** It took longer than it may at the rate of this machine. */
class TooLate extends Error {}
/** A game that hangs has to tell its story before the job is ended. The limit grows while the machine turns out to be slow. */
const endsInTime = (since) =>
  new Promise((_, failed) => {
    limit = setInterval(() => {
      const [rate, minutes] = [wholeRate(), (Date.now() - since) / 60_000]
      if (minutes > limitOf(rate)) failed(new TooLate(tooLateInWords(rate, minutes)))
    }, PACE_EVERY_MS)
  })
const paceInWords = () =>
  devices
    .map((device) => {
      const all = pacesOf(device).flatMap(({ pace }) => (pace ? [pace] : []))
      if (all.length === 0) return `${device.who}: not measured`
      const rates = all.map(({ perSecond }) => perSecond)
      const longest = Math.max(...all.map(({ longestMs }) => longestMs))
      return `${device.who} ${middle(rates).toFixed(0)} frames a second in the middle, ${Math.min(...rates).toFixed(0)} at least, longest frame ${longest} ms`
    })
    .join('; ')

/** What all show at this moment, as pictures and in words. A window that is put away has none. */
async function keep(name) {
  await Promise.all(
    devices.map(async (device) => {
      const file = join(folder, `${name}-${device.who.replace('the ', '')}`)
      const [shown, run] = await Promise.all([device.evaluate(SHOWN), look(device)].map((one) => one.catch(String)))
      writeFileSync(`${file}.json`, JSON.stringify({ shown, run }, null, 2))
      const shot = await Promise.race([device.shot(), wait(5000)]).catch(() => null)
      if (shot) writeFileSync(`${file}.png`, shot)
    }),
  )
}

/** `guests`: their devices in the order they come in, each with `who` they play, as the leader knows them, and their `cable`. */
async function play({ leader, guests }) {
  // ─── the way in, as people go it
  const mia = keyboard(leader)
  await mia.pick('new-game')
  await until(leader, 'the run', ({ menu, playerTile }) => !menu && playerTile)
  await mia.pause()
  await mia.pick('players')
  await mia.pick('other-device')
  const end = Date.now() + SCENE_MS
  let door = null
  while (door === null) {
    if (Date.now() > end) throw new Error('The door of the run never opens')
    await wait(50)
    door = await leader.evaluate('door')
  }
  const comeIn = async (guest) => {
    setApart(guest.device, true)
    await guest.device.comeIn(door)
    await until(leader, `the question about ${guest.device.who}`, ({ menu }) => menu?.page === 'knock', SCENE_MS)
    // It comes by itself in the middle of the game, and takes no key at first.
    await wait(ASKED_MS)
    await mia.pick('yes')
    say(`${guest.device.who} knocked, and may come in`)
    await stageIs(guest, 'playing', 'coming in', SCENE_MS)
    await hasHero(guest)
    guest.seat = (await leader.evaluate('came')).seats.at(-1).seat
    setApart(guest.device, false)
    say(`${guest.device.who} plays along`)
  }
  const stageIs = async ({ device }, at, what, ms) => {
    const last = Date.now() + ms
    for (;;) {
      const stages = await device.stages()
      const now = stages.at(-1)
      if (now?.at === at) return stages
      if (now?.at === 'over' || Date.now() > last)
        throw new Error(`${what}: ${device.who} is shown ${JSON.stringify(stages.slice(-6))}`)
      await wait(100)
    }
  }
  /** On their own screen and on the other one, where they are off the map as long as nothing is heard of them. */
  const hasHero = async ({ device, who }) => {
    await sees(leader, `${device.who} in their seat`, `${seatOf(who)}.awayMs === undefined`)
    await until(device, `the hero of ${device.who}`, ({ hero, playerTile }) => hero === who && playerTile, BACK_MS)
    await until(leader, `${device.who} at the leader`, ({ players }) => players[who], BACK_MS)
  }
  for (const guest of guests) await comeIn(guest)

  // ─── who plays
  const nothing = async () => {}
  /** What the story does not ask: a deed that was begun anew may come to another question. */
  const guess = (ids) => ids[below(ids.length)]
  const personAt = async (who, device) => {
    const hands = keyboard(noted(device))
    const place = { mapId: null, met: new Set() }
    return { who, device, hands, page: device, place, hero: await child(device, nothing, hands, { place, guess }) }
  }
  const all = [await personAt(FIRST, leader)]
  for (const guest of guests) all.push(Object.assign(guest, await personAt(guest.who, guest.device), { isAway: false }))
  const [ben, ida = null] = guests
  /** Who can do something now, without those who are away. */
  let here = all
  let isOver = false
  /** While the line is gone the button opens the menu of the guest, and nothing else gets through until it is shut. */
  const keepTheMenuShut = async (guest) => {
    while (!isOver) {
      const run = guest.isAway ? null : await look(guest.device).catch(() => null)
      if (run?.menu?.page === 'pause') await guest.hands.pause().catch(() => {})
      await wait(300)
    }
  }
  const menus = guests.map(keepTheMenuShut)
  /** Until no scene goes on anywhere, for as long as a line may be silent in between: it may say something more, to whoever's turn it is. */
  const settle = async () => {
    const last = Date.now() + SCENE_MS
    for (let quietSince = Date.now(); Date.now() - quietSince < QUIET_MS; ) {
      await Promise.all(here.map(({ hero }) => hero.settle({ waits: false })))
      const runs = await Promise.all(here.map(({ device }) => look(device)))
      if (!runs.every((run) => run && !run.dialogueOpen && !run.ask && !run.skipOffered)) quietSince = Date.now()
      if (Date.now() > last) throw new Error('The scene never comes to an end')
    }
  }
  /**
   * Go after whoever does something. When they do not get on, one may stand in their only way, before a door say, and
   * goes somewhere else for a moment.
   */
  const follow = async (me, doer, isOver) => {
    const spotOf = async () => (await look(doer.device))?.playerTile
    let spot = null
    let since = Date.now()
    const isStuck = () => Date.now() - since > MAKES_ROOM_AFTER_MS
    const watch = async () => {
      while (!isOver()) {
        const now = await spotOf()
        if (now?.x !== spot?.x || now?.y !== spot?.y) [spot, since] = [now, Date.now()]
        await wait(200)
      }
    }
    const walk = async () => {
      while (!isOver()) {
        await comeAlong(me, doer, () => isOver() || isStuck(), doer.place)
        if (isOver()) return
        const { open } = (await groundOf(me.device)) ?? { open: [''] }
        const there = { x: belowAside(open[0].length || 1), y: belowAside(open.length) }
        const end = Date.now() + ELSEWHERE_MS
        await walkNear(
          me,
          async () => there,
          () => isOver() || Date.now() > end,
          doer.place,
        )
      }
    }
    await Promise.all([watch(), walk()])
  }
  /** Be with whoever does something, and read what is said to oneself meanwhile. */
  const meanwhile = async (me, doer, isDone) => {
    let isAsked = false
    const listen = async () => {
      while (!isDone()) {
        const run = await look(me.device)
        isAsked = Boolean((run?.dialogueOpen || run?.ask) && run.turn === me.who)
        if (isAsked) await me.hero.settle({ waits: false })
        else await wait(50)
      }
    }
    const walk = async () => {
      while (!isDone()) {
        await follow(me, doer, () => isDone() || isAsked)
        await wait(50)
      }
    }
    await Promise.all([listen(), walk()])
  }
  /** What must not happen, ends the game: `playOn` takes what a deed throws for a deed to do again. */
  let ends = () => {}
  const ended = new Promise((_, failed) => (ends = failed))
  const orItEnds = async (promise) => {
    try {
      return await promise
    } catch (error) {
      ends(error)
      return new Promise(() => {})
    }
  }
  const same = (what) =>
    orItEnds(allSee({ leader, guests: here.filter((one) => one !== all[0]).map(({ device }) => device) }, what))
  const sorted = (what = {}) => Object.entries(what).sort()
  const things = ({ bags, gold, equipped }, who) =>
    JSON.stringify([sorted(bags[who]), gold[who], sorted(equipped[who])])
  const thingsOf = async ({ who }) => things(await look(leader), who)
  const without = (guest) => all.filter((one) => one !== guest)

  // ─── what happens on the way, each once
  /** Resolves with the time when the network is there again. */
  let mended = null
  let isMended = false
  const cut = ({ device, cable }, ms) => {
    cable.cut()
    setApart(device, true)
    isMended = false
    say(`the network of ${device.who} is gone for ${ms / 1000} s`)
    mended = wait(ms).then(() => {
      cable.mend()
      isMended = true
      say(`the network of ${device.who} is there again`)
      return Date.now()
    })
  }
  /** Nobody was asked about them again, and they have the place and the things they had. */
  const isInPlace = async (guest, had) => {
    await hasHero(guest)
    const { knocks, seats } = await leader.evaluate('came')
    if (knocks !== guests.length) throw new Error(`Whoever came back was asked about: ${knocks} knocks`)
    const lines = seats.filter(({ seat }) => seat === guest.seat)
    if (new Set(seats.map(({ seat }) => seat)).size !== guests.length || lines.slice(1).some(({ isBack }) => !isBack))
      throw new Error(`Somebody came back to another place: ${JSON.stringify(seats)}`)
    if (had !== null)
      await until(leader, `${guest.device.who} with ${had}`, (now) => things(now, guest.who) === had, BACK_MS)
    here = all
    guest.isAway = false
    setApart(guest.device, false)
    return lines.length
  }
  const isBack = async (guest, had) => {
    const since = await mended
    const stages = await stageIs(guest, 'playing', 'coming back', BACK_MS)
    const line = await isInPlace(guest, had)
    // By their own app: whoever leads may have finished something first.
    const took = Math.max(0, stages.at(-1).ms - since)
    say(`${guest.device.who} was back ${(took / 1000).toFixed(1)} s after the network, over line ${line}`)
  }
  const mustSearch = async ({ device }, before) => {
    if (!(await device.stages()).slice(before).some(({ at }) => at === 'searching'))
      throw new Error(`The network was gone, and ${device.who} was never told that it looks for the leader`)
  }
  const losesTheNetwork = (guest, on) => ({
    name: `the network goes while ${guest.device.who} is on their way`,
    isNow: (deed, what) => deed === 'talk' && what === on,
    async run(doDeed) {
      const before = (await guest.device.stages()).length
      const had = await thingsOf(guest)
      const goes = wait(INTO_IT_MS).then(() => cut(guest, SHORT_CUT_MS))
      // Where it broke off they do it again once they are back.
      await doDeed(guest).catch((error) => say(`broken off: ${error.message}`))
      await goes
      await isBack(guest, (await thingsOf(guest)) === had ? had : null)
      await mustSearch(guest, before)
    },
  })
  const events = [
    losesTheNetwork(ben, 'carrot-barrel'),
    {
      name: 'the network is gone for long, and the leader goes through a door',
      isNow: (deed, on) => deed === 'go' && on === 'forest',
      async run(doDeed) {
        const before = (await ben.device.stages()).length
        const had = await thingsOf(ben)
        cut(ben, LONG_CUT_MS)
        here = without(ben)
        await stageIs(ben, 'searching', 'without a network', NOTICED_MS)
        await doDeed(all[0])
        whenBack = async () => {
          await isBack(ben, had)
          await mustSearch(ben, before)
        }
      },
    },
    {
      name: 'the leader goes back to building, and plays on',
      isNow: (deed, on) => deed === 'talk' && on === 'owl',
      async run(doDeed) {
        // Their network may still be gone.
        await comeTogether()
        const before = (await ben.device.stages()).length
        const run = await look(leader)
        for (const guest of guests) {
          guest.isAway = true
          setApart(guest.device, true)
        }
        await leader.evaluate(`build(${JSON.stringify(CHANGED)})`)
        for (const guest of guests) await stageIs(guest, 'waiting', 'while the leader builds', NOTICED_MS)
        say('everybody waits while the leader builds')
        await wait(BUILDING_MS)
        const seen = (await ben.device.stages()).slice(before)
        if (seen.length !== 1) throw new Error(`The guest should only wait, and saw ${JSON.stringify(seen)}`)
        const goesOn = Date.now()
        await leader.evaluate('playOn()')
        for (const guest of guests) {
          await stageIs(guest, 'playing', 'the next run', SCENE_MS)
          // The first player has their things until they sit there again.
          await isInPlace(guest, things(run, guest.who))
          const name = await guest.device.evaluate('pixelrpg.gameProjectResource.data.name')
          if (name !== CHANGED) throw new Error(`${guest.device.who} has the game from before: ${name}`)
          say(`${guest.device.who} is in the next run after ${((Date.now() - goesOn) / 1000).toFixed(1)} s`)
        }
        const { flags } = await look(leader)
        const lost = Object.keys(run.flags).filter((id) => run.flags[id] !== flags[id])
        if (lost.length) throw new Error(`The next run forgot ${lost.join(', ')}`)
        await settle()
        await lookAround()
        await same('the next run')
        await keep('the-next-run')
        await doDeed()
      },
    },
    {
      name: 'the guest puts the game away',
      isNow: (deed, on) => deed === 'take' && on === 'p-watering-can',
      async run(doDeed) {
        const before = (await ben.device.stages()).length
        const had = await thingsOf(ben)
        here = without(ben)
        setApart(ben.device, true)
        const until = Date.now() + PUT_AWAY_MS
        ben.isAway = true
        await ben.device.putAway()
        await wait(1000)
        const { perSecond } = await ben.device.pace(500)
        if (perSecond > 2) throw new Error(`The window is put away, and draws ${perSecond} frames a second`)
        say(`the guest has put the game away for ${PUT_AWAY_MS / 1000} s`)
        await doDeed(all[0])
        await wait(until - Date.now())
        const seat = await leader.evaluate(seatOf(ben.who))
        await ben.device.takeOut()
        const back = Date.now()
        await sees(ben.device, 'the picture of the guest', 'pace(300).perSecond > 0')
        await isInPlace(ben, had)
        const stages = (await ben.device.stages()).slice(before)
        if (stages.length) throw new Error(`The line should have stayed, but the guest saw ${JSON.stringify(stages)}`)
        say(
          `the guest looks again, and has their hero after ${((Date.now() - back) / 1000).toFixed(1)} s; ` +
            `for the leader they were ${seat.awayMs === undefined ? 'there' : 'away'} all the while`,
        )
      },
    },
    ...(ida
      ? [
          losesTheNetwork(ida, 'carrot-tub'),
          {
            name: 'the page is loaded anew',
            isNow: (deed, on) => deed === 'talk' && on === 'p-valve',
            async run(doDeed) {
              const had = await thingsOf(ida)
              ida.isAway = true
              here = without(ida)
              setApart(ida.device, true)
              const since = Date.now()
              await ida.device.loadAnew()
              await isInPlace(ida, had)
              say(
                `${ida.device.who} was back ${((Date.now() - since) / 1000).toFixed(1)} s after the page was loaded anew`,
              )
              await doDeed()
            },
          },
        ]
      : []),
  ]
  const left = new Set(events)
  /** What there is to do once the network is back, while the leader plays on alone. */
  let whenBack = null

  const comeTogether = async () => {
    const then = whenBack
    whenBack = null
    await then?.()
  }

  /** Everybody went through doors of their own. */
  const lookAround = async () => {
    for (const { place, device } of here) {
      const map = mapOf(await look(device))
      if (!map || place.mapId === map) continue
      place.mapId = map
      place.met.clear()
    }
  }

  /** Whoever is elsewhere goes to that map, too: a door takes only those at one screen. */
  const gather = async (mapId) => {
    const come = async ({ place, hero }) => {
      while (place.mapId !== mapId) await hero.go(doorTowards(place.mapId, mapId))
    }
    await lookAround()
    await Promise.all(here.map(come))
  }

  // ─── the story
  const doBy =
    (deed, words) =>
    async (doer = null) => {
      const able = whoCan(here, await look(leader), deed, words)
      const one = doer ?? able[below(able.length)]
      if (!one) throw new Error(`Nobody can ${deed} now`)
      story(`${one.who}: ${deed} ${words.join(' ')}`)
      let isDone = false
      const others = here
        .filter((other) => other !== one)
        .map((other) => meanwhile(other, one, () => isDone).catch((error) => story(`${other.who}: ${error}`)))
      try {
        await one.hero[deed](...words)
      } catch (error) {
        throw new Error(`${one.who}: ${error.message}`)
      } finally {
        isDone = true
        await Promise.all(others)
        await lookAround()
      }
    }
  const act =
    (deed) =>
    async (...words) => {
      await gather(mapOf(await look(leader)))
      const doDeed = doBy(deed, words)
      const event = [...left].find(({ isNow }) => isNow(deed, ...words))
      if (event) {
        left.delete(event)
        say(event.name)
        await orItEnds(event.run(doDeed))
      } else await doDeed()
      if (isMended) await orItEnds(comeTogether())
      await settle()
      await gather(deed === 'go' ? words[0] : mapOf(await look(leader)))
      await settle()
      await same(`after "${deed} ${words.join(' ')}"`)
    }
  const deeds = ['talk', 'take', 'go', 'beat', 'walkOnto'].map((deed) => [deed, act(deed)])
  const told = () => look(leader)
  const seen = new Set()
  const everybody = {
    ...Object.fromEntries(deeds),
    get mapId() {
      return all[0].place.mapId
    },
    has: async (item) => Object.values((await told()).bags).some((bag) => bag[item] > 0),
    flag: async (id) => (await told()).flags[id],
  }
  const go = everybody.go
  everybody.go = async (map) => {
    await go(map)
    if (seen.has(map) || here.length < all.length) return
    seen.add(map)
    await keep(map)
    say(`on the map "${map}"`)
  }

  /** The story counts as told once the feast was seen. The closing words come when somebody tells Granny that they are tired. */
  const sayGoodNight = async () => {
    const end = Date.now() + GOOD_NIGHT_MS
    while (!(await look(leader))?.menu?.page.startsWith('ending')) {
      if (Date.now() > end) throw new Error('The game never says its closing words')
      const deed = async () => {
        const { mapId } = everybody
        if (mapId === 'village') await everybody.talk('p-feast-granny', 'home')
        else await everybody.go(doorTowards(mapId, 'village'))
      }
      await deed().catch((error) => story(`good night: ${error.message}`))
      await settle()
    }
  }

  const plays = async () => {
    await settle()
    await same('the garden')
    await keep('garden')
    let isKept = Promise.resolve()
    const onTrouble = (what) => {
      troubles++
      say(`trouble: ${what}`)
      if (troubles <= KEPT_TROUBLES) isKept = keep(`trouble-${troubles}`)
    }
    await playOn(everybody, told, { steps, onTrouble })
    await isKept
    // Whoever is alone at the end still has somebody to wait for.
    await comeTogether()
    if (isWhole) {
      if (left.size) throw new Error(`Never happened: ${[...left].map(({ name }) => name).join('; ')}`)
      await sayGoodNight()
      for (const { device } of guests)
        await until(device, `the closing words at ${device.who}`, ({ menu }) => menu?.page === 'looks-on-over', BACK_MS)
      await keep('the-end')
    }
    isOver = true
    await Promise.all(menus)
  }
  return Promise.race([plays(), ended])
}

// ─── the run
const problems = []
const cables = []
let timer = null
let troubles = 0
try {
  const home = openHome()
  const peer =
    values.window ??
    (await bundle('scripts/browser/run-window.mjs', 'gjs', join(tmpdir(), `pixelrpg-run-window-${process.pid}.mjs`)))
  say('the window is bundled')
  const leader = await deviceOf(peer, 'the leader', 'leader')
  devices.push(leader)
  const guests = []
  for (const [kind, who] of [['app', SECOND], ...(values.browser ? [['browser', THIRD]] : [])]) {
    const cable = await home.layCable()
    cables.push(cable)
    const device = await GUESTS[kind]({ peer, through: cable.through })
    devices.push(device)
    setApart(device, true)
    guests.push({ device, who, cable })
  }
  await leader.evaluate(`show(${SIZE.width}, ${SIZE.height})`)
  // The game is for two as it is, and a guest without a place would only look on.
  const run = { address: HOME, players: 1 + guests.length, page: values.browser ? GUEST_PAGE : null }
  await leader.evaluate(`lead(${JSON.stringify(join(GAME, 'game-project.json'))}, ${JSON.stringify(run)})`)
  say('everything is open')
  timer = setInterval(() => void watchPace(), PACE_EVERY_MS)
  await Promise.race([play({ leader, guests }), endsInTime(Date.now())])
} catch (error) {
  await watchPace().catch(() => {})
  const broken = devices.flatMap((device) => {
    const how = isBroken(device)
    return how ? [`${device.who} ${how}. The last it said:\n${device.heard().join('\n')}`] : []
  })
  const slow = broken.length === 0 ? tooSlow() : null
  if (broken.length) problems.push('A device broke down, which is not about how fast the machine is', ...broken)
  // What was just now says little about a limit that is reached after the whole play: its own words do.
  else if (error instanceof TooLate) problems.push('It was not at its end in time')
  else {
    const rate = `${wholeRate()?.toFixed(1) ?? 'no'} frames a second in the whole play`
    problems.push(
      slow
        ? `The machine was slow just now (${slow}), with ${rate}, so this says little about the game`
        : `The machine was fast enough, with ${rate}, so look for it in the game or in the line`,
    )
  }
  problems.push(error.message)
  story(error.stack ?? String(error))
  await keep('failed')
} finally {
  clearInterval(timer)
  clearInterval(limit)
  await Promise.all(devices.map((device) => device.close()))
  for (const cable of cables) cable.close()
}
say(paceInWords())
say(
  `${problems.length ? '✖' : '✔'} ${isWhole ? 'The whole game' : 'The first steps'} for ${values.browser ? 'two apps and a browser' : 'two apps'} over a real line, seed ${values.seed} ` +
    `(${((Date.now() - began) / 60_000).toFixed(1)} minutes, ${troubles} deeds that did not work the first time)`,
)
for (const problem of problems) {
  story(problem)
  console.error(`  ${problem}`)
}
process.exit(problems.length ? 1 : 0)
