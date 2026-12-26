#!/usr/bin/env node
/**
 * Whether a game that is played for long gets heavier: the example in Chrome,
 * through doors, texts, the menu and saves as fast as they go: half an hour of
 * play, a door every 15 seconds, in about a minute. What the page holds after
 * the garbage is taken away must come to rest.
 *
 * usage: node scripts/bench/play-memory.mjs [--rounds 60] [--page <dist folder>]
 */
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { openChrome } from '../browser/chrome.mjs'
import { serveGame } from '../serve-game.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const { values: options } = parseArgs({
  options: { rounds: { type: 'string', default: '60' }, page: { type: 'string' } },
})
const ROUNDS = Number(options.rounds)
const WEIGHED = 6

/** One round: into the house and out again, with a text, the menu and a save on both sides. */
const PLAY = `window.play = async (rounds) => {
  const engine = window.pixelrpg
  const frames = async (count) => { for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame) }
  const look = () => engine.getRuntimeSnapshot()
  const until = async (is) => {
    const end = performance.now() + 20000
    while (!is(look())) {
      if (performance.now() > end) throw new Error('Never came: ' + is)
      await frames(1)
    }
  }
  const key = async (code) => {
    const init = { code, key: code, bubbles: true }
    window.dispatchEvent(new KeyboardEvent('keydown', init))
    await frames(2)
    window.dispatchEvent(new KeyboardEvent('keyup', init))
    await frames(2)
  }
  const read = async () => { while (look().dialogueOpen) await key('Enter') }
  for (let round = 0; round < rounds; round++) for (const [map, tileX, tileY] of [['tree-house', 5, 6], ['kokiri-forest', 76, 70]]) {
    await engine.loadMap(map, { keepRuntimeMode: true, spawnOverride: { tileX, tileY } })
    await frames(3)
    await read()
    engine.events.emit('show-text-requested', { text: 'Round ' + round + ' of many, and there is something to read here.' })
    await until((run) => run.dialogueOpen)
    await read()
    engine.pauseRun()
    await until((run) => run.menu)
    await key('ArrowDown')
    engine.resumeRun()
    await until((run) => !run.menu && !run.paused)
    engine.events.emit('save-requested', { slotId: '1' })
    await key('ArrowRight')
    window.skipped += 15000
  }
  return true
}`

/** Excalibur gives a picture back that nobody drew for a minute, so the clock has to run on as well. */
const CLOCK = `{
  const now = Date.now
  window.skipped = 0
  Date.now = () => now.call(Date) + window.skipped
}`

const served = await serveGame(join(ROOT, 'games/zelda-like'), 0, options.page && resolve(options.page))
const page = await openChrome(served.url, { width: 360, height: 640, ratio: 2, touch: true, graphics: true })
const until = async (what, expression) => {
  const end = Date.now() + 60_000
  while (!(await page.evaluate(`Boolean(${expression})`).catch(() => false))) {
    if (Date.now() > end) throw new Error(`Never came: ${what}`)
    await new Promise((done) => setTimeout(done, 50))
  }
}

async function weigh() {
  await page.command('HeapProfiler.collectGarbage')
  const { metrics } = await page.command('Performance.getMetrics')
  const of = (name) => metrics.find((metric) => metric.name === name).value
  return [of('JSHeapUsedSize') / 1e6, of('Nodes'), of('JSEventListeners')]
}

try {
  await page.command('Emulation.setFocusEmulationEnabled', { enabled: true })
  await page.command('Performance.enable')
  await page.command('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK })
  await page.reload()
  await until('the clock', 'window.skipped === 0')
  await until('the title page', `window.pixelrpg?.getRuntimeSnapshot()?.menu?.rows.includes('new-game')`)
  await page.evaluate(`${PLAY}; window.pixelrpg.newGame()`)
  await until('the run', '!window.pixelrpg.getRuntimeSnapshot().menu')
  console.log(['rounds', 'heap MB', 'nodes', 'listeners'].map((word) => word.padStart(10)).join(''))
  for (let part = 0; part <= WEIGHED; part++) {
    if (part > 0) {
      await page.evaluate(
        `Boolean(window.play(${Math.round(ROUNDS / WEIGHED)}).then(() => (window.played = ${part}), (error) => (window.played = String(error))))`,
      )
      await until(`part ${part}`, `window.played === ${part} || typeof window.played === 'string'`)
      const played = await page.evaluate('window.played')
      if (typeof played === 'string') throw new Error(played)
    }
    const [heap, ...counts] = await weigh()
    const row = [Math.round((ROUNDS / WEIGHED) * part), heap.toFixed(2), ...counts]
    console.log(row.map((value) => String(value).padStart(10)).join(''))
  }
} finally {
  await page.close()
  served.close()
}
if (page.errors.length) throw new Error(page.errors.join('\n'))
