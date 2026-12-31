#!/usr/bin/env node
/**
 * Play `games/harvest` on the built page in Chrome as a child would, by keys
 * and nothing else: `node scripts/play-harvest.mjs` from the title to the
 * closing words, `node scripts/play-harvest.mjs short` the first task, one door,
 * save, reload, continue. With `two` a second child comes in at the same keyboard
 * and they take turns, in `short` until it stops again. `firefox` plays it there.
 * The page is only looked at, never told anything.
 *
 * What to do comes from the fixture of the engine's tests, so the story has one
 * way for both. A picture of every map is in `apps/game-browser/dist/played/`.
 * Fails as `play-in-browser.mjs` does. Build the page first.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { playToTheKing, toTheFeast } from '../packages/engine/src/utils/harvest-game.fixture.ts'
import { openChrome } from './browser/chrome.mjs'
import { openFirefox } from './browser/firefox.mjs'
import { child, GAME, maps } from './browser/harvest-child.mjs'
import { company, readToTheEnd, shareTheKeyboard, stopTheSecond } from './browser/harvest-company.mjs'
import { frames, keyboard, stayInWindow, until } from './browser/player.mjs'
import { serveGame } from './serve-game.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PICTURES = join(ROOT, 'apps/game-browser/dist/played')
const asked = process.argv.slice(2)
const unknown = asked.filter((word) => !['short', 'two', 'chrome', 'firefox'].includes(word))
if (unknown.length) throw new RangeError(`play-harvest.mjs [short] [two] [chrome|firefox], not ${unknown.join(' ')}`)
const [isShort, forTwo, inFirefox] = ['short', 'two', 'firefox'].map((word) => asked.includes(word))

/** Says each step and what it took, so that one sees where a red run was and where the time goes. */
function telling(hero) {
  const said =
    (name, step) =>
    async (...words) => {
      const began = performance.now()
      const what = `${name} ${words.join(' ')}`
      try {
        return await step(...words)
      } catch (error) {
        throw new Error(`${what}: ${error.message}`)
      } finally {
        console.log(`  ${what} (${((performance.now() - began) / 1000).toFixed(1)} s)`)
      }
    }
  for (const name of ['talk', 'take', 'walkOnto', 'go', 'beat', 'saveAndReload']) hero[name] = said(name, hero[name])
  return hero
}

async function begin(page, picture) {
  await stayInWindow(page)
  await until(page, 'the title page', ({ menu }) => menu?.rows.includes('new-game'))
  await picture('title')
  await keyboard(page).pick('new-game')
  await until(page, 'the run', ({ menu, playerTile }) => !menu && playerTile)
  const hero = await child(page, picture)
  await hero.settle()
  return forTwo ? comeIn(page, picture) : telling(hero)
}

async function comeIn(page, picture) {
  const players = await shareTheKeyboard(page)
  // A run that goes on is that of whoever opened it: the second one comes in again.
  return telling(await company(page, picture, players, { comeBack: () => shareTheKeyboard(page) }))
}

async function playShort(page, picture) {
  let hero = await begin(page, picture)
  await picture('garden')
  await hero.talk('granny', 'yes')
  await hero.take('lost-spoon')
  await hero.go('kitchen')
  await picture('kitchen')
  await hero.saveAndReload()
  await picture('goes-on')
  await hero.go('garden')
  if (!forTwo) return
  await stopTheSecond(page)
  await picture('alone-again')
  hero = telling(await child(page, picture))
  await hero.talk('plum', 'carrot')
}

async function playWhole(page, picture) {
  const hero = await begin(page, picture)
  const seen = new Set()
  const onMap = async () => {
    seen.add(hero.mapId)
    await picture(hero.mapId)
    if (hero.mapId === 'forest') await hero.saveAndReload()
  }
  await playToTheKing(hero, { onMap })
  await hero.talk('small-king', 'cake')
  await toTheFeast(hero)
  await hero.settle()
  await picture('feast')
  await hero.talk('p-feast-granny', 'home')
  await readToTheEnd(page, hero)
  await frames(page, 30)
  await picture('the-end')
  const missed = [...maps.keys()].filter((id) => !seen.has(id))
  if (missed.length) throw new Error(`Never came to: ${missed.join(', ')}`)
}

mkdirSync(PICTURES, { recursive: true })
const served = await serveGame(GAME)
// A machine without a graphics card draws a small page twice as often.
const page = await (inFirefox ? openFirefox : openChrome)(served.url, { width: 640, height: 360 })
const rates = []
const picture = async (step) => {
  rates.push(Math.round(await page.evaluate('window.pixelrpg?.excalibur.clock.fpsSampler.fps ?? 0')))
  writeFileSync(join(PICTURES, `harvest-${forTwo ? 'two-' : ''}${step}.png`), await page.shot())
}
const problems = []
try {
  await (isShort ? playShort : playWhole)(page, picture)
} catch (error) {
  problems.push(error.message)
  await picture('failed').catch(() => {})
}
problems.push(
  ...page.errors.map((text) => `In the console: ${text}`),
  ...served.missing.map((path) => `Not found: ${path}`),
)
await page.close()
served.close()
const took = `${(performance.now() / 1000).toFixed(0)} s, ${Math.min(...rates)} to ${Math.max(...rates)} frames a second`
console.log(
  `${problems.length ? '✖' : '✔'} ${isShort ? 'The beginning' : 'The whole game'}${forTwo ? ' for two' : ''} in ${page.name} (${took})`,
)
for (const problem of problems) console.error(`  ${problem}`)
process.exitCode = problems.length ? 1 : 0
