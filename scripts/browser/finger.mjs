/** A player with a finger on the screen, for whom the game draws a stick and buttons. */
import { frames, settle, STEP_MS, until } from './player.mjs'
import { wait } from './wire.mjs'

/**
 * The middle of something the game has drawn on the screen under that name, in
 * CSS pixels: once it is seen. For one of its rows: `row` of `rows`.
 */
export async function middleOf(page, name, row = 0, rows = 1, ms = STEP_MS) {
  const end = Date.now() + ms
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
    if (Date.now() > end) throw new Error(`Not on the screen: ${name}, but ${await seenOn(page)}`)
    await wait(30)
  }
}

/** What the game shows instead, for whoever reads the log. */
const seenOn = (page) =>
  page.evaluate(`(() => {
    const { currentScene } = window.pixelrpg.excalibur
    const names = currentScene.actors.filter(({ name, graphics }) => name && graphics.isVisible).map(({ name }) => name)
    return names.filter((name) => !name.startsWith('entity:')).join(', ')
  })()`)

/** Which way a finger has to move the rows until `row` is seen: up (-1), down (1), or not at all (0). */
const wayTo = (page, menu, row) =>
  page.evaluate(`(() => {
    const { actors } = window.pixelrpg.excalibur.currentScene
    const isSeen = (part) => actors.some(({ name, graphics }) => name === '${menu.page}-' + part && graphics.isVisible)
    const rows = ${JSON.stringify(menu.rows)}
    if (isSeen('${row}')) return 0
    return rows.indexOf('${row}') < rows.findIndex(isSeen) ? 1 : -1
  })()`)

/** A player with one finger. `thumb`: where the stick was, for whoever comes back when it is hidden. */
export function finger(page, thumb = null) {
  // Shown at the start of the game; later it hides until a thumb is there.
  const tap = async ([x, y]) => {
    await page.fingerDown(x, y)
    await frames(page, 2)
    await page.fingerUp()
    await frames(page, 2)
  }
  const tapOn = async (...thing) => tap(await middleOf(page, ...thing))
  return {
    get thumb() {
      return thumb
    },
    /** The first finger on a screen: stick and buttons come with it. */
    async touch(at) {
      await tap(at)
      thumb ??= await middleOf(page, 'touch-stick-base')
    },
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
    async turnPage() {
      // Another device may just have closed it.
      const box = await middleOf(page, 'dialogue-box', 0, 1, 500).catch(() => null)
      if (box) await tap(box)
    },
    skip: () => tapOn('skip-control'),
    async leave() {
      const { ask } = await until(page, 'the rows', ({ ask }) => ask?.rowsOpen)
      // "Close" and "No, thank you" are the last ones.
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
      // A low picture shows some of the rows, and a finger moves the others in.
      const [x, y] = await middleOf(page, `${menu.page}-window`)
      // By the clock: a page that has just come hears no finger yet.
      const end = Date.now() + STEP_MS
      for (let by = await wayTo(page, menu, row); by !== 0 && Date.now() < end; by = await wayTo(page, menu, row)) {
        await page.fingerDown(x, y)
        await page.fingerMove(x, y + 40 * by)
        await page.fingerMove(x, y + 80 * by)
        await page.fingerUp()
        await frames(page, 4)
      }
      await tapOn(`${menu.page}-${row}`)
    },
  }
}
