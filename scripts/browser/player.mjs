/**
 * What every play of a game on the built page needs: read the run, wait for
 * something in it, steer the hero, and a player at the keyboard.
 */
import { wait } from './wire.mjs'

export const STEP_MS = 60_000
/** For a way and for a talk: a slow machine needs several goes at one tile. */
export const WAY_MS = 60_000
/** Longer than any page is deaf at first: 800 ms by the clock for one that comes by itself (`UNASKED_SETTLE_MS`). */
const SETTLE_MS = 900
/** So many frames without a step, and something is in the way. */
const STUCK_FRAMES = 15
/** How far from the middle of a tile will do, in tiles. */
export const NEAR = 0.3
/** The same once the way on is blocked: a hero 0.27 beside the middle of a tile hangs on the corner of a wall. */
export const NEARER = 0.2
/** Two places nearer to each other than this are one. */
const SAME_PLACE = 0.05
export const WAYS = {
  left: ['ArrowLeft', -1, 0],
  right: ['ArrowRight', 1, 0],
  up: ['ArrowUp', 0, -1],
  down: ['ArrowDown', 0, 1],
}

/**
 * The hero of player `who`, as the page finds it; without a name that of this
 * device. Whoever plays along at another one's run says in `me` whose hero is theirs.
 */
const heroOf = (who) =>
  `window.pixelrpg?.excalibur.currentScene?.actors.find((actor) => actor.name === 'player' &&
    actor.getComponents().some((part) => part.playerId === ${who ? JSON.stringify(who) : "(window.me ?? 'local')"}))`

/** Where the feet of that hero are, in tiles, as the page works it out. */
export const feetOf = (who) => `(() => {
  const scene = window.pixelrpg?.excalibur.currentScene
  const center = ${heroOf(who)}?.collider.bounds.center
  const map = scene?.mapResource?.mapData
  return center && map ? { x: center.x / map.tileWidth, y: center.y / map.tileHeight } : null
})()`
export const FEET = feetOf()

/** The same page for one of several who play at it: where the hero is and looks is then said of theirs. */
export const pageOf = (page, playerId) => Object.assign(Object.create(page), { playerId })

/** The GTK window has one of its own (`look-on-window.mjs`). With `void`, or a line that begins with it would go on with the one before. */
export const NEXT_FRAME = 'void (window.nextFrame ?? requestAnimationFrame)'

/** The run as the engine tells it, `null` before there is one. */
export const look = (page) =>
  page.evaluate(`(() => {
    const run = window.pixelrpg?.getRuntimeSnapshot() ?? null
    const map = window.pixelrpg?.excalibur.currentScene?.mapResource?.mapData?.id
    const feet = ${feetOf(page.playerId)}
    if (!run || ${!page.playerId}) return run && { ...run, map, feet }
    const parts = ${heroOf(page.playerId)}?.getComponents() ?? []
    return {
      ...run, map, feet, hero: ${JSON.stringify(page.playerId)},
      facing: parts.find((part) => 'currentRole' in part)?.facing ?? null,
      playerTile: feet && { x: Math.floor(feet.x), y: Math.floor(feet.y) },
      sitsOut: parts.some((part) => 'besideX' in part),
    }
  })()`)

/** What the run remembers of the player at this device. */
export const mineOf = (run) => run?.players[run.hero] ?? run?.players.local

export const mapOf = (run) => run?.map

/** The time a play goes by. A run without a page has one of its own, so that nothing depends on the machine. */
export const clockOf = (page) => page.clock ?? { now: Date.now, wait }

/**
 * Let the page draw that often. The game reads its input once a frame, so a
 * press has to last for frames: a time that is enough here is none on a slow machine.
 */
export const frames = (page, count) =>
  page.evaluate(`new Promise((done) => {
    let left = ${count}
    const next = () => (left-- ? ${NEXT_FRAME}(next) : done(true))
    next()
  })`)

/** So many frames, or fewer when the page shows another map than `map` before. */
export const framesOn = (page, count, map) =>
  page.evaluate(`new Promise((done) => {
    let left = ${count}
    const isThere = () => window.pixelrpg.excalibur.currentScene?.mapResource?.mapData?.id === ${JSON.stringify(map)}
    const next = () => (left-- && isThere() ? ${NEXT_FRAME}(next) : done(true))
    next()
  })`)

/**
 * Wait until the hero is that `near` to the middle of a row or column, or the
 * next frame takes it past, and tell where; `null` when it stands still or is not on that `map`.
 * The page looks, frame by frame, since each word between here and there costs one. So it also counts
 * the frames it tells it `later`.
 */
const comesTo = (page, axis, middle, sign, near, map, later) =>
  page.evaluate(`new Promise((done) => {
    const here = () => window.pixelrpg.excalibur.currentScene
    const scene = here()
    const isThere = () => here() === scene && ${map === null ? 'true' : `scene.mapResource?.mapData?.id === ${JSON.stringify(map)}`}
    let at = ${feetOf(page.playerId)}?.${axis}
    let still = 0
    let later = ${later}
    const next = () => {
      const now = isThere() ? ${feetOf(page.playerId)}?.${axis} : undefined
      if (now === undefined) return done(null)
      const stride = Math.abs(now - at)
      at = now
      still = stride < 0.001 ? still + 1 : 0
      if (stride && (${middle} - now) * ${sign} <= Math.max(stride, ${near}) && later-- <= 0) return done(now)
      if (still === ${STUCK_FRAMES}) return done(null)
      ${NEXT_FRAME}(next)
    }
    ${NEXT_FRAME}(next)
  })`)

/** Long enough by the clock for a new page to take a finger, however slow the frames are. */
export async function settle(page) {
  await frames(page, 2)
  await clockOf(page).wait(SETTLE_MS)
}

/** The pages that come by themselves, and so take no key at first either. */
const UNASKED = new Set(['title', 'game-over', 'ending', 'ending-gains', 'arrived'])

/** Wait until `is` holds for the run. */
export async function until(page, what, is, ms = STEP_MS) {
  const clock = clockOf(page)
  const end = clock.now() + ms
  for (;;) {
    const run = await look(page)
    if (run && is(run)) return run
    if (clock.now() > end) {
      const { menu, dialogue, ask, playerTile, paused } = run ?? {}
      throw new Error(`Not reached: ${what}. The run: ${JSON.stringify({ menu, dialogue, ask, playerTile, paused })}`)
    }
    await clock.wait(30)
  }
}

/** So long somebody reads that the saves could not be read, before they press: the answer may still come. */
const READS_MS = 3000

/**
 * Wait on a title page until it offers to go on from a save. A slow machine may
 * not have read them within the 5 seconds the game waits; then the run says so, and has them looked for again.
 */
export async function untilContinue(page, hands, what) {
  const offers = (row) => (run) => run.menu?.rows.includes(row)
  const { now } = clockOf(page)
  const end = now() + 2 * STEP_MS
  while (now() < end) {
    const { menu } = await until(page, what, (run) => offers('continue-game')(run) || offers('look-again')(run))
    if (menu.rows.includes('continue-game')) return
    if (await until(page, what, offers('continue-game'), READS_MS).catch(() => null)) {
      console.log(`  ${what}: the saves came late, and the page took them`)
      return
    }
    console.log(`  ${what}: the saves could not be read, so they are looked for again`)
    await hands.pick('look-again')
  }
  throw new Error(`Not reached: ${what}. The saves could not be read`)
}

/** What a player with half of the keyboard presses instead (`KEYS_OF_PART` of the engine). Menus hear every key. */
const HALF = {
  left: { ArrowUp: 'KeyW', ArrowDown: 'KeyS', ArrowLeft: 'KeyA', ArrowRight: 'KeyD', Space: 'KeyF', KeyX: 'KeyR' },
  right: { Space: 'Enter', KeyX: 'KeyL' },
}

/** A player at the keyboard or at one `half` of it, with a mouse beside it. */
export function keyboard(page, half) {
  const own = (code) => HALF[half]?.[code] ?? code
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
    steer: ([code]) => page.keyDown(own(code)),
    stop: ([code]) => page.keyUp(own(code)),
    act: () => press(own('Space')),
    /** The key for a blow goes down, and up again. */
    strike: () => page.keyDown(own('KeyX')),
    struck: () => page.keyUp(own('KeyX')),
    turnPage: () => press(own('Space')),
    skip: () => press('Escape'),
    leave: () => press('Escape'),
    async answer(row) {
      const { ask } = await until(page, 'the answers', ({ ask }) => !ask || ask.rowsOpen)
      // Another device may just have closed it.
      if (!ask) return
      for (let at = ask.highlight; at < row; at++) await press(own('ArrowDown'))
      await press(own('Space'))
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

/**
 * Go to a row of the menu and take it. This sees a menu before it is drawn,
 * which no player does, and what is down as a menu opens picks nothing there
 * (`MenuInputComponent`): so the first press waits until it is on the screen.
 */
export async function pickByCursor(page, row, { up, down, take }) {
  const { menu } = await until(page, `a menu with "${row}"`, ({ menu }) => menu?.rows.includes(row))
  await frames(page, 3)
  if (UNASKED.has(menu.page)) await settle(page)
  const wanted = menu.rows.indexOf(row)
  const step = wanted > menu.cursor ? down : up
  // The cursor passes over rows that are only read, so they are no steps to count.
  for (let at = menu.cursor, i = 0; at !== wanted && i < menu.rows.length; i++) {
    await step()
    at = (await look(page))?.menu?.cursor ?? at
  }
  await until(page, `the cursor on "${row}"`, ({ menu }) => menu?.rows[menu.cursor] === row)
  await take()
}

/**
 * Steer until the hero comes near to that middle, and let go, or so many frames `later`.
 * The page looks from before the first step on.
 */
export async function steerTo(page, hands, axis, middle, sign, near = 0, map = null, later = 0) {
  const way = wayTo(axis, sign)
  const coming = comesTo(page, axis, middle, sign, near, map, later)
  await hands.steer(way)
  return coming.finally(() => hands.stop(way))
}

const wayTo = (axis, sign) => Object.values(WAYS).find(([, dx, dy]) => (axis === 'x' ? dx : dy) === sign)

/**
 * Walk along one axis until the feet are well inside that column (`x`) or row
 * (`y`), and tell whether they got there: something may be in the way. At ten
 * frames a second one frame is more than half a tile, and the hero goes on for
 * some until the word to stop is there. So it is let go that much earlier, and
 * only flicked where the middle is nearer than that. Where the shortest step is a whole tile
 * they swing over the middle and back to the same place, for ever: from there they hold on for a frame
 * longer each time, and come back to another one. Through a door it ends: the
 * same row of the next map is none to go to. Whoever found the way on a map says
 * on which, for the door may have opened since. With a door straight ahead nobody goes `back` to the middle
 * they are past: they may be in the door already, and would come out of it again at once.
 */
export async function walk(
  page,
  hands,
  axis,
  to,
  end = clockOf(page).now() + WAY_MS,
  near = NEAR,
  onMap = null,
  back = true,
) {
  const middle = to + 0.5
  const map = onMap ?? mapOf(await look(page))
  let coast = 0
  let first = 0
  const began = []
  for (let turn = 0; clockOf(page).now() < end; turn++) {
    const run = await look(page)
    if (mapOf(run) !== map) return false
    const { feet, playerTile } = run
    // Their line is gone, and they are off the map until it is back.
    if (!feet) return false
    const ahead = middle - feet[axis]
    // Near the middle, or the next way brushes what stands beside it; after some goes the tile will do.
    if (playerTile[axis] === to && (Math.abs(ahead) < near || turn > 5)) return true
    const sign = Math.sign(ahead)
    first ||= sign
    if (!back && sign !== first) return true
    if (Math.abs(ahead) <= coast) {
      const way = wayTo(axis, sign)
      await hands.steer(way)
      await hands.stop(way)
      await frames(page, 2)
      // Too short for the game to see: the next one is held.
      if ((await look(page)).feet?.[axis] === feet[axis]) coast = 0
      continue
    }
    const later = began.filter((at) => Math.abs(at - feet[axis]) < SAME_PLACE).length
    began.push(feet[axis])
    const left = await steerTo(page, hands, axis, middle, sign, coast, map, later)
    await frames(page, 2)
    const now = await look(page)
    if (!now.feet) return false
    if (left === null) return now.playerTile[axis] === to
    coast = Math.abs(now.feet[axis] - left)
  }
  return false
}

/** Look that way. The hero takes a step along unless something stands there. */
export async function turn(page, hands, name) {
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
 * Say no to the whole screen before anybody is asked, for as long as this tab is open: the first press of
 * a game would take the page there, and only the play about that wants to see it.
 */
export const stayInWindow = (page) =>
  sees(
    page,
    'a page of the game',
    `location.protocol === 'http:' && (sessionStorage.setItem('pixelrpg.no-full-screen', 'true'), true)`,
  )

/** Whether the page fills the screen, or asks about it. */
export const fullScreenOf = (page) =>
  page.evaluate(`document.fullscreenElement ? 'on' : document.getElementById('full') ? 'asks' : 'off'`)

/** Wait until that is true on the page. While one page gives way to the next there is nothing to ask. */
export async function sees(page, what, expression) {
  const end = Date.now() + STEP_MS
  while (!(await page.evaluate(`Boolean(${expression})`).catch(() => false))) {
    if (Date.now() > end) throw new Error(`Not on the page: ${what}`)
    await wait(30)
  }
}
