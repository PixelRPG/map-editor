#!/usr/bin/env node
/**
 * Smoke check: start the built maker, open a shipped project, open a map,
 * and assert the editor actually comes up able to edit it.
 *
 * WHY THIS EXISTS. Nine structural guards and five unit suites were green
 * while opening a map intermittently left the editor on an empty scene for
 * the rest of the session. Every one of them checks shape; none of them
 * starts the app and asks whether it works. This one does.
 *
 * WHAT IT ASSERTS, and why all five:
 *   view              === 'map'      the editor is where it claims
 *   sceneEditorRooted === true       the canvas hangs in this window, so
 *                                    navigation did not reparent it away
 *   enginePresent     === true       a canvas widget exists
 *   engineReady       === true       Excalibur is live on it
 *   currentSceneId    === the map asked for
 *   activeLayer       !== null       a paint target is actually planted
 *
 * `activeLayer` is the load-bearing one. `engineReady` was true in every
 * single run of the scenario that was broken — an engine with no map on it
 * still reports ready. A check that stops at `engineReady` reports green on
 * an editor you cannot paint in, which is precisely the gap that let the
 * defect sit.
 *
 * It also reads the canvas back and counts its colours, once after opening
 * the map and once after opening the SAME map again. Every status field is
 * right on a canvas that lost its GL context and draws nothing.
 *
 * Then it narrows the window to phone width with the inspector out, opens the
 * sheet and widens again: the sheet has to be gone and the inspector back.
 *
 * Last it makes a map in a copy of the starter game and fills its ground: the
 * colour most of the canvas has must change.
 *
 * Usage:
 *   node scripts/smoke-open-map.mjs [--runs N] [--project ID] [--map ID]
 *                                   [--second-map ID] [--timeout MS]
 *
 * Needs, in the environment: a session D-Bus (`dbus-run-session`), a
 * compositor on $WAYLAND_DISPLAY, and a working GL stack. See
 * scripts/smoke/README.md.
 */

import { spawn } from 'node:child_process'
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'
import { privateEnv } from './private-home.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const last = new Map()
const looks = {}
const wide = {}
const zooms = {}

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? (args[at + 1] ?? fallback) : fallback
}

const RUNS = Number(opt('runs', '3'))
const PROJECT_ID = opt('project', 'zelda-like')
const MAP_ID = opt('map', 'kokiri-forest')
const SECOND_MAP_ID = opt('second-map', 'tree-house')
const TIMEOUT_MS = Number(opt('timeout', '60000'))

const BIN = join(ROOT, 'apps/maker-gjs/org.pixelrpg.maker')
const PROJECT = join(ROOT, 'games', PROJECT_ID, 'game-project.json')

/** A blank canvas has one colour; any shipped map has dozens. */
const MIN_CANVAS_COLOURS = 10

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Run a command, resolving to `{ code, stdout }` and never rejecting. */
function run(cmd, argv, timeoutMs = 30_000) {
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs)
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout })
    })
    child.on('error', () => {
      clearTimeout(timer)
      resolve({ code: 1, stdout: '' })
    })
  })
}

const control = (label, method, ...rest) =>
  run('gdbus', [
    'call',
    '--session',
    '--dest',
    `org.pixelrpg.maker.${label}`,
    '--object-path',
    `/org/pixelrpg/maker/${label}/control`,
    '--method',
    `org.pixelrpg.maker.Control.${method}`,
    ...rest,
  ])

/**
 * Parse `gdbus`'s GVariant reply into the status object.
 *
 * gdbus prints the payload single-quoted, and switches to DOUBLE quotes
 * with backslash-escaped inner quotes as soon as it contains an
 * apostrophe — `games/zelda-like` has "Link's Tree House", so both forms
 * show up in one session. Grepping the raw text therefore silently stops
 * matching halfway through a run; unwrap it properly instead.
 */
function parseStatus(stdout) {
  const text = stdout.trim()
  if (!text.startsWith('(')) return null
  const inner = text.slice(1, text.lastIndexOf(',)') >= 0 ? text.lastIndexOf(',)') : text.length - 1).trim()
  const quote = inner[0]
  if (quote !== "'" && quote !== '"') return null
  const body = inner.slice(1, -1)
  const json = quote === '"' ? body.replace(/\\"/g, '"').replace(/\\\\/g, '\\') : body
  try {
    return JSON.parse(json)
  } catch {
    return null
  }
}

async function status(label) {
  const { code, stdout } = await control(label, 'GetStatus')
  return code === 0 ? parseStatus(stdout) : null
}

/**
 * Activate `win.open-scene-by-id`.
 *
 * The value needs TWO layers of quoting: gdbus GVariant-unquotes each
 * argument before the app sees it, and the app then `JSON.parse`s what is
 * left. A single layer arrives as a bare word, `JSON.parse` throws inside
 * the D-Bus handler, and the action silently never runs — which looks
 * exactly like "the map failed to open".
 */
const openScene = (label, map) => control(label, 'ActivateAction', 'win', 'open-scene-by-id', `"\\"${map}\\""`)

async function waitFor(label, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    last = await status(label)
    if (last && predicate(last)) return last
    await sleep(150)
  }
  return last
}

/** Each colour of an 8-bit RGB(A) PNG without interlacing, with how many pixels have it. */
function countColours(png) {
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  const bpp = png[25] === 6 ? 4 : 3
  const idat = []
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') {
      idat.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)))
    }
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const colours = new Map()
  let above = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1)
    const filter = raw[start]
    const row = raw.subarray(start + 1, start + 1 + stride)
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0
      const b = above[i]
      const c = i >= bpp ? above[i - bpp] : 0
      if (filter === 1) row[i] += a
      else if (filter === 2) row[i] += b
      else if (filter === 3) row[i] += (a + b) >> 1
      else if (filter === 4) {
        const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)]
        row[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
    }
    for (let i = 0; i < stride; i += bpp) {
      const colour = row.readUIntBE(i, 3)
      colours.set(colour, (colours.get(colour) ?? 0) + 1)
    }
    above = row
  }
  return colours
}

/** The colours on the canvas right now; empty when it could not be read. */
async function canvasColours(label) {
  const { stdout } = await control(label, 'Screenshot', 'canvas')
  const png = Buffer.from((stdout.match(/0x[0-9a-f]{2}/g) ?? []).map(Number))
  last.set(label, png)
  return png.length > 0 ? countColours(png) : new Map()
}

/** Why the canvas shows no map, or `null` when it does. Polls: the first frame follows the status. */
async function canvasVerdict(label) {
  const deadline = Date.now() + 10_000
  let colours = 0
  while (Date.now() < deadline) {
    colours = (await canvasColours(label)).size
    if (colours >= MIN_CANVAS_COLOURS) return null
    await sleep(250)
  }
  return `the canvas shows ${colours} colours, so no map is drawn on it`
}

/** Why a trip through phone width left the editor different, or `null`. */
async function narrowAndWidenVerdict(label) {
  const step = async (method, argv, predicate, why) => {
    await control(label, method, ...argv)
    const st = await waitFor(label, predicate, 10_000)
    return st && predicate(st) ? null : why
  }
  const action = (name, ...value) => ['win', name, ...(value.length ? value : ["''"])]
  return (
    (await step('ActivateAction', action('toggle-inspector'), (s) => s.inspectorShown, 'the inspector never showed')) ??
    (await step('ResizeWindow', ['360', '740'], (s) => !s.inspectorShown, 'the window never reached phone width')) ??
    (await step(
      'ActivateAction',
      action('sheet-page', '"\\"layers\\""'),
      (s) => s.sheetOpen,
      'the phone sheet never opened',
    )) ??
    (await step(
      'ResizeWindow',
      ['1280', '800'],
      (s) => !s.sheetOpen && s.inspectorShown,
      'after widening, the sheet is still up or the inspector did not come back',
    ))
  )
}

/** The colour most of the canvas has. */
async function mainColour(label) {
  const all = [...(await canvasColours(label))].sort(([, a], [, b]) => b - a)
  const [most] = all
  const sum = all.reduce((n, [, c]) => n + c, 0)
  ;(wide[label] ??= []).push(all.filter(([, c]) => c * 50 >= sum).map(([c]) => c))
  ;(looks[label] ??= []).push(all.slice(0, 2).map(([c, n]) => c.toString(16) + ':' + Math.round(100 * n / sum)).join(',') + '@' + (Date.now() % 100000))
  return most?.[0]
}

/**
 * Why a map made in a new game cannot be painted, or `null`. On a copy of the
 * starter, because the new map is written to disk. Asks the PICTURE: the fill
 * once answered "applied" and lit Undo while the canvas stayed as it was.
 */
async function newMapVerdict(label, dir) {
  await cp(join(ROOT, 'games/blank-starter'), dir, { recursive: true })
  await control(label, 'OpenProject', join(dir, 'game-project.json'))
  const opened = await waitFor(label, (s) => (s.sceneIds ?? []).includes('blank-scene'), TIMEOUT_MS)
  if (!opened?.sceneIds?.includes('blank-scene')) return 'the starter game never opened'
  // Grass, sprite 5 of the sheet; the fill below is its first tile, water.
  await control(
    label,
    'ActivateAction',
    'win',
    'new-map-with',
    JSON.stringify(JSON.stringify(['Smoke', 'roguelike', 5])),
  )
  const made = await waitFor(label, (s) => verdict(s, 'smoke') === null, TIMEOUT_MS)
  const why = verdict(made, 'smoke')
  if (why) return `after New map: ${why}`

  const deadline = Date.now() + 10_000
  let before
  // The map is up before its first frame: wait until two looks agree.
  for (let last; Date.now() < deadline; last = before) {
    before = await mainColour(label)
    if (before !== undefined && before === last) break
    await sleep(500)
  }
  zooms[label] = [wide[label].length, (await status(label))?.zoom, last.get(label).readUInt32BE(16) + 'x' + last.get(label).readUInt32BE(20)]
  await control(label, 'FillTile', made.activeLayer, '0', '0', '1')
  const painted = Date.now() + 10_000
  while (Date.now() < painted) {
    if ((await mainColour(label)) !== before) return null
    await sleep(250)
  }
  await import('node:fs').then((f) => f.writeFileSync(`${process.env.OUT}/${label}.png`, last.get(label)))
  console.log(label, 'before', before?.toString(16), JSON.stringify(await status(label)).slice(0, 900))
  return 'filling the ground of a new map changes nothing on the canvas'
}

function verdict(st, wantMap) {
  if (!st) return 'no status from the Control interface'
  if (st.view !== 'map') return `view is "${st.view}", not the map editor`
  if (!st.sceneEditorRooted) return 'the scene editor is not rooted in the window'
  if (!st.enginePresent) return 'no engine widget'
  if (!st.engineReady) return 'engine widget has no live Excalibur instance'
  if (st.currentSceneId !== wantMap) return `showing "${st.currentSceneId}", asked for "${wantMap}"`
  if (!st.activeLayer) return 'no active layer — the editor has no paint target'
  return null
}

// One throwaway home for all runs: none of them may touch the real app data.
const APP_ENV = privateEnv(process.env)

let lastLabel
async function once(index, logDir) {
  const label = `smoke${process.pid.toString(16)}x${index}`
  const logPath = join(logDir, `run-${index}.log`)
  const logFile = createWriteStream(logPath)
  const child = spawn(BIN, [], {
    env: { ...APP_ENV, PIXELRPG_INSTANCE: label },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  child.stdout.pipe(logFile)
  child.stderr.pipe(logFile)

  try {
    if (!(await waitFor(label, () => true, TIMEOUT_MS))) {
      return { ok: false, why: child.exitCode !== null ? 'the app exited during start-up' : 'no D-Bus name', logPath }
    }

    await control(label, 'OpenProject', PROJECT)
    const adopted = await waitFor(label, (s) => (s.sceneIds ?? []).includes(MAP_ID), TIMEOUT_MS)
    if (!adopted) return { ok: false, why: `project never adopted "${MAP_ID}"`, logPath }

    await openScene(label, MAP_ID)

    // Second open at the moment the engine reports itself live. That is
    // the window a project load is still running in, and the one two map
    // opens used to collide in — an impatient click on a second atlas
    // card. Skip it with `--second-map ''` for a plain single open.
    let wantMap = MAP_ID
    if (SECOND_MAP_ID) {
      await waitFor(label, (s) => s.engineReady === true, TIMEOUT_MS)
      await openScene(label, SECOND_MAP_ID)
      wantMap = SECOND_MAP_ID
    }

    const settled = await waitFor(label, (s) => verdict(s, wantMap) === null, TIMEOUT_MS)
    let why = verdict(settled, wantMap) ?? (await canvasVerdict(label))
    if (why === null) {
      await openScene(label, wantMap)
      // The action answers before the map is back up; a canvas lost on the way shows after that.
      await sleep(1000)
      const again = await canvasVerdict(label)
      why = again && `after opening the same map again, ${again}`
    }
    if (!process.env.NONARROW) why ??= await narrowAndWidenVerdict(label)
    why ??= await newMapVerdict(label, join(logDir, `game-${index}`))
    return { ok: why === null, why, logPath }
  } finally {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      // already gone
    }
    await sleep(500)
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      // already gone
    }
    // AWAIT the flush. Ending the stream without waiting left the caller
    // reading a file the pipe had not written yet, so a failing run
    // printed an empty app log — the one artifact that says what went
    // wrong.
    await new Promise((resolve) => logFile.end(resolve))
  }
}


const OUT = process.env.OUT
const end = Date.now() + Number(opt('seconds', '150')) * 1000
let n = 0, bad = 0
const logDir = await mkdtemp(join(process.env.TMPDIR, 'smoke-'))
const L = (i) => `smoke${process.pid.toString(16)}x${i}`
const fresh = (l) => { const w = wide[l], n = zooms[l]?.[0]; if (!n) return '-'; return w.slice(n).some((a) => a.some((c) => !w[n - 1].includes(c))) }
async function lane(k) {
  while (Date.now() < end) {
    const i = ++n
    const r = await once(i, logDir)
    { const t = await readFile(r.logPath, 'utf8'); const rest = t.split('\n').filter((l) => l.includes('REST ')); console.log(t.includes('another graphics context') ? 'SWITCHED' : 'steady', i, r.ok, JSON.stringify(looks[`smoke${process.pid.toString(16)}x${i}`]), t.includes('STUCK') ? 'STUCK' : '', 'zoom', JSON.stringify(zooms[L(i)]), 'newcheck', fresh(L(i)), rest.map((l) => l.slice(l.indexOf('REST ') + 5)).join(' | ')) }
    if (r.ok && process.env.CI && i < 3) console.log((await readFile(r.logPath, 'utf8')).split('\n').filter((l) => /CTX/.test(l)).slice(-40).join('\n'))
    if (!r.ok || process.env.KEEP) { bad++; console.log('FAILED', i, r.why); console.log((await readFile(r.logPath, 'utf8')).split('\n').filter((l) => !/^\S+@(file|resource)/.test(l)).filter((l, i, all) => !l.includes('LOOK') || i > all.length - 4).slice(-100).join('\n')) }
    await rm(r.logPath, { force: true })
  }
}
await Promise.all([...Array(Number(opt('lanes', '6')))].map((_, k) => lane(k)))
console.log(`${bad} of ${n} failed`)
await rm(logDir, { recursive: true, force: true })
