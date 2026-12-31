/**
 * Several children who play `games/harvest` at one page: they do the deeds of
 * the story by turns, and whoever has nothing to do comes along.
 */
import { findWay } from '../../packages/engine/src/utils/find-way.fixture.ts'
import { doorTowards } from '../../packages/engine/src/utils/harvest-game.fixture.ts'
import { child, closedTiles, groundOf } from './harvest-child.mjs'
import { frames, keyboard, look, mapOf, pageOf, until } from './player.mjs'

export const [FIRST, SECOND] = ['local', 'player-2']
/** So near to whoever leads the way will do, in tiles. */
const BESIDE = 2
/** So many tiles a hero goes on at most on a slow device, until the word to stop is there. */
const GOES_ON = 2

/** Without whoever is away at another device: they can do nothing. */
const SEATED =
  'window.pixelrpg.seats.filter(({ source }) => source.awayMs === undefined).map(({ playerId }) => playerId)'
const isBusy = (run) => !run?.feet || run.menu || run.paused || run.dialogueOpen || run.ask || run.skipOffered

/** Go after `leader` until `isOver`. */
export const comeAlong = (player, leader, isOver, place) =>
  walkNear(player, async () => (await look(leader.page))?.playerTile, isOver, place)

/** Go to where `whereTo` says until `isOver`, and never through a door or onto what lies there: that is for the one with the deed. */
export async function walkNear(player, whereTo, isOver, place) {
  const { page, hands } = player
  let held = null
  const steer = async (way) => {
    if (way?.[0] === held?.[0]) return
    if (held) await hands.stop(held)
    held = way
    if (held) await hands.steer(held)
  }
  try {
    while (!isOver()) {
      const [run, to, ground] = await Promise.all([look(page), whereTo(), groundOf(page)])
      const isApart = isBusy(run) || !to || mapOf(run) !== place.mapId
      await steer(isApart ? null : wayTo(run, to, ground, closedTiles(place.mapId, ground)))
      await frames(page, isApart ? 4 : 2)
    }
  } finally {
    await steer(null)
  }
}

function wayTo({ feet, playerTile }, to, { open }, { walls, goOff }) {
  const isNear = (x, y) => Math.abs(x - to.x) + Math.abs(y - to.y) <= BESIDE
  const isFree = (x, y) => open[y]?.[x] === '.' && !walls.has(`${x},${y}`)
  /** Nor straight at what goes off: whoever stops one tile before a door may be through it by then. */
  const isOpen = (x, y, fromX, fromY) => {
    for (let on = 0; on <= GOES_ON; on++) {
      const [nextX, nextY] = [x + on * (x - fromX), y + on * (y - fromY)]
      if (!isFree(nextX, nextY)) return on > 0
      if (goOff.has(`${nextX},${nextY}`)) return false
    }
    return true
  }
  const next = findWay([playerTile.x, playerTile.y], isNear, isOpen)?.[0]
  if (!next) return null
  const [dx, dy] = [next[0] + 0.5 - feet.x, next[1] + 0.5 - feet.y]
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? ['ArrowRight'] : ['ArrowLeft']
  return dy > 0 ? ['ArrowDown'] : ['ArrowUp']
}

/** So long the things of whoever has stopped take at most to come to the others, once nothing else goes on. */
const HANDING_OVER = 60

/** Who can do it at all: only one has something to strike with, and only one the coins. */
export function whoCan(players, run, deed, words) {
  if (deed === 'beat') {
    return players.filter(({ who }) => run.players[who]?.equipped.hand)
  }
  if (!words.some((word) => String(word).startsWith('shop-buy'))) return players
  const purse = ({ who }) => run.players[who]?.gold ?? 0
  return [players.reduce((one, other) => (purse(other) > purse(one) ? other : one))]
}

const asyncFilter = async (all, is) => {
  const answers = await Promise.all(all.map(is))
  return all.filter((_, i) => answers[i])
}

/** They look at their own map from now on. */
async function lookAround({ page, place }) {
  const mapId = mapOf(await look(page))
  if (!mapId || mapId === place.mapId) return
  place.mapId = mapId
  place.met.clear()
}

/** Through all the doors to `mapId`. */
async function goThere(player, mapId) {
  await lookAround(player)
  while (player.place.mapId !== mapId) {
    await player.hero.go(doorTowards(player.place.mapId, mapId))
    await lookAround(player)
  }
}

/**
 * All of them as one `Walker`. `players`: who plays, and with which hands; with a
 * `page` of their own they are at another device, so no door takes them along with the others.
 * `meanwhile` is what the others do instead of coming along; then they may be
 * gone at any time, or have taken everybody to another map. `comeBack`: how the
 * others sit down again after the page was loaded anew.
 */
export async function company(page, picture, players, { meanwhile = comeAlong, guess, comeBack } = {}) {
  const place = { mapId: null, met: new Set() }
  const all = []
  const handsOf = ({ turn }) => (all.find(({ who }) => who === turn) ?? all[0]).hands
  for (const { who, hands, page: device } of players) {
    const own = pageOf(device ?? page, who)
    const where = device ? { mapId: null, met: new Set() } : place
    all.push({
      who,
      hands,
      page: own,
      place: where,
      hero: await child(own, picture, hands, { handsOf, place: where, guess }),
    })
  }
  const [first] = all
  const { settle, flag, saveAndReload } = first.hero
  let turn = 0
  const byTurns =
    (deed) =>
    async (...words) => {
      let run, here, able
      for (let waited = 0; ; waited += 5) {
        run = await look(page)
        if (mapOf(run) !== place.mapId) {
          place.mapId = mapOf(run)
          place.met.clear()
        }
        const seated = await page.evaluate(SEATED)
        // Whoever is left alone by somebody at another device sits in no seat.
        here = seated.length > 0 ? all.filter(({ who }) => seated.includes(who)) : [first]
        able = whoCan(here, run, deed, words)
        if (able.length > 0) break
        if (waited > HANDING_OVER) throw new Error('Nobody who plays has anything to strike with')
        await settle()
        await frames(page, 5)
      }
      const awake = await asyncFilter(able, async (one) => !(await look(one.page))?.sitsOut)
      const doer = (awake.length > 0 ? awake : able)[turn++ % (awake.length || able.length)]
      let isOver = false
      const others = here.filter((one) => one !== doer).map((one) => meanwhile(one, doer, () => isOver, one.place))
      try {
        if (doer.place !== place) await goThere(doer, place.mapId)
        await doer.hero[deed](...words)
      } catch (error) {
        throw new Error(`${doer.who}: ${error.message}`)
      } finally {
        isOver = true
        await Promise.all(others)
      }
      // The story goes on where the first of them is.
      if (deed === 'go' && doer.place !== place) await first.hero.go(...words)
    }
  /** Everybody reads to the end, also whoever has a talk of their own at another device: on another map nobody else goes on with it. */
  const settleAll = async () => {
    await settle()
    const seated = await page.evaluate(SEATED)
    const apart = all.filter((one) => one.place !== place && seated.includes(one.who))
    await Promise.all(apart.map((one) => one.hero.settle({ waits: false })))
  }
  const deeds = ['talk', 'take', 'go', 'beat', 'walkOnto'].map((deed) => [deed, byTurns(deed)])
  /** Who asks for a thing looks into every bag. */
  const has = async (item) => Object.values((await look(page)).players).some(({ bag }) => bag[item] > 0)
  return {
    ...Object.fromEntries(deeds),
    ...{ settle, settleAll, has, flag },
    saveAndReload: () => saveAndReload(comeBack),
    get mapId() {
      return place.mapId
    },
  }
}

/** Read on after the feast until the game says its closing words. Between two texts it takes its time. */
export async function readToTheEnd(page, game) {
  for (let i = 0; i < 20; i++) {
    await game.settle()
    if ((await look(page))?.menu?.page.startsWith('ending')) return
    await frames(page, 30)
  }
  throw new Error('The game never says its closing words')
}

const hasHero = async (page, who) => (await look(pageOf(page, who)))?.feet != null

/** The second child comes in at the same keyboard, through the pause menu. Answers with both of them. */
export async function shareTheKeyboard(page) {
  const hands = keyboard(page)
  await hands.pause()
  await hands.pick('players')
  await hands.pick('halves')
  await until(page, 'the run going on for two', ({ menu, paused }) => !menu && !paused)
  await frames(page, 3)
  if (!(await hasHero(page, SECOND))) throw new Error('The second child has no hero')
  return [
    { who: FIRST, hands: keyboard(page, 'left') },
    { who: SECOND, hands: keyboard(page, 'right') },
  ]
}

/** The second child stops, and the first has the whole keyboard again. */
export async function stopTheSecond(page) {
  const hands = keyboard(page)
  await hands.pause()
  await hands.pick('players')
  await hands.pick(`player:${SECOND}`)
  await until(page, 'the question before somebody stops', ({ menu }) => menu?.page === 'player-stops')
  await hands.pick(`player:${SECOND}`)
  await until(page, 'the run going on for one', ({ menu, paused }) => !menu && !paused)
  await frames(page, 3)
  if (await hasHero(page, SECOND)) throw new Error('The second child has stopped, and the hero is still there')
}
