#!/usr/bin/env node
/**
 * Somebody plays `games/harvest` by keys and others look on, each on a device
 * of their own, over a real line and a relay of our own on this machine:
 * `node scripts/look-on.mjs [chrome|firefox] [gjs] [--pictures <folder>]`.
 *
 * One page of the browser leads, another looks on from the title page on, and
 * with `gjs` the game in a GTK window comes in while somebody talks. Every
 * device is asked what it shows, and that has to be what the leader shows; the
 * pictures of one moment have the same name. It ends with what it measured.
 * Build the page first; `gjs` needs a screen, GStreamer's WebRTC and libnice.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openChrome } from './browser/chrome.mjs'
import { openFirefox } from './browser/firefox.mjs'
import { openGjs } from './browser/gjs.mjs'
import { child, GAME } from './browser/harvest-child.mjs'
import { FEET, keyboard, look, sees, until } from './browser/player.mjs'
import { openRelay } from './browser/relay.mjs'
import { wait } from './browser/wire.mjs'
import { serveGame } from './serve-game.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BROWSERS = { chrome: openChrome, firefox: openFirefox }
const SIZE = { width: 640, height: 360 }
/** For the others to show what the leader shows: the picture is 100 ms late, and a new map has to be built. */
const SAME_MS = 15_000
/** How far from the leader's place a thing may be drawn, in tiles: people walk on while two devices are asked. */
const NEAR = 0.6
/** Two courses are laid over each other in steps of so many ms, up to {@link LATEST_MS}. */
const SHIFT_MS = 5
const LATEST_MS = 1000

const json = JSON.stringify

/** Each device keeps where the hero was in every frame, and the leader how much it said to whom. */
const SETUP = `(() => {
  const course = []
  globalThis.course = course
  const ownScene = globalThis.pixelrpg.excalibur.currentScene
  globalThis.pixelrpg.excalibur.on('postupdate', () => {
    const feet = ${FEET}
    // Not what is behind a guest's own title page; for the leader that is the first map.
    if (!globalThis.room && globalThis.pixelrpg.excalibur.currentScene === ownScene) return
    const map = globalThis.pixelrpg.excalibur.currentScene?.mapResource?.mapData?.id
    if (feet) course.push([Date.now(), feet.x, feet.y, map])
  })
  globalThis.said = {}
  /** The line, with an ear for how much goes over it. */
  const counted = (line, seat) => {
    const count = (globalThis.said[seat] = { since: Date.now(), kinds: {} })
    const note = (how) => (message) => {
      const size = JSON.stringify(message).length
      const kind = (count.kinds[message.kind] ??= { messages: 0, bytes: 0, largest: 0 })
      kind.messages++
      kind.bytes += size
      kind.largest = Math.max(kind.largest, size)
      return line[how](message)
    }
    return { send: note('send'), sendFast: note('sendFast'), events: line.events }
  }
  Object.assign(globalThis, {
    lead: async (options) => {
      globalThis.room = await globalThis.line.hostDevices({
        ...options,
        onDevice: (line, { seat, isBack }) => {
          globalThis.lastIn = { seat, isBack }
          globalThis.pixelrpg.together.lead(counted(line, seat))
        },
        onFailed: ({ problem }) => console.error('nobody came in: ' + problem),
      })
      return globalThis.room.code
    },
    lookOn: async (code, options) => {
      globalThis.host = await globalThis.line.joinDevice(code, options)
      globalThis.onlooker = globalThis.pixelrpg.together.lookOn(globalThis.host)
      return globalThis.host.ticket
    },
  })
  return true
})()`

/** What is on the screen of a device, as far as the devices have it in common. */
const SHOWN = `(() => {
  const game = globalThis.pixelrpg
  const run = game?.getRuntimeSnapshot()
  if (!run) return null
  const scene = game.excalibur.currentScene
  const map = scene.mapResource?.mapData
  const things = {}
  for (const actor of map ? scene.actors : []) {
    const id = game.placementIdOf(actor.id)
    if (id) things[id] = [actor.pos.x / map.tileWidth, actor.pos.y / map.tileHeight]
  }
  const { local } = run.players
  const { x, y } = ${FEET} ?? {}
  return {
    problem: globalThis.onlooker?.problem ?? null,
    text: run.dialogue && [run.dialogue.speaker, run.dialogue.text.length > 0],
    question: run.ask?.rowsOpen ? run.ask.count : null,
    map: map?.id, facing: run.facing, hp: run.hp, flags: run.flags, bag: local?.bag, gold: local?.gold,
    hero: x === undefined ? null : [x, y], things,
  }
})()`

/** Of two records only what is not the same. */
const unlike = (one, other) =>
  [one, other].map((all) => Object.fromEntries(Object.entries(all).filter(([id]) => one[id] !== other[id])))

/** The first thing in which one screen is not as the other, or `null`. */
function difference(leader, guest) {
  if (!guest) return 'there is no run'
  for (const part of ['problem', 'map', 'text', 'question', 'facing', 'hp', 'flags', 'bag', 'gold'])
    if (json(leader[part]) !== json(guest[part])) {
      const [is, should] = part === 'flags' ? unlike(guest.flags, leader.flags) : [guest[part], leader[part]]
      return `${part}: ${json(is)}, not ${json(should)}`
    }
  const places = (shown) => ({ 'the hero': shown.hero, ...shown.things })
  const [here, there] = [places(leader), places(guest)]
  for (const id of new Set([...Object.keys(here), ...Object.keys(there)])) {
    if (!here[id] || !there[id]) return `${id} is only at ${here[id] ? 'the leader' : 'the guest'}`
    const off = Math.hypot(here[id][0] - there[id][0], here[id][1] - there[id][1])
    if (off > NEAR) return `${id} is ${off.toFixed(2)} tiles off`
  }
  return null
}

/** Wait until every guest shows what the leader shows. */
async function allSee({ leader, guests }, what) {
  const end = Date.now() + SAME_MS
  for (const guest of guests) {
    for (;;) {
      const [here, there] = await Promise.all([leader.evaluate(SHOWN), guest.evaluate(SHOWN)])
      const wrong = difference(here, there)
      if (!wrong) break
      if (Date.now() > end) throw new Error(`${what}: ${guest.who} does not show it: ${wrong}`)
      await wait(20)
    }
  }
}

/** How late the course of the hero is at a guest: the shift in ms at which the two lie on each other best. */
function lateness(leader, guest) {
  const at = (ms) => {
    let low = 0
    let high = leader.length - 1
    if (ms < leader[0][0] || ms > leader[high][0]) return null
    while (high - low > 1) {
      const middle = (low + high) >> 1
      if (leader[middle][0] <= ms) low = middle
      else high = middle
    }
    const [from, to] = [leader[low], leader[high]]
    // Over a door or a halt of the page nobody walked.
    if (from[3] !== to[3] || to[0] - from[0] > 250) return null
    const part = (ms - from[0]) / (to[0] - from[0] || 1)
    return [from[1] + (to[1] - from[1]) * part, from[2] + (to[2] - from[2]) * part, from[3]]
  }
  let best = null
  for (let shift = 0; shift <= LATEST_MS; shift += SHIFT_MS) {
    const offs = []
    for (const [ms, x, y, map] of guest) {
      const was = at(ms - shift)
      if (was && was[2] === map) offs.push(Math.hypot(was[0] - x, was[1] - y))
    }
    const mean = offs.reduce((sum, off) => sum + off, 0) / offs.length
    if (offs.length && (!best || mean < best.mean))
      best = { ms: shift, mean, worst: offs.sort((a, b) => a - b)[Math.floor(offs.length * 0.99)] }
  }
  return best
}

/** How late a guest is, and what it took to show them the run. */
async function measure(leader, guest, seat) {
  const late = lateness(await leader.evaluate('course'), await guest.evaluate('course'))
  const { since, kinds } = await leader.evaluate(`said[${seat}]`)
  const seconds = (Date.now() - since) / 1000
  const rate = (what) => Object.values(kinds).reduce((sum, kind) => sum + kind[what], 0) / seconds
  console.log(
    `  ${guest.who}, ${seconds.toFixed(0)} s: ${late.ms} ms late, then ${late.mean.toFixed(3)} tiles off in the mean and ` +
      `${late.worst.toFixed(2)} in 99 of 100 frames; ${(rate('bytes') / 1000).toFixed(1)} KB in ${rate('messages').toFixed(0)} messages a second`,
  )
  for (const [kind, { messages, bytes, largest }] of Object.entries(kinds))
    console.log(`    ${kind}: ${messages}, ${Math.round(bytes / messages)} bytes in the mean, ${largest} at most`)
}

/** The devices, with the game open and ready to say who leads. */
async function openPage(open, url, who) {
  const page = await open(url, SIZE)
  await until(page, 'the title page', ({ menu }) => menu?.rows.includes('new-game'))
  await page.evaluate(`import('/line.js').then((line) => { globalThis.line = line; return true })`)
  await page.evaluate(SETUP)
  return Object.assign(page, { who })
}

async function openWindow(peer) {
  const window = await openGjs(peer)
  const { width, height } = SIZE
  await window.evaluate(`open(${json(join(GAME, 'game-project.json'))}, ${width}, ${height})`)
  await window.evaluate(SETUP)
  const shot = async () => Buffer.from(await window.evaluate('picture()'), 'base64')
  return Object.assign(window, { who: 'the window', shot })
}

/** Hands that show what is on the screen before they turn the first text away and take the first answer. */
function showing(page, onText, onQuestion) {
  const seen = new Set()
  const once = async (what, show) => {
    if (seen.has(what)) return
    seen.add(what)
    await show()
  }
  return {
    ...page,
    async keyDown(code) {
      if (code === 'Space') {
        const { ask, dialogueOpen } = await look(page)
        if (ask?.rowsOpen) await once('question', onQuestion)
        else if (dialogueOpen) await once('text', onText)
      }
      return page.keyDown(code)
    },
  }
}

async function play({ open, url, relay, peer, folder }, pages) {
  const { options } = relay
  const lineOptions = json({ ...options, guests: 3 })
  const [leader, guest] = await Promise.all([openPage(open, url, 'the leader'), openPage(open, url, 'the other page')])
  pages.push(leader, guest)
  const all = { leader, guests: [guest] }
  const picture = async (moment) => {
    const devices = [leader, ...all.guests]
    const shots = await Promise.all(devices.map((device) => device.shot()))
    for (const [at, shot] of shots.entries())
      writeFileSync(join(folder, `${moment}-${devices[at].who.replaceAll(' ', '-')}.png`), shot)
    console.log(`  ${moment}`)
  }

  const code = await leader.evaluate(`lead(${lineOptions})`)
  const ticket = await guest.evaluate(`lookOn(${json(code)}, ${json(options)})`)
  await wait(700)
  await picture('title')

  await keyboard(leader).pick('new-game')
  await until(leader, 'the run', ({ menu, playerTile }) => !menu && playerTile)
  let window = null
  const hero = await child(
    showing(
      leader,
      async () => {
        if (peer) {
          // In the middle of a text: it has to be on their screen as well.
          window = await openWindow(peer)
          pages.push(window)
          await window.evaluate(`lookOn(${json(code)}, ${json(options)})`)
          all.guests.push(window)
        }
        await allSee(all, 'a text')
        await picture('text')
      },
      async () => {
        await allSee(all, 'a question')
        await picture('question')
      },
    ),
    async () => {},
  )
  await hero.settle()
  await allSee(all, 'the garden')
  await picture('garden')
  await hero.talk('granny', 'yes')
  await allSee(all, 'after the talk')
  await hero.take('lost-spoon')
  await allSee(all, 'what was taken')

  await keyboard(leader).pause()
  await until(leader, 'the pause', ({ paused }) => paused)
  await wait(700)
  await picture('pause')
  await keyboard(leader).pause()
  await until(leader, 'the run going on', ({ paused }) => !paused)

  await hero.go('kitchen')
  await allSee(all, 'behind a door')
  await picture('kitchen')

  await measure(leader, guest, 1)
  // The page is opened anew, as after a phone that slept: the same seat, and the run as it is by then.
  await guest.reload()
  await hero.go('garden')
  await until(guest, 'the title page', ({ menu }) => menu?.rows.includes('new-game'))
  await guest.evaluate(`import('/line.js').then((line) => { globalThis.line = line; return true })`)
  await guest.evaluate(SETUP)
  await guest.evaluate(`lookOn(${json(code)}, ${json({ ...options, ticket })})`)
  const { seat, isBack } = await leader.evaluate('lastIn')
  if (seat !== 1 || !isBack) throw new Error(`Whoever comes back has seat ${seat}, back: ${isBack}`)
  await sees(
    guest,
    'the game without its loading picture',
    `getComputedStyle(document.getElementById('wait')).opacity === '0'`,
  )
  await allSee(all, 'after coming back')
  await picture('back')

  if (window) await measure(leader, window, 2)

  // Whoever closes their game is no trouble to the one who plays.
  await guest.close()
  pages.splice(pages.indexOf(guest), 1)
  all.guests.shift()
  await hero.go('kitchen')
  await allSee(all, 'after somebody left')
  await until(
    leader,
    'one guest less',
    async () => (await leader.evaluate('pixelrpg.together.guestCount')) === all.guests.length,
  )
}

const words = process.argv.slice(2)
const at = words.indexOf('--pictures')
const [, given] = at < 0 ? [] : words.splice(at, 2)
const folder = given ? resolve(given) : join(ROOT, 'apps/game-browser/dist/looked-on')
const unknown = words.filter((word) => !BROWSERS[word] && word !== 'gjs')
if (unknown.length) throw new Error(`Neither a browser this knows nor "gjs": ${unknown.join(', ')}`)
const browser = words.find((word) => BROWSERS[word]) ?? 'chrome'
mkdirSync(folder, { recursive: true })

const problems = []
const pages = []
const served = await serveGame(GAME)
try {
  const relay = await openRelay()
  try {
    const peer = words.includes('gjs')
      ? await relay.bundle('scripts/browser/look-on-window.mjs', 'gjs', 'window.mjs')
      : null
    await play({ open: BROWSERS[browser], url: served.url, relay, peer, folder }, pages)
  } catch (error) {
    problems.push(error.message)
    for (const [index, page] of pages.entries())
      await page
        .shot()
        .then((shot) => writeFileSync(join(folder, `failed-${index}.png`), shot))
        .catch(() => {})
  } finally {
    relay.close()
  }
} catch (error) {
  problems.push(error.message)
}
for (const { who, errors } of pages) problems.push(...errors.map((text) => `In the console of ${who}: ${text}`))
await Promise.all(pages.map((page) => page.close()))
served.close()
console.log(
  `${problems.length ? '✖' : '✔'} Looked on in ${browser}${words.includes('gjs') ? ' and a window' : ''} (${(performance.now() / 1000).toFixed(0)} s)`,
)
for (const problem of problems) console.error(`  ${problem}`)
process.exit(problems.length ? 1 : 0)
