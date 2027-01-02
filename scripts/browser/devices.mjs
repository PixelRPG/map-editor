/**
 * The devices of a game that is played over a line: pages of a browser and the
 * game in a GTK window, one way to ask each what it shows, and what tells
 * whether two of them show the same and how late one is.
 */
import { join } from 'node:path'
import { openGjs } from './gjs.mjs'
import { GAME } from './harvest-child.mjs'
import { stayInWindow, until } from './player.mjs'
import { wait } from './wire.mjs'

export const SIZE = { width: 640, height: 360 }
/** For the others to show what the leader shows: the picture is 100 ms late, and a new map has to be built. */
const SAME_MS = 15_000
/** How far from the leader's place a thing may be drawn, in tiles: people walk on while two devices are asked. */
const NEAR = 0.6
/** Two courses are laid over each other in steps of so many ms, up to {@link LATEST_MS}. */
const SHIFT_MS = 5
const LATEST_MS = 1000

const json = JSON.stringify

/**
 * Each device keeps where the heroes were in every frame, the leader how much it said to whom, and
 * whoever plays along how often their hero was put right and how long it took from a key to the first step.
 */
const SETUP = `(() => {
  const courses = (globalThis.courses = {})
  const puts = (globalThis.puts = [])
  const firsts = (globalThis.firsts = [])
  const ownScene = globalThis.pixelrpg.excalibur.currentScene
  let [own, last, pressedAt, stoodFor] = [null, null, null, 0]
  const press = () => {
    // Against a wall it goes nowhere, and the next one counts.
    if (stoodFor > 5) pressedAt = performance.now()
  }
  globalThis.addEventListener('keydown', press, { capture: true })
  // The canvas: what a GTK window hears of a finger goes no further.
  globalThis.pixelrpg.excalibur.canvas.addEventListener('pointermove', press, { capture: true })
  globalThis.pixelrpg.excalibur.on('postupdate', () => {
    // Not what is behind a guest's own title page; for the leader that is the first map.
    const scene = globalThis.pixelrpg.excalibur.currentScene
    if (!globalThis.room && scene === ownScene) return
    const map = scene?.mapResource?.mapData
    if (!map) return
    for (const actor of scene.actors) {
      const player = actor.name === 'player' && actor.getComponents().find((part) => typeof part.playerId === 'string')
      if (!player) continue
      const { x, y } = actor.collider.bounds.center
      const course = (courses[player.playerId] ??= [])
      course.push([Date.now(), x / map.tileWidth, y / map.tileHeight, map.id])
      if (player.playerId !== (globalThis.me ?? 'local')) continue
      const went = last && last[2] === map.id ? Math.hypot(x - last[0], y - last[1]) : 0
      last = [x, y, map.id]
      stoodFor = went > 0.01 ? 0 : stoodFor + 1
      if (pressedAt === null) continue
      const ms = performance.now() - pressedAt
      if (went > 0.01) firsts.push(ms)
      // Later than that something was in the way.
      if (went > 0.01 || ms > 400) pressedAt = null
    }
    const mine = globalThis.onlooker?.own
    if (mine && mine !== own) mine.onOff = (px) => puts.push([Date.now(), px])
    own = mine
  })
  globalThis.said = {}
  globalThis.ended = []
  /** Late by so many ms and without that share of what is fast: this machine alone has no such line. */
  const weathered = (line, { delayMs = 0, jitterMs = 0, loss = 0 }) => {
    if (!delayMs && !loss) return line
    let lastAt = 0
    const later = (at, tell) => setTimeout(tell, at - performance.now())
    return {
      events: line.events,
      send(message) {
        lastAt = Math.max(lastAt, performance.now() + delayMs + Math.random() * jitterMs)
        later(lastAt, () => line.send(message))
      },
      sendFast(message) {
        if (Math.random() >= loss) later(performance.now() + delayMs + Math.random() * jitterMs, () => line.sendFast(message))
      },
    }
  }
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
  const join = async (code, options) => {
    globalThis.host = await globalThis.line.joinDevice(code, options)
    return counted(weathered(globalThis.host, options.weather ?? {}), 'leader')
  }
  Object.assign(globalThis, {
    lead: async ({ weather = {}, ...options }) => {
      globalThis.room = await globalThis.line.hostDevices({
        ...options,
        onDevice: (line, { seat, isBack }) => {
          globalThis.lastIn = { seat, isBack }
          line.events.on('ended', ({ by }) => globalThis.ended.push({ seat, by, at: new Date().toISOString() }))
          // As the maker does it: whoever gets lost has their seat, and their map, until they are back.
          globalThis.pixelrpg.together.lead(counted(weathered(line, weather), seat), { place: seat, isBack })
        },
        onGuests: (guests) => globalThis.pixelrpg.together.doorKeeps(guests),
        onFailed: ({ problem }) => console.error('nobody came in: ' + problem),
      })
      return globalThis.room.code
    },
    lookOn: async (code, options) => {
      const line = await join(code, options)
      globalThis.onlooker = globalThis.pixelrpg.together.lookOn(line)
      return globalThis.host.ticket
    },
    playAlong: async (code, options) => {
      const line = await join(code, options)
      globalThis.onlooker = globalThis.pixelrpg.together.playAlong(line)
      while (!globalThis.onlooker.plays && !globalThis.onlooker.problem) await new Promise((done) => setTimeout(done, 20))
      globalThis.me = globalThis.onlooker.plays
      return { ticket: globalThis.host.ticket, plays: globalThis.me, problem: globalThis.onlooker.problem }
    },
  })
  return true
})()`

/** What is on the screen of a device, as far as the devices have it in common. */
export const SHOWN = `(() => {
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
  const isPlayer = (part) => typeof part.playerId === 'string'
  const heroes = {}
  for (const actor of map ? scene.actors : []) {
    const player = actor.name === 'player' && actor.isActive && actor.getComponents().find(isPlayer)
    if (player) heroes['the hero of ' + player.playerId] = [actor.pos.x / map.tileWidth, actor.pos.y / map.tileHeight]
  }
  return {
    problem: globalThis.onlooker?.problem ?? null,
    text: run.dialogue && [run.dialogue.speaker, run.dialogue.text.length > 0],
    question: run.ask?.rowsOpen ? run.ask.count : null,
    map: map?.id, flags: run.flags, bags: run.bags, gold: run.gold, turn: run.turn, heroes, things,
  }
})()`

/** Of two records only what is not the same. */
const unlike = (one, other) =>
  [one, other].map((all) => Object.fromEntries(Object.entries(all).filter(([id]) => one[id] !== other[id])))

/** The first thing in which one screen is not as the other, or `null`. */
function difference(leader, guest) {
  if (!guest) return 'there is no run'
  for (const part of ['problem', 'map', 'text', 'question', 'turn', 'flags', 'bags', 'gold'])
    if (json(leader[part]) !== json(guest[part])) {
      const [is, should] = part === 'flags' ? unlike(guest.flags, leader.flags) : [guest[part], leader[part]]
      return `${part}: ${json(is)}, not ${json(should)}`
    }
  const places = (shown) => ({ ...shown.heroes, ...shown.things })
  const [here, there] = [places(leader), places(guest)]
  for (const id of new Set([...Object.keys(here), ...Object.keys(there)])) {
    if (!here[id] || !there[id]) return `${id} is only at ${here[id] ? 'the leader' : 'the guest'}`
    const off = Math.hypot(here[id][0] - there[id][0], here[id][1] - there[id][1])
    if (off > NEAR) return `${id} is ${off.toFixed(2)} tiles off`
  }
  return null
}

/** Wait until every guest shows what the leader shows. */
export async function allSee({ leader, guests }, what) {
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
export function lateness(leader, guest) {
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
export async function measure(leader, guest, seat) {
  const late = lateness(await leader.evaluate('courses.local'), await guest.evaluate('courses.local'))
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
export async function openPage(open, url, who, options = {}) {
  const page = await open(url, { ...SIZE, ...options })
  await prepare(page)
  return Object.assign(page, { who })
}

/** After the page was opened, and each time it was loaded again. */
export async function prepare(page) {
  await stayInWindow(page)
  await until(page, 'the title page', ({ menu }) => menu?.rows.includes('new-game'))
  await page.evaluate(`import('/line.js').then((line) => { globalThis.line = line; return true })`)
  await page.evaluate(SETUP)
}

export async function openWindow(peer, who = 'the window', { width, height } = SIZE) {
  const window = await openGjs(peer)
  const sounds = join(GAME, '..', '..', 'packages', 'engine')
  await window.evaluate(`open(${json(join(GAME, 'game-project.json'))}, ${width}, ${height}, ${json(sounds)})`)
  await window.evaluate(SETUP)
  const shot = async () => Buffer.from(await window.evaluate('picture()'), 'base64')
  const say =
    (what) =>
    (...words) =>
      window.evaluate(`${what}(${words.map((word) => json(word)).join(', ')})`)
  return Object.assign(window, {
    who,
    shot,
    keyDown: say('keyDown'),
    keyUp: say('keyUp'),
    fingerDown: say('fingerDown'),
    fingerMove: say('fingerMove'),
    fingerUp: say('fingerUp'),
  })
}
