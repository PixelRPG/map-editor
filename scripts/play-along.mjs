#!/usr/bin/env node
/**
 * Two people play `games/harvest` together, each on a device of their own, over a
 * real line and a relay of our own on this machine:
 * `node scripts/play-along.mjs <leader> <guest> [--short] [--stroll <seconds>] [--late <ms>] [--loss <share>] [--pictures <folder>]`,
 * where a device is `chrome`, `firefox` or `gjs`, the game in a GTK window.
 *
 * The guest has a hero of their own: they answer Granny, go through a door,
 * close the game for ten seconds and come back, search, and buy something with
 * the coins of the mayor, while the leader walks about and does the rest. Once they
 * are together again the leader takes the tools into the run: the guest walks on,
 * what is painted and its undo are on their screen, and so is one edit of each other
 * kind: people, tasks, a part of the game, a picture, music, sounds and, where `gjs` leads, the size of
 * the map (`browser/edits-in-run.mjs`). Then the leader builds on another map and comes back. The
 * two screens have to be the same whenever both stand. Then both walk about at
 * random for as long as `--stroll` says, and it tells how often the guest's hero
 * was put right. `--short` leaves out the search and ends when the guest has come back. `--late` is for there and back, on top of what this machine takes.
 * `--window` names a GTK window that is bundled already, which takes half a minute.
 * Build the page first; `gjs` needs GStreamer's WebRTC and libnice, and gets a
 * screen of its own (`screen.mjs`).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { openChrome } from './browser/chrome.mjs'
import { allSee, lateness, openPage, openWindow, SIZE } from './browser/devices.mjs'
import { CANDLE_PRICE, editEachKind, GAME_MARK } from './browser/edits-in-run.mjs'
import { finger } from './browser/finger.mjs'
import { openFirefox } from './browser/firefox.mjs'
import { child, GAME } from './browser/harvest-child.mjs'
import { FEET, frames, keyboard, look, mapOf, NEXT_FRAME, sees, until } from './browser/player.mjs'
import { openRelay } from './browser/relay.mjs'
import { wait } from './browser/wire.mjs'
import { ON_DESKTOP, moveToScreen } from './screen.mjs'
import { serveGame } from './serve-game.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BROWSERS = { chrome: openChrome, firefox: openFirefox }
const AWAY_MS = 10_000
/** Both walk so long before they stand still and are compared. */
const LEG_MS = 8000
/** For the last steps to arrive and the hero to be put right. */
const LINE_MS = 500
/** How far from home somebody strolls, in tiles: the doors are farther. */
const STROLL = 3
const TILES_A_SECOND = 5
const HOMES = { garden: [11, 13], village: [18, 14] }
/** So much of the way of each hero a play that failed tells. */
const LAST_STEPS = 60
/** The last is where the largest jumps are thrown at once. */
const OFFS_PX = [1, 4, 12]
/** For one scene, however slow the devices are. */
const SCENE_MS = 60_000
const TILE_PX = 16

const json = JSON.stringify
const say = (what) => console.log(`  ${(performance.now() / 1000).toFixed(1).padStart(5)} s  ${what}`)

/**
 * Wait for `ms`, or until the hero is too far from `home` and comes no nearer. The page looks,
 * frame by frame: on a slow machine a key is held for longer than it was meant to, and a door is not far.
 */
const holdNear = (device, [homeX, homeY], ms) =>
  device.evaluate(`new Promise((done) => {
    const end = performance.now() + ${ms}
    let far = ${STROLL}
    const next = () => {
      const feet = ${FEET}
      const now = feet ? Math.hypot(feet.x - ${homeX}, feet.y - ${homeY}) : Infinity
      if (now > far || performance.now() > end) return done(now > far)
      far = Math.max(${STROLL}, now + 0.1)
      ${NEXT_FRAME}(next)
    }
    const feet = ${FEET}
    if (feet) far = Math.max(far, Math.hypot(feet.x - ${homeX}, feet.y - ${homeY}) + 0.1)
    next()
  })`)

/** Walk about at random near the home on that map until `isOver`. */
async function stroll(device, hands, { mapId, home }, isOver) {
  while (!isOver()) {
    const run = await look(device)
    if (run && mapOf(run) !== mapId) {
      // Whoever has something to do goes back, and is not in the way of somebody who walks on.
      await hands.letGo()
      await wait(100)
      continue
    }
    if (run?.dialogueOpen && run.turn === run.hero) await keyboard(device).act()
    if (!run?.feet || run.dialogueOpen) {
      await wait(100)
      continue
    }
    const { x, y } = run.feet
    const ms = Math.random() < 0.15 ? 60 : 150 + Math.random() * 900
    const away = (angle, far) => Math.hypot(x + Math.cos(angle) * far - home[0], y + Math.sin(angle) * far - home[1])
    const any = Math.random() * 2 * Math.PI
    const isTooFar = away(any, (ms / 1000) * TILES_A_SECOND) > STROLL
    const angle = isTooFar ? Math.atan2(home[1] - y, home[0] - x) : any
    const eighth = (Math.round((angle * 4) / Math.PI) * Math.PI) / 4
    await hands.lean(Math.cos(eighth), Math.sin(eighth))
    // Home, and not past it.
    const isStray = await holdNear(
      device,
      home,
      isTooFar ? Math.min(ms, 100 + (away(0, 0) / TILES_A_SECOND) * 1000) : ms,
    )
    // Not always over a stand: a player turns round while walking.
    if (isStray || Math.random() < 0.3) await hands.letGo()
    if (Math.random() < 0.2) await wait(300)
  }
  await hands.letGo()
}

/** Ways in eight directions, by keys and by a finger. */
const byKeys = (device) => {
  let down = []
  const hold = async (codes) => {
    for (const code of down.filter((one) => !codes.includes(one))) await device.keyUp(code)
    for (const code of codes.filter((one) => !down.includes(one))) await device.keyDown(code)
    down = codes
  }
  return {
    lean: (dx, dy) =>
      hold([
        ...(Math.abs(dx) > 0.1 ? [dx > 0 ? 'ArrowRight' : 'ArrowLeft'] : []),
        ...(Math.abs(dy) > 0.1 ? [dy > 0 ? 'ArrowDown' : 'ArrowUp'] : []),
      ]),
    letGo: () => hold([]),
  }
}
const byFinger = (device, hand) => {
  let isDown = false
  return {
    async lean(dx, dy) {
      const [x, y] = hand.thumb
      if (!isDown) await hand.steer([null, dx, dy])
      else await device.fingerMove(x + dx * 45, y + dy * 45)
      isDown = true
    },
    async letGo() {
      if (isDown) await hand.stop()
      isDown = false
    },
  }
}

/** The mark of the map on the screen: the same one wherever it is the same. */
const markOf = (mapId) => `Object.values(pixelrpg.together.game.marks(${mapId}, []).maps)[0]`
const MARK = markOf('pixelrpg.excalibur.currentScene.mapResource.mapData.id')
/** Small, and nobody is on it while the leader builds. */
const OTHER_MAP = 'inn'
/** Takes the first tile of the first layer off the open map, as a stroke of the eraser does. */
const ERASE = `(() => {
  const [layer] = pixelrpg.excalibur.currentScene.mapResource.mapData.layers
  const { x, y } = layer.sprites[0]
  return pixelrpg.paintTileAt(layer.id, x, y, 0)
})()`
/** A cabbage more: it lies there until somebody lifts it. Says the id it got. */
const cabbageOn = ({ x, y }) => `pixelrpg.placeObjectAt('cabbage', 'layer_things', ${x}, ${y})`
/** The placed thing `id` has a body on the map that is shown. */
const isThere = (id) => `pixelrpg.excalibur.currentScene.entities.some((body) =>
  body.isActive && body.getComponents().some((part) => part.id === ${JSON.stringify(id)}))`
/** How many heroes are on the map that is shown. */
const HEROES_SHOWN = `pixelrpg.excalibur.currentScene.actors.filter((actor) =>
  actor.name === 'player' && actor.getComponents().some((part) => typeof part.playerId === 'string')).length`

/**
 * The leader builds while the guest plays on: both are on one map and stand. The guest
 * walks while the leader has the tools, a stroke, a new thing and the undo of each are on
 * both screens, one edit of each other kind is at the guest, and the hero of the leader is back where it was.
 */
async function buildMeanwhile({ leader, guest }, asGuest, home, picture) {
  const [before, theirs] = await Promise.all([leader.evaluate(MARK), guest.evaluate(MARK)])
  if (before !== theirs) throw new Error('The two have other maps before anything is built')
  const { playerTile: stood } = await look(leader)
  if (!(await leader.evaluate(`(pixelrpg.buildInRun(true), pixelrpg.areToolsHere() && pixelrpg.isWorldAlive())`)))
    throw new Error('The leader did not get the tools in the run')
  await sees(guest, 'the map without the hero of the leader', `${HEROES_SHOWN} === 1`)
  if (!(await leader.evaluate(ERASE))) throw new Error('The stroke of the leader was not done')
  const painted = await leader.evaluate(MARK)
  if (painted === before) throw new Error('The stroke of the leader changed nothing')
  await sees(guest, 'the stroke of the leader', `${MARK} === ${JSON.stringify(painted)}`)
  await asGuest.walkOnto(home[0] + 2, home[1])
  await leader.evaluate('pixelrpg.undo()')
  await sees(guest, 'the undo of the leader', `${MARK} === ${JSON.stringify(before)}`)
  // Where the hero of the leader stood nobody stands now.
  const thing = await leader.evaluate(cabbageOn(stood))
  if (!thing) throw new Error('The thing of the leader was not placed')
  await sees(guest, 'the thing of the leader', isThere(thing))
  await picture('built')
  await leader.evaluate('pixelrpg.undo()')
  await sees(guest, 'the map without that thing', `!${isThere(thing)} && ${MARK} === ${JSON.stringify(before)}`)
  const game = await leader.evaluate(GAME_MARK)
  await sees(guest, 'the game of the leader', `${GAME_MARK} === ${JSON.stringify(game)}`)
  await editEachKind({ leader, guest }, say)
  // The mood takes its time.
  await wait(1000)
  await picture('other-things')
  await leader.evaluate('(pixelrpg.buildInRun(false), true)')
  await until(
    leader,
    'the hero of the leader',
    ({ playerTile }) => playerTile?.x === stood.x && playerTile?.y === stood.y,
  )
  await sees(guest, 'the hero of the leader', `${HEROES_SHOWN} === 2`)
}

/** The leader builds on another map: the guest plays on where they are, has each edit of it, and meets the leader again. */
async function buildOnAnotherMap({ leader, guest }, asGuest, home) {
  const here = mapOf(await look(guest))
  const there = markOf(JSON.stringify(OTHER_MAP))
  const open = async (mapId) => {
    await leader.evaluate(`(void pixelrpg.loadMap(${JSON.stringify(mapId)}), true)`)
    const isOpen = `pixelrpg.currentMapId === ${JSON.stringify(mapId)} && pixelrpg.areToolsHere()`
    await sees(leader, `the tools on "${mapId}"`, isOpen)
  }
  await leader.evaluate('(pixelrpg.buildInRun(true), true)')
  await open(OTHER_MAP)
  const before = await leader.evaluate(there)
  if (!(await leader.evaluate(ERASE))) throw new Error('The stroke on the other map was not done')
  const painted = await leader.evaluate(there)
  if (painted === before) throw new Error('The stroke on the other map changed nothing')
  await sees(guest, 'the stroke on the other map', `${there} === ${JSON.stringify(painted)}`)
  await asGuest.walkOnto(home[0] + 1, home[1])
  await leader.evaluate('pixelrpg.undo()')
  await sees(guest, 'the undo on the other map', `${there} === ${JSON.stringify(before)}`)
  if (mapOf(await look(guest)) !== here) throw new Error('The guest went along with the leader')
  await open(here)
  await leader.evaluate('(pixelrpg.buildInRun(false), true)')
  await sees(guest, 'the hero of the leader again', `${HEROES_SHOWN} === 2`)
  say('the leader built on another map, and the guest played on')
}

/** Where every hero stands on that device, in pixels. */
const HEROES = `(() => {
  const heroes = {}
  for (const [id, course] of Object.entries(globalThis.courses)) heroes[id] = course.at(-1)
  return heroes
})()`

/** The last steps of every hero, tile by tile and with the map. */
const WAYS_GONE = `Object.entries(globalThis.courses).map(([id, course]) => {
  const tiles = course.map(([, x, y, map]) => map + ' ' + Math.floor(x) + ',' + Math.floor(y))
  return id + ': ' + tiles.filter((tile, at) => tile !== tiles[at - 1]).slice(-${LAST_STEPS}).join(' · ')
})`

/** Why whoever plays along may see "One moment…": a map is not there yet, or the line is silent or broken. */
const WAITS_FOR = `(() => {
  const { onlooker, said, ended } = globalThis
  if (!onlooker) return 'lines that ended: ' + JSON.stringify(ended) + ', has said: ' + JSON.stringify(said)
  const { waitsSince, silence, problem } = onlooker
  const since = waitsSince === null ? 'for no map' : 'for a map since ' + Math.round(performance.now() - waitsSince) + ' ms'
  return 'waits ' + since + ', has heard nothing for ' + Math.round(silence.ms) + ' ms, problem: ' + problem + ', has said: ' + JSON.stringify(said)
})()`

/** Whether no hero has moved for half a second. */
const STANDS = `Object.values(globalThis.courses).every((course) =>
  course.slice(-30).every(([, x, y]) => Math.hypot(x - course.at(-1)[1], y - course.at(-1)[2]) < 0.001))`

/** Both walk for that long, and stand still now and then. Tells how far apart the devices had each hero then. */
async function strollFor(ms, { leader, guest }, hands, mapId) {
  const home = HOMES[mapId]
  const apart = []
  const end = Date.now() + ms
  while (Date.now() < end) {
    const legEnd = Math.min(end, Date.now() + LEG_MS)
    const isOver = () => Date.now() > legEnd
    await Promise.all([
      stroll(leader, hands.leader, { mapId, home }, isOver),
      stroll(guest, hands.guest, { mapId, home: [home[0] + 1, home[1]] }, isOver),
    ])
    // A short tap sends somebody to that place, and they are still on the way.
    await Promise.all([leader, guest].map((device) => sees(device, 'everybody standing', STANDS)))
    await wait(LINE_MS)
    const [here, there] = await Promise.all([leader.evaluate(HEROES), guest.evaluate(HEROES)])
    for (const id of Object.keys(here))
      apart.push([id, Math.hypot(here[id][1] - there[id][1], here[id][2] - there[id][2]) * TILE_PX])
  }
  return apart
}

/** Since when the measuring counts. */
async function beginMeasuring(guest) {
  await guest.evaluate('Boolean((puts.length = 0, firsts.length = 0, true))')
  return Date.now()
}

async function tell(what, { leader, guest }, since, apart) {
  const minutes = (Date.now() - since) / 60_000
  const puts = (await guest.evaluate('puts')).map(([, px]) => px)
  // Each time it became more than that, not each word of the leader that said so.
  const times = (limit) => puts.filter((px, at) => px > limit && !((puts[at - 1] ?? 0) > limit)).length / minutes
  const firsts = (await guest.evaluate('firsts')).sort((a, b) => a - b)
  const part = (share) => firsts[Math.floor(firsts.length * share)]?.toFixed(0) ?? '-'
  const recent = (course) => course.filter(([ms]) => ms > since)
  const [atLeader, atGuest] = await Promise.all([leader.evaluate('courses'), guest.evaluate('courses')])
  const rate = (course) => (recent(course).length / minutes / 60).toFixed(0)
  const { ms: own } = lateness(recent(atGuest['player-2']), recent(atLeader['player-2'])) ?? {}
  const { ms: other } = lateness(recent(atLeader.local), recent(atGuest.local)) ?? {}
  say(
    `${what}, ${(minutes * 60).toFixed(0)} s: put right by more than ${OFFS_PX.map((px) => `${px} px ${times(px).toFixed(1)}`).join(', ')} times a minute, ` +
      `${Math.max(0, ...puts).toFixed(1)} px at most; key to first step ${part(0.5)} ms, ${part(0.95)} in 95 of 100 (${firsts.length}); ` +
      `standing ${Math.max(...apart.map(([, px]) => px)).toFixed(2)} px apart at most (${apart.length}); ` +
      `the guest ${own} ms late at the leader, the leader ${other} at the guest; ${rate(atLeader.local)} and ${rate(atGuest['player-2'])} frames a second`,
  )
}

async function play({ kinds, url, relay, peer, folder, weather, strollMs, isShort }, pages) {
  const open = async (kind, who) => {
    // Only the guest plays by finger.
    const options = { touch: who === 'the guest' }
    const device = kind === 'gjs' ? await openWindow(peer, who) : await openPage(BROWSERS[kind], url, who, options)
    pages.push(device)
    return device
  }
  const close = async (device) => {
    pages.splice(pages.indexOf(device), 1)
    await device.close()
    if (device.errors.length) throw new Error(`In the console of ${device.who}: ${device.errors.join('\n')}`)
  }
  const [leader, first] = await Promise.all([open(kinds.leader, 'the leader'), open(kinds.guest, 'the guest')])
  const both = { leader, guest: first }
  const picture = async (moment) => {
    const devices = [leader, both.guest]
    const shots = await Promise.all(devices.map((device) => device.shot()))
    for (const [at, shot] of shots.entries())
      writeFileSync(join(folder, `${moment}-${devices[at].who.replaceAll(' ', '-')}.png`), shot)
    say(moment)
  }
  const same = (what) => allSee({ leader, guests: [both.guest] }, what)
  /** A door takes only whoever goes through it: each device shows the map of its own hero. */
  const isApart = async (here, there, what) => {
    await until(both.guest, `${what}, the guest on "${there}"`, (run) => mapOf(run) === there && run.playerTile)
    const { map, players } = await look(leader)
    if (map !== here || !players['player-2']) throw new Error(`${what}: the leader is on "${map}", not on "${here}"`)
    say(`${what}: the leader on "${here}", the guest on "${there}"`)
  }
  const options = { ...relay.options, weather }
  const comeIn = async (code, ticket) => {
    const answer = await both.guest.evaluate(`playAlong(${json(code)}, ${json({ ...options, ticket })})`)
    if (answer.plays !== 'player-2') throw new Error(`The guest plays ${answer.plays}: ${answer.problem}`)
    // Behind the title page there is a hero, too.
    await until(both.guest, 'the hero of the guest', ({ hero, playerTile }) => hero === answer.plays && playerTile)
    return answer.ticket
  }

  say('both are open')
  const code = await leader.evaluate(`lead(${json({ ...options, guests: 3 })})`)
  await keyboard(leader).pick('new-game')
  await until(leader, 'the run', ({ menu, playerTile }) => !menu && playerTile)
  const ticket = await comeIn(code)
  const asLeader = await child(leader, async () => {}, keyboard(leader), { goesBack: true })
  say('both are in')
  let thumb = finger(both.guest)
  let asGuest = await child(both.guest, async () => {}, thumb, { goesBack: true })
  /** Until no scene goes on: it may say something more after a while, to the one whose turn it is. */
  const settleBoth = async () => {
    const end = Date.now() + SCENE_MS
    for (;;) {
      await Promise.all([asLeader, asGuest].map((one) => one.settle({ waits: false })))
      const runs = await Promise.all([look(leader), look(both.guest)])
      if (runs.every((run) => run && !run.dialogueOpen && !run.skipOffered)) return
      if (Date.now() > end) throw new Error('The scene never comes to an end')
    }
  }
  await settleBoth()
  await thumb.touch([SIZE.width / 2, SIZE.height / 2])
  await same('the garden')
  await picture('garden')

  /** One does something, and the other walks about, away from the doors. */
  const meanwhile = async (task, doer, walker, device, hands) => {
    let [isDone, hasWalked] = [false, false]
    const { mapId } = walker
    const home = HOMES[mapId]
    const walk = async () => {
      await walker.walkOnto(...home)
      await stroll(device, hands, { mapId, home }, () => isDone)
    }
    // A scene may say something more when the one who began it thinks it is over, and only they can read on.
    const act = async () => {
      await task()
      isDone = true
      while (!hasWalked) await doer.settle()
    }
    const done = await Promise.allSettled([
      act().finally(() => (isDone = true)),
      walk().finally(() => (hasWalked = true)),
    ])
    for (const { reason } of done) if (reason) throw reason
    await settleBoth()
  }
  const guestDoes = (task) => meanwhile(task, asGuest, asLeader, leader, byKeys(leader))
  const leaderDoes = (task, hands) => meanwhile(task, asLeader, asGuest, both.guest, hands)
  const isTrue = async (flag) => {
    if (!(await asLeader.flag(flag))) throw new Error(`Not done: ${flag}`)
  }

  await guestDoes(() => asGuest.talk('granny', 'yes'))
  await isTrue('cake-begun')
  await same('after the talk of the guest')
  await picture('after-the-talk')
  await leaderDoes(() => asLeader.take('lost-spoon'), byFinger(both.guest, thumb))
  say('the spoon')
  if (!isShort) {
    await guestDoes(() => asGuest.talk('plum', 'carrot'))
    await same('after the plum')
    say('the plum')
  }

  await asGuest.go('kitchen')
  await isApart('garden', 'kitchen', 'behind the door of the guest')
  await picture('apart')
  await asLeader.go('kitchen')
  await same('in the kitchen')
  await picture('kitchen')
  if (!isShort) {
    await asGuest.talk('p-flour-chest')
    await asLeader.settle()
    await asLeader.talk('granny')
    await asGuest.settle()
    await same('the cake')
    say('the cake')
  }

  // As a phone that is put away. The leader plays on.
  await close(both.guest)
  const left = Date.now()
  await asLeader.go('garden')
  if (!isShort) await asLeader.go('village')
  say('the guest is away')
  both.guest = await open(kinds.guest, 'the guest')
  await wait(Math.max(0, left + AWAY_MS - Date.now()))
  await comeIn(code, ticket)
  const { seat, isBack } = await leader.evaluate('lastIn')
  say('the guest is back in')
  if (seat !== 1 || !isBack) throw new Error(`Whoever comes back has seat ${seat}, back: ${isBack}`)
  await isApart(isShort ? 'garden' : 'village', 'kitchen', 'after coming back')
  thumb = finger(both.guest, thumb.thumb)
  asGuest = await child(both.guest, async () => {}, keyboard(both.guest), { goesBack: true })
  await settleBoth()
  await asGuest.go('garden')
  if (!isShort) await asGuest.go('village')
  await settleBoth()
  await same('together again')
  await picture('back')
  await buildMeanwhile(both, asGuest, HOMES[isShort ? 'garden' : 'village'], picture)
  await settleBoth()
  await same('after the leader built')
  say('the leader built, and the guest played on')
  await buildOnAnotherMap(both, asGuest, HOMES[isShort ? 'garden' : 'village'])
  await settleBoth()
  await same('after the leader built on another map')
  if (isShort) return

  for (const place of ['p-carrot-tree', 'carrot-barrel']) await guestDoes(() => asGuest.talk(place))
  for (const place of ['p-carrot-house', 'carrot-tub']) await leaderDoes(() => asLeader.talk(place), byKeys(both.guest))
  await guestDoes(() => asGuest.talk('mayor'))
  const goldOfGuest = async () => {
    const { gold, hero } = await look(both.guest)
    return gold[hero]
  }
  const before = await goldOfGuest()
  await guestDoes(() => asGuest.talk('stall-merchant', 'shop-buy-candle'))
  await until(both.guest, 'the candle of the guest', ({ bags, hero }) => bags[hero].candle === 1, 5000)
  if (await asLeader.has('candle')) throw new Error('The leader has the candle of the guest')
  const paid = before - (await goldOfGuest())
  if (paid !== CANDLE_PRICE) throw new Error(`The guest paid ${paid} for the candle, not ${CANDLE_PRICE}`)
  await same('after buying')
  await picture('bought')

  if (!strollMs) return
  const home = HOMES.village
  await Promise.all([asLeader.walkOnto(...home), asGuest.walkOnto(home[0] + 1, home[1])])
  const ways = { keys: byKeys(both.guest), 'a finger': byFinger(both.guest, thumb) }
  for (const [name, guest] of Object.entries(ways)) {
    const since = await beginMeasuring(both.guest)
    const apart = await strollFor(strollMs / 2, both, { leader: byKeys(leader), guest }, 'village')
    await tell(`by ${name}`, both, since, apart)
  }
  await frames(leader, 2)
  if (mapOf(await look(leader)) !== 'village') say('they strolled through a door')
  await picture('strolled')
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    short: { type: 'boolean', default: false },
    stroll: { type: 'string', default: '0' },
    late: { type: 'string', default: '0' },
    loss: { type: 'string', default: '0' },
    pictures: { type: 'string' },
    window: { type: 'string' },
    [ON_DESKTOP]: { type: 'boolean', default: false },
  },
})
const [leader, guest] = positionals
for (const kind of [leader, guest])
  if (!BROWSERS[kind] && kind !== 'gjs') throw new Error(`Not a device this knows: ${kind}`)
if (positionals.includes('gjs')) await moveToScreen(values[ON_DESKTOP])
const folder = values.pictures ? resolve(values.pictures) : join(ROOT, 'apps/game-browser/dist/played-along')
mkdirSync(folder, { recursive: true })
const delayMs = Number(values.late) / 2
const weather = { delayMs, jitterMs: delayMs ? 12 : 0, loss: Number(values.loss) }

const problems = []
const pages = []
const served = await serveGame(GAME)
try {
  const relay = await openRelay()
  try {
    const peer = [leader, guest].includes('gjs')
      ? (values.window ?? (await relay.bundle('scripts/browser/look-on-window.mjs', 'gjs', 'window.mjs')))
      : null
    const kinds = { leader, guest }
    await play(
      {
        kinds,
        url: served.url,
        relay,
        peer,
        folder,
        weather,
        strollMs: Number(values.stroll) * 1000,
        isShort: values.short,
      },
      pages,
    )
  } catch (error) {
    problems.push(error.message)
    for (const page of pages) {
      const { map, hero, turn, dialogue, ask, paused, skipOffered, input, feet, bags, gold } =
        (await look(page).catch(() => null)) ?? {}
      const said = json({ map, hero, turn, dialogue, ask, paused, skipOffered, input, feet, bags, gold })
      const keys = await page.evaluate('pixelrpg.excalibur.input.keyboard.getKeys()').catch(() => null)
      problems.push(`${page.who}: ${said}, keys ${keys}`)
      const waits = await page.evaluate(WAITS_FOR).catch(() => null)
      if (waits) problems.push(`${page.who} ${waits}`)
      const ways = await page.evaluate(WAYS_GONE).catch(() => [])
      problems.push(...ways.map((way) => `${page.who} saw the way of ${way}`))
      await page
        .shot()
        .then((shot) => writeFileSync(join(folder, `failed-${page.who.replaceAll(' ', '-')}.png`), shot))
        .catch(() => {})
    }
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
  `${problems.length ? '✖' : '✔'} ${guest} played along with ${leader} (${(performance.now() / 1000).toFixed(0)} s)`,
)
for (const problem of problems) console.error(`  ${problem}`)
process.exit(problems.length ? 1 : 0)
