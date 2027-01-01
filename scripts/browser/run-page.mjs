/**
 * Somebody without the app in a run nearby, as `harvest-over-line.mjs` drives them: Firefox opens the address the leader
 * reads out, and the page does the rest. It is only looked at, and told what somebody would type.
 */
import { SIZE } from './devices.mjs'
import { openFirefox } from './firefox.mjs'
import { wait } from './wire.mjs'

const NAME = 'Ida'
const PAGE_MS = 30_000
const LOOK_MS = 100
/** So long a page that is on its way may not answer. */
const KEPT_MS = 60_000

/**
 * What the page shows beside the game. Asked time and again, because the page is another one after a reload and for each
 * run: whose hero is played here (`me`) and the ear for the frames have to be there anew.
 */
const STAGE = `(() => {
  const visit = globalThis.pixelrpgVisit
  const plays = visit?.picture?.plays
  if (plays) globalThis.me = plays
  const game = globalThis.pixelrpg?.excalibur
  if (game && globalThis.drawnBy !== game) {
    globalThis.drawnBy = game
    const drawn = (globalThis.drawn = [])
    game.on('postframe', () => {
      const now = Date.now()
      drawn.push(now)
      while (drawn[0] < now - ${KEPT_MS}) drawn.shift()
    })
  }
  return visit?.stage ?? null
})()`

/**
 * Where "Yes, full screen" is while the page asks for it: a page that came by itself, as for the next run, has to ask, and
 * takes every key until it is answered (`full-screen-ask.ts`).
 */
const YES = `(() => {
  const yes = document.querySelector('#full button')?.getBoundingClientRect()
  return yes ? [yes.x + yes.width / 2, yes.y + yes.height / 2] : null
})()`

/** As `pace` of the window. */
const paceOf = (ms) => `(() => {
  const now = Date.now()
  const recent = (globalThis.drawn ?? []).filter((at) => at > now - ${ms})
  const gaps = [...recent, now].map((at, i) => at - (recent[i - 1] ?? now - ${ms}))
  return { perSecond: (recent.length * 1000) / ${ms}, longestMs: Math.max(...gaps) }
})()`

/** `through`: its network. `hear` gets what the page shows, line by line. */
export async function openRunPage({ through, hear }) {
  const page = await openFirefox('about:blank', { ...SIZE, through })
  const stages = []
  let isOpen = true
  const watch = async () => {
    while (isOpen) {
      const stage = await page.evaluate(STAGE).catch(() => null)
      if (stage && stage.at !== stages.at(-1)?.at) {
        stages.push({ ...stage, ms: Date.now() })
        hear(`shown: ${JSON.stringify(stage)}`)
      }
      for (const error of page.errors.splice(0)) hear(`error: ${error}`)
      const yes = await page.evaluate(YES).catch(() => null)
      if (yes) {
        hear('asked about the full screen, and says yes')
        // The page may be gone in this moment, and the next one asks again.
        await click(yes).catch(() => {})
      }
      await wait(LOOK_MS)
    }
  }
  const click = async ([x, y]) => {
    await page.mouseDown(Math.round(x), Math.round(y))
    await page.mouseUp()
  }
  watch()
  const close = page.close
  const press = async (code) => {
    await page.keyDown(code)
    await page.keyUp(code)
  }
  const untilStage = async (at) => {
    const end = Date.now() + PAGE_MS
    for (;;) {
      const stage = await page.evaluate(STAGE).catch(() => null)
      if (stage?.at === at) return
      if (Date.now() > end) throw new Error(`The page never comes to "${at}", but to ${JSON.stringify(stage)}`)
      await wait(LOOK_MS)
    }
  }
  return Object.assign(page, {
    /** Since the page was opened, also from before it was loaded anew. */
    stages: async () => [...stages],
    pace: (ms) => page.evaluate(paceOf(ms)),
    async comeIn({ browser, code }) {
      await page.visit(`http://${browser}/${code.toUpperCase()}`)
      await untilStage('name')
      await page.evaluate(
        `(document.getElementById('name').value = '${NAME}', document.getElementById('name').focus(), true)`,
      )
      await press('Enter')
    },
    /** The page asks whether they want their place that waits. */
    async loadAnew() {
      // Or the old page would still be asked.
      await page.evaluate('Boolean((globalThis.pixelrpgVisit = null))')
      await page.reload()
      await untilStage('back')
      await click(
        await page.evaluate(
          `(({ x, y, width, height }) => [x + width / 2, y + height / 2])(document.getElementById('go').getBoundingClientRect())`,
        ),
      )
    },
    async close() {
      isOpen = false
      await close()
    },
  })
}
