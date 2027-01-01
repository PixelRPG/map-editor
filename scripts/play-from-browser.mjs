#!/usr/bin/env node
/**
 * Somebody without the app plays along in `games/harvest`: a GTK window leads
 * and serves the page as the maker does, and a browser opens the address:
 * `node scripts/play-from-browser.mjs <chrome|firefox|webkit>… [--language de] [--size 360x640] [--pictures <folder>]`.
 *
 * They read the address from the leader's screen, say their name, knock, wait
 * for the Yes, play with a finger, answer Granny, load the page anew in the
 * middle of it, close the tab and open another one, lose the line and find back
 * by themselves, wait while the leader changes the game, stop, and stay on the
 * page until there is a game again. The tap on "Knock" takes them to the whole screen or, where the browser
 * does not let it, the page asks; a page that comes by itself asks, too, and the run goes on behind that. It tells how long the page and the game took, and the longest time the
 * leader saw one picture meanwhile. Build first; it gets
 * a screen of its own (`screen.mjs`).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { openChrome } from './browser/chrome.mjs'
import { openWindow } from './browser/devices.mjs'
import { finger } from './browser/finger.mjs'
import { openFirefox } from './browser/firefox.mjs'
import { child } from './browser/harvest-child.mjs'
import { fullScreenOf, keyboard, look, mapOf, sees, until } from './browser/player.mjs'
import { bundle } from './browser/relay.mjs'
import { openWebKit } from './browser/webkit.mjs'
import { wait } from './browser/wire.mjs'
import { ON_DESKTOP, moveToScreen } from './screen.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BROWSERS = { chrome: openChrome, firefox: openFirefox, webkit: openWebKit }
const WORDS = {
  en: {
    knock: 'Knock',
    with: 'Will you play with Mia?',
    asked: 'Mia still has to say Yes.',
    back: 'Your place is still kept for you.',
    reads: 'Mia is still reading.',
    waits: 'Mia is building some more.',
    stop: 'Stop playing',
    left: 'You have stopped.',
    searches: 'One moment, we are looking for Mia\u00a0…',
    nobody: 'There is no game there right now.',
  },
  de: {
    knock: 'Anklopfen',
    with: 'Spielst du mit Mia?',
    asked: 'Mia muss noch Ja sagen.',
    back: 'Dein Platz wartet noch.',
    reads: 'Mia liest noch.',
    waits: 'Mia baut gerade weiter.',
    stop: 'Aufhören',
    left: 'Du hast aufgehört.',
    searches: 'Einen Moment, wir suchen Mia\u00a0…',
    nobody: 'Gerade ist dort kein Spiel.',
  },
}
const STEP_MS = 30_000
const NAME = 'Ida'
/** What the game is called after some building. */
const CHANGED = 'Harvest at night'
const SERVER_ENDS_MS = 3_000
const KEPT = 'JSON.stringify({ ...localStorage })'
const PLACE = 'pixelrpg.place'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    language: { type: 'string', default: 'en' },
    size: { type: 'string', default: '360x640' },
    // Device pixels in a CSS pixel: 2 or 3 on a phone. Firefox and Chrome only.
    ratio: { type: 'string', default: '1' },
    pictures: { type: 'string' },
    window: { type: 'string' },
    [ON_DESKTOP]: { type: 'boolean', default: false },
    address: { type: 'string', default: '127.0.0.1' },
  },
})
const unknown = positionals.filter((kind) => !BROWSERS[kind])
if (unknown.length > 0 || positionals.length === 0) throw new Error(`Not a browser this knows: ${unknown}`)
await moveToScreen(values[ON_DESKTOP])
const words = WORDS[values.language]
const [width, height] = values.size.split('x').map(Number)
const folder = values.pictures ? resolve(values.pictures) : join(ROOT, 'apps/game-browser/dist/played-from-browser')
mkdirSync(folder, { recursive: true })

const json = JSON.stringify
let began = performance.now()
const say = (what) => console.log(`  ${((performance.now() - began) / 1000).toFixed(1).padStart(5)} s  ${what}`)

/** Says what goes wrong on the page in the moment it does, so that one sees between which steps it was. */
function sayErrors({ errors }) {
  const push = errors.push.bind(errors)
  errors.push = (...texts) => {
    for (const text of texts) say(`in the console of the guest: ${text.split('\n')[0].slice(0, 300)}`)
    return push(...texts)
  }
}

/** What stands on the page before and after the game. */
const PAGE = `(() => {
  const seen = (id) => { const part = document.getElementById(id); return part && part.offsetParent !== null ? part : null }
  const box = (part) => { const { x, y, width, height } = part.getBoundingClientRect(); return [x + width / 2, y + height / 2] }
  const go = seen('go') ?? seen('other')
  return {
    title: seen('title')?.textContent ?? '', more: seen('more')?.textContent ?? '', button: go?.textContent ?? '',
    at: go && box(go), field: seen('name') ? 'name' : seen('code') ? 'code' : null,
    path: location.pathname, plays: globalThis.pixelrpg?.together?.onlooker?.plays ?? null,
    note: document.getElementById('note')?.textContent ?? '', hasGame: Boolean(globalThis.pixelrpg),
  }
})()`

/** What stands beside the text about whoever reads. */
const STILL_BUSY = `(() => {
  const parts = pixelrpg.excalibur.currentScene.world.entities.flatMap((one) => one.getComponents())
  return parts.find((part) => 'waitsFor' in part)?.waitsFor ?? null
})()`

/** What the open page of options says about large letters. */
const LARGE_LETTERS = `(() => {
  const parts = pixelrpg.excalibur.currentScene.world.entities.flatMap((one) => one.getComponents())
  const rows = parts.find((part) => Array.isArray(part.stack))?.stack.at(-1)?.rows
  return rows?.find(({ id }) => id === 'letters')?.value.text.en ?? null
})()`

async function untilPage(page, what, is) {
  const end = Date.now() + STEP_MS
  for (;;) {
    const now = await page.evaluate(PAGE).catch(() => null)
    if (now && is(now)) return now
    if (Date.now() > end) throw new Error(`Not reached: ${what}. The page: ${json(now)}`)
    await wait(30)
  }
}

/** The server ends once the socket of the last guest is gone, a moment after the run. */
async function untilRefused(url) {
  const end = Date.now() + SERVER_ENDS_MS
  const answers = () =>
    fetch(url).then(
      () => true,
      () => false,
    )
  while (await answers()) {
    if (Date.now() > end) throw new Error('The server is still there after the run')
    await wait(100)
  }
}

const touch = async (page, [x, y]) => {
  await page.fingerDown(x, y)
  await wait(60)
  await page.fingerUp()
}

/** What the tap that goes in did to the screen. Then they play in the window, where a finger finds what it looks for. */
async function backToWindow(page, kind) {
  await sees(
    page,
    'the full screen, or a question about it',
    `document.fullscreenElement || document.getElementById('full')`,
  )
  const is = await fullScreenOf(page)
  say(`the tap and the whole screen: ${is}`)
  // The page makes the finger of WebKit itself, and no browser takes that for one.
  if (kind !== 'webkit' && is !== 'on') throw new Error('The tap does not take the guest to the whole screen')
  if (is === 'on') await page.evaluate('document.exitFullscreen().then(() => true)')
  else await playWithout(page)
  await sees(
    page,
    'the window',
    `!document.fullscreenElement && !document.getElementById('full') && innerWidth === ${width}`,
  )
}

async function playWithout(page) {
  const at = await page.evaluate(`(() => {
    const { x, y, width, height } = document.querySelector('#full button + button').getBoundingClientRect()
    return [x + width / 2, y + height / 2]
  })()`)
  await touch(page, at)
}

async function play(kind, leader, open) {
  const picture = async (device, moment) => {
    writeFileSync(join(folder, `${kind}-${moment}-${values.size}-${values.language}.png`), await device.shot())
    say(moment)
  }
  const keys = keyboard(leader)
  const gaps = async (what) => say(`${what}: ${json(await leader.evaluate('longestGaps()'))}`)
  await leader.evaluate(
    `leadHome(${json({ address: values.address, page: join(ROOT, 'apps/game-browser/dist/guest-page'), language: values.language, name: 'Mia' })})`,
  )
  await keys.pick('new-game')
  await until(leader, 'the run', ({ menu, playerTile }) => !menu && playerTile)
  let readsSlowly = false
  const handsOf = ({ turn, hero }) => (readsSlowly || (turn && turn !== hero) ? null : keys)
  const asLeader = await child(leader, async () => {}, keys, { goesBack: true, handsOf })
  await asLeader.settle()
  await gaps('the leader alone')
  await keys.pause()
  for (const row of ['players', 'other-device']) await keys.pick(row)
  const { menu } = await until(leader, 'the address', ({ menu }) => menu?.rows.includes('browser'))
  say(`the leader waits: ${json(menu.rows)}`)
  await gaps('the door opens')
  await picture(leader, 'leader-waits')
  // As if nobody had come for a minute.
  await leader.evaluate(`(() => {
    const { systems } = pixelrpg.excalibur.currentScene.world.systemManager
    systems.find((system) => 'waitsSince' in system).waitsSince -= 60_000
    return true
  })()`)
  await until(leader, 'what may be in the way', ({ menu }) => menu?.page === 'other-device')
  await wait(300)
  await picture(leader, 'leader-waits-long')
  const said = await leader.evaluate(`(() => {
    const { way } = runDoor.browsers
    return { address: way.address, code: runDoor.room.code }
  })()`)

  const opened = performance.now()
  const page = await open(`http://${said.address}/${said.code.toUpperCase()}`)
  const first = await untilPage(page, 'the name', ({ field, title }) => field === 'name' && title === words.with)
  say(`the page is there after ${Math.round(performance.now() - opened)} ms, with the browser`)
  if (first.path !== '/') throw new Error(`The code still stands in the address: ${first.path}`)
  await page.evaluate(`Boolean(document.getElementById('name').value = ${json(NAME)})`)
  await picture(page, 'guest-name')
  await touch(page, first.at)
  await backToWindow(page, kind)
  await untilPage(page, 'the question', ({ title }) => title === words.asked)
  await picture(page, 'guest-waits')
  await until(leader, 'the knock', ({ menu }) => menu?.page === 'knock')
  await picture(leader, 'leader-asked')
  await gaps('the page loads')
  // A page that comes by itself takes no key at first.
  await wait(1000)
  await keys.pick('yes')
  const yes = performance.now()
  const isIn = (run) => run.hero === 'player-2' && run.playerTile
  await until(page, 'the hero of the guest', isIn)
  // Whose hero this is: without it the driver would read where the leader stands.
  await page.evaluate("Boolean((window.me = 'player-2'))")
  say(`the game is there ${Math.round(performance.now() - yes)} ms after the Yes`)
  await gaps('the game loads')
  await picture(page, 'guest-plays')
  await picture(leader, 'leader-plays')

  // The page they waited at goes away by itself.
  await until(leader, 'the run without a menu', ({ menu, paused }) => !menu && !paused)
  const hand = finger(page)
  // The first touch brings the stick.
  await hand.touch([width / 2, height / 2])
  const asGuest = await child(page, async () => {}, hand, { goesBack: true })
  await asGuest.settle({ waits: false })
  await asGuest.talk('granny', 'yes')
  await asLeader.settle()
  if (!(await asLeader.flag('cake-begun'))) throw new Error('The leader did not hear the answer of the guest')
  say('the guest answered Granny')
  await gaps('both play')
  await picture(page, 'guest-talked')
  const { bags } = await look(leader)
  say(`the bags: ${json(bags)}`)

  // The leader reads, and the guest taps on after the last line.
  readsSlowly = true
  const reading = asLeader.talk('garden-sign')
  await until(page, 'the text of the leader', ({ dialogueOpen }) => dialogueOpen)
  const tapsUntil = Date.now() + STEP_MS
  while ((await page.evaluate(STILL_BUSY)) !== words.reads) {
    if (Date.now() > tapsUntil) throw new Error('Nobody says whom the guest waits for')
    await hand.point([width / 2, height / 2])
  }
  await picture(page, 'guest-waits-for-the-reader')
  readsSlowly = false
  await reading

  // On a phone the words are large from the start, and small once somebody has said so.
  const isPhone = Math.min(width, height) < 600 && (await page.evaluate('navigator.maxTouchPoints')) > 0
  const [usual, other] = isPhone ? ['On', 'Off'] : ['Off', 'On']
  const seesOptions = async (letters) => {
    await hand.pause()
    await until(page, 'the menu of the guest', ({ menu }) => menu?.rows.includes('options'))
    await picture(page, `guest-menu-letters-${letters}`)
    await hand.pick('options')
    await until(page, 'the options', ({ menu }) => menu?.rows.includes('letters'))
    const said = await page.evaluate(LARGE_LETTERS)
    if (said !== letters) throw new Error(`Large letters at ${values.size}: ${said}`)
    await picture(page, `guest-options-letters-${letters}`)
  }
  await seesOptions(usual)
  await hand.pick('letters')

  // It keeps nothing of the run: loaded anew it still knows the code, the place, the name and the letters.
  const { [PLACE]: place = '{}', ...kept } = JSON.parse(await page.evaluate(KEPT))
  const known = { 'pixelrpg.guest-name': NAME, 'pixelrpg.large-letters': `${other === 'On'}` }
  if (!isDeepStrictEqual(kept, known)) throw new Error(`The page keeps ${Object.keys(kept)}`)
  // Not its values: whoever has the ticket has the place.
  const ofPlace = Object.keys(JSON.parse(place)).sort().join()
  if (ofPlace !== 'code,page,seenAt,ticket') throw new Error(`The page keeps of the place: ${ofPlace}`)
  await page.reload()
  const again = await untilPage(page, 'the place that waits', ({ title }) => title === words.back)
  await picture(page, 'guest-loaded-anew')
  await touch(page, again.at)
  await wait(300)
  const afresh = await fullScreenOf(page)
  if (afresh !== 'off') throw new Error(`Whoever left the full screen has it "${afresh}" after a reload`)
  // Their place waited, so nobody is asked about them again.
  await until(page, 'the guest once more', isIn)
  await finger(page).touch([width / 2, height / 2])
  await seesOptions(other)
  say(`the guest is in once more, on ${mapOf(await look(page))}`)

  // They close the tab by mistake, and open the address again.
  const isPlaying = ({ title, hasGame }) => title === '' && hasGame
  const { plays: inTab } = await untilPage(page, 'who they play', isPlaying)
  await page.reopen()
  const inNewTab = await untilPage(page, 'the place in a new tab', ({ title }) => title === words.back)
  await picture(page, 'guest-in-a-new-tab')
  await touch(page, inNewTab.at)
  await backToWindow(page, kind)
  await until(page, 'the guest in the new tab', isIn)
  const { plays: now } = await untilPage(page, 'who they play now', isPlaying)
  if (now !== inTab) throw new Error(`In the new tab they play ${now} instead of ${inTab}`)
  await finger(page).touch([width / 2, height / 2])
  say('the guest is back after closing the tab')

  // The screen of a phone went dark, and its system cut the line. For two seconds nobody finds a way.
  await untilPage(page, 'the picture', isPlaying)
  await leader.evaluate('cutLines(2_000)')
  const { plays: before } = await untilPage(page, 'the search', ({ note }) => note === words.searches)
  await picture(page, 'guest-searches')
  const cut = performance.now()
  await untilPage(page, 'the way back', ({ note, plays }) => note === '' && plays === before)
  await until(page, 'the guest back in place', isIn)
  say(`the guest found back by themselves ${Math.round(performance.now() - cut)} ms later`)

  // Back to building, and on with a game that is another one by then. The guest presses nothing.
  // As if they had not left the full screen before: then the page that comes by itself asks.
  await page.evaluate(`(sessionStorage.removeItem('pixelrpg.no-full-screen'), true)`)
  await leader.evaluate('(pixelrpg.setRuntimeMode(false), runDoor.runEnded(), true)')
  // A new page, without the game of the run before.
  const waits = ({ title, button, hasGame }) => title === words.waits && button === words.stop && !hasGame
  await untilPage(page, 'the page of who waits', waits)
  await picture(page, 'guest-while-they-build')
  await leader.evaluate(`Boolean((pixelrpg.gameProjectResource.data.name = ${json(CHANGED)}))`)
  await gaps('they build')
  await leader.evaluate('(pixelrpg.setRuntimeMode(true), runDoor.runBegan(), true)')
  const goesOn = performance.now()
  await until(page, 'the guest in the next run', isIn)
  say(`the guest is in the next run after ${Math.round(performance.now() - goesOn)} ms`)
  if ((await fullScreenOf(page)) !== 'asks')
    throw new Error('The page of the next run does not ask about the full screen')
  await picture(page, 'guest-asked')
  await playWithout(page)
  await sees(page, 'the game without the question', `!document.getElementById('full')`)
  const name = await page.evaluate('pixelrpg.gameProjectResource.data.name')
  if (name !== CHANGED) throw new Error(`The guest has the game from before: ${name}`)
  await gaps('the next run')
  await picture(page, 'guest-in-the-next-run')

  await page.evaluate('Boolean(pixelrpgVisit.leave())')
  await untilPage(page, 'the end', ({ title }) => title === words.left)
  if (PLACE in JSON.parse(await page.evaluate(KEPT))) throw new Error('The page keeps a place nobody waits for')
  await picture(page, 'guest-stopped')
  await gaps('the rest')
  await leader.evaluate('runDoor.close().then(() => true)')
  await untilRefused(`http://${said.address}/`)

  // Nobody is there: no page of the browser about servers, and no press when they play again.
  const { at: knockAgain } = await page.evaluate(PAGE)
  const errorsBefore = page.errors.length
  await touch(page, knockAgain)
  await untilPage(page, 'the page without a game', ({ title }) => title === words.nobody)
  await picture(page, 'guest-nobody-there')
  await leader.evaluate('(runDoor.openDoor(), true)')
  await untilPage(page, 'the way in once more', ({ field }) => field === 'name')
  // The page asks whether somebody is there, and Chrome writes down each time that nobody is.
  const refused = `Failed to load resource: net::ERR_CONNECTION_REFUSED http://${said.address}/`
  const others = page.errors.splice(errorsBefore).filter((text) => text !== refused)
  page.errors.splice(errorsBefore, 0, ...others)
  const next = await leader.evaluate('runDoor.browsers.way.address')
  if (next !== said.address) throw new Error(`The address is another one by now: ${next}`)
  say('the page saw by itself that there is a game again')
  await leader.evaluate('runDoor.close().then(() => true)')
  if (page.errors.length) throw new Error(`In the console of the guest: ${page.errors.join('\n')}`)
}

/** Whether it went well; what did not is said and pictured. */
async function playIn(kind, peer) {
  began = performance.now()
  const devices = []
  let problem = null
  try {
    const leader = await openWindow(peer, 'the leader', { width, height })
    devices.push(leader)
    await play(kind, leader, async (url) => {
      const page = await BROWSERS[kind](url, {
        width,
        height,
        touch: true,
        ratio: Number(values.ratio),
        languages: values.language,
      })
      devices.push(page)
      sayErrors(page)
      return page
    })
  } catch (error) {
    problem = error
    for (const [at, device] of devices.entries()) await tellOf(device, at ? 'the guest' : 'the leader', kind)
  }
  await Promise.all(devices.map((device) => device.close()))
  console.log(`${problem ? '✖' : '✔'} ${kind} played along from the page of the app`)
  if (problem) console.error(problem.stack)
  return problem === null
}

async function tellOf(device, name, kind) {
  const { map, hero, menu, turn, dialogue, ask, paused, input, feet } = (await look(device).catch(() => null)) ?? {}
  console.error(`  ${name}: ${json({ map, hero, menu, turn, dialogue, ask, paused, input, feet })}`)
  for (const text of device.errors) console.error(`  ${text}`)
  const shot = await device.shot().catch(() => null)
  if (shot) writeFileSync(join(folder, `failed-${kind}-${name.replace(' ', '-')}.png`), shot)
}

const scratch = mkdtempSync(join(tmpdir(), 'pixelrpg-lead-'))
let isFine = true
try {
  const peer = values.window ?? (await bundle('scripts/browser/lead-window.mjs', 'gjs', join(scratch, 'window.mjs')))
  // One after the other: how long the leader sees one picture is measured.
  for (const kind of positionals) isFine = (await playIn(kind, peer)) && isFine
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
process.exit(isFine ? 0 : 1)
