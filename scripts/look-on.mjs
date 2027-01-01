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
 * Build the page first; `gjs` needs GStreamer's WebRTC and libnice, and gets a
 * screen of its own (`screen.mjs`).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openChrome } from './browser/chrome.mjs'
import { allSee, measure, openPage, openWindow, prepare } from './browser/devices.mjs'
import { openFirefox } from './browser/firefox.mjs'
import { child, GAME } from './browser/harvest-child.mjs'
import { keyboard, look, sees, until } from './browser/player.mjs'
import { openRelay } from './browser/relay.mjs'
import { wait } from './browser/wire.mjs'
import { ON_DESKTOP, moveToScreen } from './screen.mjs'
import { serveGame } from './serve-game.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BROWSERS = { chrome: openChrome, firefox: openFirefox }
const json = JSON.stringify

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
  await prepare(guest)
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

const isOnDesktop = process.argv.includes(`--${ON_DESKTOP}`)
const words = process.argv.slice(2).filter((word) => word !== `--${ON_DESKTOP}`)
const at = words.indexOf('--pictures')
const [, given] = at < 0 ? [] : words.splice(at, 2)
const folder = given ? resolve(given) : join(ROOT, 'apps/game-browser/dist/looked-on')
const unknown = words.filter((word) => !BROWSERS[word] && word !== 'gjs')
if (unknown.length) throw new Error(`Neither a browser this knows nor "gjs": ${unknown.join(', ')}`)
const browser = words.find((word) => BROWSERS[word]) ?? 'chrome'
if (words.includes('gjs')) await moveToScreen(isOnDesktop)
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
