#!/usr/bin/env node
/**
 * Play the example game on the built page in real browsers, with real keys, a mouse,
 * fingers and a stand-in for a gamepad: `node scripts/play-in-browser.mjs [chrome] [firefox] [webkit] [keys] [finger] [pad]`,
 * Chrome and Firefox and all of it when nothing is named; WebKit needs a screen (`browser/webkit.mjs`). Fails on a step that does not happen, on any error in the
 * console and on any file asked for in vain. What was on screen then is in
 * `apps/game-browser/dist/played/`. Build the page first.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openChrome } from './browser/chrome.mjs'
import { openFirefox } from './browser/firefox.mjs'
import { openWebKit } from './browser/webkit.mjs'
import { wait } from './browser/wire.mjs'
import { serveGame } from './serve-game.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PICTURES = join(ROOT, 'apps/game-browser/dist/played')
const BROWSERS = { chrome: openChrome, firefox: openFirefox, webkit: openWebKit }
/** Those that need nothing but themselves. */
const ALWAYS = ['chrome', 'firefox']
const STEP_MS = 60_000
/** For a way and for a talk: a slow machine needs several goes at one tile. */
const WAY_MS = 60_000
/** Longer than any page is deaf at first: 800 ms by the clock for one that comes by itself (`UNASKED_SETTLE_MS`). */
const SETTLE_MS = 900
/** Between two saves of the game itself, as in the engine. */
const AUTOSAVE_GAP_MS = 5000
/** So many frames without a step, and something is in the way. */
const STUCK_FRAMES = 15
/** How far from the middle of a tile will do, in tiles. */
const NEAR = 0.3
/** The same once the way on is blocked: a hero 0.27 beside the middle of a tile hangs on the corner of a wall. */
const NEARER = 0.2
const WAYS = {
  left: ['ArrowLeft', -1, 0],
  right: ['ArrowRight', 1, 0],
  up: ['ArrowUp', 0, -1],
  down: ['ArrowDown', 0, 1],
}

/** Where the hero's feet are, in tiles, as the page works it out. */
const FEET = `(() => {
  const scene = window.pixelrpg?.excalibur.currentScene
  const center = scene?.actors.find(({ name }) => name === 'player')?.collider.bounds.center
  const map = scene?.mapResource?.mapData
  return center && map ? { x: center.x / map.tileWidth, y: center.y / map.tileHeight } : null
})()`

/** The run as the engine tells it, `null` before there is one. */
const look = (page) =>
  page.evaluate(`(() => {
    const run = window.pixelrpg?.getRuntimeSnapshot() ?? null
    return run && { ...run, feet: ${FEET} }
  })()`)

const mapOf = (run) => run?.players.local.mapId

/**
 * Let the page draw that often. The game reads its input once a frame, so a
 * press has to last for frames: a time that is enough here is none on a slow machine.
 */
const frames = (page, count) =>
  page.evaluate(`new Promise((done) => {
    let left = ${count}
    const next = () => (left-- ? requestAnimationFrame(next) : done(true))
    next()
  })`)

/**
 * Wait until the hero is that `near` to the middle of a row or column, or the
 * next frame takes it past, and tell where; `null` when it stands still or its map is left.
 * The page looks, frame by frame, since each word between here and there costs one.
 */
const comesTo = (page, axis, middle, sign, near) =>
  page.evaluate(`new Promise((done) => {
    const scene = window.pixelrpg.excalibur.currentScene
    let at = ${FEET}?.${axis}
    let still = 0
    const next = () => {
      const now = window.pixelrpg.excalibur.currentScene === scene ? ${FEET}?.${axis} : undefined
      if (now === undefined) return done(null)
      const stride = Math.abs(now - at)
      at = now
      still = stride < 0.001 ? still + 1 : 0
      if (stride && (${middle} - now) * ${sign} <= Math.max(stride, ${near})) return done(now)
      if (still === ${STUCK_FRAMES}) return done(null)
      requestAnimationFrame(next)
    }
    requestAnimationFrame(next)
  })`)

/** Long enough by the clock for a new page to take a finger, however slow the frames are. */
async function settle(page) {
  await frames(page, 2)
  await wait(SETTLE_MS)
}

/** The pages that come by themselves, and so take no key at first either. */
const UNASKED = new Set(['title', 'game-over', 'ending', 'ending-gains', 'arrived'])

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

/** A player at the keyboard, with a mouse beside it. */
function keyboard(page) {
  const press = async (code) => {
    await page.keyDown(code)
    await frames(page, 2)
    await page.keyUp(code)
    await frames(page, 2)
  }
  return {
    async point([x, y]) {
      await page.mouseDown(x, y)
      await frames(page, 2)
      await page.mouseUp(x, y)
      await frames(page, 2)
    },
    steer: ([code]) => page.keyDown(code),
    stop: ([code]) => page.keyUp(code),
    act: () => press('Space'),
    turnPage: () => press('Space'),
    skip: () => press('Escape'),
    leaveShop: () => press('Escape'),
    async answer(row) {
      const { ask } = await until(page, 'the answers', ({ ask }) => ask?.rowsOpen)
      for (let at = ask.highlight; at < row; at++) await press('ArrowDown')
      await press('Space')
    },
    pause: () => press('KeyP'),
    pick: (row) =>
      pickByCursor(page, row, {
        up: () => press('ArrowUp'),
        down: () => press('ArrowDown'),
        take: () => press('Enter'),
      }),
  }
}

const PAD = { act: 0, start: 9, up: 12, down: 13 }

/** A player with a gamepad. No browser lets one be plugged in from here, so what the page is told of pads is stood in for. */
async function gamepad(page) {
  // In the second place: the first one may be empty.
  await page.evaluate(`(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
    window.pad = { index: 1, connected: true, mapping: 'standard', timestamp: 0, buttons, axes: [0, 0, 0, 0] }
    navigator.getGamepads = () => [null, window.pad]
    return true
  })()`)
  const lean = (dx, dy) => page.evaluate(`Boolean(window.pad.axes = [${dx}, ${dy}, 0, 0])`)
  const button = (which, pressed) => page.evaluate(`Boolean(window.pad.buttons[${which}] = { pressed: ${pressed} })`)
  const press = async (which) => {
    await button(which, true)
    await frames(page, 2)
    await button(which, false)
    await frames(page, 2)
  }
  return {
    // Half way will do: the stick knows no slow walk.
    steer: ([, dx, dy]) => lean(dx / 2, dy / 2),
    stop: () => lean(0, 0),
    act: () => press(PAD.act),
    turnPage: () => press(PAD.act),
    pause: () => press(PAD.start),
    pick: (row) =>
      pickByCursor(page, row, { up: () => press(PAD.up), down: () => press(PAD.down), take: () => press(PAD.act) }),
    pullOut: () => page.evaluate('Boolean(navigator.getGamepads = () => [null, null])'),
  }
}

/**
 * Go to a row of the menu and take it. This sees a menu before it is drawn,
 * which no player does, and what is down as a menu opens picks nothing there
 * (`MenuInputComponent`): so the first press waits until it is on the screen.
 */
async function pickByCursor(page, row, { up, down, take }) {
  const { menu } = await until(page, `a menu with "${row}"`, ({ menu }) => menu?.rows.includes(row))
  await frames(page, 3)
  if (UNASKED.has(menu.page)) await settle(page)
  const steps = menu.rows.indexOf(row) - menu.cursor
  for (let i = 0; i < Math.abs(steps); i++) await (steps > 0 ? down() : up())
  await until(page, `the cursor on "${row}"`, ({ menu }) => menu?.rows[menu.cursor] === row)
  await take()
}

/**
 * The middle of something the game has drawn on the screen under that name, in
 * CSS pixels: once it is seen. For one of its rows: `row` of `rows`.
 */
async function middleOf(page, name, row = 0, rows = 1) {
  const end = Date.now() + STEP_MS
  for (;;) {
    const at = await page.evaluate(`(() => {
      const { currentScene, screen } = window.pixelrpg.excalibur
      const element = currentScene.actors.find(({ name, graphics }) => name === '${name}' && graphics.isVisible)
      if (!element) return null
      const { left, top, width, height } = element.graphics.localBounds
      const middle = element.pos.clone()
      middle.x += left + width / 2
      middle.y += top + (height * ${row + 0.5}) / ${rows}
      const { x, y } = screen.screenToPageCoordinates(middle)
      return [x, y]
    })()`)
    if (at) return at
    if (Date.now() > end) throw new Error(`Not on the screen: ${name}`)
    await wait(30)
  }
}

/** A player with one finger. */
function finger(page) {
  const tap = async ([x, y]) => {
    await page.fingerDown(x, y)
    await frames(page, 2)
    await page.fingerUp()
    await frames(page, 2)
  }
  /** Where the stick was shown at the start of the game; later it hides until a thumb is there. */
  let thumb = null
  const tapOn = async (...thing) => tap(await middleOf(page, ...thing))
  return {
    async point(at) {
      thumb ??= await middleOf(page, 'touch-stick-base')
      await tap(at)
    },
    async steer([, dx, dy]) {
      thumb ??= await middleOf(page, 'touch-stick-base')
      const [x, y] = thumb
      await page.fingerDown(x, y)
      await page.fingerMove(x + dx * 45, y + dy * 45)
    },
    stop: () => page.fingerUp(),
    act: () => tapOn('touch-action'),
    turnPage: () => tapOn('dialogue-box'),
    skip: () => tapOn('skip-control'),
    async leaveShop() {
      const { ask } = await until(page, 'the rows of the shop', ({ ask }) => ask?.rowsOpen)
      // "Close" is the last one.
      await tapOn('ask-rows', ask.count - 1, ask.count)
    },
    async answer(row) {
      const { ask } = await until(page, 'the answers', ({ ask }) => ask?.rowsOpen)
      await tapOn('ask-rows', row, ask.count)
    },
    pause: () => tapOn('touch-pause'),
    async pick(row) {
      const { menu } = await until(page, `a menu with "${row}"`, ({ menu }) => menu?.rows.includes(row))
      await settle(page)
      await tapOn(`${menu.page}-${row}`)
    },
  }
}

/** Steer until the hero comes near to that middle, and let go. The page looks from before the first step on. */
async function steerTo(page, hands, axis, middle, sign, near = 0) {
  const way = wayTo(axis, sign)
  const coming = comesTo(page, axis, middle, sign, near)
  await hands.steer(way)
  return coming.finally(() => hands.stop(way))
}

const wayTo = (axis, sign) => Object.values(WAYS).find(([, dx, dy]) => (axis === 'x' ? dx : dy) === sign)

/**
 * Walk along one axis until the feet are well inside that column (`x`) or row
 * (`y`), and tell whether they got there: something may be in the way. At ten
 * frames a second one frame is more than half a tile, and the hero goes on for
 * some until the word to stop is there. So it is let go that much earlier, and
 * only flicked where the middle is nearer than that.
 */
async function walk(page, hands, axis, to, end = Date.now() + WAY_MS, near = NEAR) {
  const middle = to + 0.5
  let coast = 0
  for (let turn = 0; Date.now() < end; turn++) {
    const { feet, playerTile } = await look(page)
    const ahead = middle - feet[axis]
    // Near the middle, or the next way brushes what stands beside it; after some goes the tile will do.
    if (playerTile[axis] === to && (Math.abs(ahead) < near || turn > 5)) return true
    const sign = Math.sign(ahead)
    if (Math.abs(ahead) <= coast) {
      const way = wayTo(axis, sign)
      await hands.steer(way)
      await hands.stop(way)
      await frames(page, 2)
      // Too short for the game to see: the next one is held.
      if ((await look(page)).feet[axis] === feet[axis]) coast = 0
      continue
    }
    const left = await steerTo(page, hands, axis, middle, sign, coast)
    await frames(page, 2)
    const now = await look(page)
    if (left === null) return now.playerTile[axis] === to
    coast = Math.abs(now.feet[axis] - left)
  }
  return false
}

/**
 * Walk to a tile, one axis after the other, and the other one first where that
 * does not get there. Where one is blocked, the hero gets nearer to the middle
 * on the other: it may hang on a corner. A step too far may lead through a door, which ends the way.
 */
async function goTo(page, hands, x, y, end = Date.now() + WAY_MS) {
  const to = { x, y }
  const map = mapOf(await look(page))
  let blocked = false
  for (let turn = 0; Date.now() < end; turn++) {
    for (const axis of turn % 2 ? ['x', 'y'] : ['y', 'x']) {
      blocked = !(await walk(page, hands, axis, to[axis], end, blocked ? NEARER : NEAR))
    }
    const run = await look(page)
    if (mapOf(run) !== map || (run.playerTile.x === x && run.playerTile.y === y)) return
  }
  const { playerTile } = await look(page)
  throw new Error(`The hero does not get to ${x}, ${y}, but stands at ${playerTile.x}, ${playerTile.y}`)
}

/** Look that way. The hero takes a step along unless something stands there. */
async function turn(page, hands, name) {
  if ((await look(page)).facing === name) return
  await hands.steer(WAYS[name])
  try {
    await until(page, `the hero looking ${name}`, ({ facing }) => facing === name)
  } finally {
    await hands.stop(WAYS[name])
  }
  await frames(page, 2)
}

/**
 * Stand above or below a thing, turn to it and press the action, until it
 * answers. The hero stays on the side it is on: long frames take it through
 * the thing now and then, and the thing would be in its way back.
 */
async function talk(page, hands, x, y, what, is) {
  const end = Date.now() + WAY_MS
  while (Date.now() < end) {
    const below = (await look(page)).feet.y > y + 0.5
    const beside = below ? y + 1 : y - 1
    const way = below ? 'up' : 'down'
    await goTo(page, hands, x, beside, end)
    await turn(page, hands, way)
    const { playerTile, facing } = await look(page)
    if (playerTile.x !== x || playerTile.y !== beside || facing !== way) continue
    await hands.act()
    if ((await look(page)).dialogueOpen) return until(page, what, is)
  }
  throw new Error(`No answer at ${x}, ${y}: ${what}`)
}

/**
 * Go to a thing and use it by pointing at it and at nothing else: as long as
 * it is off the screen, at the ground on the way there.
 */
async function pointAt(page, hands, x, y, what, is) {
  const end = Date.now() + WAY_MS
  while (Date.now() < end) {
    const { at, isThere } = await page.evaluate(`(() => {
      const { currentScene, screen } = window.pixelrpg.excalibur
      const { tileWidth, tileHeight } = currentScene.mapResource.mapData
      const feet = ${FEET}
      const place = (x, y) => {
        const middle = currentScene.camera.pos.clone()
        middle.x = x * tileWidth
        middle.y = y * tileHeight
        return screen.worldToPageCoordinates(middle)
      }
      // Off the edges and what the game has drawn at them.
      const isFree = ({ x, y }) => x > 24 && x < innerWidth - 24 && y > 70 && y < innerHeight * 0.65
      for (let share = 1; share > 0; share -= 0.05) {
        const to = place(feet.x + (${x + 0.5} - feet.x) * share, feet.y + (${y + 0.5} - feet.y) * share)
        if (isFree(to)) return { at: [to.x, to.y], isThere: share === 1 }
      }
      return { at: null }
    })()`)
    if (!at) break
    await hands.point(at)
    // The mark lies there for as long as the hero is on the way.
    while (
      await page.evaluate(`window.pixelrpg.excalibur.currentScene.actors.some(({ name }) => name === 'way-mark')`)
    ) {
      if (Date.now() > end) break
      await wait(30)
    }
    await frames(page, 2)
    if (isThere && (await look(page)).dialogueOpen) return until(page, what, is)
  }
  const { playerTile } = await look(page)
  throw new Error(`Pointed at ${x}, ${y}, but at ${playerTile.x}, ${playerTile.y} not reached: ${what}`)
}

/**
 * Go through a door two rows above that tile, far enough not to stumble into
 * it. Whoever ends up beside it goes back and tries again.
 */
async function goThroughDoor(page, hands, x, y, map) {
  const end = Date.now() + WAY_MS
  const inside = (run) => mapOf(run) === map
  while (Date.now() < end) {
    await goTo(page, hands, x, y, end)
    // The row behind the door: the wall or the next map ends the walk before that.
    if (!inside(await look(page))) await steerTo(page, hands, 'y', y - 3, -1)
    // The next map may still be on its way.
    if (await until(page, map, inside, 3000).catch(() => null)) return
  }
  throw new Error(`Not reached: the map "${map}"`)
}

/** The scene the forest opens with, up to where the player has the hero. */
async function skipOpening(page, hands) {
  await until(page, 'the opening scene', ({ skipOffered }) => skipOffered)
  await settle(page)
  await hands.skip()
  await until(page, 'the end of the scene', (run) => !run.skipOffered && !run.dialogueOpen && !run.paused)
}

/** Turn the pages of a text until its box is closed. */
async function readOn(page, hands) {
  const end = Date.now() + STEP_MS
  while ((await look(page)).dialogueOpen) {
    if (Date.now() > end) throw new Error('The text box does not close')
    await hands.turnPage()
  }
}

/** The game from its title page to a run that goes on after a reload. */
async function play(page, hands, picture, served) {
  await until(page, 'the title page', ({ menu }) => menu?.rows.includes('new-game'))
  await picture('title')
  await hands.pick('new-game')
  await skipOpening(page, hands)
  await walkHint(page, true, 'at the start')
  await picture('walk-hint')

  await pointAt(page, hands, 71, 57, 'the words of the sign', ({ dialogue }) => dialogue?.text.startsWith('Welcome to'))
  await picture('talk')
  // The text box hides the hint as well, so look when it is closed.
  await readOn(page, hands)
  await walkHint(page, false, 'after the first steps')

  await goTo(page, hands, 80, 61)
  await talk(page, hands, 80, 64, 'the question of the shop', ({ ask }) => ask?.rowsOpen)
  await picture('question')
  await hands.leaveShop()
  await readOn(page, hands)

  await hands.pause()
  await hands.pick('options')
  await hands.pick('language')
  await hands.pick('language-de')
  await picture('language')
  await hands.pick('back')
  await hands.pick('letters')
  await picture('large-letters')
  await hands.pick('letters')
  await hands.pick('back')
  await hands.pick('continue')

  await goTo(page, hands, 87, 61)
  await goTo(page, hands, 82, 68)
  // Nobody has been there yet, and the way leads there without a network too.
  const isThere = `((game) => game.maps.size === game.data.maps.length)(window.pixelrpg.gameProjectResource)`
  await sees(page, 'every map loaded', isThere)
  served.cut()
  await goThroughDoor(page, hands, 76, 69, 'tree-house')
  served.cut(false)
  await picture('room')
  // At rest, so that the place compared below is not one in the middle of a stride.
  await frames(page, 3)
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
  await frames(page, 2)
  await walkHint(page, false, 'after the reload')
  await picture('goes-on')
  const place = (run) => JSON.stringify([mapOf(run), run.playerTile])
  if (place(on) !== place(saved)) throw new Error(`Saved at ${place(saved)}, goes on at ${place(on)}`)
  const locale = await page.evaluate('window.pixelrpg.playLocale')
  if (locale !== 'de') throw new Error(`German was chosen, after the reload it is "${locale}"`)
  const up = on.playerTile.y - 1
  if (!(await walk(page, hands, 'y', up))) throw new Error('The hero does not walk after the reload')
}

const EXAMPLE = join(ROOT, 'games/zelda-like')
/** Not a whole part of the 32 pixels the hero has on the sheet, so the picture is blended. */
const SHOWN_HEIGHT = 20

const copies = []

/** A copy of the blank starter to change, gone at the end. */
function starterCopy() {
  const folder = mkdtempSync(join(tmpdir(), 'pixelrpg-played-'))
  cpSync(join(ROOT, 'games/blank-starter'), folder, { recursive: true })
  copies.push(folder)
  return folder
}

/** The blank starter with a project file that ends too soon. */
function brokenStarter() {
  const folder = starterCopy()
  writeFileSync(join(folder, 'game-project.json'), '{ "name": ')
  return folder
}

/** The blank starter with a hero who stands smaller on the map than on the sheet, as a child's own drawing does. */
function starterWithDrawing() {
  const folder = starterCopy()
  const sheet = join(folder, 'spritesets/scientist.json')
  writeFileSync(sheet, JSON.stringify({ ...JSON.parse(readFileSync(sheet, 'utf8')), worldHeight: SHOWN_HEIGHT }))
  return folder
}

/** The blank starter with a cake two steps from the start, and no door. */
function starterWithCake() {
  const folder = starterCopy()
  const [file, mapFile] = ['game-project.json', 'maps/blank-scene.json'].map((name) => join(folder, name))
  const [game, map] = [file, mapFile].map((name) => JSON.parse(readFileSync(name, 'utf8')))
  game.items = [{ id: 'cake', name: 'Cake', kind: 'thing' }]
  const components = [
    { type: 'visual', spriteSetId: 'roguelike', spriteId: 19 },
    { type: 'item', itemId: 'cake', qty: 1 },
    { type: 'trigger', on: 'walk-onto' },
  ]
  game.entityLibrary.push({ id: 'cake', name: 'Cake', components })
  const start = map.objectPlacements.find(({ defId }) => defId === 'start')
  map.objectPlacements.push({ ...start, id: 'cake', defId: 'cake', tileX: start.tileX - 2 })
  writeFileSync(file, JSON.stringify(game))
  writeFileSync(mapFile, JSON.stringify(map))
  return folder
}

/** Get something, go on, and close the tab: no door, no save of one's own. The next visit goes on there. */
async function playClosing(page, hands, picture) {
  await hands.pick('new-game')
  const { playerTile } = await until(page, 'the run', (run) => !run.menu && !run.paused && run.playerTile)
  await goTo(page, hands, playerTile.x - 2, playerTile.y)
  await until(page, 'the cake', ({ players }) => players.local.bag.cake === 1)
  await until(page, 'the save after the cake', ({ saves }) =>
    saves?.slots.some(({ slotId, kind }) => slotId === 'auto' && kind === 'ok'),
  )
  // Nothing asks for a save any more, but the player who leaves.
  await goTo(page, hands, playerTile.x - 4, playerTile.y)
  await wait(AUTOSAVE_GAP_MS)
  const place = ({ playerTile: at }) => `${at.x},${at.y}`
  const left = place(await look(page))
  await page.reopen()
  await until(page, 'the title page in the new tab', ({ menu }) => menu?.rows.includes('continue-game'))
  await settle(page)
  await picture('closed-title')
  await hands.pick('new-game')
  await until(page, 'the question before a new game', ({ menu }) => menu?.page === 'begin-anew')
  await picture('closed-asks')
  await hands.pick('back')
  await hands.pick('continue-game')
  const on = await until(page, 'the run going on', ({ menu, paused }) => !menu && !paused)
  await picture('closed-goes-on')
  if (on.players.local.bag.cake !== 1) throw new Error('The cake is gone')
  if (place(on) !== left) throw new Error(`Closed at ${left}, goes on at ${place(on)}`)
}

/** The blank starter with a sign that asks, and in "Yes" asks again. */
function starterWithTalk() {
  const folder = starterCopy()
  const file = join(folder, 'game-project.json')
  const game = JSON.parse(readFileSync(file, 'utf8'))
  const say = (id, text) => ({ id, type: 'show-text', text })
  const ask = (id, prompt, yes, no) => ({
    id,
    type: 'ask',
    prompt,
    options: [
      { id: 'yes', label: 'Yes', actions: yes },
      { id: 'no', label: 'No', actions: no },
    ],
  })
  const swim = ask('swim', 'Can you swim?', [say('dive', 'Then swim.')], [say('boat', 'Then take the boat.')])
  const actions = [ask('help', 'Do you want to help me?', [swim, say('luck', 'Good luck!')], [say('pity', 'A pity.')])]
  const sign = game.entityLibrary.find(({ id }) => id === 'sign')
  sign.components = [...sign.components.filter(({ type }) => type !== 'dialogue'), { type: 'actions', actions }]
  writeFileSync(file, JSON.stringify(game))
  return folder
}

/** "Yes", then "No" to what is asked in there: each question takes a press of its own. */
async function playTalk(page, hands, picture) {
  await hands.pick('new-game')
  await until(page, 'the run', ({ menu, paused }) => !menu && !paused)
  const asks = (words) => [`"${words}"`, ({ ask, dialogue }) => ask?.rowsOpen && dialogue?.text === words]
  await talk(page, hands, 12, 7, ...asks('Do you want to help me?'))
  await picture('talk-first')
  await hands.answer(0)
  await until(page, ...asks('Can you swim?'))
  await frames(page, 10)
  // The press that chose "Yes" is not one for this question.
  await until(page, ...asks('Can you swim?'))
  await picture('talk-second')
  await hands.answer(1)
  await until(page, 'what "No" says', ({ ask, dialogue }) => !ask && dialogue?.text === 'Then take the boat.')
  await picture('talk-said')
  await readOn(page, hands)
  const { players } = await look(page)
  const answers = JSON.stringify(Object.values(players.local.answers ?? {}))
  if (answers !== '["yes","no"]') throw new Error(`The game remembers the answers ${answers}`)
  const from = (await look(page)).feet.x
  await steerTo(page, hands, 'x', 10.5, -1)
  if ((await look(page)).feet.x === from) throw new Error('The hero cannot walk after the talk')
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

/** A walk to the sign, a talk and a pause with a gamepad, which is then pulled out in the middle of a walk. */
async function playPad(page, _hands, picture) {
  await until(page, 'the title page', ({ menu }) => menu?.rows.includes('new-game'))
  const hands = await gamepad(page)
  await hands.pick('new-game')
  await until(page, 'the run', ({ menu, paused }) => !menu && !paused)
  await picture('pad-walk')
  await talk(page, hands, 12, 7, 'the words of the sign', ({ dialogue }) => Boolean(dialogue?.text))
  await picture('pad-talk')
  await readOn(page, hands)
  await frames(page, 10)
  if ((await look(page)).dialogueOpen) throw new Error('The press that closed the text began the talk again')
  await picture('pad-talk-over')
  await hands.pause()
  await until(page, 'the pause', ({ menu, paused }) => paused && menu)
  await picture('pad-pause')
  await hands.pick('continue')
  await until(page, 'the run going on', ({ menu, paused }) => !menu && !paused)
  await hands.steer(WAYS.left)
  await frames(page, 5)
  await hands.pullOut()
  await frames(page, 5)
  const { feet } = await look(page)
  await frames(page, 10)
  const { feet: later } = await look(page)
  if (later.x !== feet.x) throw new Error('The hero walks on without the gamepad')
}

/** Wait until that is true on the page. While one page gives way to the next there is nothing to ask. */
async function sees(page, what, expression) {
  const end = Date.now() + STEP_MS
  while (!(await page.evaluate(`Boolean(${expression})`).catch(() => false))) {
    if (Date.now() > end) throw new Error(`Not on the page: ${what}`)
    await wait(30)
  }
}

/** Wait for the words that nothing can be played, and press "Try again" under them. */
async function tryAgain(page) {
  await sees(page, 'that the game cannot be opened', `!document.getElementById('lost').hidden`)
  const said = await page.evaluate(`document.getElementById('lost').innerText`)
  if (!/^Das Spiel lässt sich nicht öffnen.*\s+Noch einmal versuchen$/s.test(said)) throw new Error(`It says: ${said}`)
  const [x, y] = await page.evaluate(`(() => {
    const { left, top, width, height } = document.getElementById('lost-reload').getBoundingClientRect()
    return [left + width / 2, top + height / 2]
  })()`)
  await page.fingerDown(x, y)
  await page.fingerUp()
}

/** A broken game, mended, on a line that is slow and fails once, on a device that is set to Austrian German. */
async function playOpening(page, _hands, picture, served, folder) {
  await sees(page, 'that the game cannot be opened', `!document.getElementById('lost').hidden`)
  await picture('broken')
  // The reason is for the console, and it is there.
  if (!page.errors.splice(0).some((text) => text.includes('game-project.json'))) throw new Error('No reason is given')

  const mended = readFileSync(join(ROOT, 'games/blank-starter/game-project.json'), 'utf8')
  writeFileSync(join(folder, 'game-project.json'), mended)
  const name = JSON.stringify(JSON.parse(mended).name)
  const named = [
    page,
    'the name of the game while it loads',
    `document.getElementById('wait-name')?.textContent === ${name}`,
  ]
  let release = served.hold('/main.js')
  await tryAgain(page)
  await sees(...named)
  await picture('loading')
  release(false)
  await sees(page, 'that the game cannot be opened', `!document.getElementById('lost').hidden`)
  page.errors.splice(0)

  release = served.hold('/main.js')
  await tryAgain(page)
  await sees(...named)
  release()
  await until(page, 'the title page', ({ menu }) => menu?.rows.includes('new-game'))
  await sees(page, 'the title page alone', `getComputedStyle(document.getElementById('wait')).visibility === 'hidden'`)
  await picture('opened')
  await sees(
    page,
    'the hero in the tab',
    `document.querySelector('link[rel="icon"]').href.startsWith('data:image/png')`,
  )
  const speaks = await page.evaluate(`[window.pixelrpg.playLocale, document.documentElement.lang].join()`)
  if (speaks !== 'de,de') throw new Error(`The browser reads German, the game speaks "${speaks}"`)
}

async function playOnce(name, phone, game = EXAMPLE, steps = play, what = '', languages = undefined) {
  const label = `${name}, ${what === 'gamepad' ? 'desktop and gamepad' : `${phone ? 'phone and finger' : 'desktop and keys'}${what && `, ${what}`}`}`
  const started = Date.now()
  const served = await serveGame(game)
  let page
  let trouble = null
  const rates = []
  try {
    page = await BROWSERS[name](served.url, {
      ...(phone ? { width: 360, height: 640, touch: true } : { width: 800, height: 450 }),
      languages,
    })
    const picture = async (step) => {
      rates.push(Math.round(await page.evaluate('window.pixelrpg?.excalibur.clock.fpsSampler.fps ?? 0')))
      writeFileSync(join(PICTURES, `${name}-${phone ? 'phone' : 'desktop'}-${step}.png`), await page.shot())
    }
    try {
      await steps(page, phone ? finger(page) : keyboard(page), picture, served, game)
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
  // Before there is a game there are no frames to count.
  const seen = rates.filter(Boolean)
  const speed = seen.length ? `, ${Math.min(...seen)} to ${Math.max(...seen)} frames a second` : ''
  const took = `${((Date.now() - started) / 1000).toFixed(1)} s${speed}`
  console.log(`${problems.length ? '✖' : '✔'} ${label} (${took})`)
  for (const problem of problems) console.error(`  ${problem}`)
  return problems.length === 0
}

const asked = process.argv.slice(2)
const HANDS = ['keys', 'finger', 'pad']
const unknown = asked.filter((word) => !BROWSERS[word] && !HANDS.includes(word))
if (unknown.length) throw new Error(`Neither a browser this knows nor "keys", "finger" or "pad": ${unknown.join(', ')}`)
const named = asked.filter((word) => BROWSERS[word])
const only = HANDS.filter((word) => asked.includes(word))
const wants = (word) => only.length === 0 || only.includes(word)
mkdirSync(PICTURES, { recursive: true })
const drawing = starterWithDrawing()
const asking = starterWithTalk()
const doorless = starterWithCake()
// Browsers side by side, the games of each in turn: a machine of CI has few cores.
const outcomes = await Promise.all(
  (named.length ? named : ALWAYS).map(async (name) => [
    !wants('keys') || (await playOnce(name, false)),
    !wants('finger') || (await playOnce(name, true)),
    only.length > 0 || (await playOnce(name, false, drawing, playDrawing, 'own drawing')),
    only.length > 0 || (await playOnce(name, false, asking, playTalk, 'a question in an answer')),
    only.length > 0 || (await playOnce(name, true, asking, playTalk, 'a question in an answer')),
    !wants('keys') || (await playOnce(name, false, doorless, playClosing, 'closed without a door')),
    !wants('pad') || (await playOnce(name, false, join(ROOT, 'games/blank-starter'), playPad, 'gamepad')),
    only.length > 0 || (await playOnce(name, true, brokenStarter(), playOpening, 'broken and mended', 'de-AT,en')),
  ]),
)
for (const folder of copies) rmSync(folder, { recursive: true, force: true })
process.exitCode = outcomes.flat().every(Boolean) ? 0 : 1
