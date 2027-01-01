#!/usr/bin/env node
/**
 * Play the example game on the built page in real browsers, with real keys, a mouse,
 * fingers and a stand-in for a gamepad: `node scripts/play-in-browser.mjs [chrome] [firefox] [webkit] [keys] [finger] [pad]`,
 * Chrome and Firefox and all of it when nothing is named; WebKit gets a screen of its own (`screen.mjs`). Fails on a step that does not happen, on any error in the
 * console and on any file asked for in vain. What was on screen then is in
 * `apps/game-browser/dist/played/`. Build the page first.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openChrome } from './browser/chrome.mjs'
import { finger } from './browser/finger.mjs'
import { openFirefox } from './browser/firefox.mjs'
import {
  FEET,
  frames,
  fullScreenOf,
  keyboard,
  look,
  mapOf,
  NEAR,
  NEARER,
  pickByCursor,
  sees,
  settle,
  stayInWindow,
  steerTo,
  STEP_MS,
  turn,
  until,
  untilContinue,
  walk,
  WAY_MS,
  WAYS,
} from './browser/player.mjs'
import { openWebKit } from './browser/webkit.mjs'
import { wait } from './browser/wire.mjs'
import { ON_DESKTOP, moveToScreen } from './screen.mjs'
import { serveGame } from './serve-game.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PICTURES = join(ROOT, 'apps/game-browser/dist/played')
const BROWSERS = { chrome: openChrome, firefox: openFirefox, webkit: openWebKit }
/** Those that need nothing but themselves. */
const ALWAYS = ['chrome', 'firefox']
/** Between two saves of the game itself, as in the engine. */
const AUTOSAVE_GAP_MS = 5000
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
 * Walk to a tile, one axis after the other, and the other one first where that
 * does not get there. Where one is blocked, the hero gets nearer to the middle
 * on the other: it may hang on a corner. Somebody who walks about may stand in the way and wait for
 * the hero to go: then the way leads past them, now on one side and now on the other. A step too far
 * may lead through a door, which ends the way.
 */
async function goTo(page, hands, x, y, end = Date.now() + WAY_MS) {
  const to = { x, y }
  const map = mapOf(await look(page))
  let blocked = false
  let before = null
  for (let turn = 0; Date.now() < end; turn++) {
    let along = null
    for (const axis of turn % 2 ? ['x', 'y'] : ['y', 'x']) {
      blocked = !(await walk(page, hands, axis, to[axis], end, blocked ? NEARER : NEAR))
      if (blocked) along = axis
    }
    const run = await look(page)
    if (mapOf(run) !== map || (run.playerTile.x === x && run.playerTile.y === y)) return
    const at = `${run.playerTile.x},${run.playerTile.y}`
    if (along && at === before) {
      const aside = along === 'x' ? 'y' : 'x'
      await walk(page, hands, aside, run.playerTile[aside] + (turn % 4 < 2 ? 1 : -1), end)
      await walk(page, hands, along, to[along], end)
    }
    before = at
  }
  const { playerTile } = await look(page)
  throw new Error(`The hero does not get to ${x}, ${y}, but stands at ${playerTile.x}, ${playerTile.y}`)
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
 * Go through a door one or two rows above that tile, or below it (`sign` 1), far enough
 * not to stumble into it. Whoever ends up beside it goes back and tries again.
 */
async function goThroughDoor(page, hands, x, y, map, sign = -1) {
  const end = Date.now() + WAY_MS
  const inside = (run) => mapOf(run) === map
  while (Date.now() < end) {
    // On a slow machine a step too far on the way here was the one through the door, and that tile is on the last map.
    if (!inside(await look(page))) await goTo(page, hands, x, y, end)
    // The row behind the door: the wall or the next map ends the walk before that.
    if (!inside(await look(page))) await steerTo(page, hands, 'y', y + 3 * sign, sign)
    // The next map may still be on its way.
    if (await until(page, map, inside, 3000).catch(() => null)) return
  }
  throw new Error(`Not reached: the map "${map}"`)
}

/** The scene a map opens with, up to where the player has the hero. */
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

/** Turn the pages of a question until its answers are there: in large letters it has more than one. */
async function readToAnswers(page, hands) {
  const end = Date.now() + STEP_MS
  for (;;) {
    const { ask, dialogue } = await look(page)
    if (ask?.rowsOpen) return
    if (Date.now() > end) throw new Error('The answers do not come')
    // On the last page a press would take the first answer.
    if (dialogue && dialogue.page < dialogue.pageCount - 1) await hands.turnPage()
    else await frames(page, 2)
  }
}

/** The game from its title page to a run that goes on after a reload. */
async function play(page, hands, picture, served) {
  await until(page, 'the title page', ({ menu }) => menu?.rows.includes('new-game'))
  await picture('title')
  await hands.pick('new-game')
  await walkHint(page, true, 'at the start')
  await picture('walk-hint')

  await goTo(page, hands, 11, 16)
  await pointAt(page, hands, 11, 10, 'the words of the sign', ({ dialogue }) =>
    dialogue?.text.startsWith("Granny's garden"),
  )
  await picture('talk')
  // The text box hides the hint as well, so look when it is closed.
  await readOn(page, hands)
  await walkHint(page, false, 'after the first steps')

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

  await goTo(page, hands, 14, 13)
  await goTo(page, hands, 14, 20)
  // Nobody has been there yet, and the way leads there without a network too.
  const isThere = `((game) => game.maps.size === game.data.maps.length)(window.pixelrpg.gameProjectResource)`
  await sees(page, 'every map loaded', isThere)
  served.cut()
  await goThroughDoor(page, hands, 14, 20, 'village', 1)
  await skipOpening(page, hands)
  served.cut(false)
  await picture('village')

  await goTo(page, hands, 16, 10)
  await goThroughDoor(page, hands, 14, 10, 'inn')
  await picture('room')
  await talk(page, hands, 4, 3, 'the question for the night', ({ ask }) => ask)
  await readToAnswers(page, hands)
  await picture('question')
  await hands.leave()
  await readOn(page, hands)
  await goTo(page, hands, 5, 5)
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
  await untilContinue(page, hands, 'the title page after a reload')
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
  // Only whether a held key moves the hero. A way to a tile is put right by steps back, and with long frames those lead out of the door.
  await hands.steer(WAYS.up)
  try {
    await until(page, 'the hero walking after the reload', ({ feet }) => feet && feet.y < on.feet.y - NEAR)
  } finally {
    await hands.stop(WAYS.up)
  }
}

const EXAMPLE = join(ROOT, 'games/harvest')
/** Not a whole part of the 16 pixels the hero has on the sheet, so the picture is blended. */
const SHOWN_HEIGHT = 12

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
  const sheet = join(folder, 'spritesets/people-child.json')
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
  await stayInWindow(page)
  await untilContinue(page, hands, 'the title page in the new tab')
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

const SHOP = { x: 8, y: 9 }

/** The blank starter with a sign that asks, and in "Yes" asks again, and with a shop beside it. */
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
  const looks = sign.components.filter(({ type }) => type !== 'dialogue')
  sign.components = [...looks, { type: 'actions', actions }]
  game.items = [{ id: 'cake', name: 'Cake', kind: 'thing', price: 2 }]
  game.gameSystems = { ...game.gameSystems, economy: { enabled: true } }
  const components = [...looks, { type: 'shop', stock: [{ itemId: 'cake' }] }]
  game.entityLibrary.push({ id: 'shop', name: 'Shop', components })
  const mapFile = join(folder, 'maps/blank-scene.json')
  const map = JSON.parse(readFileSync(mapFile, 'utf8'))
  const { layerId } = map.objectPlacements[0]
  map.objectPlacements.push({ id: 'shop', layerId, tileX: SHOP.x, tileY: SHOP.y, defId: 'shop' })
  writeFileSync(file, JSON.stringify(game))
  writeFileSync(mapFile, JSON.stringify(map))
  return folder
}

/** "Yes", then "No" to what is asked in there: each question takes a press of its own. Then a look into the shop. */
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
  await talk(page, hands, SHOP.x, SHOP.y, 'the rows of the shop', ({ ask }) => ask?.rowsOpen && ask.count === 2)
  await picture('shop')
  await hands.leave()
  await readOn(page, hands)
}

/** The blank starter that begins at once, so nobody has pressed anything. */
function starterWithoutTitle() {
  const folder = starterCopy()
  const file = join(folder, 'game-project.json')
  const game = JSON.parse(readFileSync(file, 'utf8'))
  game.startup.title = { ...game.startup.title, skip: true }
  writeFileSync(file, JSON.stringify(game))
  return folder
}

const isPlaying = ({ menu, paused }) => !menu && !paused

/** Keep what the browser answers when the page asks for the full screen, for {@link untilFullScreen} to tell. */
const hearAnswers = (page) =>
  page.evaluate(`(() => {
    const ask = Element.prototype.requestFullscreen
    window.fullScreenAnswers = []
    Element.prototype.requestFullscreen = function (options) {
      const answer = { gesture: navigator.userActivation?.isActive, focus: document.hasFocus(), said: 'nothing yet' }
      window.fullScreenAnswers.push(answer)
      const asked = ask.call(this, options)
      asked.then(() => (answer.said = 'yes'), (error) => (answer.said = String(error)))
      return asked
    }
    return true
  })()`)

const SCREEN = `(() => {
  const { width, height } = document.getElementById('game').getBoundingClientRect()
  return {
    element: document.fullscreenElement?.localName ?? null, page: [innerWidth, innerHeight], canvas: [width, height],
    screen: [screen.width, screen.height], asks: Boolean(document.getElementById('full')), answers: window.fullScreenAnswers ?? null,
  }
})()`

/** Wait until the page fills the screen or no longer does, with the game drawn as large as the page. */
async function untilFullScreen(page, wanted, when) {
  const end = Date.now() + STEP_MS
  for (;;) {
    const now = await page.evaluate(SCREEN).catch(() => null)
    const fits = now && now.canvas.every((length, i) => length === now.page[i])
    if (fits && Boolean(now.element) === wanted) return
    // No use to wait any longer.
    const isRefused = wanted && !now?.element && now?.answers?.at(-1)?.said.includes('Error')
    if (isRefused || Date.now() > end)
      throw new Error(`Not on the page: ${wanted ? 'the' : 'no'} full screen ${when}. The page: ${JSON.stringify(now)}`)
    await wait(30)
  }
}

/** The press that begins the game takes it to the whole screen, and whoever leaves it is not taken there again. */
async function playFullScreen(page, hands, picture) {
  await until(page, 'the title page', ({ menu }) => menu?.rows.includes('new-game'))
  await hearAnswers(page)
  await hands.pick('new-game')
  await untilFullScreen(page, true, 'after the first press')
  await until(page, 'the run', isPlaying)
  await picture('full-screen')
  // The keys a driver sends to Chrome go to the page alone. A person's Escape is taken by the browser before that.
  if (page.name !== 'Chrome') {
    await page.keyDown('Escape')
    await page.keyUp('Escape')
    await untilFullScreen(page, false, 'after Escape')
    await frames(page, 10)
    if (!isPlaying(await look(page)))
      throw new Error('The Escape that left the full screen did something in the game too')
    await hands.pause()
    await hands.pick('full-screen')
    await untilFullScreen(page, true, 'after the row in the menu')
    await picture('full-screen-pause')
  } else await hands.pause()
  await hands.pick('full-screen')
  await untilFullScreen(page, false, 'after the row in the menu, once more')
  await page.reload()
  await untilContinue(page, hands, 'the title page after a reload')
  await hands.pick('continue-game')
  await until(page, 'the run going on', isPlaying)
  await frames(page, 10)
  const now = await fullScreenOf(page)
  if (now !== 'off') throw new Error(`Whoever left the full screen has it "${now}" after a reload`)
}

/** Nobody has pressed anything here, so the page asks, and the game waits for the answer. */
async function playAsked(page, hands, picture) {
  const press = async (code) => {
    await page.keyDown(code)
    await frames(page, 2)
    await page.keyUp(code)
  }
  const asks = (when) => sees(page, `the question about the full screen ${when}`, `document.getElementById('full')`)
  await asks('at first')
  await hearAnswers(page)
  await picture('full-screen-asks')
  await press('Enter')
  await untilFullScreen(page, true, 'after the Yes')
  await until(page, 'the run', isPlaying)
  // The browser leaves it with the page, which is nobody's No.
  await page.reload()
  await asks('after a reload')
  await press('Escape')
  await until(page, 'the run without it', isPlaying)
  if ((await fullScreenOf(page)) !== 'off') throw new Error('The No was not heard')
  await page.reload()
  await until(page, 'the run at once', isPlaying)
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
  // No browser takes a gamepad for a person's hand, so it refuses the full screen and the page asks.
  await sees(page, 'the question about the full screen', `document.getElementById('full')`)
  await picture('pad-full-screen')
  await frames(page, 2)
  await hands.act()
  await until(page, 'the run', isPlaying)
  if ((await fullScreenOf(page)) !== 'off') throw new Error('A press on the gamepad does not put the question away')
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

/** What the page has loaded from anywhere but its own address, or to open a line to another device. */
const askedElsewhere = async (page, own) =>
  (await page.evaluate(`performance.getEntriesByType('resource').map(({ name }) => name)`)).filter(
    (address) => !/^(data|blob):/.test(address) && (!address.startsWith(own) || address.endsWith('/line.js')),
  )

/** All others stay as large as their window is. */
const ABOUT_FULL_SCREEN = new Set([playFullScreen, playAsked, playPad])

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
    if (!ABOUT_FULL_SCREEN.has(steps)) await stayInWindow(page)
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
  const elsewhere = trouble ? [] : await askedElsewhere(page, served.url).catch(({ message }) => [message])
  const problems = [
    ...elsewhere.map((address) => `A game that is just played asked for ${address}`),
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

const isOnDesktop = process.argv.includes(`--${ON_DESKTOP}`)
const asked = process.argv.slice(2).filter((word) => word !== `--${ON_DESKTOP}`)
const HANDS = ['keys', 'finger', 'pad']
const unknown = asked.filter((word) => !BROWSERS[word] && !HANDS.includes(word))
if (unknown.length) throw new Error(`Neither a browser this knows nor "keys", "finger" or "pad": ${unknown.join(', ')}`)
const named = asked.filter((word) => BROWSERS[word])
if (named.includes('webkit')) await moveToScreen(isOnDesktop)
const only = HANDS.filter((word) => asked.includes(word))
const wants = (word) => only.length === 0 || only.includes(word)
mkdirSync(PICTURES, { recursive: true })
const drawing = starterWithDrawing()
const asking = starterWithTalk()
const doorless = starterWithCake()
const untitled = starterWithoutTitle()
// Browsers side by side, the games of each in turn: a machine of CI has few cores.
const outcomes = await Promise.all(
  (named.length ? named : ALWAYS).map(async (name) => [
    !wants('keys') || (await playOnce(name, false)),
    !wants('finger') || (await playOnce(name, true)),
    only.length > 0 || (await playOnce(name, false, drawing, playDrawing, 'own drawing')),
    only.length > 0 || (await playOnce(name, false, asking, playTalk, 'a question in an answer')),
    only.length > 0 || (await playOnce(name, true, asking, playTalk, 'a question in an answer')),
    !wants('keys') || (await playOnce(name, false, doorless, playClosing, 'closed without a door')),
    !wants('keys') ||
      (await playOnce(name, false, join(ROOT, 'games/blank-starter'), playFullScreen, 'the whole screen')),
    !wants('keys') || (await playOnce(name, false, untitled, playAsked, 'asked about the whole screen')),
    !wants('pad') || (await playOnce(name, false, join(ROOT, 'games/blank-starter'), playPad, 'gamepad')),
    only.length > 0 || (await playOnce(name, true, brokenStarter(), playOpening, 'broken and mended', 'de-AT,en')),
  ]),
)
for (const folder of copies) rmSync(folder, { recursive: true, force: true })
process.exitCode = outcomes.flat().every(Boolean) ? 0 : 1
