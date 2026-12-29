#!/usr/bin/env node
/**
 * Devices find each other by a code, for real: pages in browsers and a GJS
 * process, over a relay of our own on this machine. Nothing here leaves it.
 *
 * `node scripts/line-in-browser.mjs [chrome] [firefox] [webkit] [gjs]`: each
 * one named with a page like itself, the first with three more, and `gjs` with a page of the first browser
 * named, both ways round; Chrome when nothing is named. Build the page first;
 * `gjs` needs GStreamer's WebRTC and libnice, `webkit` a screen.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { openChrome } from './browser/chrome.mjs'
import { openFirefox } from './browser/firefox.mjs'
import { openGjs } from './browser/gjs.mjs'
import { openWebKit } from './browser/webkit.mjs'
import { wait } from './browser/wire.mjs'
import { serveGame } from './serve-game.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BROWSERS = { chrome: openChrome, firefox: openFirefox, webkit: openWebKit }
const STEP_MS = 20_000
/** A page without a game, where the line is loaded as a page with one would. */
const BLANK = 'fonts/fusion-pixel/OFL.txt'
const SMALL = { width: 320, height: 240 }

const bundles = mkdtempSync(join(tmpdir(), 'pixelrpg-line-'))

function bundle(source, app, name) {
  const outfile = join(bundles, name)
  return new Promise((done, failed) => {
    // Its launcher takes GJS where there is one, and the bundler of the lockfile runs in Node only.
    const cli = join(ROOT, 'node_modules/@gjsify/cli/lib/index.js')
    const globals = app === 'gjs' ? ['--globals', 'auto,dom'] : []
    const child = spawn(process.execPath, [cli, 'build', source, '--app', app, '--outfile', outfile, ...globals], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let said = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (said += chunk))
    child.once('error', failed)
    child.once('close', (code) => (code === 0 ? done(outfile) : failed(new Error(`${source}:\n${said}`))))
  })
}

const freePort = () =>
  new Promise((done, failed) => {
    const server = createServer()
    server.once('error', failed).listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })

/** What every device keeps: its lines by name, and what came over them. */
const SETUP = `(() => {
  const keep = (name, line, isBack = false) => {
    const heard = { sure: [], fast: [], ended: null, isBack }
    line.events.on('message', (message) => heard.sure.push(message))
    line.events.on('fast-message', (message) => heard.fast.push(message))
    line.events.on('ended', ({ by }) => { heard.ended = by })
    globalThis.lines[name] = { line, heard }
  }
  Object.assign(globalThis, {
    lines: {},
    failed: [],
    host: async (options) => {
      const { hostDevices } = globalThis.line
      globalThis.room = await hostDevices({
        ...options,
        onDevice: (line, { seat, isBack }) => keep('guest' + seat, line, isBack),
        onFailed: ({ problem }) => globalThis.failed.push(problem),
      })
      return globalThis.room.code
    },
    join: async (name, code, options) => {
      try {
        keep(name, await globalThis.line.joinDevice(code, options))
        return 'in'
      } catch (error) {
        return error.problem ?? String(error)
      }
    },
  })
  return true
})()`

/** One of the two, in words of a test. */
async function device(page) {
  if (page.name !== 'GJS') {
    await until(`${page.name} to have the page`, () =>
      page.evaluate(`location.pathname.endsWith(${JSON.stringify(BLANK)}) && document.readyState === 'complete'`),
    )
    await page.evaluate(`import('/line.js').then((line) => { globalThis.line = line; return true })`)
  }
  await page.evaluate(SETUP)
  const json = JSON.stringify
  return {
    page,
    host: (options) => page.evaluate(`host(${json(options)})`),
    join: (code, options, name = 'host') => page.evaluate(`join(${json(name)}, ${json(code)}, ${json(options)})`),
    say: (to, message, how = 'send') => page.evaluate(`Boolean(lines.${to}.line.${how}(${json(message)}), true)`),
    heard: (from) => page.evaluate(`globalThis.lines.${from}?.heard ?? null`),
    forget: (whom) => page.evaluate(`delete lines.${whom}`),
    leave: (whom) => page.evaluate(`lines.${whom}.line.leave().then(() => lines.${whom}.heard.ended)`),
    ticket: (of) => page.evaluate(`lines.${of}.line.ticket`),
    seats: () => page.evaluate(`room.guests.map(({ seat, isHere }) => seat + (isHere ? '' : ' away')).join(', ')`),
    failed: () => page.evaluate('failed'),
    closeRoom: () => page.evaluate('Boolean(room.close(), true)'),
  }
}

async function until(what, is, ms = STEP_MS) {
  const end = Date.now() + ms
  for (;;) {
    const found = await is()
    if (found) return found
    if (Date.now() > end) throw new Error(`Not reached: ${what}`)
    await wait(30)
  }
}

function same(what, found, wanted) {
  const [is, should] = [found, wanted].map((value) => JSON.stringify(value))
  if (is !== should) throw new Error(`${what}: ${is} instead of ${should}`)
}

/** They meet, talk both ways over both channels, and the guest says goodbye. */
async function talk(host, guest, code, options) {
  same('joining', await knock(guest, code, options), 'in')
  await until('the host to have a guest', () => host.heard('guest1'))
  const big = 'ä'.repeat(100_000)
  for (const [from, to, name, other] of [
    [host, guest, 'guest1', 'host'],
    [guest, host, 'host', 'guest1'],
  ]) {
    await from.say(name, { kind: 'word', payload: { by: from.page.name } })
    await from.say(name, { kind: 'big', payload: big })
    const { sure } = await until('what was said', async () => {
      const heard = await to.heard(other)
      return heard.sure.length === 2 && heard
    })
    same('the sure channel', sure, [
      { kind: 'word', payload: { by: from.page.name } },
      { kind: 'big', payload: big },
    ])
    // One of these may be lost, so it is said until it arrives.
    await until('a fast word', async () => {
      await from.say(name, { kind: 'fast', payload: 1 }, 'sendFast')
      return (await to.heard(other)).fast.some(({ kind, payload }) => kind === 'fast' && payload === 1)
    })
  }
}

async function goodbye(host, guest) {
  same('who left, for the guest', await guest.leave('host'), 'me')
  await until('the host to hear the goodbye', async () => (await host.heard('guest1')).ended === 'peer')
  await host.forget('guest1')
}

/** Once the host has the room open again, which it does as soon as a line is over. */
const knock = (guest, code, options) =>
  until('the room to be open again', async () => {
    const outcome = await guest.join(code, options)
    return outcome !== 'not-found' && outcome
  })

/** Why joining fails, each time as a person would hear it. */
async function refusals(host, guest, relay, code) {
  const { options } = relay
  same('a code of nobody', await guest.join('nobody22', options), 'not-found')
  const nowhere = { ...options, relayUrl: `ws://127.0.0.1:${await freePort()}` }
  same('no relay', await guest.join(code, nowhere), 'no-relay')
  same('one who builds', await knock(guest, code, { ...options, session: 'edit' }), 'other-kind')
  await until('the host to know of it', async () => (await host.failed()).includes('other-kind'))
  // Somebody has the room and says nothing.
  const deaf = new WebSocket(`${options.relayUrl}/room/deaf2222?role=host`)
  await new Promise((done) => (deaf.onopen = done))
  same('nobody answers', await guest.join('deaf2222', { ...options, connectTimeoutMs: 1000 }), 'no-answer')
  deaf.close()
}

/** `other` holds the line with one who then ends without a word. */
async function vanish(other, name, page) {
  process.kill(page.pid, 'SIGKILL')
  await until('that the other one is gone', async () => (await other.heard(name)).ended === 'lost')
}

/** Not every build of WebKitGTK has WebRTC: then a person has to hear just that. */
async function refusal([host, guest], { options }) {
  same('joining without WebRTC', await guest.join('abcd2345', options), 'unsupported')
  const hosting = `host(${JSON.stringify(options)}).catch(({ problem }) => problem)`
  same('hosting without WebRTC', await host.page.evaluate(hosting), 'unsupported')
}

async function whole([host, guest], relay, step) {
  const code = await host.host(relay.options)
  await step('talk', talk(host, guest, code, relay.options))
  same('a third one', await guest.join(code, relay.options, 'second'), 'full')
  await step('goodbye', goodbye(host, guest))
  await step('refusals', refusals(host, guest, relay, code))
  await step('again', talk(host, guest, code, relay.options))
  await step('vanish', vanish(host, 'guest1', guest.page))
  await host.closeRoom()
}

/** Each guest hears its own word from the host, and the host hears who is on which line. */
async function talkToAll(host, guests) {
  await until('all to be in', async () => (await host.seats()) === '1, 2, 3')
  for (const seat of [1, 2, 3]) await host.say(`guest${seat}`, { kind: 'seat', payload: seat })
  const seats = await Promise.all(
    guests.map((guest) => until('the seat', async () => (await guest.heard('host')).sure.at(-1)?.payload)),
  )
  same('the seats', [...seats].sort(), [1, 2, 3])
  await Promise.all(guests.map((guest, at) => guest.say('host', { kind: 'mine', payload: seats[at] })))
  for (const seat of seats) {
    const { sure } = await until('the word of a guest', async () => {
      const heard = await host.heard(`guest${seat}`)
      return heard.sure.length > 0 && heard
    })
    same('the word of a guest', sure, [{ kind: 'mine', payload: seat }])
  }
  return seats
}

/** A host with three guests, of whom one goes, one comes back and one vanishes. */
async function party([host, ...guests], { options }, step) {
  const code = await host.host({ ...options, guests: 3 })
  const coming = Promise.all(guests.map((guest) => guest.join(code, options)))
  same('three at the same moment', await step('come', coming), ['in', 'in', 'in'])
  const seats = await step('talk', talkToAll(host, guests))
  const [first, second, third] = guests
  same('a fourth one', await first.join(code, options, 'more'), 'full')

  await step('leave', first.leave('host'))
  await until('a seat to be free', async () => (await host.seats()).split(', ').length === 2)
  same('the next one', await first.join(code, options), 'in')
  await until('three again', async () => (await host.seats()) === '1, 2, 3')

  const own = `guest${seats[1]}`
  same('coming back', await second.join(code, { ...options, ticket: await second.ticket('host') }), 'in')
  await until('the host to know them again', async () => (await host.heard(own)).isBack)
  same('the seats after that', await host.seats(), '1, 2, 3')

  await step('vanish', vanish(host, `guest${seats[2]}`, third.page))
  for (const guest of [first, second]) same('who is still in', (await guest.heard('host')).ended, null)
  await host.closeRoom()
}

async function play(label, open, relay) {
  const started = Date.now()
  const pages = []
  const trouble = []
  const steps = []
  const step = async (what, work) => {
    const from = Date.now()
    try {
      const result = await work
      steps.push(`${what} ${((Date.now() - from) / 1000).toFixed(1)}`)
      return result
    } catch (error) {
      throw new Error(`${what}: ${error.message}`)
    }
  }
  try {
    const opened = await Promise.allSettled(open.map((opens) => opens()))
    pages.push(...opened.flatMap(({ value }) => value ?? []))
    for (const { reason } of opened) if (reason) throw reason
    const devices = await step('load', Promise.all(pages.map(device)))
    const can = await Promise.all(pages.map((page) => page.evaluate(`'RTCPeerConnection' in globalThis`)))
    if (label.startsWith('webkit') && !can[0]) {
      await step('no WebRTC in here, and it says so', refusal(devices, relay))
    } else await (devices.length > 2 ? party : whole)(devices, relay, step)
  } catch (error) {
    trouble.push(error.message)
  }
  for (const { name, errors } of pages) {
    // A relay that is not there is an error of the page for some, and so is a picture for the tab.
    for (const text of errors)
      if (!/WebSocket|ws:\/\/127|favicon\.ico/.test(text)) trouble.push(`In the console of ${name}: ${text}`)
  }
  await Promise.all(pages.map((page) => page.close()))
  console.log(
    `${trouble.length ? '✖' : '✔'} ${label} (${((Date.now() - started) / 1000).toFixed(1)} s: ${steps.join(', ')})`,
  )
  for (const text of trouble) console.error(`  ${text}`)
  return trouble.length === 0
}

const asked = process.argv.slice(2)
const unknown = asked.filter((word) => !BROWSERS[word] && word !== 'gjs')
if (unknown.length) throw new Error(`Neither a browser this knows nor "gjs": ${unknown.join(', ')}`)
const browsers = asked.filter((word) => BROWSERS[word])
if (browsers.length === 0) browsers.push('chrome')

let isRight = false
const served = await serveGame(join(ROOT, 'games/blank-starter'))
try {
  const [server, peer] = await Promise.all([
    bundle('apps/signalling-server/src/server.ts', 'node', 'relay.mjs'),
    asked.includes('gjs') ? bundle('scripts/browser/line-peer.mjs', 'gjs', 'peer.mjs') : null,
  ])
  const { startServer } = await import(pathToFileURL(server))
  const port = await freePort()
  const handle = await startServer({ host: '127.0.0.1', port, log: process.env.RELAY_LOG ?? 'quiet' })
  // No ICE servers: nobody outside of this machine is asked for anything.
  const relay = { options: { relayUrl: `ws://127.0.0.1:${port}`, session: 'play', iceServers: [] } }
  const page = (name) => () => BROWSERS[name](`${served.url}${BLANK}`, SMALL)
  const gjs = () => openGjs(peer)
  const pairs = browsers.map((name) => [`${name} and ${name}`, [page(name), page(name)]])
  if (peer) {
    pairs.push([`${browsers[0]} hosts, gjs joins`, [page(browsers[0]), gjs]])
    pairs.push([`gjs hosts, ${browsers[0]} joins`, [gjs, page(browsers[0])]])
  }
  // One is enough, and WebKitGTK may have no WebRTC.
  const host = browsers.find((name) => name !== 'webkit')
  if (host) pairs.push([`${host} and three guests`, Array.from({ length: 4 }, () => page(host))])
  const outcomes = []
  for (const [label, open] of pairs) outcomes.push(await play(label, open, relay))
  isRight = outcomes.every(Boolean)
  void handle.close()
} finally {
  served.close()
  rmSync(bundles, { recursive: true, force: true })
}
process.exit(isRight ? 0 : 1)
