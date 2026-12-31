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
 * First of all it starts the app as people do and calls it over D-Bus: nothing may
 * answer, for `Control` is there only where `PIXELRPG_CONTROL=1` asks for it.
 *
 * Then it narrows the window to phone width with the inspector out, opens the
 * sheet and widens again: the sheet has to be gone and the inspector back.
 *
 * Last it makes a map in a copy of the starter game and fills its ground: the
 * colour most of the canvas has must change. On that map somebody paints, undoes,
 * leaves, comes back and plays (`smoke/editing.mjs`), and closes the app: the
 * tiles are there when it is opened again, and the canvas shows the same place.
 *
 * A run whose log has a `CRITICAL` or an uncaught error is red as well, however
 * well the rest went (`smoke/app-log.mjs`).
 *
 * Usage:
 *   node scripts/smoke-open-map.mjs [--runs N] [--project ID] [--map ID]
 *                                   [--second-map ID] [--timeout MS]
 *                                   [--pictures FOLDER]
 *
 * `--pictures` keeps every picture of the canvas it looked at.
 *
 * Needs, in the environment: a session D-Bus (`dbus-run-session`), a
 * compositor on $WAYLAND_DISPLAY, and a working GL stack. See
 * scripts/smoke/README.md.
 */

import { spawn } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { privateEnv } from './private-home.mjs'
import { complaintsIn, unusedKnown } from './smoke/app-log.mjs'
import { coloursOf, pictureOf, shareOfOther } from './smoke/canvas.mjs'
import { control, isUp, openScene, sleep, waitFor } from './smoke/control.mjs'
import { editingVerdict, lastStroke } from './smoke/editing.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? (args[at + 1] ?? fallback) : fallback
}

const RUNS = Number(opt('runs', '3'))
const PROJECT_ID = opt('project', 'harvest')
const MAP_ID = opt('map', 'garden')
const SECOND_MAP_ID = opt('second-map', 'kitchen')
const TIMEOUT_MS = Number(opt('timeout', '60000'))
const PICTURES = opt('pictures', '')
if (PICTURES) await mkdir(PICTURES, { recursive: true })
let looks = 0

const BIN = join(ROOT, 'apps/maker-gjs/org.pixelrpg.maker')
const PROJECT = join(ROOT, 'games', PROJECT_ID, 'game-project.json')

/** A blank canvas has one colour; any shipped map has dozens. */
const MIN_CANVAS_COLOURS = 10

/** What is on the canvas right now; `null` when it could not be read. */
async function canvasPicture(label) {
  const { stdout } = await control(label, 'Screenshot', 'canvas')
  const png = Buffer.from((stdout.match(/0x[0-9a-f]{2}/g) ?? []).map(Number))
  if (png.length === 0) return null
  if (PICTURES) await writeFile(join(PICTURES, `${label}-${String(looks++).padStart(3, '0')}.png`), png)
  return pictureOf(png)
}

/** The colours on the canvas right now; empty when it could not be read. */
async function canvasColours(label) {
  const picture = await canvasPicture(label)
  return picture ? coloursOf(picture) : new Map()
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

/** Of the canvas: the tile painted at the very end is less, any other place is more. */
const MAY_BE_OTHER = 0.013

/**
 * Why the canvas does not show what it showed as the app was closed, or `null` when it does. Not a number of
 * colours: Stop keeps the place and the zoom of the run, and so near there may be nothing but one ground in view.
 */
async function samePlaceVerdict(label, before) {
  const deadline = Date.now() + 10_000
  let why = 'the canvas cannot be read'
  while (Date.now() < deadline) {
    const now = await canvasPicture(label)
    if (now) {
      const other = shareOfOther(before, now)
      if (coloursOf(now).size === 1) why = 'the canvas has one colour, so no map is drawn on it'
      else if (other <= MAY_BE_OTHER) return null
      else why = `${(other * 100).toFixed(1)} % of the canvas is not what it showed before closing`
    }
    await sleep(250)
  }
  return `after starting again: ${why}`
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

/** The colours that each cover at least a fiftieth of the canvas. */
async function mainColours(label) {
  const colours = await canvasColours(label)
  const all = [...colours.values()].reduce((sum, count) => sum + count, 0)
  return new Set([...colours].filter(([, count]) => count * 50 >= all).map(([colour]) => colour))
}

const isSame = (a, b) => a.size === b.size && [...a].every((colour) => b.has(colour))
const inWords = (colours) => [...colours].map((colour) => `#${colour.toString(16).padStart(6, '0')}`).join(' ')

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
  let before = new Set()
  // The map is up before its first frame: wait until two looks agree on more than the empty ground around it.
  for (let last = before; Date.now() < deadline; last = before) {
    before = await mainColours(label)
    if (before.size > 1 && isSame(before, last)) break
    await sleep(500)
  }
  await control(label, 'FillTile', made.activeLayer, '0', '0', '1')
  const painted = Date.now() + 10_000
  let after = before
  while (Date.now() < painted) {
    after = await mainColours(label)
    // Not "the most common one is another": how much of the canvas is empty depends on how the map fits into it.
    if ([...after].some((colour) => !before.has(colour))) return null
    await sleep(250)
  }
  return `filling the ground of a new map changes nothing on the canvas (${inWords(before)} → ${inWords(after)})`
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
const PLAIN_ENV = privateEnv(process.env)
delete PLAIN_ENV.PIXELRPG_CONTROL
const APP_ENV = { ...PLAIN_ENV, PIXELRPG_CONTROL: '1' }

/** Starts the maker; `stop` ends it however it is, `closed` waits for it to end by itself. */
function start(label, logPath, env = APP_ENV) {
  const logFile = createWriteStream(logPath, { flags: 'a' })
  const child = spawn(BIN, [], {
    env: { ...env, PIXELRPG_INSTANCE: label },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  })
  child.stdout.pipe(logFile, { end: false })
  child.stderr.pipe(logFile, { end: false })
  const ended = new Promise((resolve) => child.once('close', (code, signal) => resolve(signal ?? code)))
  const signal = (name) => {
    try {
      process.kill(-child.pid, name)
    } catch {
      // already gone
    }
  }
  return {
    child,
    closed: () => Promise.race([ended, sleep(15_000).then(() => 'nothing for 15 s')]),
    async stop() {
      signal('SIGTERM')
      await Promise.race([ended, sleep(500)])
      signal('SIGKILL')
      // AWAIT the flush. Ending the stream without waiting left the caller
      // reading a file the pipe had not written yet, so a failing run
      // printed an empty app log — the one artifact that says what went
      // wrong.
      await new Promise((resolve) => logFile.end(resolve))
    },
  }
}

/** Why a game that was closed with the app does not come back as it was, or `null`. */
async function closeAndReopenVerdict(label, app, logPath, game) {
  // Its cursor stands on the canvas, and is not there after a start.
  await control(label, 'HideAssistant')
  await sleep(500)
  const before = await canvasPicture(label)
  if (!before || coloursOf(before).size === 1) return 'after Stop no map is drawn on the canvas'
  let code
  const { why, kept } = await lastStroke(label, game, 'smoke', async () => {
    await control(label, 'ActivateAction', 'app', 'quit', "''")
    code = await app.closed()
  })
  if (code !== 0) return `Quit ended the app with ${code}`
  if (why) return why
  const second = start(label, logPath)
  try {
    if (!(await waitFor(label, () => true, TIMEOUT_MS))) return 'the app does not start a second time'
    await control(label, 'OpenProject', join(game, 'game-project.json'))
    await waitFor(label, (s) => (s.sceneIds ?? []).includes('smoke'), TIMEOUT_MS)
    await openScene(label, 'smoke')
    const late = verdict(await waitFor(label, (s) => verdict(s, 'smoke') === null, TIMEOUT_MS), 'smoke')
    return late ? `after starting again: ${late}` : ((await kept()) ?? (await samePlaceVerdict(label, before)))
  } finally {
    await second.stop()
  }
}

async function once(index, logDir) {
  const label = `smoke${process.pid.toString(16)}x${index}`
  const logPath = join(logDir, `run-${index}.log`)
  const app = start(label, logPath)

  try {
    if (!(await waitFor(label, () => true, TIMEOUT_MS))) {
      return { why: app.child.exitCode !== null ? 'the app exited during start-up' : 'no D-Bus name', logPath }
    }

    await control(label, 'OpenProject', PROJECT)
    const adopted = await waitFor(label, (s) => (s.sceneIds ?? []).includes(MAP_ID), TIMEOUT_MS)
    if (!adopted) return { why: `project never adopted "${MAP_ID}"`, logPath }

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
    why ??= await narrowAndWidenVerdict(label)
    const game = join(logDir, `game-${index}`)
    why ??= await newMapVerdict(label, game)
    why ??= await editingVerdict(label, game, 'smoke', (s) => verdict(s, 'smoke') === null)
    why ??= await closeAndReopenVerdict(label, app, logPath, game)
    return { why, logPath }
  } finally {
    await app.stop()
  }
}

/** Why an app somebody just started lets other programs in, or `null`. */
async function shutDoorVerdict(logPath) {
  const label = `shut${process.pid.toString(16)}`
  const app = start(label, logPath, PLAIN_ENV)
  try {
    const until = Date.now() + TIMEOUT_MS
    // GTK's own object answers only when the start is through, and `Control` would be there by then.
    while (!(await isUp(label))) {
      if (Date.now() > until) return 'the app started without PIXELRPG_CONTROL never came up'
      await sleep(200)
    }
    const { code } = await control(label, 'GetStatus')
    return code === 0 ? 'Control answers in an app that was started without PIXELRPG_CONTROL' : null
  } finally {
    await app.stop()
  }
}

const logDir = await mkdtemp(join(tmpdir(), 'pixelrpg-smoke-'))
let failures = 0
const open = await shutDoorVerdict(join(logDir, 'shut.log'))
if (open) {
  failures += 1
  console.error(`FAILED — ${open}`)
}
for (let i = 1; i <= RUNS; i++) {
  const { why, logPath } = await once(i, logDir)
  // The app log is the only thing that says WHICH branch of the load
  // path ran, and in CI nobody can reproduce it by hand afterwards.
  const log = await readFile(logPath, 'utf8').catch(() => '')
  const complaints = complaintsIn(log)
  if (why === null && complaints.length === 0) {
    console.log(`run ${i}/${RUNS}: ok`)
    continue
  }
  failures += 1
  if (complaints.length > 0) {
    console.error(`run ${i}/${RUNS}: FAILED — the app complained in its log:\n${complaints.join('\n')}`)
  }
  if (why === null) continue
  console.error(`run ${i}/${RUNS}: FAILED — ${why}`)
  const tail = log.split('\n').slice(-40).join('\n')
  console.error(`--- last 40 lines of the app log ---\n${tail}\n---`)
}
for (const entry of failures === 0 ? unusedKnown() : []) {
  failures += 1
  console.error(`No run wrote "${entry}" any more: take it out of KNOWN in scripts/smoke/app-log.mjs`)
}

await rm(logDir, { recursive: true, force: true })

if (failures > 0) {
  console.error(`\n✖ open-a-map smoke check: ${failures} failures in ${RUNS} runs`)
  process.exit(1)
}
console.log(`\n✓ open-a-map smoke check: ${RUNS}/${RUNS} runs opened a map and could edit it`)
