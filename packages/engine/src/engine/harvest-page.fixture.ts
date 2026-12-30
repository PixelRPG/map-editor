/**
 * "Runaway Harvest" in this process, as the page a child plays it on
 * (`scripts/browser/harvest-child.mjs`): the same hands and the same way as in
 * a browser, but the time goes with the frames, so nothing depends on the machine.
 */

import { readFileSync } from 'node:fs'
import { Buttons, type Keys, Logger } from 'excalibur'
import { frames, type Hands, type PlayedPage, until } from '../../../../scripts/browser/player.mjs'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { GAME } from '../utils/harvest-game.fixture.ts'
import { wholeGame } from '../utils/shipped-game.fixture.ts'
import { worked } from './play-along-rig.ts'
import { openProject } from './played-project.ts'
import { type Screen, showOn } from './two-heroes-rig.ts'

const DESKTOP: Screen = { width: 1280, height: 720 }
const FRAME_MS = 16
/** More than several players ask between two frames. */
const LOOKS_A_FRAME = 50
const STICK: Readonly<Record<string, [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** The game from its first map on, for up to `most` players. What `onFrame` throws ends the play. */
export async function harvestPage(
  most: number,
  { onFrame = () => {}, screen = DESKTOP }: { onFrame?: () => void; screen?: Screen } = {},
) {
  Logger.getInstance().clearAppenders()
  await loadPixelFont()
  const { project, maps } = wholeGame(GAME)
  const opened = await openProject(project, Object.fromEntries(maps.map((map) => [map.id, map])))
  const { loader } = opened.engine as unknown as {
    loader: { resource: { spriteSetResources: Map<string, SpriteSetResource> } }
  }
  // What a tile is comes from its sheet; pictures nobody looks at here.
  for (const { id, path } of project.spriteSets) {
    const data = JSON.parse(readFileSync(`../../games/${GAME}/${path}`, 'utf8'))
    loader.resource.spriteSetResources.set(id, { data, sprites: {}, animations: {} } as unknown as SpriteSetResource)
  }
  showOn(opened.scene().engine, screen)
  const first = project.startup.initialMapId
  if (!first) throw new Error('The game begins nowhere')
  const game = await worked(opened as never, first, most)

  let drawn = 0
  let looks = 0
  let waiting: (() => void)[] = []
  let isDrawing = false
  /** Whoever waits for a frame of a game that broke down would wait for ever. */
  let breakDown: (error: unknown) => void = () => {}
  const broken = new Promise<never>((_, reject) => {
    breakDown = reject
  })
  broken.catch(() => {})
  /** One frame after the other for as long as anybody waits for one; in between everybody has their say. */
  const draw = async () => {
    isDrawing = true
    while (waiting.length > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      game.frame()
      drawn++
      onFrame()
      const now = waiting
      waiting = []
      for (const next of now) next()
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    isDrawing = false
  }
  const requestAnimationFrame = (next: () => void) => {
    waiting.push(next)
    if (!isDrawing) draw().catch(breakDown)
  }
  const drawnOrBroken = (count: number): Promise<void> =>
    Promise.race([
      broken,
      new Promise<void>((resolve) => {
        let left = count
        const next = () => (left-- > 0 ? requestAnimationFrame(next) : resolve())
        next()
      }),
    ])
  const engine = new Proxy(game.engine, {
    get: (target, name) => {
      if (name === 'excalibur') return { currentScene: game.scene() }
      const value = Reflect.get(target, name, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  const page: PlayedPage = {
    clock: {
      now: () => drawn * FRAME_MS,
      wait: (ms) => drawnOrBroken(Math.ceil(ms / FRAME_MS)),
    },
    async evaluate(expression) {
      // Whoever only looks and never waits would stop the time; on a real page it goes on by itself.
      if (++looks % LOOKS_A_FRAME === 0) await drawnOrBroken(1)
      const read = new Function('window', 'requestAnimationFrame', `return (${expression})`)
      return Promise.race([read({ pixelrpg: engine }, requestAnimationFrame), broken])
    },
    keyDown: async (code) => game.keyDown(code as Keys),
    keyUp: async (code) => void game.held.delete(code as Keys),
  }
  /** The hands of somebody with the gamepad at that place. Once it is put away nothing presses it: the game would ask whose it is. */
  const pad = (place: number, isPutAway = () => false): Hands => {
    let stick: [number, number] = [0, 0]
    const hold = (buttons: Buttons[]) => {
      if (!isPutAway()) game.hold(place, buttons, stick)
    }
    const press = async (button: Buttons) => {
      hold([button])
      await frames(page, 2)
      hold([])
      await frames(page, 2)
    }
    const push = async (way: [number, number]) => {
      stick = way
      hold([])
    }
    return {
      steer: ([code]) => push(STICK[code]),
      stop: () => push([0, 0]),
      act: () => press(Buttons.Face1),
      strike: async () => hold([Buttons.Face3]),
      struck: async () => hold([]),
      turnPage: () => press(Buttons.Face1),
      leave: () => press(Buttons.Face2),
      async answer(row) {
        const { ask } = await until(page, 'the answers', (run) => run.ask?.rowsOpen)
        for (let at = ask?.highlight ?? 0; at < row; at++) await press(Buttons.DpadDown)
        await press(Buttons.Face1)
      },
    }
  }
  return { ...game, page, pad, drawn: () => drawn }
}
