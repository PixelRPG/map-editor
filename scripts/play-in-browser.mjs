#!/usr/bin/env node
/**
 * Play the example game on the built page in real browsers, with real keys and
 * fingers: `node scripts/play-in-browser.mjs [chrome] [firefox]`, both when
 * none is named. Fails on a step that does not happen, on any error in the
 * console and on any file asked for in vain. What was on screen then is in
 * `apps/game-browser/dist/played/`. Build the page first.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openChrome } from './browser/chrome.mjs'
import { openFirefox } from './browser/firefox.mjs'
import { wait } from './browser/wire.mjs'
import { serveGame } from './serve-game.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PICTURES = join(ROOT, 'apps/game-browser/dist/played')
const BROWSERS = { chrome: openChrome, firefox: openFirefox }
const STEP_MS = 15_000
/** A new menu page takes no finger for 350 ms (`PAGE_SETTLE_MS`). */
const SETTLE_MS = 450
const WAYS = {
  left: ['ArrowLeft', -1, 0],
  right: ['ArrowRight', 1, 0],
  up: ['ArrowUp', 0, -1],
  down: ['ArrowDown', 0, 1],
}

/** The run as the engine tells it, `null` before there is one. */
const look = (page) => page.evaluate('window.pixelrpg?.getRuntimeSnapshot() ?? null')

/** Wait until `is` holds for the run. */
async function until(page, what, is, ms = STEP_MS) {
  const end = Date.now() + ms
  for (;;) {
    const run = await look(page)
    if (run && is(run)) return run
    if (Date.now() > end) {
      const { menu, dialogue, ask, playerTile, paused } = run ?? {}
      throw new Error(`Not reached: ${what}. The run: ${JSON.stringify({ menu, dialogue, ask, playerTile, paused })}`)
    }
    await wait(30)
  }
}

/** A player at the keyboard. */
function keyboard(page) {
  const press = async (code) => {
    await page.keyDown(code)
    await wait(90)
    await page.keyUp(code)
    await wait(90)
  }
  return {
    steer: ([code]) => page.keyDown(code),
    stop: ([code]) => page.keyUp(code),
    act: () => press('Space'),
    skip: () => press('Escape'),
    leaveShop: () => press('Escape'),
    pause: () => press('KeyP'),
    async pick(row) {
      const { menu } = await until(page, `a menu with "${row}"`, ({ menu }) => menu?.rows.includes(row))
      const steps = menu.rows.indexOf(row) - menu.cursor
      for (let i = 0; i < Math.abs(steps); i++) await press(steps > 0 ? 'ArrowDown' : 'ArrowUp')
      await until(page, `the cursor on "${row}"`, ({ menu }) => menu?.rows[menu.cursor] === row)
      await press('Enter')
    },
  }
}

/** Where a finger finds things on a phone of 360 × 640, in CSS pixels. */
const PHONE = {
  stick: [90, 520],
  act: [304, 576],
  skip: [328, 526],
  pause: [328, 36],
  closeShop: [180, 607],
}

/** The middle of a row on that phone: a page stands in the middle, its rows are 48 high and 4 apart. */
function rowOnPhone({ rows }, row) {
  const top = 320 - (44 + 52 * rows.length) / 2
  return [180, top + 60 + 52 * rows.indexOf(row)]
}

/** A player with one finger. */
function finger(page) {
  const tap = async ([x, y]) => {
    await page.fingerDown(x, y)
    await wait(90)
    await page.fingerUp()
    await wait(90)
  }
  const [x, y] = PHONE.stick
  return {
    async steer([, dx, dy]) {
      await page.fingerDown(x, y)
      await page.fingerMove(x + dx * 45, y + dy * 45)
    },
    stop: () => page.fingerUp(),
    act: () => tap(PHONE.act),
    skip: () => tap(PHONE.skip),
    leaveShop: () => tap(PHONE.closeShop),
    pause: () => tap(PHONE.pause),
    async pick(row) {
      const { menu } = await until(page, `a menu with "${row}"`, ({ menu }) => menu?.rows.includes(row))
      await wait(SETTLE_MS)
      await tap(rowOnPhone(menu, row))
    },
  }
}

/** Walk along one axis until the hero stands on that column (`x`) or row (`y`). A slow machine overshoots, so it takes small steps back. */
async function walk(page, hands, axis, to) {
  for (let turn = 0; turn < 12; turn++) {
    const ahead = to - (await look(page)).playerTile[axis]
    if (!ahead) return
    const way = axis === 'x' ? (ahead > 0 ? WAYS.right : WAYS.left) : ahead > 0 ? WAYS.down : WAYS.up
    await hands.steer(way)
    try {
      if (turn > 0) await wait(50)
      else await until(page, `${axis} = ${to}`, ({ playerTile }) => playerTile && (to - playerTile[axis]) * ahead <= 0)
      // From the edge into the tile, or the next turn brushes what stands beside it.
      if (turn === 0) await wait(60)
    } finally {
      await hands.stop(way)
    }
    await wait(100)
  }
  throw new Error(`The hero does not stop at ${axis} = ${to}`)
}

/** Walk to a tile, one axis after the other; on the way along one the hero may slip off the other. */
async function goTo(page, hands, x, y) {
  for (let turn = 0; turn < 4; turn++) {
    await walk(page, hands, 'y', y)
    await walk(page, hands, 'x', x)
    if ((await look(page)).playerTile.y === y) return
  }
  throw new Error(`The hero does not get to ${x}, ${y}`)
}

/** Stand on a tile, turn, press the action, and once more from the start where it missed. */
async function talk(page, hands, [x, y], way, what, is) {
  for (let turn = 0; ; turn++) {
    await goTo(page, hands, x, y)
    await hands.steer(WAYS[way])
    await wait(100)
    await hands.stop(WAYS[way])
    await wait(100)
    await hands.act()
    try {
      return await until(page, what, is, 3000)
    } catch (error) {
      if (turn === 3) throw error
    }
  }
}

/** The scene the forest opens with, up to where the player has the hero. */
async function skipOpening(page, hands) {
  await until(page, 'the opening scene', ({ skipOffered }) => skipOffered)
  await wait(SETTLE_MS)
  await hands.skip()
  await until(page, 'the end of the scene', (run) => !run.skipOffered && !run.dialogueOpen && !run.paused)
}

/** Turn the pages of a text until its box is closed. */
async function readOn(page, hands) {
  const end = Date.now() + STEP_MS
  while ((await look(page)).dialogueOpen) {
    if (Date.now() > end) throw new Error('The text box does not close')
    await hands.act()
    await wait(200)
  }
}

/** The game from its title page to a run that goes on after a reload. */
async function play(page, hands, picture) {
  const mapOf = ({ players }) => players.local.mapId
  await until(page, 'the title page', ({ menu }) => menu?.rows.includes('new-game'))
  await picture('title')
  await hands.pick('new-game')
  await skipOpening(page, hands)
  await walkHint(page, true, 'at the start')
  await picture('walk-hint')

  await goTo(page, hands, 71, 59)
  await talk(page, hands, [71, 58], 'up', 'the words of the sign', ({ dialogue }) =>
    dialogue?.text.startsWith('Welcome to'),
  )
  await picture('talk')
  // The text box hides the hint as well, so look when it is closed.
  await readOn(page, hands)
  await walkHint(page, false, 'after the first steps')

  await goTo(page, hands, 80, 61)
  await talk(page, hands, [80, 63], 'down', 'the question of the shop', ({ ask }) => ask?.rowsOpen)
  await picture('question')
  await hands.leaveShop()
  await readOn(page, hands)

  await hands.pause()
  await hands.pick('options')
  await hands.pick('language')
  await hands.pick('language-de')
  await picture('language')
  await hands.pick('back')
  await hands.pick('back')
  await hands.pick('continue')

  await goTo(page, hands, 87, 61)
  await goTo(page, hands, 79, 67)
  await goTo(page, hands, 76, 68)
  await hands.steer(WAYS.up)
  await until(page, 'the room behind the door', (run) => mapOf(run) === 'tree-house').finally(() => hands.stop(WAYS.up))
  await picture('room')
  // At rest, so that the place compared below is not one in the middle of a stride.
  await wait(200)
  await until(page, 'the hero at rest', ({ players, playerTile }) => {
    const { tileX, tileY } = players.local
    return tileX === playerTile.x && tileY === playerTile.y
  })

  await hands.pause()
  await hands.pick('save')
  // Until the slots are read the cards say "One moment…" and take no press.
  await until(page, 'the cards of the slots', ({ saves }) => saves !== null)
  await hands.pick('1')
  // In slot 1: the door has made an autosave of its own.
  const saved = await until(page, 'the save', ({ saves }) =>
    saves?.slots.some(({ slotId, kind }) => slotId === '1' && kind === 'ok'),
  )
  await page.reload()
  await until(page, 'the title page after a reload', ({ menu }) => menu?.rows.includes('continue-game'))
  await picture('title-again')
  await hands.pick('continue-game')
  const on = await until(page, 'the run going on', ({ menu, paused }) => !menu && !paused)
  // Long enough for the hint to come, if it did.
  await wait(500)
  await walkHint(page, false, 'after the reload')
  await picture('goes-on')
  const place = (run) => JSON.stringify([mapOf(run), run.playerTile])
  if (place(on) !== place(saved)) throw new Error(`Saved at ${place(saved)}, goes on at ${place(on)}`)
  const locale = await page.evaluate('window.pixelrpg.playLocale')
  if (locale !== 'de') throw new Error(`German was chosen, after the reload it is "${locale}"`)
  await walk(page, hands, 'y', on.playerTile.y - 1)
}

const EXAMPLE = join(ROOT, 'games/zelda-like')
/** Not a whole part of the 32 pixels the hero has on the sheet, so the picture is blended. */
const SHOWN_HEIGHT = 20

/** The blank starter with a hero who stands smaller on the map than on the sheet, as a child's own drawing does. */
function starterWithDrawing() {
  const folder = mkdtempSync(join(tmpdir(), 'pixelrpg-drawing-'))
  cpSync(join(ROOT, 'games/blank-starter'), folder, { recursive: true })
  const sheet = join(folder, 'spritesets/scientist.json')
  writeFileSync(sheet, JSON.stringify({ ...JSON.parse(readFileSync(sheet, 'utf8')), worldHeight: SHOWN_HEIGHT }))
  return folder
}

/** Wait until the words how to walk are on the screen, or are not. */
async function walkHint(page, wanted, when) {
  const hud = 'window.pixelrpg.excalibur.currentScene.world.entities.flatMap((entity) => entity.getComponents())'
  const end = Date.now() + 5000
  while (
    (await page.evaluate(`${hud}.some(({ values }) => values instanceof Map && Boolean(values.get('walk-hint')))`)) !==
    wanted
  ) {
    if (Date.now() > end) throw new Error(`How to walk is ${wanted ? 'not said' : 'still said'} ${when}`)
    await wait(30)
  }
}

/** A few steps with that hero. */
async function playDrawing(page, hands, picture) {
  await hands.pick('new-game')
  await until(page, 'the run', ({ menu, paused }) => !menu && !paused)
  await goTo(page, hands, 8, 7)
  await picture('drawing')
  const height = await page.evaluate(
    `window.pixelrpg.excalibur.currentScene.actors.find(({ name }) => name === 'player')?.graphics.localBounds.height ?? null`,
  )
  if (height !== SHOWN_HEIGHT) throw new Error(`The hero is ${height} high on the map, not ${SHOWN_HEIGHT}`)
}

async function playOnce(name, phone, game = EXAMPLE, steps = play) {
  const label = `${name}, ${phone ? 'phone and finger' : 'desktop and keys'}${steps === play ? '' : ', own drawing'}`
  const started = Date.now()
  const served = await serveGame(game)
  let page
  let trouble = null
  try {
    page = await BROWSERS[name](
      served.url,
      phone ? { width: 360, height: 640, touch: true } : { width: 1280, height: 720 },
    )
    const picture = async (step) =>
      writeFileSync(join(PICTURES, `${name}-${phone ? 'phone' : 'desktop'}-${step}.png`), await page.shot())
    try {
      await steps(page, phone ? finger(page) : keyboard(page), picture)
    } catch (error) {
      trouble = error.message
      await picture('failed').catch(() => {})
    }
  } catch (error) {
    trouble = error.message
  }
  const problems = [
    ...(trouble ? [trouble] : []),
    ...(page?.errors ?? []).map((text) => `In the console: ${text}`),
    ...served.missing.map((path) => `Not found: ${path}`),
  ]
  await page?.close()
  served.close()
  console.log(`${problems.length ? '✖' : '✔'} ${label} (${((Date.now() - started) / 1000).toFixed(1)} s)`)
  for (const problem of problems) console.error(`  ${problem}`)
  return problems.length === 0
}

const names = process.argv.slice(2)
const unknown = names.filter((name) => !BROWSERS[name])
if (unknown.length) throw new Error(`Not a browser this knows: ${unknown.join(', ')}`)
mkdirSync(PICTURES, { recursive: true })
const drawing = starterWithDrawing()
// Browsers side by side, the games of each in turn: a machine of CI has few cores.
const outcomes = await Promise.all(
  (names.length ? names : Object.keys(BROWSERS)).map(async (name) => [
    await playOnce(name, false),
    await playOnce(name, true),
    await playOnce(name, false, drawing, playDrawing),
  ]),
)
rmSync(drawing, { recursive: true, force: true })
process.exitCode = outcomes.flat().every(Boolean) ? 0 : 1
